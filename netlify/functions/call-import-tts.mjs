/* POST /api/call-import/tts. One short client line; authenticated managers only. */
import {handler,requireManager,apiKey,ApiError,requestBudget} from '../lib/call-import.mjs';
import {voiceInput,synthesizeVoice} from '../lib/client-voice.mjs';
export default handler(async req=>{
  const started=Date.now();
  await requireManager(req);
  const key=apiKey();
  if(Number(req.headers.get('content-length'))>12000) throw new ApiError(413,'tts_input','That voice request is too large.');
  const raw=await req.text();
  if(raw.length>12000) throw new ApiError(413,'tts_input','That voice request is too large.');
  let body;try{body=JSON.parse(raw)}catch{throw new ApiError(400,'tts_input','Unreadable voice request.');}
  const out=await synthesizeVoice(voiceInput(body),key,Math.max(1000,requestBudget()-(Date.now()-started)-2000));
  return {ok:true,audioBase64:out.bytes.toString('base64'),mimeType:'audio/wav',seconds:out.seconds,model:out.model,voiceName:out.voiceName};
});
export const config={path:'/api/call-import/tts'};
