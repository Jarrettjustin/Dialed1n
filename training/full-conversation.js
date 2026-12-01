/* Manager-only generation of script-locked Jessica client clips.
   No secret enters browser JavaScript: the authenticated Netlify endpoint
   reads ELEVENLABS_API_KEY and ELEVENLABS_JESSICA_VOICE_ID server-side. */
'use strict';
window.TCFullVoice = (function () {
  var task = null;
  function text(st) { return String(st && st.caption || '').trim(); }
  function current(st) {
    return !!st.audioPath && st.audioSource === 'jessica' && st.audioText === text(st);
  }
  function stats(sc) {
    var steps = (sc.steps || []).filter(function (st) { return !!text(st); });
    return { total:steps.length, ready:steps.filter(current).length };
  }
  function busy(sc) { return !!task && task.running && (!sc || sc === task.sc); }
  function statusHtml(sc) {
    var st = stats(sc);
    var msg = sc._fullVoiceStatus || (st.ready === st.total && st.total
      ? 'All ' + st.total + ' Jessica customer lines have generated audio. Save to keep them.'
      : st.ready + ' of ' + st.total + ' customer lines have Jessica audio. Generate the rest to use Jessica for every turn.');
    return esc(msg);
  }
  function refresh(sc) {
    var el = document.getElementById('full-voice-status');
    if (el) el.textContent = sc._fullVoiceStatus || (stats(sc).ready + ' of ' + stats(sc).total + ' customer lines have current Jessica audio.');
  }
  function cancel(sc) { if (task && (!sc || task.sc === sc)) task.controller.abort(); }
  function blobFromB64(value) {
    if (!value || value.length > 6500000) throw new Error('The Jessica audio response was too large.');
    var binary = atob(value), bytes = new Uint8Array(binary.length);
    for (var i=0; i<binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], {type:'audio/mpeg'});
  }
  async function oneLine(line, signal) {
    var token = await Store.getIdToken();
    if (!token) throw new Error('Sign in again before generating audio.');
    var response = await fetch('/api/full-jessica/tts', {
      method:'POST', signal:signal,
      headers:{'content-type':'application/json',authorization:'Bearer '+token},
      body:JSON.stringify({text:line})
    });
    var body = await response.json().catch(function () { return null; });
    if (!response.ok || !body || !body.ok) throw new Error(body && body.message || 'Jessica voice generation is unavailable. Check your Netlify configuration and deploy.');
    return { blob:blobFromB64(body.audioBase64), model:body.model };
  }
  async function run(sc,force) {
    if (busy()) return;
    var controller = new AbortController();
    var currentTask = task = {sc:sc, controller:controller, running:true};
    var steps = sc.steps.filter(function (st) { return text(st) && (force || !current(st)); });
    if (!steps.length) { sc._fullVoiceStatus = 'All customer lines already have current Jessica clips.'; currentTask.running=false; refresh(sc); return; }
    sc._fullVoiceStatus = 'Generating ' + steps.length + ' customer lines…';
    render();
    try {
      for (var i=0; i<steps.length; i++) {
        if (controller.signal.aborted) break;
        var st = steps[i];
        if (sc.steps.indexOf(st) < 0 || (!force && current(st))) continue;
        var snapshot = text(st), old = st.audioPath;
        sc._fullVoiceStatus = 'Generating Jessica line ' + (i+1) + ' of ' + steps.length + '…';
        refresh(sc);
        var out = await oneLine(snapshot,controller.signal);
        if (controller.signal.aborted) break;
        if (sc.steps.indexOf(st) < 0 || text(st) !== snapshot || st.audioPath !== old) continue;
        var path = await Store.uploadScenarioAudio(sc.id, st.id, out.blob);
        if (controller.signal.aborted || sc.steps.indexOf(st) < 0 || text(st) !== snapshot || st.audioPath !== old) {
          await Store.removeAudio(path).catch(function () {}); continue;
        }
        st.audioPath=path; st.audioSeconds=0;
        st.audioSource='jessica'; st.audioText=snapshot;
        st.audioVoiceName='Jessica'; st.audioTtsModel=out.model || 'eleven_flash_v2_5';
        st.audioDeliveryStyle='';
        edNew.push(path);
        if (old) retireAudio(old);
      }
      sc._fullVoiceStatus = controller.signal.aborted ? 'Stopped. Clips already generated are kept in this editor. Save your draft.' :
        stats(sc).ready + ' of ' + stats(sc).total + ' Jessica lines ready. Save the scenario to keep them.';
    } catch (e) {
      sc._fullVoiceStatus = 'Jessica generation stopped: ' + (e && e.message || 'Unknown error') +
        ' Existing completed clips are preserved. Browser voice remains a fallback.';
    } finally {
      currentTask.running = false;
      if (task === currentTask) task = null;
      if (window.ed === sc) render();
    }
  }
  function bindEditor(sc) {
    var b = document.getElementById('full-jessica-generate');
    if (b) b.onclick = function () { run(sc,false); };
    var redo = document.getElementById('full-jessica-regenerate');
    if (redo) redo.onclick = function () { if (confirm('Regenerate all customer lines with the currently configured Jessica voice? This uses ElevenLabs speech credits.')) run(sc,true); };
    var stop = document.getElementById('full-jessica-stop');
    if (stop) stop.onclick = function () { cancel(sc); };
  }
  return {current:current,stats:stats,busy:busy,refresh:refresh,statusHtml:statusHtml,cancel:cancel,run:run,bindEditor:bindEditor};
})();
