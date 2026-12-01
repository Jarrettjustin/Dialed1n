/* Shared microphone sessions for practice; manager recordings remain one-shot. */
window.TCRecorder = (function () {
  "use strict";
  var WANT = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
  function pickMime() {
    if (!window.MediaRecorder) return "";
    for (var i = 0; i < WANT.length; i++) if (MediaRecorder.isTypeSupported(WANT[i])) return WANT[i];
    return "";
  }
  function supported() { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder); }
  function aborted() { var e = new Error("Cancelled"); e.name = "AbortError"; return e; }
  /* Sustained speech first; separate speech/quiet thresholds reject pops/hum. */
  function createDetector(opts) {
    var floor = opts.noiseFloor || 0;
    var high = Math.max(0.012, floor * 2.5), low = Math.max(0.008, floor * 1.6);
    var voiceStart = null, quietStart = null, speech = false, finished = false;
    return {sample:function (rms, now) {
      if (finished) return;
      if (!speech) {
        if (rms >= high) {
          if (voiceStart === null) voiceStart = now;
          if (now - voiceStart >= 150) speech = true;
        } else voiceStart = null;
      }
      if (!speech) return {state:"listening", remainingMs:opts.pauseMs};
      if (rms >= low) { quietStart = null; return {state:"voice", remainingMs:opts.pauseMs}; }
      if (quietStart === null) quietStart = now;
      var remaining = Math.max(0, opts.pauseMs - (now - quietStart));
      if (!remaining) finished = true;
      return {state:remaining ? "quiet" : "done", remainingMs:remaining};
    }};
  }
  function createSession() {
    var stream = null, context = null, source = null, analyser = null, data = null;
    var pending = null, closed = false, floor = 0;
    function rms() {
      if (!analyser || !context || context.state !== "running") return null;
      analyser.getFloatTimeDomainData(data);
      var sum = 0;
      for (var i = 0; i < data.length; i++) sum += data[i] * data[i];
      return Math.sqrt(sum / data.length);
    }
    function close() {
      closed = true;
      if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
      stream = null;
      if (source) { try { source.disconnect(); } catch (e) {} }
      if (analyser) { try { analyser.disconnect(); } catch (e) {} }
      if (context && context.state !== "closed") context.close().catch(function () {});
      source = analyser = data = null;
    }
    function prepare() {
      if (closed) return Promise.reject(aborted());
      if (stream && stream.getTracks().every(function (t) { return t.readyState === "live"; })) {
        if (context && context.state === "suspended") return context.resume().then(function () { return stream; });
        return Promise.resolve(stream);
      }
      if (pending) return pending;
      if (stream) {
        stream.getTracks().forEach(function (t) { t.stop(); }); stream = null;
        if (source) { try { source.disconnect(); } catch (e) {} }
        if (context && context.state !== "closed") context.close().catch(function () {});
        source = analyser = data = null; context = null;
      }
      if (!supported()) return Promise.reject(new Error("This browser can't record audio. Use Chrome, Edge or Safari."));
      /* Resume within the click gesture, before awaiting microphone permission. */
      try {
        var Ctx = window.AudioContext || window.webkitAudioContext;
        if (Ctx) { context = new Ctx(); context.resume().catch(function () {}); }
      } catch (e) { context = null; }
      pending = navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}}).then(function (s) {
        if (closed) { s.getTracks().forEach(function (t) { t.stop(); }); throw aborted(); }
        stream = s;
        if (context) {
          try {
            source = context.createMediaStreamSource(s); analyser = context.createAnalyser();
            analyser.fftSize = 1024; source.connect(analyser); data = new Float32Array(analyser.fftSize);
          } catch (e) { analyser = null; }
        }
        /* Once per exercise BEFORE speaking, using a low percentile to resist
           clicks or an early word contaminating the ambient baseline. */
        return new Promise(function (resolve, reject) {
          var samples = [], started = performance.now();
          function tick() {
            if (closed) { reject(aborted()); return; }
            var v = rms(); if (v !== null) samples.push(v);
            if (performance.now()-started < 250) { setTimeout(tick,25); return; }
            samples.sort(function (a,b) { return a-b; });
            floor = samples.length ? samples[Math.floor(samples.length*0.2)] : 0;
            resolve(s);
          }
          tick();
        });
      }).finally(function () { pending = null; });
      return pending;
    }
    return {prepare:prepare, close:close, rms:rms, noiseFloor:function () { return floor; }};
  }
  function create(opts) {
    opts = opts || {};
    var own = !opts.session, session = opts.session || createSession();
    var rec = null, timer = null, t0 = 0, stoppedAt = 0, live = false, cancelled = false, pending = false, stopping = false;
    var detector = null, pauseMs = Number(opts.pauseMs) || 0;
    function cleanup() {
      if (timer) { clearInterval(timer); timer = null; }
      live = false;
      if (own) session.close();
    }
    function fail(e) {
      cleanup(); pending = false;
      if (!cancelled) opts.onError && opts.onError(e && e.name === "NotAllowedError"
        ? "Microphone access was denied. Allow the microphone for this site, then try again."
        : (e && e.message || "Couldn't record your microphone. Please try again."));
    }
    function arm(ms) {
      pauseMs = Number(ms) || 0;
      detector = pauseMs ? createDetector({pauseMs:pauseMs,noiseFloor:session.noiseFloor()}) : null;
    }
    function start() {
      if (live || pending || cancelled) return;
      pending = true;
      session.prepare().then(function (s) {
        pending = false; if (cancelled) return;
        var chunks = [], mime = pickMime();
        rec = new MediaRecorder(s, mime ? {mimeType:mime} : undefined);
        rec.ondataavailable = function (e) { if (!cancelled && e.data && e.data.size) chunks.push(e.data); };
        rec.onerror = function () { cancel(); opts.onError && opts.onError("Recording was interrupted. Check your microphone and try again."); };
        rec.onstop = function () {
          if (cancelled) return;
          var type = chunks.length && chunks[0].type || rec.mimeType || "audio/webm";
          var blob = new Blob(chunks,{type:type});
          var secs = Math.round(((stoppedAt || Date.now())-t0)/1000);
          cleanup();
          if (blob.size) opts.onStop && opts.onStop(blob,secs);
          else opts.onError && opts.onError("Nothing was recorded. Try again.");
        };
        rec.start(); live = true; t0 = Date.now(); arm(pauseMs);
        opts.onStart && opts.onStart(); opts.onTick && opts.onTick(0);
        timer = setInterval(function () {
          opts.onTick && opts.onTick(Math.floor((Date.now()-t0)/1000));
          if (!detector) return;
          var value = session.rms();
          if (value === null) {
            /* Suspended AudioContexts must never look like silence. */
            arm(pauseMs); opts.onStatus && opts.onStatus({state:"unavailable"}); return;
          }
          var result = detector.sample(value,performance.now());
          if (result) opts.onStatus && opts.onStatus(result);
          if (result && result.state === "done") { detector = null; opts.onSilence && opts.onSilence(); }
        },30);
      }).catch(fail);
    }
    function stop() {
      if (stopping || cancelled) return;
      stopping = true; stoppedAt = Date.now();
      if (timer) { clearInterval(timer); timer = null; }
      if (rec && rec.state !== "inactive") { live = false; rec.stop(); } else cancel();
    }
    function cancel() {
      cancelled = true;
      if (rec) { rec.onstop = rec.ondataavailable = rec.onerror = null; if (rec.state !== "inactive") rec.stop(); }
      cleanup();
    }
    return {start:start, stop:stop, cancel:cancel, setPause:arm, isRecording:function () { return live; }};
  }
  function clock(s) { return Math.floor(s/60)+":"+(s%60<10?"0":"")+(s%60); }
  return {create:create,createSession:createSession,createDetector:createDetector,supported:supported,clock:clock,pickMime:pickMime};
})();
