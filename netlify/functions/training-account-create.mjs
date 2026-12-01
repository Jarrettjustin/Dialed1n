/* POST /api/training/accounts — authenticated, same-team provisioning. */
import {handler,requireManager,ApiError} from '../lib/call-import.mjs';
import {accountInput,provisionAccount} from '../lib/training-accounts.mjs';
export default handler(async req=>{
  let manager;
  try {manager=await requireManager(req);} catch(err) {
    if(err.status===403)throw new ApiError(403,'account_forbidden','Only active managers can create team logins.');
    throw err;
  }
  if (Number(req.headers.get('content-length'))>12000) throw new ApiError(413,'account_input','Those account details are too long.');
  const raw=await req.text();
  if (raw.length>12000) throw new ApiError(413,'account_input','Those account details are too long.');
  let input;try {input=JSON.parse(raw);}catch{throw new ApiError(400,'account_input','Enter readable account details.');}
  const token=/^Bearer\s+(.+)$/i.exec(req.headers.get('authorization')||'')[1];
  const user=await provisionAccount(accountInput(input),manager,token);
  return {ok:true,user};
});
export const config={path:'/api/training/accounts'};
