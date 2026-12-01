import { callWindow } from './view.js';

const endpoint = '/.netlify/functions/hiring-calls';
const terminal = { ended:'Call ended', missed:'No answer', declined:'Call declined', failed:'Call could not connect' };
function mediaError(e) {
  if (e.name === 'NotAllowedError') return 'Allow microphone access for Dialed1n in your browser, then call again.';
  if (e.name === 'NotFoundError') return 'Connect a microphone and try again.';
  if (e.name === 'NotReadableError') return 'Your microphone is unavailable. Check your audio device and try again.';
  return e.message || 'Couldn’t connect the call. Try again.';
}
async function localDescription(pc, type) {
  await pc.setLocalDescription(type === 'offer' ? await pc.createOffer() : await pc.createAnswer());
  if (pc.iceGatheringState !== 'complete') await new Promise(resolve => {
    const done = () => { clearTimeout(timer); pc.removeEventListener('icegatheringstatechange', change); resolve(); };
    const change = () => { if (pc.iceGatheringState === 'complete' || pc.signalingState === 'closed') done(); };
    const timer = setTimeout(done, 8000);
    pc.addEventListener('icegatheringstatechange', change); change();
  });
  const sdp = pc.localDescription?.sdp || '';
  if (!/^a=candidate:/m.test(sdp)) throw new Error('No audio network connection was available. Check Wi-Fi and try again.');
  return sdp;
}
function deskFor(account) {
  const device = crypto.randomUUID();
  let current, popup, dismissedId, lastToken, disposed = false, syncing = false, again = false, fallback = false, audioContext;
  const here = call => !disposed && current === call;
  const assertHere = call => { if (!here(call)) throw new Error('Call ended.'); };
  async function api(op, fields = {}) {
    const token = await account.getToken();
    if (!token) throw new Error('Sign in to Hiring again to use calls.');
    lastToken = token;
    const res = await fetch(endpoint, { method:'POST', cache:'no-store', headers:{ Authorization:'Bearer ' + token, 'Content-Type':'application/json' },
      body:JSON.stringify({ op, device, ...fields }), signal:AbortSignal.timeout(13000) });
    let data;
    try { data = await res.json(); } catch { throw new Error('The calling function is unavailable. Check the Netlify deployment.'); }
    if (!res.ok) throw Object.assign(new Error(data.error || 'The calling service is unavailable.'), { status:res.status });
    return data;
  }
  function unlock() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) { audioContext ||= new AC(); audioContext.resume().catch(()=>{}); }
    } catch {}
  }
  function tone() {
    if (audioContext?.state !== 'running') return;
    for (const offset of [0, .27]) {
      const t = audioContext.currentTime + offset, gain = audioContext.createGain(), oscillator = audioContext.createOscillator();
      oscillator.frequency.value = 600; gain.gain.setValueAtTime(.0001,t); gain.gain.exponentialRampToValueAtTime(.033,t+.02);
      gain.gain.exponentialRampToValueAtTime(.0001,t+.2); oscillator.connect(gain); gain.connect(audioContext.destination);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); }; oscillator.start(t); oscillator.stop(t+.22);
    }
  }
  function create(id, name, outgoing) {
    popup?.close(); popup = callWindow(name);
    current = { id, outgoing, ui:popup, stage:'preparing', muted:false, lastOK:Date.now() };
    return current;
  }
  function finish(call, title, note = '') {
    if (!here(call)) return;
    dismissedId = call.id; current = null; clearTimeout(call.timeout); clearTimeout(call.lost); clearInterval(call.ringtone); clearInterval(call.elapsed);
    call.mic?.getTracks().forEach(t => t.stop()); call.pc?.close(); call.ui.stopAudio();
    call.ui.status(title, note);
    call.ui.buttons([['Done','done',null,()=>call.ui.close()]]);
  }
  function end(call, reason = 'ended', note = '') {
    if (!here(call)) return;
    // Closing media is immediate, even while a request or permission prompt is pending.
    if (call.published || !call.outgoing) api('end',{ id:call.id, reason }).catch(()=>{});
    finish(call, terminal[reason], note);
  }
  function timeout(call, ms, fn) { clearTimeout(call.timeout); call.timeout = setTimeout(() => here(call) && fn(), ms); }
  function controls(call, connected = false) {
    const buttons = [];
    if (connected) buttons.push([call.muted ? 'Unmute' : 'Mute','mute','mic',() => {
      call.muted = !call.muted; call.mic.getAudioTracks().forEach(t=>{t.enabled = !call.muted;}); controls(call,true);
    }]);
    buttons.push([connected ? 'End call' : 'Cancel','end','phone',()=>end(call)]);
    call.ui.buttons(buttons);
  }
  function connected(call) {
    if (!here(call) || call.stage === 'live') return;
    clearTimeout(call.timeout); call.stage = 'live'; call.started = Date.now();
    const tick = () => {
      const seconds = Math.floor((Date.now()-call.started)/1000);
      call.ui.status('Connected · ' + Math.floor(seconds/60) + ':' + String(seconds%60).padStart(2,'0'));
    };
    tick(); call.elapsed = setInterval(tick,1000); controls(call,true);
  }
  async function mic(call) {
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) throw new Error('Open Dialed1n over HTTPS in a browser that supports microphone calls.');
    const stream = await navigator.mediaDevices.getUserMedia({ video:false, audio:{ echoCancellation:true, noiseSuppression:true } });
    if (!here(call)) { stream.getTracks().forEach(t=>t.stop()); throw new Error('Call ended.'); }
    call.mic = stream;
  }
  async function peer(call) {
    const { iceServers } = await api('ice',{ id:call.id }); assertHere(call);
    const pc = new RTCPeerConnection({ iceServers }); call.pc = pc;
    for (const track of call.mic.getAudioTracks()) pc.addTrack(track,call.mic);
    pc.ontrack = e => { if (here(call)) call.ui.remote(e.streams[0] || new MediaStream([e.track])); };
    const state = () => {
      if (!here(call)) return;
      const status = pc.connectionState || pc.iceConnectionState;
      if (status === 'connected' || status === 'completed') {
        clearTimeout(call.lost); call.lost = null; connected(call);
      } else if (status === 'failed') end(call,'failed','The two networks could not connect. Check Wi-Fi or the site’s TURN relay.');
      else if (status === 'disconnected' && !call.lost) {
        call.lost = setTimeout(()=>end(call,'failed','The audio connection was lost.'),14000);
      }
    };
    pc.onconnectionstatechange = state; pc.oniceconnectionstatechange = state; return pc;
  }
  async function start(person) {
    if (current || disposed) return;
    unlock(); const call = create(crypto.randomUUID(), person.name, true);
    call.ui.status('Preparing your call','Allow microphone access if your browser asks.'); controls(call);
    try {
      await mic(call); assertHere(call);
      await api('prepare',{ id:call.id, target:person.id });
      // A cancellation can race the reservation on the server.
      if (!here(call)) { await api('end',{id:call.id}); return; }
      call.published = true;
      const pc = await peer(call), sdp = await localDescription(pc,'offer'); assertHere(call);
      const { call: ring } = await api('ring',{ id:call.id, sdp }); assertHere(call);
      if (ring?.state !== 'ringing') throw new Error('This call has already ended.');
      if (call.stage === 'preparing') {
        call.stage = 'ringing'; call.ui.status('Ringing…','Waiting for the new hire to answer in Dialed1n.');
        timeout(call,ring.remaining+500,()=>{ refresh(); setTimeout(()=>{ if (here(call) && call.stage==='ringing') end(call,'missed'); },2500); });
      }
      refresh();
    } catch(e) { if (here(call)) end(call,'failed',mediaError(e)); }
  }
  async function answer(call) {
    if (!here(call) || call.stage !== 'incoming') return;
    unlock(); clearInterval(call.ringtone); call.stage = 'answering'; controls(call);
    call.ui.status('Connecting…','Allow microphone access if your browser asks.');
    try {
      await mic(call); assertHere(call);
      const pc = await peer(call); await pc.setRemoteDescription({ type:'offer', sdp:call.offer });
      const sdp = await localDescription(pc,'answer'); assertHere(call);
      const { call: result } = await api('answer',{ id:call.id, sdp }); assertHere(call);
      if (!result?.owned || result.state !== 'connected') throw new Error('This call has ended.');
      connecting(call);
    } catch(e) {
      if (here(call)) {
        if (e.status === 409) { finish(call,'Call unavailable',e.message); }
        else end(call,'failed',mediaError(e));
      }
    }
  }
  function connecting(call) {
    if (call.stage === 'live') return;
    call.stage = 'connecting'; call.ui.status('Connecting audio…'); controls(call);
    timeout(call,30000,()=>end(call,'failed','Audio could not connect. Check your internet connection or the site’s TURN relay.'));
  }
  async function apply(state, requestedFor, wasPublished) {
    const call = current;
    if (!state || state.id !== call?.id) {
      if (call && call === requestedFor && wasPublished) finish(call,'Call ended');
      if (current || !state || state.id === dismissedId || state.state !== 'ringing' || state.outgoing) return;
      const incoming = create(state.id,state.name,false); incoming.stage = 'incoming'; incoming.offer = state.offer;
      incoming.ui.status('Incoming Wi-Fi Call');
      incoming.ui.buttons([['Decline','end','phone',()=>end(incoming,'declined')],['Answer','answer','phone',()=>answer(incoming)]]);
      tone(); incoming.ringtone = setInterval(tone,2700);
      timeout(incoming,state.remaining+250,()=>{ if (incoming.stage !== 'live') finish(incoming,'Missed call'); });
      return;
    }
    if (terminal[state.state]) { finish(call,terminal[state.state]); return; }
    if (state.state !== 'connected') return;
    if (!state.owned) { finish(call,'Answered on another device'); return; }
    if (call.outgoing && call.pc && !call.pc.remoteDescription && state.answer) {
      await call.pc.setRemoteDescription({ type:'answer', sdp:state.answer }); if (here(call)) connecting(call);
    }
  }
  async function refresh() {
    if (disposed) return;
    if (syncing) { again = true; return; }
    syncing = true; const requestedFor = current, wasPublished = current && (current.published || !current.outgoing);
    try {
      const { call } = await api('state');
      if (!disposed) {
        if (current && current === requestedFor) current.lastOK = Date.now();
        await apply(call,requestedFor,wasPublished);
      }
    } catch(e) {
      if (requestedFor && here(requestedFor) && (e.status===401 || e.status===403 || Date.now()-requestedFor.lastOK>85000)) end(requestedFor,'failed',mediaError(e));
    } finally { syncing=false; if (again) { again=false; queueMicrotask(refresh); } }
  }
  let seen;
  const unwatch = account.watchWake(value => { if (value && value !== seen) { seen=value; refresh(); } }, () => { fallback=true; refresh(); });
  let nextPoll = 0;
  const poll = setInterval(()=>{
    if (Date.now()<nextPoll || (!current && !fallback)) return;
    nextPoll=Date.now()+(current && current.stage !== 'live' ? 3500 : 20000); refresh();
  },1000);
  const focus = () => { if (document.visibilityState === 'visible' && (current || account.role === 'employee' || account.role === 'agent')) refresh(); };
  // Background tabs that never had a user gesture can still show the incoming dialog.
  window.addEventListener('pointerdown',unlock,{once:true});
  document.addEventListener('visibilitychange',focus);
  function unload() {
    if (current && lastToken && (current.published || (!current.outgoing && current.stage !== 'incoming'))) {
      fetch(endpoint,{method:'POST',keepalive:true,headers:{Authorization:'Bearer '+lastToken,'Content-Type':'application/json'},
        body:JSON.stringify({op:'end',id:current.id,device})}).catch(()=>{});
    }
    if (current) { finish(current,'Call ended'); popup?.close(); }
  }
  window.addEventListener('pagehide',unload);
  return { uid:account.uid, start, dispose() {
    unload(); disposed=true; clearInterval(poll); unwatch?.(); popup?.close();
    audioContext?.close().catch(()=>{}); window.removeEventListener('pointerdown',unlock);
    document.removeEventListener('visibilitychange',focus); window.removeEventListener('pagehide',unload);
  }};
}
export function bindCallAccount(account) {
  if (window.parent !== window) return;
  if (account && window.d1CallDesk?.uid === account.uid) return;
  window.d1CallDesk?.dispose(); window.d1CallDesk = null;
  if (account?.teamId && window.crypto?.randomUUID) window.d1CallDesk = deskFor(account);
}
