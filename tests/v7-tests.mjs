import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import {buildGenerateBody, turnsFromAi, splitWords, readCandidate} from '../netlify/lib/call-import.mjs';
let checks = 0;
function check(value, message) { assert.ok(value, message); checks++; }
const source = fs.readFileSync(new URL('../training/import-call.js', import.meta.url), 'utf8');
const c = vm.createContext({window:{scrollTo(){}}, console, setTimeout, URL, navigator:{}, document:{}, uid:(()=>{let n=0; return ()=>`t${++n}`;})(), el:()=>null, render:()=>{}, TCIcon:{}, confirm:()=>true});
vm.runInContext(source,c);
const mono = new Float32Array(400*16000).fill(.1); mono.fill(0,174*16000,175*16000);
const slices = c.impQuietSlices(mono,16000,180);
check(slices[0][1]/16000 >=174 && slices[0][1]/16000 <175,'quiet boundary selected');
check(slices.at(-1)[1]===mono.length,'final samples preserved');
check(slices.every((s,i)=>s[1]>s[0] && (!i||s[0]===slices[i-1][1])),'no gaps or duplicated samples');
check(slices.every(s=>s[1]-s[0]<=180*16000),'bounded sections');
// v8: transcribe EVERYTHING first, then separate speakers; a separation
// failure keeps the full transcript and retry resumes the unfinished section.
let calls=[], failSecond=true;
c.impDecodeMono=async()=>({mono:new Float32Array(360*16000).fill(.1),rate:16000});
c.impMakePieces=async(mono,rate,sl)=>sl.map(x=>({s0:x[0],s1:x[1],start:x[0]/rate,end:x[1]/rate,blob:{type:'audio/ogg'},extra:[],file:null,text:null,busy:false}));
c.impPost=async(path,body)=>{
 if(path==='/upload'){calls.push('upload');return {file:'files/'+calls.length};}
 const data=JSON.parse(body);
 if(data.cleanup) return {ok:true};
 if(path==='/transcribe'){calls.push('tx');return {text:'Piece'+data.part+' words.'};}
 calls.push('sep');
 if(data.transcript.startsWith('Piece3') && failSecond){failSecond=false;throw c.impFail('Google error','bad request');}
 if(data.transcript.startsWith('Piece3')) check(data.context.includes('agent:'),'previous roles supplied');
 return {turns:[{speaker:'agent',text:data.transcript.split(' ')[0]},{speaker:'client',text:data.transcript.split(' ').slice(1).join(' ')}]};
};
c.imp={audio:{name:'example.wav',size:1,lastModified:1},title:'',run:0,transcript:'',turns:[],err:''};
await c.impAudioImport(false);
check(c.imp.audioJob.transcriptDone===true,'whole call transcribed before separating');
check(c.imp.transcript==='Piece1 words. Piece2 words. Piece3 words. Piece4 words.','transcript kept, in order, when separation fails');
check(/transcript is ready/.test(c.imp.err.title),'clear separation-stopped message');
check(c.imp.audioJob.units.filter(u=>u.turns).length===1,'finished section kept');
check(!c.imp.txBusy,'busy state reset on failure');
const txBefore=calls.filter(x=>x==='tx').length;
await c.impAudioImport(false);
check(calls.filter(x=>x==='tx').length===txBefore,'retry does not re-transcribe');
check(c.imp.view==='review','audio-only flow opens review');
check(c.imp.turns.length===4 && c.imp.turns[2].section===2,'turn ordering and section references');
check(c.imp.title==='example','filename supplies default title');
const words=splitWords('Hello um um yes thank you');
const turns=turnsFromAi(JSON.stringify({turns:[{speaker:'agent',startWord:0},{speaker:'client',startWord:3}]}),words);
check(turns.map(t=>t.text).join(' ')===words.join(' '),'separation cannot change wording');
const body=buildGenerateBody([{mimeType:'audio/wav',uri:'x'}],words,{context:'agent: example'});
check(body.contents[0].parts.at(-1).text.includes('role continuity'),'context reaches model');
await assert.rejects(()=>readCandidate(new Response(JSON.stringify({candidates:[{finishReason:'MAX_TOKENS'}]}))),/too long/); checks++;
// Real function handlers with signed test Firebase JWT and mocked network.
const {privateKey,publicKey}=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
const now=Math.floor(Date.now()/1000); const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
const prefix=enc({alg:'RS256',kid:'test'})+'.'+enc({sub:'staff',aud:'ai-training-12b27',iss:'https://securetoken.google.com/ai-training-12b27',iat:now,exp:now+3600});
const token=prefix+'.'+crypto.sign('RSA-SHA256',Buffer.from(prefix),privateKey).toString('base64url');
process.env.GEMINI_API_KEY='fake-test-key';
let deletes=0, responseText='Hello um yes', transient=false;
const originalFetch=global.fetch;
global.fetch=async(url,options={})=>{
 url=String(url);
 if(url.includes('securetoken@')) return Response.json({test:publicKey.export({type:'spki',format:'pem'})});
 if(url.includes('firestore.googleapis')) return Response.json({fields:{role:{stringValue:'manager'},teamId:{stringValue:'test'},status:{stringValue:'active'}}});
 if(options.method==='DELETE'){deletes++;return new Response('{}');}
 if(url.includes(':generateContent')) { if(transient) return Response.json({error:{status:'INVALID_ARGUMENT',message:'test'}},{status:400}); return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:responseText}]}}]}); }
 if(url.includes('/files/')) return Response.json({name:'files/test',uri:'test-uri',mimeType:'audio/wav',state:'ACTIVE'});
 throw new Error('Unexpected fetch '+url);
};
const tx=(await import('../netlify/functions/call-import-transcribe.mjs')).default;
const analyze=(await import('../netlify/functions/call-import-analyze.mjs')).default;
const req=data=>new Request('https://test/api',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(data)});
try {
 let r=await tx(req({file:'files/test',keepForAnalysis:true}));check(r.status===200 && deletes===0,'successful retained transcription does not delete audio');
 responseText=JSON.stringify({turns:[{speaker:'agent',startWord:0},{speaker:'client',startWord:2}]});
 r=await analyze(req({files:['files/test'],transcript:'Hello um yes'}));
 const result=await r.json();check(result.turns[0].text==='Hello um' && deletes===1,'separator consumes and deletes same file');
 responseText='hello'; await tx(req({file:'files/test'}));check(deletes===2,'standalone transcription deletes audio');
 transient=true; await tx(req({file:'files/test',keepForAnalysis:true}));check(deletes===3,'permanent failure cleans retained-mode audio');
 r=await tx(new Request('https://test/api',{method:'POST',body:'{}'}));check(r.status===401,'anonymous upload rejected');
} finally {global.fetch=originalFetch;}
console.log(`${checks} checks passed (mocked AI/Firebase; no live accuracy claim).`);
