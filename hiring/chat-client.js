/* ==============================================================
   chat-client.js  —  shared assistant plumbing
   ==============================================================
   Loaded by employee/index.html and employer/index.html. Everything
   both assistants must agree on lives here exactly once: the size
   budget, the authenticated request, cancellation, and Markdown
   sanitising.

   It was two copies for about an hour during build 42 and the size
   limits had already drifted apart, which is the whole argument for
   this file.

   Exposes window.dmChat. Nothing here touches the DOM of either page.
   ============================================================== */
(function(){
  "use strict";
  if(window.dmChat) return;

  /* --------------------------------------------------------------
     THE SIZE BUDGET — read this before changing a number.

     Netlify caps a function request at 6 MB, and that cap applies to
     the *encoded* body. base64 inflates a file by 4/3, so the 5 MB
     image the first cut of this allowed became ~6.7 MB on the wire
     and was rejected by the platform before the function ever ran —
     which surfaces as an opaque failure, not as the polite "too
     large" message the backend was carefully written to return.

     So the real fix is upstream: shrink the screenshot in the browser
     before it is ever sent. A screenshot of a carrier portal is
     readable to the model at 1600px; a 12-megapixel phone photo of a
     laptop screen is not 12 times more useful, only 12 times bigger.

     Budget, worst case:
         image, base64            1.40 MB   SHRINK_TARGET_B64
         history + prompt + JSON  0.10 MB   (backend caps history too)
         --------------------------------
         total                    1.50 MB   — a quarter of the limit

     HARD_MAX_B64 is the backstop for an image that will not compress
     (already-tiny dimensions, or a browser with no canvas). Past that
     the employee is told to crop, in both portals, before anything is
     sent. The backend enforces its own limit again on top of this,
     because a browser is not a place to enforce anything.
     -------------------------------------------------------------- */
  var SHRINK_MAX_EDGE     = 1600;      /* px on the longest side */
  var SHRINK_TARGET_B64   = 1400000;   /* ~1.05 MB decoded */
  var HARD_MAX_B64        = 2500000;   /* ~1.87 MB decoded — refuse past this */
  var JPEG_QUALITIES      = [0.82, 0.7, 0.58, 0.45];

  var ALLOWED_TYPES = ["image/png","image/jpeg","image/webp","image/gif","image/heic","image/heif"];

  function prettySize(b64){
    var bytes = Math.floor((b64 || "").length * 3 / 4);
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }

  /* ---- read a File as a data URL, unchanged -------------------- */
  function readAsDataURL(file){
    return new Promise(function(resolve, reject){
      var r = new FileReader();
      r.onload = function(){ resolve(String(r.result || "")); };
      r.onerror = function(){ reject(new Error("That file couldn't be read.")); };
      r.readAsDataURL(file);
    });
  }

  /* ---- downscale + recompress through a canvas -----------------
     Returns a data URL, or null if the browser can't do it (no
     canvas, a decode failure, an animated GIF we'd rather not
     flatten). The caller falls back to the original and lets the
     size check decide. */
  function shrinkViaCanvas(dataUrl){
    return new Promise(function(resolve){
      try {
        var img = new Image();
        img.onload = function(){
          try {
            var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
            if(!w || !h) return resolve(null);
            var scale = Math.min(1, SHRINK_MAX_EDGE / Math.max(w, h));
            var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
            var c = document.createElement("canvas");
            c.width = cw; c.height = ch;
            var ctx = c.getContext("2d");
            if(!ctx) return resolve(null);
            /* White underneath: a transparent PNG flattened to JPEG
               otherwise comes out with black behind the text. */
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, cw, ch);
            ctx.drawImage(img, 0, 0, cw, ch);

            for(var i = 0; i < JPEG_QUALITIES.length; i++){
              var out = c.toDataURL("image/jpeg", JPEG_QUALITIES[i]);
              if(out && out.length <= SHRINK_TARGET_B64) return resolve(out);
              if(i === JPEG_QUALITIES.length - 1) return resolve(out || null);
            }
            resolve(null);
          } catch(e){ resolve(null); }
        };
        img.onerror = function(){ resolve(null); };
        img.src = dataUrl;
      } catch(e){ resolve(null); }
    });
  }

  /* ---- the one entry point both pages use for an attachment ----
     Resolves {ok:true, dataUrl} or {ok:false, error} — never throws
     at the caller, because every caller is an event handler. */
  async function prepareImage(file){
    if(!file) return { ok: false, error: "No file." };
    var type = (file.type || "").toLowerCase();
    if(type && ALLOWED_TYPES.indexOf(type) === -1){
      return { ok: false, error: "That file type isn't supported. Please attach a PNG, JPG, or WebP screenshot." };
    }

    var raw;
    try { raw = await readAsDataURL(file); }
    catch(e){ return { ok: false, error: "That file couldn't be read. Try attaching it again." }; }
    if(!raw || raw.indexOf("data:") !== 0){
      return { ok: false, error: "That file couldn't be read. Try attaching it again." };
    }

    /* Already small enough: send it untouched, so a crisp 200 KB PNG
       of small text stays crisp. */
    if(raw.length <= SHRINK_TARGET_B64) return { ok: true, dataUrl: raw };

    var small = await shrinkViaCanvas(raw);
    var best = (small && small.length < raw.length) ? small : raw;

    if(best.length > HARD_MAX_B64){
      return {
        ok: false,
        error: "That screenshot is too large to send (" + prettySize(best) + " even after compressing). "
             + "Crop it to the part you're asking about, or take the screenshot of one window rather than the whole screen."
      };
    }
    return { ok: true, dataUrl: best };
  }

  /* ==============================================================
     Sessions, cancellation, and late answers.

     Two separate problems, both of which end with one person seeing
     another person's conversation:

     1. A request still in flight when someone signs out. The fetch is
        aborted, so the token stops being used and nothing is waiting.

     2. A response that arrives *after* the conversation was cleared —
        aborting is asynchronous and a reply already on the wire can
        still land. Every send captures the epoch it started in; if the
        epoch has moved on by the time it resolves, the answer is
        dropped on the floor rather than rendered into what is now
        somebody else's empty chat.
     ============================================================== */
  var epoch = 0;
  var live = [];                         /* AbortControllers in flight */

  function abortAll(){
    epoch++;
    var pending = live;
    live = [];
    pending.forEach(function(c){ try { c.abort(); } catch(e){} });
  }

  /* Both pages, and the auth module in each, raise this. */
  window.addEventListener("dm-chat-reset", abortAll);

  /* A stale answer is not an error anybody should see. Callers check
     err.dmStale and simply stop. */
  function staleError(){
    var e = new Error("stale");
    e.dmStale = true;
    return e;
  }

  /* ---- one authenticated request ------------------------------- */
  async function send(opts){
    opts = opts || {};
    var startedAt = epoch;
    var ctrl = (typeof AbortController === "function") ? new AbortController() : null;
    if(ctrl) live.push(ctrl);

    function done(){
      if(!ctrl) return;
      var i = live.indexOf(ctrl);
      if(i >= 0) live.splice(i, 1);
    }
    function stale(){ return epoch !== startedAt; }

    try {
      var token = window.dmIdToken ? await window.dmIdToken() : null;
      if(stale()) throw staleError();
      if(!token) throw new Error("You're signed out. Refresh the page and sign in again.");

      var img = opts.imageBase64 || null;
      if(img && img.length > HARD_MAX_B64){
        throw new Error("That screenshot is too large to send. Please crop it and try again.");
      }

      var res = await fetch("/.netlify/functions/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
        signal: ctrl ? ctrl.signal : undefined,
        body: JSON.stringify({
          prompt: opts.prompt || "",
          imageBase64: img,
          history: Array.isArray(opts.history) ? opts.history : []
        })
      });

      if(stale()) throw staleError();

      var data = null;
      try { data = await res.json(); } catch(e){ data = null; }
      if(stale()) throw staleError();

      if(!res.ok || !data || !data.answer){
        throw new Error((data && data.error) || "Unable to reach the assistant right now. Please try again.");
      }
      return data.answer;
    } catch(err){
      /* An abort is this page cancelling itself, never something to
         report to whoever is sitting in front of it now. */
      if(err && (err.dmStale || err.name === "AbortError")) throw staleError();
      throw err;
    } finally {
      done();
    }
  }

  /* ==============================================================
     Markdown -> HTML, sanitised.

     marked does not sanitise and the output is injected as HTML in
     both portals. DOMPurify runs over it with a narrow allowlist; if
     DOMPurify did not load, this returns escaped plain text rather
     than unsanitised HTML, which is the safe direction to fail in.
     ============================================================== */
  var ALLOWED_TAGS = ["p","br","strong","em","b","i","code","pre","ul","ol","li","a",
                      "blockquote","h1","h2","h3","h4","h5","h6","hr","table","thead",
                      "tbody","tr","th","td","del","span"];
  var ALLOWED_ATTR = ["href","title","target","rel"];

  function escapeHtml(s){
    return String(s || "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
  }

  function renderMarkdown(text){
    var raw = String(text || "");
    try {
      if(!window.marked || !window.DOMPurify) return escapeHtml(raw);
      var html = window.marked.parse(raw, { breaks: true });
      return window.DOMPurify.sanitize(html, {
        ALLOWED_TAGS: ALLOWED_TAGS, ALLOWED_ATTR: ALLOWED_ATTR, ALLOW_DATA_ATTR: false
      });
    } catch(e){ return escapeHtml(raw); }
  }

  window.dmChat = {
    prepareImage: prepareImage,
    send: send,
    renderMarkdown: renderMarkdown,
    abortAll: abortAll,
    isStale: function(e){ return !!(e && (e.dmStale || e.name === "AbortError")); },
    epoch: function(){ return epoch; },
    limits: {
      maxEdge: SHRINK_MAX_EDGE,
      targetB64: SHRINK_TARGET_B64,
      hardMaxB64: HARD_MAX_B64,
      allowedTypes: ALLOWED_TYPES.slice()
    }
  };
})();
