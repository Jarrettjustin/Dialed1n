import assert from 'node:assert/strict';import crypto from 'node:crypto';import fs from 'node:fs';import vm from 'node:vm';
import {voiceInput,voiceBody,pcmToWav,inspectWav,readVoiceAudio} from '../netlify/lib/client-voice.mjs';
import {turnsFromAi,splitWords,suggestedVoiceFromAi} from '../netlify/lib/call-import.mjs';
import handler from '../netlify/functions/call-import-tts.mjs';
let checks=0;function ok(value,label){assert.ok(value,label);checks++;}
const input=voiceInput({text:'Yes, um, I have a question.',deliveryStyle:'Hesitant, slow questioning inflection',voiceName:'Puck',model:'gemini-3.8-flash-tts'});
const body=voiceBody(input);ok(body.store===false,'stateless generation');ok(body.input[0].content[0].text===input.text,'spoken text preserved');ok(body.input[0].content[0].annotations[0].style===input.style,'directions separate');ok(body.generation_config.speech_config[0].voice==='Puck','fixed voice selected');
for(const bad of [null,[],{text:''},{text:'a'.repeat(651)},{text:'x',model:'https://evil'},{text:'x',voiceName:'unknown'}]){assert.throws(()=>voiceInput(bad));checks++;}
const audio=pcmToWav(Buffer.alloc(24000*2),24000);ok(audio.toString('ascii',0,4)==='RIFF'&&audio.readUInt32LE(4)===audio.length-8,'RIFF size');ok(inspectWav(audio).seconds===1,'WAV duration');assert.throws(()=>pcmToWav(Buffer.alloc(3)));checks++;assert.throws(()=>inspectWav(audio.subarray(0,40)));checks++;
const raw={steps:[{type:'model_output',content:[{type:'audio',data:audio.toString('base64'),mime_type:'audio/wav'}]}]};ok(readVoiceAudio(raw).bytes.equals(audio),'existing WAV header not doubled');
ok(readVoiceAudio({steps:[{type:'model_output',content:[{type:'audio',data:Buffer.alloc(48000).toString('base64'),mime_type:'audio/l16;rate=24000'}]}]}).seconds===1,'PCM fallback wrapped');
const words=splitWords('Hello yes um okay thanks');const answer=JSON.stringify({suggestedClientVoice:'Charon',turns:[{speaker:'agent',startWord:0,deliveryStyle:'A quick friendly greeting'},{speaker:'client',startWord:1,deliveryStyle:'Slow and hesitant'},{speaker:'client',startWord:3,deliveryStyle:'A quick agreement'},{speaker:'agent',startWord:4}]});
const turns=turnsFromAi(answer,words);ok(turns[1].text==='yes um okay','transcript wording preserved');ok(turns[1].deliveryStyle==='Slow and hesitant Then: A quick agreement','merged styles retained');ok(suggestedVoiceFromAi(answer)==='Charon','voice suggestion validated');ok(suggestedVoiceFromAi('{"suggestedClientVoice":"bad"}')==='Charon','safe voice default');
const c=vm.createContext({window:{},document:{},uid:()=>Math.random()+'',blankStep:()=>({}),el:()=>null,console});vm.runInContext(fs.readFileSync(new URL('../training/import-call.js',import.meta.url),'utf8'),c);
const clean=c.normalizeTurns(turns),conv=c.turnsToScenario(clean);ok(turns[0].deliveryStyle==='A quick friendly greeting','source delivery kept for corrected speaker labels');ok(clean[0].deliveryStyle==='A quick friendly greeting','normalizer retains delivery when roles may be corrected');ok(conv.steps[0].deliveryStyle.includes('Slow and hesitant'),'delivery survives normalizer and scenario conversion');
c.imp={};const job={rangeList:[],pieces:[{end:60}],units:[{start:0,pieces:[0],turns:clean}]};ok(c.impUnitTurns(job,0).turns[1].deliveryStyle===clean[1].deliveryStyle,'delivery survives unit materialization');
// Exercise the real Store save function with mock Firestore primitives.
const store=fs.readFileSync(new URL('../training/store.js',import.meta.url),'utf8');
function extract(name,next){return store.slice(store.indexOf(name),store.indexOf(next,store.indexOf(name)));}
let saved;
const context=vm.createContext({newScenarios:new Map(),ctx:{teamId:'A',uid:'manager',name:'Manager'},db:{},SCENARIOS:'trainingScenarios',str:v=>typeof v==='string'?v:'',num:v=>typeof v==='number'&&Number.isFinite(v)?v:0,stamp:()=> 'id',serverTimestamp:()=> 'timestamp',doc:()=>({}),getDoc:async()=>({exists:()=>false}),setDoc:async(ref,body)=>{saved=body}});
vm.runInContext(extract('function cleanStep','/* --------------------------------------------------------------------------\n   audio'),context);
vm.runInContext(extract('async function saveScenario','/* "Finish import later"'),context);
await context.saveScenario('test',{title:'Example',openingScript:'Hello',clientVoice:{enabled:true,voiceName:'Puck',voiceProfile:'male70s',model:'gemini-3.8-flash-tts'},steps:[{id:'s',caption:'Yes',script:'Thanks',deliveryStyle:'Hesitant',audioSource:'gemini',audioPath:'training/A/example.wav',audioSeconds:1,audioText:'Yes',audioDeliveryStyle:'Hesitant',audioVoiceName:'Puck',audioTtsModel:'gemini-3.8-flash-tts'}]});
ok(saved.clientVoice.voiceProfile==='male70s','customer age profile survives real Store serialization');
ok(voiceInput({text:'Yes'}).voice==='Charon'&&voiceInput({text:'Yes',voiceName:'Algenib'}).voice==='Algenib','male default and gravelly alternative supported');
ok(saved.teamId==='A'&&saved.clientVoice.voiceName==='Puck','team and voice config saved');ok(saved.steps[0].deliveryStyle==='Hesitant'&&saved.steps[0].audioText==='Yes'&&saved.steps[0].audioTtsModel==='gemini-3.8-flash-tts','audio provenance saved');
// Real authenticated function with a signed Firebase JWT and mocked Google.
const {privateKey,publicKey}=crypto.generateKeyPairSync('rsa',{modulusLength:2048}),now=Math.floor(Date.now()/1000),enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const prefix=enc({alg:'RS256',kid:'v15'})+'.'+enc({sub:'staff',aud:'ai-training-12b27',iss:'https://securetoken.google.com/ai-training-12b27',iat:now,exp:now+3600});
const token=prefix+'.'+crypto.sign('RSA-SHA256',Buffer.from(prefix),privateKey).toString('base64url');let role='manager',providerBody,providerKey,status=200;
process.env.GEMINI_API_KEY='fake-secret-for-test';const original=global.fetch;
global.fetch=async(url,opts={})=>{
 if(String(url).includes('securetoken@'))return Response.json({v15:publicKey.export({type:'spki',format:'pem'})});
 if(String(url).includes('firestore.googleapis'))return Response.json({fields:{role:{stringValue:role},teamId:{stringValue:'A'},status:{stringValue:'active'}}});
 if(String(url).endsWith('/v1beta/interactions')){providerBody=JSON.parse(opts.body);providerKey=opts.headers['x-goog-api-key'];return Response.json(status===200?raw:{error:{message:'do not expose supplied dialogue'}},{status});}
 throw new Error('Unexpected URL');
};
const req=(payload,auth=true)=>new Request('http://test/api/call-import/tts',{method:'POST',headers:{'content-type':'application/json',...(auth?{authorization:'Bearer '+token}:{})},body:JSON.stringify(payload)});
try{
 let res=await handler(req({text:'Yes'},false));ok(res.status===401,'endpoint requires sign in');role='agent';res=await handler(req({text:'Yes'}));ok(res.status===403,'endpoint manager only');role='manager';
 res=await handler(req({text:'Yes',voiceName:'Puck',apiKey:'untrusted-browser-key'}));const value=await res.json();ok(res.status===200&&value.seconds===1&&value.mimeType==='audio/wav','playable response returned');ok(providerKey==='fake-secret-for-test'&&!JSON.stringify(value).includes(providerKey),'server key only');ok(providerBody.store===false&&providerBody.input[0].content[0].text==='Yes','documented request reaches provider');
 status=404;res=await handler(req({text:'Yes'}));ok((await res.json()).code==='tts_model','model access error actionable');status=429;res=await handler(req({text:'Yes'}));ok(res.status===429&&(await res.json()).retryable,'rate limit retryable');
 res=await handler(req({text:'a'.repeat(651)}));ok(res.status===400,'oversized pieces rejected');
}finally{global.fetch=original;}
console.log(checks+' v15 checks passed (mocked Google/Firebase; no real key or live voice quality claim).');
