/* ===========================================================================
   brand.js — per-company branding for the two CRMs and the DirectMe app.

   A company account (teams/{teamId}) carries three things:

     name       the company's name, as plain text
     logoWide   Image 1 — the logo WITH the name in it
     logoMark   Image 2 — the logo on its own

   ---------------------------------------------------------------------------
   THIS FILE LOADS NOTHING AND FETCHES NOTHING.
   ---------------------------------------------------------------------------

   It is a plain deferred script with no imports, no Firebase, and no network
   of its own. That is deliberate, and it is the fix for the build that hung.

   The previous version was `<script type="module">` with three top-level
   imports from gstatic. A module script's imports are part of the document's
   load: if one of them stalls — a slow DNS answer, a corporate proxy, an
   extension blocking Google hosts — the module graph never resolves. No error
   is thrown and nothing is logged; the tab simply spins forever. One extra
   module on four pages was the only thing that build changed, and that is the
   only way it could produce a page that "keeps loading and won't load".

   So the branding is handed to this file instead of fetched by it. The CRM
   auth gates already hold an open Firebase connection and already know the
   signed-in user's teamId, so they read teams/{teamId} and call:

       window.dmBrand.apply({name, wide, mark, teamId})

   and this file paints. Everything here is synchronous DOM work.

   Two consequences worth knowing:

   · **Deleting this file disables branding and breaks nothing else.** Every
     caller is wrapped in `window.dmBrand && …`. If you ever need to rule it
     out of a problem, remove brand.js from the deploy and the apps run
     exactly as they did before branding existed.

   · **The DirectMe app has no gate of its own.** It gets the branding two
     ways, neither of which touches the network: the CRM that embeds it posts
     it into the frame, and a localStorage cache covers a standalone visit.

   --- what gets rewritten, and how ------------------------------------------

   Three of the four apps are React. Adding or removing nodes inside a React
   tree from outside makes React throw on its next render, so this file never
   does that. It only ever sets nodeValue on text that already exists, sets
   src/alt/href on elements that already exist, and appends its own <style> to
   <head>, which React does not own. React overwrites those on re-render; a
   MutationObserver notices and puts them back. The loop cannot run away,
   because rewriting is idempotent — once "DirectMe" has become "Acme" there
   is nothing left to match.

   --- what is deliberately NOT branded -------------------------------------

   Per the rebranding map, Sections 1 and 5:

     · the sign-in page  — it is reached before any Team ID is known
     · the admin console — it is the tool that supplies the assets

   Neither loads this file at all.
   ========================================================================= */

(function () {
  "use strict";

  var CACHE_KEY = "dm_brand_v1";

  /* The names this platform ships under. Any of them, anywhere in the page
     copy, becomes the company name. */
  var STOCK = ["DirectMe", "TrueCare", "TeamFlow"];

  /* Every name this document has already written into the page.

     Rewriting is one-way: once "DirectMe" has become "Acme Health" there is no
     stock word left to match, so renaming the company in the admin console
     would swap the logos on an open tab and leave the old name in the text.
     Keeping the names we have painted lets the next pass match those too, so a
     rename lands as cleanly as the first paint did. */
  var painted = [];
  var matchRe = null;      /* rebuilt whenever the name changes, not per node */
  var hints   = ["D", "T"];

  function reEsc(w){ return w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

  function rebuildMatcher(){
    var words = STOCK.slice(), i;
    for(i = 0; i < painted.length; i++){
      var w = painted[i];
      if(w && w !== nameOf() && words.indexOf(w) < 0) words.push(w);
    }
    /* Longest first, so a name that contains another is matched whole. */
    words.sort(function(a, b){ return b.length - a.length; });
    matchRe = new RegExp("\\b(?:" + words.map(reEsc).join("|") + ")\\b", "g");
    hints = [];
    for(i = 0; i < words.length; i++){
      var c = words[i].charAt(0);
      if(c && hints.indexOf(c) < 0) hints.push(c);
    }
  }

  /* Text we never touch:
     - script/style/title carry code, not copy
     - textarea holds what the person is typing
     - the Terms and Privacy overlay is a legal document about the platform
       itself; renaming the operator inside it would misstate who the client
       actually contracted with
     - anything marked data-dm-keep, as an escape hatch                      */
  var SKIP_TAGS = {SCRIPT:1, STYLE:1, TITLE:1, TEXTAREA:1, NOSCRIPT:1, CODE:1, PRE:1};
  var SKIP_SEL  = ".legal-overlay,[data-dm-keep],.d1-rail,.d1-top"   /* Dialed1n sidebar/header keep their own names */;

  var brand     = {teamId: "", name: "", wide: "", mark: ""};
  var applying  = false;
  var observer  = null;
  var pending   = null;
  var rafId     = 0;
  var titleSeed = null;
  var faults    = 0;      /* if this file starts throwing, it gets out of the
                             way rather than fighting the app */

  function hasBrand(){ return !!(brand.name || brand.wide || brand.mark); }
  function nameOf(){ return brand.name || ""; }

  /* A company literally called "DirectMe" would have us replacing the word
     with itself; harmless, but skip the work. */
  function canRename(){
    var n = nameOf().toLowerCase();
    if(!n) return false;
    for(var i = 0; i < STOCK.length; i++) if(STOCK[i].toLowerCase() === n) return false;
    return true;
  }

  function soon(fn){
    if(typeof queueMicrotask === "function") queueMicrotask(fn);
    else Promise.resolve().then(fn);
  }

  /* ---- cache ------------------------------------------------------------
     Lets a page paint branded on the very first frame, before the gate has
     finished talking to Firebase, and covers a standalone visit to
     /directme/ which has no gate to ask. */

  function readCache(){
    try {
      var c = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
      return (c && typeof c === "object") ? c : null;
    } catch(e){ return null; }
  }

  function writeCache(b){
    try {
      if(b && (b.name || b.wide || b.mark)) localStorage.setItem(CACHE_KEY, JSON.stringify(b));
      else localStorage.removeItem(CACHE_KEY);
    } catch(e){}
  }

  /* ---- text -------------------------------------------------------------- */

  function rewrite(str){
    if(!canRename()) return str;
    if(!matchRe) rebuildMatcher();
    matchRe.lastIndex = 0;
    return str.replace(matchRe, nameOf());
  }

  function skipped(node){
    var el = node.nodeType === 1 ? node : node.parentElement;
    while(el){
      if(SKIP_TAGS[el.tagName]) return true;
      if(el.matches && el.matches(SKIP_SEL)) return true;
      if(el.isContentEditable) return true;
      el = el.parentElement;
    }
    return false;
  }

  function sweepText(root){
    if(!canRename() || !root) return;

    if(root.nodeType === 3){                       /* a text node changed */
      if(!skipped(root)){
        var next = rewrite(root.nodeValue || "");
        if(next !== root.nodeValue) root.nodeValue = next;
      }
      return;
    }
    if(root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if(root.nodeType === 1 && skipped(root)) return;

    var walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function(t){
        var v = t.nodeValue;
        /* Cheap first pass on the initial letter of every name we could match,
           so the regex never runs on the vast majority of nodes. */
        if(!v) return NodeFilter.FILTER_REJECT;
        var hit = false;
        for(var i = 0; i < hints.length; i++){
          if(v.indexOf(hints[i]) >= 0){ hit = true; break; }
        }
        if(!hit) return NodeFilter.FILTER_REJECT;
        return skipped(t) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      }
    });
    var t;
    while((t = walk.nextNode())){
      var n = rewrite(t.nodeValue);
      if(n !== t.nodeValue) t.nodeValue = n;
    }
  }

  /* ---- images — attributes only, never structure -------------------------- */

  function setImg(el, url, kind){
    if(!el || !url) return;
    if(el.getAttribute("src") !== url) el.setAttribute("src", url);
    /* Tag it so the selector keeps matching after we rewrite the alt text.
       React leaves data-* attributes it never set alone. */
    if(el.getAttribute("data-dm-logo") !== kind) el.setAttribute("data-dm-logo", kind);
    if(nameOf() && el.getAttribute("alt") !== nameOf()) el.setAttribute("alt", nameOf());
    el.removeAttribute("srcset");
  }

  function each(scope, sel, fn){
    if(scope.matches && scope.matches(sel)) fn(scope);
    if(scope.querySelectorAll){
      var list = scope.querySelectorAll(sel);
      for(var i = 0; i < list.length; i++) fn(list[i]);
    }
  }

  function sweepImages(root){
    if(!hasBrand()) return;
    var scope = (root && root.nodeType === 1) ? root : document;

    /* Image 2 — the mark on its own. The DirectMe app paints it through a
       single <img alt="DirectMe">; the employee portal uses it in the chat
       header chip. */
    var mark = brand.mark || brand.wide;
    if(mark){
      each(scope, 'img[alt="DirectMe"],img[data-dm-logo="mark"]',
           function(el){ setImg(el, mark, "mark"); });
      each(scope, '.ch-logo img', function(el){ setImg(el, mark, "mark"); });
    }

    /* Image 1 — the lockup, for the employee portal's top-left header. Falls
       back to the mark when a company only gave us one file. */
    var wide = brand.wide || brand.mark;
    if(wide) each(scope, '.tc-logo-img,img[data-dm-logo="wide"]',
                  function(el){ setImg(el, wide, "wide"); });
  }

  /* ---- stylesheet --------------------------------------------------------
     For the one place whose markup is an icon plus text where the map calls
     for a single image. */

  /* A logo URL is a Firebase download link carrying an access token. Escape
     the two characters that could break out of url("…"). */
  function cssUrl(u){ return String(u).replace(/\\/g, "\\\\").replace(/"/g, '\\"'); }

  function styleFor(){
    var mark = brand.mark || brand.wide;
    var css = "";

    /* TeamFlow's sidebar is
         <div class="side-logo"><span class="mk">icon</span> TeamFlow</div>
       With Image 1 we hide both halves and paint the lockup as one background,
       which is the "single image asset, do not split it into icon plus text"
       rule from Section 2. The bare text node is not an element, so `> *`
       cannot reach it — font-size:0 does. */
    if(brand.wide){
      css += '\n.side-logo{background-image:url("' + cssUrl(brand.wide) + '");' +
             'background-repeat:no-repeat;background-position:left center;' +
             'background-size:contain;box-sizing:border-box;height:64px;' +
             'padding:12px 18px;font-size:0;color:transparent;overflow:hidden}' +
             '\n.side-logo > *{display:none!important}';
    } else if(mark){
      /* No lockup on file: keep the chip, make it the company's mark, and let
         the text sweep rename the words beside it. */
      css += '\n.side-logo .mk{background:#fff url("' + cssUrl(mark) + '") no-repeat center/contain}' +
             '\n.side-logo .mk > *{display:none!important}';
    }

    /* Keep a square logo tidy inside the employee portal's rounded chat chip. */
    if(mark) css += '\n.ch-logo img{object-fit:contain;max-width:30px;max-height:30px}';

    return css;
  }

  function paintStyle(){
    var tag = document.getElementById("dm-brand-css");
    var css = hasBrand() ? styleFor() : "";
    if(!css){ if(tag) tag.parentNode.removeChild(tag); return; }
    if(!tag){
      tag = document.createElement("style");
      tag.id = "dm-brand-css";
      (document.head || document.documentElement).appendChild(tag);
    }
    if(tag.textContent !== css) tag.textContent = css;
  }

  /* ---- title and favicon -------------------------------------------------- */

  function paintChrome(){
    if(canRename()){
      if(titleSeed === null) titleSeed = document.title || "";
      var t = rewrite(titleSeed);
      if(t && document.title !== t) document.title = t;
    }
    var mark = brand.mark || brand.wide;
    if(mark){
      var link = document.querySelector('link[rel~="icon"]');
      if(!link){
        link = document.createElement("link");
        link.rel = "icon";
        (document.head || document.documentElement).appendChild(link);
      }
      if(link.getAttribute("href") !== mark) link.setAttribute("href", mark);
    }
  }

  /* ---- repaint ------------------------------------------------------------ */

  function run(roots){
    if(faults > 4) return;
    applying = true;
    try {
      /* Runs unconditionally: with no brand it strips the stylesheet, which is
         how a stale company logo gets cleared off a shared browser. */
      paintStyle();
      if(!hasBrand()) return;
      paintChrome();
      for(var i = 0; i < roots.length; i++){
        var r = roots[i];
        if(!r) continue;
        if(r.nodeType === 1 && r.isConnected === false) continue;
        sweepImages(r);
        sweepText(r);
      }
    } catch(e){
      faults++;
      console.error("[brand] repaint failed:", e && e.message);
      /* Branding is cosmetic. If it cannot do its job it stands down rather
         than throwing on every frame of somebody's workday. */
      if(faults > 4 && observer){ observer.disconnect(); observer = null;
        console.warn("[brand] stood down after repeated failures"); }
    } finally {
      /* MutationObserver callbacks are microtasks queued the moment each
         record is taken, so they run before this one — the guard closes only
         after they have already seen it. */
      soon(function(){ applying = false; });
    }
  }

  function wholePage(){ return [document.body || document.documentElement]; }
  function repaint(){ run(wholePage()); }

  function queue(root){
    if(!pending) pending = [];
    if(pending.indexOf(root) < 0) pending.push(root || document.body);
    if(rafId) return;
    rafId = requestAnimationFrame(function(){
      rafId = 0;
      var roots = pending; pending = null;
      if(!roots) return;
      /* If half the page moved, one full pass beats fifty small ones. */
      run(roots.length > 24 ? wholePage() : roots);
    });
  }

  function watch(){
    if(observer || !document.body || typeof MutationObserver !== "function") return;
    observer = new MutationObserver(function(muts){
      if(applying || !hasBrand()) return;
      for(var i = 0; i < muts.length; i++){
        var m = muts[i];
        if(m.type === "characterData") queue(m.target);
        else if(m.type === "childList"){
          if(m.addedNodes.length){
            for(var j = 0; j < m.addedNodes.length; j++){
              var n = m.addedNodes[j];
              queue(n.nodeType === 1 ? n : m.target);
            }
          } else queue(m.target);
        } else queue(m.target);
      }
    });
    observer.observe(document.body, {
      subtree: true, childList: true, characterData: true,
      attributes: true, attributeFilter: ["src", "class"]
    });
  }

  /* ---- talking to the embedded DirectMe frame -----------------------------
     The CRMs embed /directme/ in an iframe. Same origin, so the parent simply
     posts the branding in — no second lookup, no network, and the frame is
     branded the moment it mounts. */

  function frames(){
    var out = [], all = document.querySelectorAll("iframe");
    for(var i = 0; i < all.length; i++){
      var src = all[i].getAttribute("src") || "";
      if(src.indexOf("/directme/") >= 0 && all[i].contentWindow) out.push(all[i].contentWindow);
    }
    return out;
  }

  function broadcast(){
    var f = frames();
    for(var i = 0; i < f.length; i++){
      try { f[i].postMessage({__dmBrand: "set", brand: brand}, location.origin); } catch(e){}
    }
  }

  /* Frames that asked "what company am I" before we had an answer yet.
     Firestore resolves asynchronously, so a child iframe's very first ask
     can arrive before hasBrand() is true here. The child does retry a few
     times on its own, but queuing the asker means the reply goes out the
     moment brand becomes known, without depending on the child's retry
     timing lining up. */
  var waitingAskers = [];

  window.addEventListener("message", function(ev){
    if(ev.origin !== location.origin) return;
    var d = ev.data;
    if(!d || typeof d !== "object") return;

    /* A child frame asking what company it belongs to. */
    if(d.__dmBrand === "request" && ev.source){
      if(hasBrand()){
        try { ev.source.postMessage({__dmBrand: "set", brand: brand}, location.origin); } catch(e){}
      } else if(waitingAskers.indexOf(ev.source) < 0){
        waitingAskers.push(ev.source);
        if(waitingAskers.length > 20) waitingAskers.shift();
      }
      return;
    }
    /* A parent telling us. */
    if(d.__dmBrand === "set" && d.brand) publish(d.brand, true, false);
  });

  function flushAskers(){
    if(!hasBrand() || !waitingAskers.length) return;
    var askers = waitingAskers; waitingAskers = [];
    for(var i = 0; i < askers.length; i++){
      try { askers[i].postMessage({__dmBrand: "set", brand: brand}, location.origin); } catch(e){}
    }
  }

  /* ---- publish ------------------------------------------------------------ */

  function publish(next, cache, tellFrames){
    var b = {
      teamId: next.teamId || "",
      name:   next.name   || "",
      wide:   next.wide   || "",
      mark:   next.mark   || ""
    };
    var changed = b.name !== brand.name || b.wide !== brand.wide ||
                  b.mark !== brand.mark || b.teamId !== brand.teamId;

    /* Record the outgoing name before we lose it, and the incoming one, so a
       later rename can find whichever is currently on the page. Capped, so a
       long-lived tab cannot grow the matcher without bound. */
    if(brand.name && painted.indexOf(brand.name) < 0) painted.push(brand.name);
    brand = b;
    if(b.name && painted.indexOf(b.name) < 0) painted.push(b.name);
    while(painted.length > 8) painted.shift();
    rebuildMatcher();
    window.dmBrand.ready  = true;
    window.dmBrand.teamId = b.teamId;
    window.dmBrand.name   = b.name;
    window.dmBrand.wide   = b.wide;
    window.dmBrand.mark   = b.mark;

    if(cache) writeCache(brand);
    if(changed || !document.getElementById("dm-brand-css")) repaint();
    if(tellFrames !== false) broadcast();
    flushAskers();
    try {
      window.dispatchEvent(new CustomEvent("dm-brand", {detail: window.dmBrand}));
    } catch(e){}
  }

  /* ---- the handle the apps call ------------------------------------------- */

  window.dmBrand = {
    ready: false, teamId: "", name: "", wide: "", mark: "",

    /* The CRM gates call this once the team record resolves, and again on
       every change, so a logo swapped in the admin console reaches open tabs
       without anyone reloading. */
    apply: function(b){
      try { sessionStorage.removeItem("dm_brand_reset"); } catch(e){}
      try { publish(b || {}, true, true); }
      catch(e){ console.error("[brand] apply failed:", e && e.message); }
    },

    /* An admin, or anyone not assigned to a company, gets the stock look —
       and the cache is cleared so a shared browser stops wearing a client's
       logo.

       If a company had already been painted from cache (the last person at
       this browser was an employee of one), the stylesheet and images can be
       put back but the renamed text cannot — there is no record of what it
       said. One reload settles it, and with the cache now empty it comes back
       stock. The sessionStorage flag makes that strictly one reload. */
    clear: function(){
      try {
        var wasPainted = hasBrand();
        publish({}, true, true);
        if(wasPainted && !sessionStorage.getItem("dm_brand_reset")){
          sessionStorage.setItem("dm_brand_reset", "1");
          location.reload();
        }
      } catch(e){}
    },

    refresh: repaint
  };

  /* ---- boot --------------------------------------------------------------- */

  try {
    var cached = readCache();
    if(cached) publish(cached, false, false);

    var boot = function(){ watch(); repaint(); };
    if(document.body) boot();
    else document.addEventListener("DOMContentLoaded", boot, false);

    /* React roots mount after us. A few cheap late passes cover any tree that
       lands between the observer starting and the app settling. */
    setTimeout(repaint, 400);
    setTimeout(repaint, 1500);
    setTimeout(repaint, 4000);
    window.addEventListener("dm-profile", repaint);

    /* If we are the embedded DirectMe frame, ask the CRM around us. */
    if(window.parent && window.parent !== window){
      var ask = function(){
        try { window.parent.postMessage({__dmBrand: "request"}, location.origin); } catch(e){}
      };
      ask();
      setTimeout(ask, 600);
      setTimeout(ask, 2000);
    }
  } catch(e){
    console.error("[brand] failed to start:", e && e.message);
  }
})();
