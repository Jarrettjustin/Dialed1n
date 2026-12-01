/* Gemini TTS adapter. Credentials and manager authorization stay server-side.
   Short requests fit the existing hosting limits; the browser joins long lines.
   No original customer voice is cloned, no call/text/audio is logged. */
import {ApiError, env, GEMINI_BASE, fetchT, requestBudget} from './call-import.mjs';
import {guardScope, recordScoped, geminiTokens} from './usage.mjs';
export const TTS_MODELS=['gemini-3.8-flash-tts','gemini-3.8-flash-lite-tts'];
export const TTS_VOICES=['Kore','Aoede','Puck','Charon','Fenrir','Leda','Orus','Zephyr','Algenib'];
export const MAX_TTS_BYTES=3400000;
export function voiceInput(body) {
  if(!body || typeof body!=='object' || Array.isArray(body)) throw new ApiError(400,'tts_input','Choose a customer line to generate.');
  const text=typeof body.text==='string'?body.text.trim():'';
  if(!text || text.length>650) throw new ApiError(400,'tts_text','Send a customer line of 1–650 characters per voice request.');
  const style=typeof body.deliveryStyle==='string'?body.deliveryStyle.trim().slice(0,600):'';
  const voice=body.voiceName||'Charon';
  const model=body.model||env('GEMINI_TTS_MODEL','gemini-3.8-flash-tts');
  if(!TTS_VOICES.includes(voice)) throw new ApiError(400,'tts_voice','Choose a supported client voice.');
  if(!TTS_MODELS.includes(model)) throw new ApiError(400,'tts_model','Choose Gemini Flash TTS or Flash-Lite TTS.');
  return {text,style,voice,model};
}
export function voiceBody(input) {
  return {model:input.model,store:false,
    input:[{type:'user_input',content:[{type:'text',text:input.text,annotations:[{type:'speech_metadata',style:input.style || 'Natural conversational phone customer. Speak the supplied words faithfully, without added commentary.'}]}]}],
    response_format:{type:'audio',mime_type:'audio/wav'},generation_config:{speech_config:[{voice:input.voice}]}};
}
export function pcmToWav(pcm,rate=24000) {
  if(!Buffer.isBuffer(pcm) || !pcm.length || pcm.length%2 || !Number.isInteger(rate)||rate<8000||rate>96000) throw new ApiError(502,'tts_audio','The voice service returned invalid PCM audio.');
  const h=Buffer.alloc(44);h.write('RIFF');h.writeUInt32LE(36+pcm.length,4);h.write('WAVE',8);h.write('fmt ',12);h.writeUInt32LE(16,16);h.writeUInt16LE(1,20);h.writeUInt16LE(1,22);h.writeUInt32LE(rate,24);h.writeUInt32LE(rate*2,28);h.writeUInt16LE(2,32);h.writeUInt16LE(16,34);h.write('data',36);h.writeUInt32LE(pcm.length,40);
  return Buffer.concat([h,pcm]);
}
export function inspectWav(buffer) {
  if(buffer.length<44||buffer.toString('ascii',0,4)!=='RIFF'||buffer.toString('ascii',8,12)!=='WAVE') throw new ApiError(502,'tts_audio','The voice service returned an unreadable WAV.');
  let format,rate,channels,bits,dataSize;
  for(let at=12;at+8<=buffer.length;){
    const type=buffer.toString('ascii',at,at+4),size=buffer.readUInt32LE(at+4),start=at+8;
    if(start+size>buffer.length) throw new ApiError(502,'tts_audio','The generated WAV was incomplete.');
    if(type==='fmt ' && size>=16){format=buffer.readUInt16LE(start);channels=buffer.readUInt16LE(start+2);rate=buffer.readUInt32LE(start+4);bits=buffer.readUInt16LE(start+14);}
    if(type==='data') dataSize=size;
    at=start+size+(size%2);
  }
  if(format!==1||channels!==1||bits!==16||!rate||!dataSize||dataSize%2) throw new ApiError(502,'tts_audio','The voice service returned an unsupported WAV format.');
  return {seconds:dataSize/(rate*2),rate};
}
export function readVoiceAudio(data) {
  const blocks=[];
  for(const step of data?.steps||[]) if(step.type==='model_output') for(const block of step.content||[]) if(block.type==='audio'&&typeof block.data==='string') blocks.push(block);
  if(data?.output_audio?.data) blocks.push(data.output_audio);
  // Some REST versions use outputs instead of the SDK convenience property.
  for(const block of data?.outputs||[]) if(block.type==='audio'&&typeof block.data==='string') blocks.push(block);
  const block=blocks.at(-1);
  if(!block || block.data.length>MAX_TTS_BYTES*1.4) throw new ApiError(502,block?'tts_too_long':'tts_audio',block?'The generated piece is too large; it will be split into smaller pieces.':'The voice service did not return audio.');
  let bytes=Buffer.from(block.data,'base64');
  const mime=String(block.mime_type||block.mimeType||'audio/wav').toLowerCase();
  if(bytes.subarray(0,4).toString()!=='RIFF') {
    if(!/audio\/(l16|pcm)/.test(mime)) throw new ApiError(502,'tts_audio','The voice service returned an unsupported audio type.');
    const rate=Number(/rate=(\d+)/.exec(mime)?.[1]||block.sample_rate||24000);
    bytes=pcmToWav(bytes,rate);
  }
  if(bytes.length>MAX_TTS_BYTES) throw new ApiError(502,'tts_too_long','The generated piece is too large; retry with smaller pieces.');
  return {bytes,...inspectWav(bytes)};
}
export async function synthesizeVoice(input,key,budget=requestBudget()-2000) {
  await guardScope(); // v46: company monthly limit
  const response=await fetchT(GEMINI_BASE+'/v1beta/interactions',{method:'POST',headers:{'x-goog-api-key':key,'content-type':'application/json'},body:JSON.stringify(voiceBody(input))},Math.max(1000,budget));
  if(!response.ok){
    console.warn('client-voice',response.status); // No provider messages: they may contain the supplied dialogue.
    if(response.status===401||response.status===403) throw new ApiError(503,'tts_access','This Gemini key cannot use the selected voice model. Check model access and billing, or choose another TTS model.');
    if(response.status===404) throw new ApiError(400,'tts_model','The selected Gemini TTS model is unavailable for this key. Choose another voice model.');
    if(response.status===429) throw new ApiError(429,'tts_rate_limit','Google temporarily limited voice requests. Try generating the remaining lines again.',{retryable:true,retryAfterMs:Math.min(60000,Math.max(5000,(Number(response.headers.get('retry-after'))||15)*1000))});
    if([408,500,502,503,504].includes(response.status)) throw new ApiError(503,'tts_busy','Google’s voice service is temporarily busy.',{retryable:true});
    throw new ApiError(502,'tts_request','Google rejected the voice request. Check the selected TTS model and retry.');
  }
  const data=await response.json().catch(()=>null);
  const audio=readVoiceAudio(data);
  // v46: bill the voice to the company. Use Google's token counts when the
  // response has them; otherwise estimate (~4 chars/token in, 32 tokens/s out).
  const used=geminiTokens(data?.usage||data?.usageMetadata)||{in:Math.ceil(String(input.text||'').length/4)+Math.ceil(String(input.style||'').length/4),audioIn:0,out:Math.ceil((audio.seconds||0)*32)};
  await recordScoped({gemini:{model:input.model,...used}});
  return {...audio,model:input.model,voiceName:input.voice};
}
