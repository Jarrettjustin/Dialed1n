/* ===========================================================================
   ui.js — icons and the waveform player, shared by both pages.

   ---------------------------------------------------------------------------
   ABOUT THE WAVEFORM
   ---------------------------------------------------------------------------
   The bars are generated from a hash of the clip's storage path, not from
   the audio itself. So the shape is stable — the same clip always draws the
   same way — but it is decoration, not a picture of the sound.

   Drawing the real thing means fetching every clip in full and running it
   through decodeAudioData before anything appears on screen, which on a page
   listing ten submissions is ten downloads for a graphic nobody reads. The
   parts that have to be true are: the progress fill, the running time and
   the seek position. Those all come from the <audio> element and are real.

   If you ever do want true waveforms, do it in one place: replace barsFor()
   with a decode-and-peak routine and cache the peaks on the Firestore
   document at upload time so it is computed once, not on every view.
   ========================================================================= */

window.TCIcon = {
  play:  '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v13.72c0 .78.85 1.26 1.52.86l11.43-6.86a1 1 0 000-1.72L9.52 4.28A1 1 0 008 5.14z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1.4"/><rect x="14" y="5" width="4" height="14" rx="1.4"/></svg>',
  stop:  '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
  mic:   '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 15a3.5 3.5 0 003.5-3.5v-6a3.5 3.5 0 10-7 0v6A3.5 3.5 0 0012 15z"/><path d="M18.5 11.5a1 1 0 10-2 0 4.5 4.5 0 01-9 0 1 1 0 10-2 0 6.5 6.5 0 005.5 6.42V21a1 1 0 102 0v-3.08a6.5 6.5 0 005.5-6.42z"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>',
  heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.8 4.6a5.5 5.5 0 00-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 10-7.8 7.8l8.8 8.8 8.8-8.8a5.5 5.5 0 000-7.8z"/></svg>',
  grid:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1H4a1 1 0 01-1-1z"/></svg>',
  book:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4.5A2.5 2.5 0 016.5 2H20v18H6.5A2.5 2.5 0 004 22z"/></svg>',
  head:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 15v-3a9 9 0 0118 0v3"/><path d="M21 16a2 2 0 01-2 2h-1v-6h1a2 2 0 012 2zM3 16a2 2 0 002 2h1v-6H5a2 2 0 00-2 2z"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 00-3-3.87"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  circleCheck: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/></svg>',
  file:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z"/><path d="M14 3v5h5"/></svg>',
  speak: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H3v6h3l5 4z"/><path d="M16.5 8.5a5 5 0 010 7"/></svg>',
  plus:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  down:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 11l5 5 5-5M4 20h16"/></svg>',
  upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4M7 9l5-5 5 5M4 20h16"/></svg>',
  edit:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
  arrowR: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  info:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
  redo:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 11-2.34-5.66L20 8"/><path d="M20 3v5h-5"/></svg>',
  user:  '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="8" r="4"/><path d="M4 20a8 8 0 0116 0z"/></svg>',
  wand:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/></svg>',
  bulb:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 21h4M12 3a6 6 0 00-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0012 3z"/></svg>',
  out:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3h4a2 2 0 012 2v14a2 2 0 01-2 2h-4"/><path d="M9 16l-4-4 4-4M5 12h11"/></svg>'
};

window.TCWave = (function () {
  "use strict";

  var BARCOUNT = 44;

  function clock(s) {
    if (!isFinite(s) || s < 0) s = 0;
    s = Math.floor(s);
    return Math.floor(s / 60) + ":" + (s % 60 < 10 ? "0" : "") + (s % 60);
  }

  /* Deterministic pseudo-waveform. Same seed, same shape, forever. */
  function barsFor(seed) {
    var h = 2166136261;
    var s = String(seed || "x");
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = (h * 16777619) >>> 0;
    }
    var out = [];
    for (var j = 0; j < BARCOUNT; j++) {
      h ^= h << 13; h >>>= 0;
      h ^= h >> 17;
      h ^= h << 5;  h >>>= 0;
      /* Bias toward the middle so it reads as speech rather than noise. */
      var base = 26 + (h % 62);
      var taper = 1 - Math.abs((j / (BARCOUNT - 1)) - 0.5) * 0.55;
      out.push(Math.max(14, Math.round(base * taper)));
    }
    return out;
  }

  /* opts:
       seed      string used to draw the bars
       getUrl    () => Promise<string|null>, called once on first play
       duration  optional seconds, shown before the clip loads
       plain     true to drop the background chrome
       compact   true for a smaller footprint
     Returns the element; also exposes .stop() on it. */
  function create(opts) {
    opts = opts || {};
    var el = document.createElement("div");
    el.className = "wave" + (opts.plain ? " plain" : "");

    var bars = barsFor(opts.seed);
    el.innerHTML =
      '<button class="pb" type="button" aria-label="Play">' + TCIcon.play + '</button>' +
      '<div class="bars">' + bars.map(function (b) {
        return '<i style="height:' + b + '%"></i>';
      }).join("") + '</div>' +
      '<span class="t">0:00 / ' + (opts.duration ? clock(opts.duration) : "--:--") + '</span>';

    var btn = el.querySelector(".pb");
    var strip = el.querySelector(".bars");
    var tEl = el.querySelector(".t");
    var audio = null, loading = false;

    function paint() {
      var d = audio && isFinite(audio.duration) ? audio.duration : (opts.duration || 0);
      var frac = d ? (audio ? audio.currentTime / d : 0) : 0;
      var cut = Math.round(frac * BARCOUNT);
      var kids = strip.children;
      for (var i = 0; i < kids.length; i++) {
        kids[i].className = i < cut ? "p" : "";
      }
      tEl.textContent = clock(audio ? audio.currentTime : 0) + " / " + (d ? clock(d) : "--:--");
    }

    function attach(url) {
      audio = new Audio();
      audio.preload = "metadata";
      audio.src = url;
      audio.ontimeupdate = paint;
      audio.onloadedmetadata = paint;
      audio.onended = function () {
        btn.innerHTML = TCIcon.play;
        audio.currentTime = 0;
        paint();
      };
      audio.onpause = function () { btn.innerHTML = TCIcon.play; };
      audio.onplay  = function () { btn.innerHTML = TCIcon.pause; };
      el.audio = audio;
    }

    btn.onclick = function () {
      if (audio) {
        if (audio.paused) { stopOthers(el); audio.play(); }
        else audio.pause();
        return;
      }
      if (loading) return;
      loading = true;
      btn.classList.add("dim");
      Promise.resolve(opts.getUrl ? opts.getUrl() : null).then(function (url) {
        loading = false;
        btn.classList.remove("dim");
        if (!url) { tEl.textContent = "unavailable"; return; }
        attach(url);
        stopOthers(el);
        audio.play();
      }).catch(function () {
        loading = false;
        btn.classList.remove("dim");
        tEl.textContent = "unavailable";
      });
    };

    strip.onclick = function (e) {
      if (!audio || !isFinite(audio.duration)) return;
      var box = strip.getBoundingClientRect();
      audio.currentTime = Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)) * audio.duration;
      paint();
    };

    el.stop = function () { if (audio && !audio.paused) audio.pause(); };
    live.push(el);
    return el;
  }

  /* One clip at a time, so a manager clicking through a submission never
     ends up with three answers talking over each other. */
  var live = [];
  function stopOthers(keep) {
    for (var i = live.length - 1; i >= 0; i--) {
      if (!live[i].isConnected) { live.splice(i, 1); continue; }
      if (live[i] !== keep) live[i].stop();
    }
  }
  function stopAll() { stopOthers(null); }

  return { create: create, stopAll: stopAll, clock: clock };
})();
