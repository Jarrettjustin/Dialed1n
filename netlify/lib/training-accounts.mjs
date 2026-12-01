/* Account provisioning uses the existing Firebase project and manager ID
   token. Passwords go only to Firebase Authentication; profiles contain none.
   No Admin key, new sign-in page, or browser auth-session switch is needed. */
import {randomUUID} from 'node:crypto';
import {ApiError,env} from './call-import.mjs';
import {FIREBASE_CONFIG as FB} from '../../training/firebase-config.js';

export function accountInput(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ApiError(400,'account_input','Enter the new account details.');
  const firstName=typeof raw.firstName==='string'?raw.firstName.trim().replace(/\s+/g,' '):'';
  const lastName=typeof raw.lastName==='string'?raw.lastName.trim().replace(/\s+/g,' '):'';
  const email=typeof raw.email==='string'?raw.email.trim().toLowerCase():'';
  const password=typeof raw.password==='string'?raw.password:'';
  if (!firstName || !lastName || firstName.length>100 || lastName.length>100) throw new ApiError(400,'account_name','Enter a first and last name, each up to 100 characters.');
  if (email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError(400,'account_email','Enter a valid email address.');
  if (password.length<6 || password.length>128) throw new ApiError(400,'account_password','Use a password between 6 and 128 characters. Your Firebase password policy also applies.');
  if (!['employee','manager'].includes(raw.role)) throw new ApiError(400,'account_role','Choose Employee or Manager.');
  return {firstName,lastName,name:firstName+' '+lastName,email,password,role:raw.role==='manager'?'employer':'employee'};
}

async function request(url,options,ms=6000) {
  return fetch(url,{...options,signal:AbortSignal.timeout(ms)});
}
async function bodyOf(response) {try{return await response.json();}catch{return {};}}
function publicAccount(uid,data) {
  return {uid,firstName:data.firstName,lastName:data.lastName,name:data.name,email:data.email,role:data.role,status:'active'};
}
function signupError(code) {
  if (/EMAIL_EXISTS/.test(code)) return new ApiError(409,'account_exists','That email already has an account. No existing password or role was changed.');
  if (/WEAK_PASSWORD|PASSWORD_DOES_NOT_MEET_REQUIREMENTS/.test(code)) return new ApiError(400,'account_password','Firebase rejected this password. Choose a stronger password that meets your project policy.');
  if (/INVALID_EMAIL/.test(code)) return new ApiError(400,'account_email','Enter a valid email address.');
  if (/OPERATION_NOT_ALLOWED|ADMIN_ONLY_OPERATION/.test(code)) return new ApiError(503,'account_auth_setup','Enable Email/Password account creation in Firebase Authentication, then try again.');
  if (/TOO_MANY_ATTEMPTS|QUOTA_EXCEEDED/.test(code)) return new ApiError(429,'account_rate_limit','Firebase has temporarily limited account creation. Wait a few minutes and try again.');
  return new ApiError(502,'account_auth','Firebase could not create this login. Check Authentication settings and the Firebase API key restrictions.');
}

export async function provisionAccount(data,manager,token) {
  if (!manager?.uid || !manager.teamId) throw new ApiError(403,'account_forbidden','Only a signed-in manager with a team can create accounts.');
  const project=env('FIREBASE_PROJECT_ID',FB.projectId);
  if (project!==FB.projectId) throw new ApiError(503,'account_project','The server and training app must use the same Firebase project. Check FIREBASE_PROJECT_ID and training/firebase-config.js.');
  const base='https://firestore.googleapis.com/v1/projects/'+encodeURIComponent(project)+'/databases/(default)/documents/users';
  const authHeaders={authorization:'Bearer '+token,'content-type':'application/json'};
  const authUrl=action=>'https://identitytoolkit.googleapis.com/v1/accounts:'+action+'?key='+encodeURIComponent(FB.apiKey);
  // Check the v20 rules BEFORE creating the Auth identity. Under older rules,
  // this is denied for managers; the updated rules allow a missing-ID check.
  let preflight;
  try {preflight=await request(base+'/provision-check-'+randomUUID(),{headers:authHeaders});}
  catch {throw new ApiError(503,'account_unavailable','Could not reach Firebase. No account creation was started. Try again.');}
  if (preflight.status===403) throw new ApiError(403,'account_rules','Publish the updated training/firestore.rules in Firebase Console → Firestore Database → Rules, then try again. No login was created.');
  if (preflight.status!==404) throw new ApiError(503,'account_unavailable','Firebase could not confirm account permissions. No account creation was started.');

  let created;
  try {
    const response=await request(authUrl('signUp'),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:data.email,password:data.password,displayName:data.name,returnSecureToken:true})},8000);
    const result=await bodyOf(response);
    if (!response.ok) throw signupError(String(result.error?.message||''));
    created=result;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(503,'account_uncertain','Could not confirm account creation. Check Firebase Authentication for this email before trying again.');
  }
  if (typeof created.localId!=='string' || !created.localId || typeof created.idToken!=='string' || !created.idToken) throw new ApiError(502,'account_uncertain','Firebase returned an incomplete account response. Check Authentication for this email before trying again.');
  const uid=created.localId, attempt=randomUUID(), at=Date.now();
  const fields={};
  // These fields are the existing login contract: users/{Auth UID}, same
  // teamId as creator, employer -> manager portal; employee -> training.
  const profile={firstName:data.firstName,lastName:data.lastName,name:data.name,email:data.email,role:data.role,teamId:manager.teamId,status:'active',createdBy:manager.uid,provisioningId:attempt};
  for (const [k,v] of Object.entries(profile)) fields[k]={stringValue:v};
  fields.createdAt={timestampValue:new Date(at).toISOString()};
  fields.createdAtMs={integerValue:String(at)};
  let result=null;
  try {result=await request(base+'?documentId='+encodeURIComponent(uid),{method:'POST',headers:authHeaders,body:JSON.stringify({fields})},8000);} catch {/* verify an ambiguous write before cleanup */}
  if (result?.ok) return publicAccount(uid,data);

  // A lost HTTP response does not prove the profile was not committed.
  // Confirm with a read; never delete Auth if the profile state is unknown.
  if (!result || result.status>=500 || result.status===409) {
    let check;
    try {check=await request(base+'/'+encodeURIComponent(uid),{headers:authHeaders},4000);} catch {}
    if (check?.ok) {
      const p=(await bodyOf(check)).fields||{};
      if (p.provisioningId?.stringValue===attempt && p.teamId?.stringValue===manager.teamId && p.createdBy?.stringValue===manager.uid) return publicAccount(uid,data);
      throw new ApiError(503,'account_partial','The login was created, but its profile could not be confirmed. Check this user in Firebase before retrying.',{uid});
    }
    if (check?.status!==404) throw new ApiError(503,'account_partial','The login may already be ready. Refresh the account list. If it is missing, check Firebase Authentication and the users profile before retrying.',{uid});
  }
  // A rejected/nonexistent profile is safe to roll back. Delete only the
  // freshly created identity using ITS token, never the manager's token.
  let removed=false;
  try {
    const response=await request(authUrl('delete'),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({idToken:created.idToken})},5000);
    const r=await bodyOf(response);
    removed=response.ok || r.error?.message==='USER_NOT_FOUND';
  } catch {}
  if (!removed) throw new ApiError(503,'account_partial','The login was created but its training profile failed. Remove or complete this user in Firebase Authentication/users before retrying.',{uid});
  if (result?.status===403) throw new ApiError(403,'account_rules','Firebase blocked the training profile. The new login was removed. Publish the updated training/firestore.rules, then try again.');
  throw new ApiError(502,'account_profile','The training profile could not be saved. The new login was removed; you can safely try again.');
}
