/* ==============================================================
   employer-assistant.js  —  "Need Help?" in the CRM sidebar
   ==============================================================
   Puts the same assistant the employees have into the employer
   dashboard: a sidebar button that opens a panel supporting typed
   questions, screenshot upload, drag-and-drop and clipboard paste.

   --------------------------------------------------------------
   WHY THIS IS A PLAIN SCRIPT AND NOT PART OF THE BUNDLE
   --------------------------------------------------------------

   The CRM ships as one compiled React bundle. tf-docs-modal.js
   already augments that sidebar from outside it — the new-documents
   badge — using a MutationObserver, because React re-renders the nav
   and puts back whatever it thinks belongs there. This follows the
   same pattern for the same reason: it cannot break a re-render, and
   it changes nothing about the dashboard for a company that does not
   have the assistant.

   --------------------------------------------------------------
   WHO SEES IT
   --------------------------------------------------------------

   Affordacare only (team 709D-37M-1W6A-A79), matching TC_AFF_TEAM in
   employee/index.html and AFFORDACARE_TEAM in netlify/functions/chat.js.
   Every other company's dashboard is untouched — no button, no panel,
   no script activity beyond one teamId comparison.

   The gate here is cosmetic. It decides whether to draw a button,
   nothing more. Authorisation happens in the function, from a
   verified ID token and the users/{uid} record; a determined employer
   of another company can absolutely call the endpoint by hand and
   will get a 403 from the server, which is where that decision
   belongs.
   ============================================================== */
(function(){
  "use strict";

  var AFF_TEAM = "709D-37M-1W6A-A79";

  var state = {
    open: false,
    busy: false,
    messages: [],          /* {role:"user"|"assistant", text, img} */
    staged: null,          /* data URL of the pending screenshot */
    notice: ""             /* a size/type refusal, shown above the input */
  };

  var el = {};             /* the panel's nodes, once built */

  function isAff(){
    try { return !!(window.__dmProfile && window.__dmProfile.teamId === AFF_TEAM); }
    catch(e){ return false; }
  }
  function companyName(){
    try { return (window.dmBrand && window.dmBrand.name) || "Affordacare"; }
    catch(e){ return "Affordacare"; }
  }

  /* ---- styles ---------------------------------------------------
     Scoped to .ea- prefixes so nothing here can reach the dashboard.
     Injected once, and only for the company that gets the panel. */
  var CSS = ''
    + '.ea-side-item{display:flex;align-items:center;gap:11px;padding:9px 12px;border-radius:9px;'
    +   'color:#aeb9cd;font-weight:500;font-size:13.5px;border:none;background:transparent;'
    +   'text-align:left;transition:.12s;width:100%;font-family:inherit;cursor:pointer}'
    + '.ea-side-item:hover{background:rgba(255,255,255,.06);color:#e6ecf7}'
    + '.ea-side-item.on{background:#2563eb;color:#fff}'
    + '.ea-side-item .ea-dot{margin-left:auto;width:7px;height:7px;border-radius:99px;background:#22c55e;display:none}'
    + '.ea-side-item.has .ea-dot{display:block}'

    + '.ea-back{position:fixed;inset:0;background:rgba(15,23,42,.38);z-index:9998;'
    +   'opacity:0;pointer-events:none;transition:opacity .16s}'
    + '.ea-back.on{opacity:1;pointer-events:auto}'

    + '.ea-panel{position:fixed;top:0;right:0;height:100vh;width:420px;max-width:100vw;z-index:9999;'
    +   'background:#fff;box-shadow:-18px 0 44px rgba(15,23,42,.18);display:flex;flex-direction:column;'
    +   'transform:translateX(102%);transition:transform .18s ease;'
    +   'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,Helvetica,Arial,sans-serif}'
    + '.ea-panel.on{transform:none}'
    + '@media(max-width:520px){.ea-panel{width:100vw}}'

    + '.ea-head{display:flex;align-items:center;gap:11px;padding:15px 16px;border-bottom:1px solid #e9eef7;flex-shrink:0}'
    + '.ea-head .ea-mk{width:32px;height:32px;border-radius:9px;background:linear-gradient(135deg,#3b82f6,#2563eb);'
    +   'display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:14px;flex-shrink:0;overflow:hidden}'
    + '.ea-head .ea-mk img{width:100%;height:100%;object-fit:contain;background:#fff}'
    + '.ea-head .ea-nm{font-weight:700;font-size:14.5px;color:#0f172a;line-height:1.25}'
    + '.ea-head .ea-as{font-size:12px;color:#64748b}'
    + '.ea-head .ea-sp{margin-left:auto;display:flex;gap:4px}'
    + '.ea-head button{border:none;background:transparent;border-radius:8px;padding:6px 8px;color:#64748b;'
    +   'font-size:13px;font-family:inherit;cursor:pointer}'
    + '.ea-head button:hover{background:#f1f5f9;color:#0f172a}'

    + '.ea-body{flex:1;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:12px;background:#f8fafc}'
    + '.ea-empty{color:#64748b;font-size:13px;line-height:1.6;background:#fff;border:1px solid #e9eef7;'
    +   'border-radius:12px;padding:14px}'
    + '.ea-empty b{color:#0f172a;display:block;margin-bottom:5px;font-size:13.5px}'
    + '.ea-msg{max-width:88%;padding:10px 13px;border-radius:14px;font-size:13.5px;line-height:1.6;'
    +   'white-space:pre-wrap;word-wrap:break-word;overflow-wrap:anywhere}'
    + '.ea-msg.u{align-self:flex-end;background:#2563eb;color:#fff;border-bottom-right-radius:5px;white-space:pre-wrap}'
    + '.ea-msg.a{align-self:flex-start;background:#fff;color:#0f172a;border:1px solid #e9eef7;'
    +   'border-bottom-left-radius:5px;white-space:normal}'
    + '.ea-msg img{display:block;max-width:100%;border-radius:9px;margin-bottom:7px}'
    + '.ea-msg p{margin:0 0 9px}.ea-msg p:last-child{margin-bottom:0}'
    + '.ea-msg ul,.ea-msg ol{margin:0 0 9px;padding-left:20px}.ea-msg li{margin:3px 0}'
    + '.ea-msg pre{background:#f1f5f9;padding:9px 11px;border-radius:8px;overflow-x:auto;margin:0 0 9px}'
    + '.ea-msg code{background:#f1f5f9;padding:1px 5px;border-radius:5px;font-size:12.5px}'
    + '.ea-msg pre code{background:transparent;padding:0}'
    + '.ea-msg table{border-collapse:collapse;width:100%;margin:0 0 9px;font-size:12.5px}'
    + '.ea-msg th,.ea-msg td{border:1px solid #e2e8f0;padding:5px 8px;text-align:left}'
    + '.ea-msg a{color:#2563eb}'
    + '.ea-msg.t{color:#64748b;font-style:italic}'

    + '.ea-stage{display:flex;align-items:center;gap:9px;padding:9px 12px;border-top:1px solid #e9eef7;background:#fff}'
    + '.ea-stage img{height:44px;border-radius:7px;border:1px solid #e2e8f0}'
    + '.ea-stage span{font-size:12px;color:#64748b;flex:1}'
    + '.ea-stage button{border:none;background:#f1f5f9;border-radius:7px;width:26px;height:26px;'
    +   'color:#475569;font-size:15px;cursor:pointer;font-family:inherit}'

    + '.ea-note{padding:9px 14px;font-size:12.5px;line-height:1.5;color:#b45309;background:#fffbeb;'
    +   'border-top:1px solid #fde68a}'

    + '.ea-in{display:flex;align-items:center;gap:8px;padding:11px 12px;border-top:1px solid #e9eef7;background:#fff;flex-shrink:0}'
    + '.ea-in input[type=text]{flex:1;border:1px solid #e2e8f0;border-radius:10px;padding:10px 12px;'
    +   'font-size:13.5px;font-family:inherit;outline:none;min-width:0;color:#0f172a;background:#fff}'
    + '.ea-in input[type=text]:focus{border-color:#2563eb;box-shadow:0 0 0 3px rgba(37,99,235,.12)}'
    + '.ea-in button{border:none;border-radius:10px;width:38px;height:38px;flex-shrink:0;cursor:pointer;'
    +   'font-size:15px;font-family:inherit}'
    + '.ea-in .ea-clip{background:#f1f5f9;color:#475569}'
    + '.ea-in .ea-clip:hover{background:#e2e8f0}'
    + '.ea-in .ea-go{background:#2563eb;color:#fff}'
    + '.ea-in .ea-go:disabled{background:#93b4f5;cursor:default}'

    + '.ea-panel.drag .ea-body{outline:2px dashed #2563eb;outline-offset:-10px}'
    + '.ea-foot{padding:0 14px 11px;font-size:11.5px;color:#94a3b8;line-height:1.5;background:#fff}';

  function injectCss(){
    if(document.getElementById("ea-css")) return;
    var s = document.createElement("style");
    s.id = "ea-css";
    s.textContent = CSS;
    (document.head || document.documentElement).appendChild(s);
  }

  /* ---- the panel ------------------------------------------------ */
  function build(){
    if(el.panel) return;
    injectCss();

    var back = document.createElement("div");
    back.className = "ea-back";
    back.addEventListener("click", function(){ toggle(false); });

    var panel = document.createElement("section");
    panel.className = "ea-panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Assistant");

    /* head */
    var head = document.createElement("div");
    head.className = "ea-head";
    var mk = document.createElement("span");
    mk.className = "ea-mk";
    var logo = (window.dmBrand && window.dmBrand.mark) || "";
    if(logo){
      var im = document.createElement("img");
      im.src = logo; im.alt = "";
      mk.appendChild(im);
    } else {
      mk.textContent = (companyName()[0] || "A").toUpperCase();
    }
    var who = document.createElement("div");
    var nm = document.createElement("div");
    nm.className = "ea-nm"; nm.textContent = companyName();
    var as = document.createElement("div");
    as.className = "ea-as"; as.textContent = "Assistant";
    who.appendChild(nm); who.appendChild(as);
    var sp = document.createElement("div");
    sp.className = "ea-sp";
    var reset = document.createElement("button");
    reset.type = "button"; reset.textContent = "Clear"; reset.title = "Clear this conversation";
    reset.addEventListener("click", function(){ clearChat(); });
    var close = document.createElement("button");
    close.type = "button"; close.textContent = "✕"; close.title = "Close";
    close.setAttribute("aria-label", "Close");
    close.addEventListener("click", function(){ toggle(false); });
    sp.appendChild(reset); sp.appendChild(close);
    head.appendChild(mk); head.appendChild(who); head.appendChild(sp);

    /* body */
    var body = document.createElement("div");
    body.className = "ea-body";

    /* staged screenshot */
    var stage = document.createElement("div");
    stage.className = "ea-stage";
    stage.style.display = "none";
    var stageImg = document.createElement("img");
    var stageTxt = document.createElement("span");
    stageTxt.textContent = "Screenshot attached";
    var stageX = document.createElement("button");
    stageX.type = "button"; stageX.textContent = "✕"; stageX.title = "Remove";
    stageX.addEventListener("click", function(){ state.staged = null; paint(); });
    stage.appendChild(stageImg); stage.appendChild(stageTxt); stage.appendChild(stageX);

    /* a size or type refusal */
    var note = document.createElement("div");
    note.className = "ea-note";
    note.style.display = "none";

    /* input row */
    var row = document.createElement("div");
    row.className = "ea-in";
    var clip = document.createElement("button");
    clip.type = "button"; clip.className = "ea-clip"; clip.textContent = "📎";
    clip.title = "Attach a screenshot"; clip.setAttribute("aria-label", "Attach a screenshot");
    var file = document.createElement("input");
    file.type = "file"; file.accept = "image/*"; file.style.display = "none";
    clip.addEventListener("click", function(){ file.click(); });
    file.addEventListener("change", function(){
      if(file.files && file.files[0]) attach(file.files[0]);
      file.value = "";
    });
    var txt = document.createElement("input");
    txt.type = "text"; txt.placeholder = "Ask a question…";
    txt.addEventListener("keydown", function(ev){ if(ev.key === "Enter") submit(); });
    var go = document.createElement("button");
    go.type = "button"; go.className = "ea-go"; go.textContent = "➤"; go.title = "Send";
    go.setAttribute("aria-label", "Send");
    go.addEventListener("click", function(){ submit(); });
    row.appendChild(clip); row.appendChild(file); row.appendChild(txt); row.appendChild(go);

    var foot = document.createElement("div");
    foot.className = "ea-foot";
    foot.textContent = "Drag a screenshot here or paste with Ctrl-V. This conversation isn't saved — "
                     + "it clears when you sign out or close the tab.";

    /* paste, anywhere in the panel */
    panel.addEventListener("paste", function(ev){
      var items = (ev.clipboardData && ev.clipboardData.items) || [];
      for(var i = 0; i < items.length; i++){
        if(items[i].type && items[i].type.indexOf("image") === 0){
          var f = items[i].getAsFile();
          if(f){ attach(f); ev.preventDefault(); }
          break;
        }
      }
    });

    /* drag and drop onto the panel */
    var depth = 0;
    panel.addEventListener("dragenter", function(ev){ ev.preventDefault(); depth++; panel.classList.add("drag"); });
    panel.addEventListener("dragover", function(ev){ ev.preventDefault(); });
    panel.addEventListener("dragleave", function(){ if(--depth <= 0){ depth = 0; panel.classList.remove("drag"); } });
    panel.addEventListener("drop", function(ev){
      ev.preventDefault(); depth = 0; panel.classList.remove("drag");
      var f = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
      if(f && (f.type || "").indexOf("image") === 0) attach(f);
      else if(f) setNotice("That file isn't an image. Attach a PNG, JPG, or WebP screenshot.");
    });

    panel.appendChild(head);
    panel.appendChild(body);
    panel.appendChild(stage);
    panel.appendChild(note);
    panel.appendChild(row);
    panel.appendChild(foot);

    document.body.appendChild(back);
    document.body.appendChild(panel);

    el = { back: back, panel: panel, body: body, stage: stage, stageImg: stageImg,
           note: note, txt: txt, go: go, head: head, nm: nm, mk: mk };
    paint();
  }

  /* ---- rendering ------------------------------------------------ */
  function paint(){
    if(!el.panel) return;

    el.nm.textContent = companyName();

    /* messages */
    el.body.textContent = "";
    if(!state.messages.length){
      var e = document.createElement("div");
      e.className = "ea-empty";
      var b = document.createElement("b");
      b.textContent = "Ask me anything.";
      e.appendChild(b);
      e.appendChild(document.createTextNode(
        "Onboarding and contracting questions, a form you're stuck on, or anything else. "
        + "Attach a screenshot and I'll tell you what to click."));
      el.body.appendChild(e);
    }
    state.messages.forEach(function(m){
      var d = document.createElement("div");
      d.className = "ea-msg " + (m.role === "user" ? "u" : "a") + (m.typing ? " t" : "");
      if(m.img){
        var im = document.createElement("img");
        im.src = m.img; im.alt = "attachment";
        d.appendChild(im);
      }
      if(m.typing){
        d.appendChild(document.createTextNode("Typing…"));
      } else if(m.role === "user"){
        /* Never parsed as Markdown, never as HTML — it is their own text. */
        d.appendChild(document.createTextNode(m.text));
      } else {
        var wrap = document.createElement("div");
        /* Sanitised in chat-client.js; falls back to escaped text. */
        wrap.innerHTML = window.dmChat
          ? window.dmChat.renderMarkdown(m.text)
          : document.createTextNode(m.text).textContent;
        d.appendChild(wrap);
      }
      el.body.appendChild(d);
    });
    el.body.scrollTop = el.body.scrollHeight;

    /* staged image */
    if(state.staged){
      el.stage.style.display = "flex";
      el.stageImg.src = state.staged;
    } else {
      el.stage.style.display = "none";
      el.stageImg.removeAttribute("src");
    }

    /* notice */
    if(state.notice){
      el.note.style.display = "block";
      el.note.textContent = state.notice;
    } else {
      el.note.style.display = "none";
    }

    el.go.disabled = !!state.busy;

    var btn = document.getElementById("ea-open");
    if(btn){
      btn.classList.toggle("on", !!state.open);
      btn.classList.toggle("has", state.messages.length > 0);
    }
  }

  function setNotice(msg){ state.notice = msg || ""; paint(); }

  function toggle(on){
    build();
    state.open = (on === undefined) ? !state.open : !!on;
    el.panel.classList.toggle("on", state.open);
    el.back.classList.toggle("on", state.open);
    paint();
    if(state.open && el.txt) setTimeout(function(){ try { el.txt.focus(); } catch(e){} }, 180);
  }

  function clearChat(){
    state.messages = [];
    state.staged = null;
    state.notice = "";
    /* Cancels anything in flight and moves the epoch on, so a reply
       already on the wire cannot land in the cleared conversation. */
    if(window.dmChat) window.dmChat.abortAll();
    state.busy = false;
    paint();
  }

  /* ---- attaching ------------------------------------------------ */
  async function attach(file){
    setNotice("");
    if(!window.dmChat){
      setNotice("This page hasn't finished loading — try again in a moment.");
      return;
    }
    var out = await window.dmChat.prepareImage(file);
    if(!out.ok){ setNotice(out.error); return; }
    state.staged = out.dataUrl;
    paint();
  }

  /* ---- sending -------------------------------------------------- */
  async function submit(){
    if(state.busy) return;
    var text = (el.txt.value || "").trim();
    var img = state.staged;
    if(!text && !img) return;

    state.notice = "";
    state.messages.push({ role: "user", text: text, img: img });
    el.txt.value = "";
    state.staged = null;
    state.busy = true;
    state.messages.push({ role: "assistant", text: "", typing: true });
    paint();

    var history = state.messages
      .filter(function(m){ return !m.typing && m.text; })
      .slice(0, -1)                      /* everything before this turn */
      .map(function(m){ return { role: m.role, text: m.text }; });

    try {
      var answer = await window.dmChat.send({
        prompt: text || "Please help me based on this screenshot.",
        imageBase64: img || null,
        history: history
      });
      state.messages = state.messages.filter(function(m){ return !m.typing; });
      state.messages.push({ role: "assistant", text: answer });
    } catch(err){
      /* Signed out, cleared, or a newer session: the conversation this
         answer belonged to is gone. Say nothing into the new one. */
      if(window.dmChat && window.dmChat.isStale(err)) return;
      state.messages = state.messages.filter(function(m){ return !m.typing; });
      state.messages.push({
        role: "assistant",
        text: (err && err.message) || "Unable to reach the assistant right now. Please try again."
      });
    } finally {
      state.busy = false;
      paint();
    }
  }

  /* ==============================================================
     The sidebar button.

     React owns .side-nav and re-renders it, so the button is put back
     whenever it goes missing — same approach as the new-documents
     badge in tf-docs-modal.js, and the same `applying` guard so the
     observer cannot react to its own insertion.
     ============================================================== */
  var applying = false, rafId = 0;

  function place(){
    if(applying) return;
    if(!isAff()){
      var old = document.getElementById("ea-open");
      if(old && old.parentNode) old.parentNode.removeChild(old);
      return;
    }
    var nav = document.querySelector(".side-nav");
    if(!nav) return;
    if(document.getElementById("ea-open")){
      if(nav.lastChild !== document.getElementById("ea-open")) nav.appendChild(document.getElementById("ea-open"));
      return;
    }

    applying = true;
    try {
      injectCss();
      var b = document.createElement("button");
      b.id = "ea-open";
      b.type = "button";
      b.className = "ea-side-item";
      b.title = "Ask the assistant";

      /* The same question-mark circle the employee portal uses. */
      var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("width", "17"); svg.setAttribute("height", "17");
      svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("fill", "none");
      svg.setAttribute("stroke", "currentColor"); svg.setAttribute("stroke-width", "2");
      svg.setAttribute("stroke-linecap", "round"); svg.setAttribute("stroke-linejoin", "round");
      svg.setAttribute("aria-hidden", "true");
      var c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      c.setAttribute("cx", "12"); c.setAttribute("cy", "12"); c.setAttribute("r", "10");
      var p1 = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p1.setAttribute("d", "M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3");
      var p2 = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p2.setAttribute("d", "M12 17h.01");
      svg.appendChild(c); svg.appendChild(p1); svg.appendChild(p2);

      b.appendChild(svg);
      b.appendChild(document.createTextNode("Need Help?"));
      var dot = document.createElement("span");
      dot.className = "ea-dot";
      b.appendChild(dot);

      b.addEventListener("click", function(ev){ ev.preventDefault(); toggle(); });
      nav.appendChild(b);
    } catch(e){
      console.error("[ea] sidebar button:", e && e.message);
    } finally {
      setTimeout(function(){ applying = false; }, 0);
    }
  }

  function queue(){
    if(rafId) return;
    rafId = requestAnimationFrame(function(){ rafId = 0; place(); });
  }

  /* Signing out, or a different account in this tab: the panel must
     not keep one person's conversation on screen for the next. The
     auth module raises dm-chat-reset; chat-client.js aborts the
     requests, this puts the UI back to empty and closes the panel. */
  window.addEventListener("dm-chat-reset", function(){
    state.messages = [];
    state.staged = null;
    state.notice = "";
    state.busy = false;
    if(el.panel){
      state.open = false;
      el.panel.classList.remove("on");
      el.back.classList.remove("on");
      if(el.txt) el.txt.value = "";
      paint();
    }
  });

  window.addEventListener("dm-profile", function(){ queue(); paint(); });

  /* Esc closes, like every other overlay in the CRM. */
  document.addEventListener("keydown", function(ev){
    if(ev.key === "Escape" && state.open) toggle(false);
  });

  function start(){
    place();
    if(document.body && typeof MutationObserver === "function"){
      new MutationObserver(function(){ if(!applying) queue(); })
        .observe(document.body, { childList: true, subtree: true });
    }
  }

  if(document.body) start();
  else document.addEventListener("DOMContentLoaded", start, false);
  [600, 2000, 5000].forEach(function(ms){ setTimeout(place, ms); });
})();
