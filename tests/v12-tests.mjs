import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';
import {requestedModel, requestedOptions, listCallModels, generateWithRetry, generateOnce, buildTranscribeBody} from '../netlify/lib/call-import.mjs';
import models from '../netlify/functions/call-import-models.mjs';
import transcribe from '../netlify/functions/call-import-transcribe.mjs';
import analyze from '../netlify/functions/call-import-analyze.mjs';
let checks=0;const check=(x,msg)=>{assert.ok(x,msg);checks++;};
process.env.GEMINI_API_KEY='test-secret-server-only';
process.env.GEMINI_MODEL='gemini-3.8-flash';
process.env.GEMINI_FALLBACK_MODEL='gemini-3.6-flash';
check(requestedModel({model:'gemini-4-argon'})==='gemini-4-argon','Argon selected');
check(requestedModel({})==='gemini-3.8-flash','site default preserved');
for(const model of ['../../leak','https://evil','gemini-3.8-live','gemini-3-pro-image',{},null]) {
 assert.throws(()=>requestedModel({model}));checks++;
}
check(!requestedOptions({model:'gemini-4-argon'}).allowFallback,'no implicit switching on explicit selection');
check(requestedOptions({model:'gemini-4-argon',allowFallback:true}).allowFallback,'backup opt in');
const {privateKey,publicKey}=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
const now=Math.floor(Date.now()/1000), enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
const data=enc({alg:'RS256',kid:'v12'})+'.'+enc({sub:'staff',aud:'ai-training-12b27',iss:'https://securetoken.google.com/ai-training-12b27',iat:now,exp:now+3600});
const token=data+'.'+crypto.sign('RSA-SHA256',Buffer.from(data),privateKey).toString('base64url');
const originalFetch=global.fetch;let calls=[],role='manager',mode='ok',pages=0,deletes=0;
const req=(path,body={},auth=true)=>new Request('http://test.local'+path,{method:'POST',headers:{'content-type':'application/json',...(auth?{authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
global.fetch=async(url,opts={})=>{
 url=String(url);
 if(url.includes('securetoken@'))return Response.json({v12:publicKey.export({type:'spki',format:'pem'})});
 if(url.includes('firestore.googleapis'))return Response.json({fields:{role:{stringValue:role},teamId:{stringValue:'teamA'},status:{stringValue:'active'}}});
 if(opts.method==='DELETE'){deletes++;return Response.json({});}
 if(url.includes('/models?')){
  pages++;assert.equal(opts.headers['x-goog-api-key'],process.env.GEMINI_API_KEY);
  return Response.json(url.includes('pageToken=next')?{models:[{name:'models/gemini-3.1-pro-preview',displayName:'Gemini Pro',supportedGenerationMethods:['generateContent']},{name:'models/gemini-3.8-live',supportedGenerationMethods:['generateContent']}]}:{models:[{name:'models/gemini-4-argon',displayName:'Argon',supportedGenerationMethods:['generateContent']},{name:'models/gemini-3.8-flash',displayName:'Flash',supportedGenerationMethods:['generateContent']},{name:'models/gemini-future-flash',displayName:'Future Flash',supportedGenerationMethods:['generateContent']},{name:'models/gemini-3-pro-image',supportedGenerationMethods:['generateContent']}],nextPageToken:'next'});
 }
 if(url.includes(':generateContent')){
  calls.push({url,body:JSON.parse(opts.body),headers:opts.headers});
  if(mode==='rate' || (mode==='backup'&&url.includes('gemini-4-argon')))return Response.json({error:{status:'RESOURCE_EXHAUSTED',message:'rate limited'}},{status:429});
  if(mode==='missing')return Response.json({error:{status:'NOT_FOUND',message:'unavailable'}},{status:404});
  const text=JSON.parse(opts.body).generationConfig.responseMimeType?JSON.stringify({turns:[{speaker:'agent',startWord:0},{speaker:'client',startWord:2}]}):'Hello there yes';
  return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text}]}}]});
 }
 if(url.includes('/files/'))return Response.json({name:'files/test',uri:'https://test-audio',mimeType:'audio/wav',state:'ACTIVE'});
 throw new Error('Unexpected URL '+url);
};
try {
 let r=await models(req('/models',{},false));check(r.status===401,'model endpoint needs auth');
 role='agent';r=await models(req('/models'));check(r.status===403,'model endpoint manager only');role='manager';
 r=await models(req('/models'));const list=await r.json();
 check(pages===2,'model list paginated');
 check(list.models.find(m=>m.id==='gemini-4-argon').available,'Argon available');
 check(list.models.find(m=>m.id==='gemini-3.1-pro-preview').available,'Pro available');
 check(list.models.find(m=>m.id==='gemini-2.5-pro').available===false,'unlisted legacy remains labelled');
 check(list.models.some(m=>m.id==='gemini-future-flash'),'new listed models included');
 check(!list.models.some(m=>/image|live/.test(m.id)),'incompatible image/live excluded');
 check(!JSON.stringify(list).includes(process.env.GEMINI_API_KEY),'no API key returned');
 r=await transcribe(req('/transcribe',{file:'files/test',model:'gemini-4-argon',allowFallback:false}));
 check(r.status===200 && (await r.json()).model==='gemini-4-argon','transcription uses selection');
 r=await analyze(req('/analyze',{files:['files/test'],transcript:'Hello there yes',model:'gemini-3.1-pro-preview',allowFallback:false}));
 check(r.status===200 && (await r.json()).model==='gemini-3.1-pro-preview','separation uses selection');
 check(calls.at(-1).url.includes('gemini-3.1-pro-preview:generateContent'),'selected ID reaches Google');
 check(deletes===2,'temporary audio removed');
 await generateOnce('gemini-2.5-pro',buildTranscribeBody({mimeType:'audio/wav',uri:'test'},1,1),'test',1000);
 check(calls.at(-1).body.generationConfig.thinkingConfig.thinkingBudget===1024,'2.5 Pro thinking compatibility');
 mode='rate';calls=[];
 await assert.rejects(()=>generateWithRetry(()=>buildTranscribeBody({},1,1),'test','gemini-4-argon',30000,{allowFallback:false}),e=>e.code==='ai_rate_limit');checks++;
 check(calls.length===1&&calls[0].url.includes('gemini-4-argon'),'rate limit does not switch without opt in');
 mode='backup';calls=[];
 const out=await generateWithRetry(()=>buildTranscribeBody({},1,1),'test','gemini-4-argon',30000,{allowFallback:true});
 check(out.model==='gemini-3.6-flash'&&calls.length===2,'opt in backup identified');
 mode='missing';
 await assert.rejects(()=>generateWithRetry(()=>buildTranscribeBody({},1,1),'test','gemini-4-argon',10000,{allowFallback:false}),e=>e.code==='model_unavailable');checks++;
}finally{global.fetch=originalFetch;}
const c=vm.createContext({window:{scrollTo(){}},console,setTimeout,URL,navigator:{},document:{},uid:(()=>{let n=0;return()=>`t${++n}`;})(),el:()=>null,render:()=>{},TCIcon:{},Store:{},confirm:()=>true,blankStep:()=>({})});
vm.runInContext(fs.readFileSync(new URL('../training/import-call.js',import.meta.url),'utf8'),c);
c.imp={ranges:'0:00-1:00, 2:00-4:00',duration:600,model:'gemini-4-argon',allowFallback:false};
const mono=new Float32Array(600*8000).fill(.1),job={ranges:c.impParseRanges(c.imp.ranges,600).ranges};
const slices=c.impRangeSlices(job,mono,8000);
check(slices.reduce((s,p)=>s+p[1]-p[0],0)===180*8000,'only selected 3 minutes sliced from 10-minute audio');
check(slices.every(p=>p[1]<=60*8000||(p[0]>=120*8000&&p[1]<=240*8000)),'skipped audio excluded');
check(job.rangeList.length===2,'disjoint ranges remain separate');
check(!!c.impParseRanges('4:00-2:00',600).error,'invalid range blocked');
check(!!c.impParseRanges('11:00-end',600).error,'out of duration blocked');
const conv=c.turnsToScenario([{speaker:'agent',text:'Original hello',fb:{better:'Better hello',why:'Warm opening'}},{speaker:'client',text:'Yes'},{speaker:'agent',text:'Original reply',fb:{better:'Better reply',why:'Ask clearly'}}],{useBetter:true});
check(conv.openingScript==='Better hello'&&conv.steps[0].script==='Better reply','feedback becomes practice script');
check(conv.steps[0].coach.includes('Original reply'),'original reply retained in coaching note');
check(conv.steps[0].coach.includes('Introduction coaching:')&&conv.steps[0].coach.includes('Original hello'),'introduction feedback preserved too');
console.log(checks+' v12 checks passed (mocked Google/Firebase; no live accuracy claim).');
