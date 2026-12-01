/* ==========================================================================
   DirectMe AI assistant — tap the mic, say what you need, confirm.   (v46)
   ==========================================================================
   Opened from the manager's DirectMe menu ("AI assistant") or the AI tab on
   the Call screen. Speech becomes text in the browser when it can (free, live
   words on screen); otherwise the recording is sent to /api/assistant for
   voice-to-text. The server proposes actions; nothing is sent or dialed until
   the manager taps Send or Call on a card.

   Calls use the existing in-app call desk (hiring/calls/client.js), which
   lives in the top window, so the microphone APIs are taken from there too —
   the employer page embeds DirectMe in a frame. */
import { icon } from '/hiring/calls/view.js';

const API = '/api/assistant';
const EXAMPLES = [
  'Text the new hires whose ID starts with 22 to finish their documents today',
  'Call Amanda Lewis',
  'Message everyone: team meeting at 3 PM on Zoom'
];
const SHAPES = {
  spark: '<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  send: '<path d="M4 12 20 4l-6 16-3-7z"/><path d="m11 13 9-9"/>',
  msg: '<path d="M4 5h16v11H8l-4 4z"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="2"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>'
};
export function svg(name) {
  return SHAPES[name]
    ? '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + SHAPES[name] + '</svg>'
    : icon(name);
}
const host = (() => { try { return window.parent !== window && window.parent.document ? window.parent : window; } catch { return window; } })();

function el(tag, cls, html) { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; }
function b64(buf) {
  const bytes = new Uint8Array(buf); let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function openAssistant({ getToken }) {
  const old = document.querySelector('.da-dialog');
  if (old?.open) return;
  old?.remove();
  const dlg = el('dialog', 'dc-dialog dc-picker da-dialog');
  dlg.setAttribute('data-dm-keep', ''); dlg.setAttribute('aria-label', 'AI assistant');
  dlg.innerHTML =
    '<div class="da-body">' +
      '<div class="da-top"><button class="dc-back" aria-label="Back to DirectMe">' + icon('back') + '</button>' +
      '<div class="dc-brand"><img src="/assets/dial-icon.png" alt=""><span>Dialed1n</span></div></div>' +
      '<h2>AI assistant</h2>' +
      '<div class="da-log" role="log" aria-live="polite"></div>' +
      '<div class="da-bar">' +
        '<button class="da-mic" type="button" aria-label="Tap to talk">' + icon('mic') + '</button>' +
        '<form class="da-form"><textarea rows="1" maxlength="1500" placeholder="Tap the mic, or type a request" aria-label="Request"></textarea>' +
        '<button class="da-send" type="submit" aria-label="Send request">' + svg('send') + '</button></form>' +
      '</div>' +
      '<p class="da-status" role="status"></p>' +
    '</div>';
  document.body.append(dlg);
  const $ = s => dlg.querySelector(s);
  const log = $('.da-log'), mic = $('.da-mic'), form = $('.da-form'), input = $('textarea'), status = $('.da-status');
  const history = [];
  let busy = false, listening = null, closed = false, recorderOnly = false;

  const scroll = () => { log.scrollTop = log.scrollHeight; };
  const say = (text, cls) => { const b = el('div', 'da-msg ' + cls); b.textContent = text; log.append(b); scroll(); return b; };
  function setStatus(t) { status.textContent = t || ''; }
  function setBusy(v, label) {
    busy = v; dlg.classList.toggle('busy', v);
    $('.da-send').disabled = v; setStatus(v ? (label || 'Thinking…') : '');
  }
  function grow() { input.style.height = 'auto'; input.style.height = Math.min(120, input.scrollHeight) + 'px'; }
  input.oninput = grow;
  input.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } };

  async function api(op, body) {
    const token = await getToken();
    if (!token) throw new Error('Sign in to Hiring again to use the assistant.');
    const res = await fetch(API, { method: 'POST', cache: 'no-store', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ op, ...body }), signal: AbortSignal.timeout(op === 'transcribe' ? 30000 : 25000) });
    let data = {};
    try { data = await res.json(); } catch { data = { error: res.status === 404 ? 'The assistant isn’t deployed yet. Deploy the whole ZIP with netlify/functions.' : 'The assistant is unavailable.' }; }
    if (!res.ok) throw new Error(data.error || 'The assistant is unavailable.');
    return data;
  }
  function speak(text) {
    try {
      const synth = host.speechSynthesis; if (!synth || !text) return;
      synth.cancel(); const u = new host.SpeechSynthesisUtterance(text); u.rate = 1.05; synth.speak(u);
    } catch {}
  }

  /* ------------------------------------------------------- the cards -- */
  function messageCard(a) {
    const card = el('div', 'da-card');
    const n = a.recipients.length;
    card.innerHTML =
      '<div class="da-ch"><i>' + svg('msg') + '</i><div><b>DirectMe message</b><small></small></div></div>' +
      '<div class="da-chips"></div>' +
      '<label class="da-lbl">Title<input class="da-title" maxlength="80"></label>' +
      '<label class="da-lbl">Message<textarea class="da-text" rows="3" maxlength="1000"></textarea></label>' +
      '<div class="da-acts"><button type="button" class="da-go">Send to ' + n + ' ' + (n === 1 ? 'person' : 'people') + '</button><button type="button" class="da-no">Cancel</button></div>';
    card.querySelector('small').textContent = (a.group ? a.group + ' · ' : '') + n + ' ' + (n === 1 ? 'person' : 'people') + ' · goes to their DirectMe app';
    card.querySelector('.da-title').value = a.title; card.querySelector('.da-text').value = a.body;
    const chips = card.querySelector('.da-chips');
    const drawChips = all => {
      chips.replaceChildren();
      (all ? a.recipients : a.recipients.slice(0, 6)).forEach(p => {
        const c = el('span', 'da-chip'); c.textContent = p.name + ' · ' + p.num; chips.append(c);
      });
      if (!all && n > 6) { const more = el('button', 'da-more'); more.type = 'button'; more.textContent = '+' + (n - 6) + ' more'; more.onclick = () => drawChips(true); chips.append(more); }
    };
    drawChips(false);
    const go = card.querySelector('.da-go'), no = card.querySelector('.da-no');
    no.onclick = () => { card.classList.add('done'); card.querySelector('.da-acts').innerHTML = '<span class="da-res muted">Cancelled</span>'; };
    go.onclick = async () => {
      const body = card.querySelector('.da-text').value.trim();
      if (!body) { card.querySelector('.da-text').focus(); return; }
      go.disabled = no.disabled = true; go.textContent = 'Sending…';
      try {
        const r = await api('send', { title: card.querySelector('.da-title').value.trim(), body, recipientIds: a.recipients.map(p => p.id) });
        card.classList.add('done');
        card.querySelectorAll('input,textarea').forEach(x => { x.readOnly = true; });
        card.querySelector('.da-acts').innerHTML = '<span class="da-res ok">' + svg('check') + ' Sent to ' + r.sent + ' ' + (r.sent === 1 ? 'person' : 'people') + (r.skipped ? ' · ' + r.skipped + ' skipped (no longer on your team)' : '') + '</span>';
        history.push({ role: 'assistant', text: 'Sent "' + body.slice(0, 120) + '" to ' + r.sent + ' people.' });
      } catch (e) { go.disabled = no.disabled = false; go.textContent = 'Try again'; say(e.message, 'err'); }
    };
    return card;
  }
  function callCard(a) {
    const card = el('div', 'da-card');
    card.innerHTML = '<div class="da-ch"><i>' + icon('phone') + '</i><div><b></b><small>Internet / Wi-Fi audio call in DirectMe</small></div></div>' +
      '<div class="da-acts"><button type="button" class="da-go">Call</button><button type="button" class="da-no">Cancel</button></div>';
    card.querySelector('b').textContent = 'Call ' + a.person.name + ' · ' + a.person.num;
    card.querySelector('.da-no').onclick = () => { card.classList.add('done'); card.querySelector('.da-acts').innerHTML = '<span class="da-res muted">Cancelled</span>'; };
    card.querySelector('.da-go').onclick = () => {
      const desk = host.d1CallDesk;
      if (!desk) { say('Calling is reconnecting. Close this and try again in a moment.', 'err'); return; }
      dlg.close();
      desk.start({ id: a.person.id, name: a.person.name });
    };
    return card;
  }

  /* ---------------------------------------------------------- submit -- */
  async function submit(text, byVoice) {
    text = String(text || '').trim();
    if (!text || busy) return;
    input.value = ''; grow();
    say(text, 'me');
    setBusy(true);
    try {
      const r = await api('plan', { text, history: history.slice(-6) });
      history.push({ role: 'user', text }, { role: 'assistant', text: r.reply });
      const bubble = say(r.reply, 'ai');
      let last = bubble;
      for (const a of r.actions || []) { const c = a.type === 'call' ? callCard(a) : messageCard(a); last.after(c); last = c; }
      scroll();
      if (byVoice) speak(r.reply);
    } catch (e) { say(e.message, 'err'); }
    finally { setBusy(false); }
  }
  form.onsubmit = e => { e.preventDefault(); stopListening(); submit(input.value, false); };

  /* ----------------------------------------------------------- voice -- */
  function stopListening() { if (listening) { try { listening.stop(); } catch {} } }
  function micState(on, label) {
    mic.classList.toggle('on', on);
    mic.innerHTML = on ? svg('stop') : icon('mic');
    mic.setAttribute('aria-label', on ? 'Stop listening' : 'Tap to talk');
    setStatus(label || '');
  }
  function browserSpeech() {
    const SR = !recorderOnly && (host.SpeechRecognition || host.webkitSpeechRecognition);
    if (!SR) return false;
    const rec = new SR();
    let heard = '', failed = false, fallback = false;
    rec.lang = navigator.language || 'en-US'; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
    rec.onresult = e => { heard = Array.from(e.results).map(r => r[0].transcript).join(''); input.value = heard; grow(); };
    rec.onerror = e => {
      failed = true;
      if (e.error === 'not-allowed') {
        setStatus('Allow the microphone for Dialed1n, then tap the mic again.');
      } else if (['service-not-allowed', 'network', 'language-not-supported', 'audio-capture'].includes(e.error)) {
        /* This browser can't do live speech here (common in home-screen apps):
           record instead and let the server turn it into text. */
        recorderOnly = true; fallback = true;
      }
    };
    rec.onend = () => {
      listening = null; micState(false, failed ? status.textContent : '');
      if (fallback && !closed) { recordAudio(); return; }
      if (!failed && heard.trim() && !closed) submit(heard, true);
    };
    try { rec.start(); } catch { recorderOnly = true; return false; }
    listening = rec; micState(true, 'Listening… tap again when you’re done.');
    return true;
  }
  async function recordAudio() {
    const md = host.navigator.mediaDevices, MR = host.MediaRecorder;
    if (!md?.getUserMedia || !MR) { setStatus('Voice isn’t available in this browser. Type your request instead.'); return; }
    let stream;
    try { stream = await md.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch { setStatus('Allow the microphone for Dialed1n, then tap the mic again.'); return; }
    const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find(t => MR.isTypeSupported?.(t)) || '';
    const mr = new MR(stream, type ? { mimeType: type } : undefined);
    const chunks = [], started = Date.now();
    const cap = setTimeout(() => mr.state === 'recording' && mr.stop(), 60000);
    mr.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
    mr.onstop = async () => {
      clearTimeout(cap); stream.getTracks().forEach(t => t.stop()); listening = null; micState(false);
      if (closed) return;
      const seconds = (Date.now() - started) / 1000;
      if (seconds < 0.6) { setStatus('Hold on a moment longer — tap, speak, then tap again.'); return; }
      const mime = (mr.mimeType || type || 'audio/webm').split(';')[0];
      setBusy(true, 'Turning your voice into text…');
      try {
        const buf = await new host.Blob(chunks, { type: mime }).arrayBuffer();
        const r = await api('transcribe', { audioBase64: b64(buf), mimeType: mime, seconds });
        setBusy(false);
        if (!r.text) { setStatus('I didn’t catch that. Try again a little closer to the phone.'); return; }
        submit(r.text, true);
      } catch (e) { setBusy(false); say(e.message, 'err'); }
    };
    mr.start(); listening = mr; micState(true, 'Recording… tap again when you’re done.');
  }
  mic.onclick = () => {
    if (busy) return;
    if (listening) { stopListening(); return; }
    try { host.speechSynthesis?.cancel(); } catch {}
    if (!browserSpeech()) recordAudio();
  };

  /* ----------------------------------------------------------- start -- */
  const intro = el('div', 'da-msg ai');
  intro.innerHTML = 'Tap the mic and tell me what you need. I can message one person, a group like <b>“IDs starting with 22”</b>, or everyone, and start in-app calls. You’ll confirm before anything is sent.';
  const ex = el('div', 'da-ex');
  EXAMPLES.forEach(t => { const b = el('button', 'da-chip da-try'); b.type = 'button'; b.textContent = t; b.onclick = () => { input.value = t; grow(); input.focus(); }; ex.append(b); });
  log.append(intro, ex);
  $('.dc-back').onclick = () => dlg.close();
  dlg.addEventListener('close', () => { closed = true; stopListening(); try { host.speechSynthesis?.cancel(); } catch {} dlg.remove(); }, { once: true });
  dlg.showModal();
  mic.focus({ preventScroll: true });
  return dlg;
}
