/* Simulated Firebase HTTP services for account integration tests only. */
import crypto from 'node:crypto';
export function firebaseFixture(){
 const {privateKey,publicKey}=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
 const now=Math.floor(Date.now()/1000),enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
 const prefix=enc({alg:'RS256',kid:'accounts-test'})+'.'+enc({sub:'manager',aud:'ai-training-12b27',iss:'https://securetoken.google.com/ai-training-12b27',iat:now,exp:now+3600});
 const token=prefix+'.'+crypto.sign('RSA-SHA256',Buffer.from(prefix),privateKey).toString('base64url');
 const defaults=()=>({users:{manager:{name:'Test Manager',email:'manager@test.example',teamId:'A',role:'employer',status:'active'}},identities:{},calls:[],n:0,preflightStatus:404,signupError:'',signupNetwork:false,profileStatus:200,profileMode:'',rollbackStatus:200});
 const state=defaults();
 const typed=p=>({fields:Object.fromEntries(Object.entries(p).map(([k,v])=>[k,{stringValue:String(v)}]))});
 const plain=fields=>Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.stringValue??v.integerValue??v.timestampValue]));
 async function fetch(url,opts={}){
  url=String(url);const body=opts.body?JSON.parse(opts.body):null;state.calls.push({url,method:opts.method||'GET',headers:opts.headers,body});
  if(url.includes('securetoken@system.gserviceaccount.com'))return Response.json({'accounts-test':publicKey.export({type:'spki',format:'pem'})},{headers:{'cache-control':'max-age=3600'}});
  if(url.includes('identitytoolkit.googleapis.com')){
   if(url.includes(':signUp')){
    if(state.signupNetwork)throw new Error('simulated network');
    if(state.signupError)return Response.json({error:{message:state.signupError}},{status:400});
    if(Object.values(state.identities).some(p=>p.email===body.email))return Response.json({error:{message:'EMAIL_EXISTS'}},{status:400});
    const uid='account-'+(++state.n);state.identities[uid]={email:body.email,password:body.password,idToken:'new-token-'+uid};
    return Response.json({localId:uid,email:body.email,idToken:state.identities[uid].idToken});
   }
   if(url.includes(':delete')){
    if(state.rollbackStatus!==200)return Response.json({error:{message:'INTERNAL_ERROR'}},{status:state.rollbackStatus});
    const uid=Object.keys(state.identities).find(k=>state.identities[k].idToken===body.idToken);if(uid)delete state.identities[uid];
    return Response.json({});
   }
  }
  if(url.includes('firestore.googleapis.com')){
   if(url.includes('/users/provision-check-'))return Response.json({error:{status:'NOT_FOUND'}},{status:state.preflightStatus});
   if(opts.method==='POST'){
    const uid=new URL(url).searchParams.get('documentId');
    if(state.profileMode==='lost-committed'){state.users[uid]=plain(body.fields);throw new Error('lost write response');}
    if(state.profileMode==='lost-missing'||state.profileMode==='ambiguous')throw new Error('lost write response');
    if(state.profileStatus!==200)return Response.json({error:{status:'PERMISSION_DENIED'}},{status:state.profileStatus});
    state.users[uid]=plain(body.fields);return Response.json({name:'users/'+uid,fields:body.fields});
   }
   const uid=decodeURIComponent(new URL(url).pathname.split('/').at(-1));
   if(state.profileMode==='ambiguous'&&uid!=='manager')return Response.json({error:{}},{status:503});
   return state.users[uid]?Response.json(typed(state.users[uid])):Response.json({error:{status:'NOT_FOUND'}},{status:404});
  }
  throw new Error('Unexpected test HTTP endpoint');
 }
 return {state,token,fetch,reset:()=>Object.assign(state,defaults())};
}
