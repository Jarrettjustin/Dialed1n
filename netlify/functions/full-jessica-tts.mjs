/* Script-locked ElevenLabs text-to-speech. Never expose credentials, never
   accept a caller-provided voice ID or arbitrary audio source URL. Only
   managers with an active authenticated Training account may invoke this. */
import { handler, requireManager, ApiError, env } from '../lib/call-import.mjs';
import { guardScope, recordScoped } from '../lib/usage.mjs';

export default handler(async req => {
  await requireManager(req);
  if (Number(req.headers.get('content-length') || 0) > 5000) {
    throw new ApiError(413,'jessica_input','This customer line is too long. Split it into shorter lines.');
  }
  const raw=await req.text();
  if (raw.length > 5000) throw new ApiError(413,'jessica_input','This customer line is too long.');
  let data;
  try { data=JSON.parse(raw); } catch { throw new ApiError(400,'jessica_input','Invalid customer line.'); }
  const customerText = typeof data.text === 'string' ? data.text.trim() : '';
  if (!customerText || customerText.length > 1700) {
    throw new ApiError(400,'jessica_input','A customer line must contain 1–1,700 characters.');
  }
  const key=env('ELEVENLABS_API_KEY');
  const voiceId=env('ELEVENLABS_JESSICA_VOICE_ID');
  if (!key || !voiceId) throw new ApiError(503,'jessica_config','Jessica is not connected yet. Set ELEVENLABS_API_KEY and ELEVENLABS_JESSICA_VOICE_ID in Netlify environment variables.');
  if (!/^[a-zA-Z0-9_-]{6,80}$/.test(voiceId)) throw new ApiError(500,'jessica_config','The configured Jessica voice ID is invalid.');

  await guardScope(); // v46: company monthly limit
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),19000);
  let response;
  try {
    response=await fetch('https://api.elevenlabs.io/v1/text-to-speech/'+encodeURIComponent(voiceId)+'?output_format=mp3_44100_128', {
      method:'POST', signal:controller.signal,
      headers:{'xi-api-key':key,'content-type':'application/json','accept':'audio/mpeg'},
      body:JSON.stringify({text:customerText,model_id:'eleven_flash_v2_5',voice_settings:{stability:0.52,similarity_boost:0.8,style:0.08,use_speaker_boost:true,speed:1}})
    });
  } catch(e) { throw new ApiError(502,'jessica_unavailable',e && e.name==='AbortError' ? 'Jessica audio generation timed out. Retry this line.' : 'The voice service could not be reached.'); }
  finally { clearTimeout(timer); }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new ApiError(503,'jessica_auth','ElevenLabs rejected the API key or voice access. Check Netlify settings.');
    if (response.status === 404) throw new ApiError(503,'jessica_voice','That Jessica voice ID is not available for this ElevenLabs account.');
    if (response.status === 429) throw new ApiError(429,'jessica_limit','The Jessica voice provider hit a rate or usage limit. Retry shortly.');
    throw new ApiError(502,'jessica_unavailable','Jessica speech generation failed ('+response.status+'). Try again.');
  }
  await recordScoped({ elevenChars: customerText.length }); // v46: ElevenLabs bills per character
  const bytes=Buffer.from(await response.arrayBuffer());
  if (bytes.length < 300 || bytes.length > 3500000) throw new ApiError(502,'jessica_audio','The voice provider returned an incomplete or oversized audio file.');
  return {ok:true,audioBase64:bytes.toString('base64'),mimeType:'audio/mpeg',model:'eleven_flash_v2_5'};
});
export const config={path:'/api/full-jessica/tts'};
