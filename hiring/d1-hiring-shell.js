/* ===========================================================================
   d1-hiring-shell.js — puts the Hiring pages (TeamFlow CRM for managers,
   onboarding portal for employees) inside the Dialed1n header + the shared
   Training / Hiring sidebar.

   How it works, and why it's safe:
     * The original TeamFlow / portal apps are untouched and keep running.
       Their own sidebars are only hidden with CSS (d1-hiring-shell.css).
     * Clicking an item in the Dialed1n sidebar clicks the matching (hidden)
       original tab, so every feature, save path and live Firebase pipe is
       exactly what it was on onboarding.affordacareaca.com.
     * A MutationObserver reads which original tab is active and mirrors it
       into the Dialed1n sidebar and the "HIRING / TASKS" breadcrumb. It only
       ever sets data-* attributes on the app's elements, never text or
       children, so React never sees its DOM change underneath it.

   Mode comes from <html data-d1-mode="employer|employee">.
   Needs /portal/d1-nav.js loaded first.
   ========================================================================= */
(function () {
  "use strict";
  var MODE = document.documentElement.getAttribute("data-d1-mode") === "employee" ? "employee" : "employer";
  var NAV = window.D1Nav;
  if (!NAV) return;

  var profile = window.__dmProfile || null;
  var top = null, rail = null, lastKey = "", raf = 0;

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function initials(n) {
    var p = String(n || "?").trim().split(/\s+/);
    return ((p[0] || "?")[0] + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase();
  }
  function firstName() {
    var n = (profile && profile.name) || "";
    return n ? n.split(/\s+/)[0] : "there";
  }

  /* Training is a per-business add-on; only a business that has it shows the
     Training section. Until the profile arrives, assume not (it repaints). */
  function hasTraining() { return !!(profile && profile.trainingAddon === true); }

  /* ---- header -------------------------------------------------------- */
  function paintTop() {
    var name = (profile && (profile.name || profile.email)) || "";
    var mgr = MODE === "employer";
    var role = profile && profile.role === "admin" ? "Administrator" : (mgr ? "Manager account" : "Employee account");
    /* No Training add-on for this business: the header points at Hiring. */
    var home = hasTraining() ? (mgr ? "/training/manager.html#content" : "/training/index.html")
                             : (mgr ? "/hiring/employer/" : "/hiring/employee/");
    top.innerHTML =
      '<a href="' + home + '" aria-label="Dialed1n">' +
        '<img class="d1-logo" src="/training/dialed1n-logo.svg?v=21" alt="Dialed1n" width="302" height="82"></a>' +
      '<span class="d1-spacer"></span>' +
      '<a class="d1-badge" href="' + home + '">' +
        (mgr ? "MANAGER DASHBOARD" : (hasTraining() ? "TRAINING DASHBOARD" : "ONBOARDING")) + '</a>' +
      '<div class="d1-who"><span class="d1-av">' + NAV.esc(initials(name)) + '</span>' +
        '<div><b>' + NAV.esc(name || "Signed in") + '</b><small>' + role + '</small></div></div>' +
      '<button type="button" class="d1-out" id="d1-out">Log out</button>';
    $("#d1-out", top).onclick = function () {
      if (window.dmSignOut) window.dmSignOut();
      else location.replace("/training/login.html?signout=1");
    };
  }

  /* ---- sidebar ------------------------------------------------------- */
  function origTabs() {
    return MODE === "employer" ? $$(".tf-root > .side .side-item") : $$(".tc > .tc-side .tc-step");
  }
  function tabLabel(b) {
    if (MODE === "employer") {
      var t = "";
      Array.prototype.forEach.call(b.childNodes, function (n) { if (n.nodeType === 3) t += n.textContent; });
      return t.trim() || b.textContent.trim();
    }
    var c = b.cloneNode(true), num = c.querySelector(".tc-num");
    if (num) num.remove();
    return c.textContent.trim();
  }
  /* TeamFlow's tabs are matched by POSITION, not text: brand.js renames
     "DirectMe"/"TeamFlow" to the company's name in the page copy, so the
     text of the 7th tab can be "AffordaCare" while it is still DirectMe. */
  function hiringIdAt(i) { var x = NAV.HIRING_MANAGER[i]; return x ? x.id : ""; }
  /* v49: Affordacare keeps its own two-step portal, without Message Management. */
  var AFF_TEAM = "709D-37M-1W6A-A79";
  function msgMgmt() { return MODE === "employee" && !(profile && profile.teamId === AFF_TEAM); }
  function helpOn() { return MODE === "employee" && !!$(".tc > .tc-side .tc-help.on"); }
  function activeId() {
    if (helpOn()) return "help";
    var tabs = origTabs();
    for (var i = 0; i < tabs.length; i++) {
      var on = MODE === "employer" ? tabs[i].classList.contains("active") : tabs[i].classList.contains("on");
      if (on) return MODE === "employer" ? hiringIdAt(i) : "step-" + (i + 1);
    }
    return "";
  }
  function paintRail() {
    var steps = MODE === "employee" ? origTabs().map(tabLabel) : null;
    var counts = {};
    if (MODE === "employer") {
      origTabs().forEach(function (b, i) {
        var n = b.querySelector(".tf-newdocs");
        if (n && n.textContent.trim()) counts[hiringIdAt(i)] = n.textContent.trim();
      });
    }
    /* v59: first employee render starts closed. Preserve manual expansion
       when the profile or live step labels cause a rail repaint. */
    var previousOpen = $(".d1g.open", rail);
    var openGroup = MODE === "employee"
      ? (previousOpen ? previousOpen.getAttribute("data-group") : null)
      : undefined;
    rail.innerHTML = NAV.html({
      role: MODE === "employer" ? "manager" : "employee",
      current: "hiring", open: openGroup, active: activeId(), counts: counts, training: hasTraining(),
      onboardingSteps: steps && steps.length ? steps : null,
      messageMgmt: msgMgmt(),
      help: MODE === "employee" ? { action: true } : { href: "/#contact" }
    });
    NAV.bind(rail, function (group, id) {
      if (group !== "hiring") return false;         /* Training: follow the link */
      go(id);
      return true;
    }, function () {
      var h = $(".tc-help"); if (h) h.click();
    });
  }

  /* Switch the original app to a tab. id is the TeamFlow tab name
     ("Tasks") or, for employees, "step-N". */
  function go(id) {
    /* Chief Aim moved under Calendar (Notes): send old links there. */
    if (MODE === "employer" && id === "Chief Aim") { var ok = go("Notes"); scrollToChiefAim(); return ok; }
    if (MODE === "employee" && id === "help") {
      var hb = $(".tc-help");
      if (!hb) return false;
      hb.click();
      try { window.scrollTo(0, 0); } catch (e) {}
      try { history.replaceState(null, "", "#help"); } catch (e) {}
      return true;
    }
    var tabs = origTabs(), hit = null;
    if (MODE === "employer") {
      NAV.HIRING_MANAGER.forEach(function (x, i) { if (!hit && x.id === id) hit = tabs[i]; });
    } else {
      var n = parseInt(String(id).replace(/\D/g, ""), 10);
      if (n >= 1 && n <= tabs.length) hit = tabs[n - 1];
    }
    if (!hit) return false;
    hit.click();
    try { window.scrollTo(0, 0); } catch (e) {}
    try { history.replaceState(null, "", "#" + NAV.slug(id)); } catch (e) {}
    return true;
  }

  function scrollToChiefAim() {
    var n = 0, iv = setInterval(function () {
      var el = document.getElementById("d1-chief-aim");
      if (el || ++n > 30) { clearInterval(iv); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); }
    }, 100);
  }

  /* ---- v37: the DirectMe phone owns the mouse wheel --------------------
     Anywhere over the phone, the wheel scrolls the app (the box under the
     cursor if it can still move, otherwise the app's main screen) and never
     the Dialed1n page around it — not even at the app's top or bottom. */
  function wheelLock(frame) {
    if (frame.__d1wheel) return;
    var doc;
    try { doc = frame.contentDocument; } catch (e) { return; }
    if (!doc || !doc.documentElement) return;
    frame.__d1wheel = true;
    var win = frame.contentWindow;
    try {
      var st = doc.createElement("style");
      st.textContent = "html,body,*{overscroll-behavior:contain}";
      (doc.head || doc.documentElement).appendChild(st);
    } catch (e) {}
    function canScroll(el, dy) {
      if (!el || el.nodeType !== 1) return false;
      var oy = win.getComputedStyle(el).overflowY;
      if (!/(auto|scroll)/.test(oy) || el.scrollHeight <= el.clientHeight + 1) return false;
      return dy < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1;
    }
    function mainScroller() {
      var best = null, area = 0;
      doc.querySelectorAll("*").forEach(function (el) {
        var oy = win.getComputedStyle(el).overflowY;
        if (/(auto|scroll)/.test(oy) && el.scrollHeight > el.clientHeight + 1) {
          var a = el.clientWidth * el.clientHeight;
          if (a > area) { area = a; best = el; }
        }
      });
      return best || doc.scrollingElement;
    }
    doc.addEventListener("wheel", function (e) {
      if (e.ctrlKey) return;                      /* pinch-zoom */
      var dy = e.deltaY, dx = e.deltaX;
      if (e.deltaMode === 1) { dy *= 16; dx *= 16; } else if (e.deltaMode === 2) { dy *= win.innerHeight; dx *= win.innerWidth; }
      e.preventDefault();                          /* the outer page never moves */
      if (Math.abs(dx) > Math.abs(dy)) {           /* sideways rows (tabs, chips) */
        for (var h = e.target; h && h.nodeType === 1; h = h.parentElement)
          if (h.scrollWidth > h.clientWidth + 1 && /(auto|scroll)/.test(win.getComputedStyle(h).overflowX)) { h.scrollLeft += dx; return; }
        return;
      }
      var el = e.target;
      while (el && el.nodeType === 1 && !canScroll(el, dy)) el = el.parentElement;
      if (!el || el.nodeType !== 1) el = mainScroller();
      if (el) el.scrollTop += dy;
    }, { passive: false, capture: true });
  }
  /* The browser can still hand a cancelled wheel to the page behind an
     iframe, so while the pointer is over the phone the page itself can't
     scroll at all. It unlocks the moment the pointer leaves the phone. */
  var lockY = null;
  function pageLock(on) {
    var r = document.documentElement;
    if (on) { lockY = window.scrollY; r.style.scrollbarGutter = "stable"; r.style.overflow = "hidden"; }
    else { lockY = null; r.style.overflow = ""; }
  }
  /* Some browsers still pass the phone's scroll to the page; hold it still. */
  window.addEventListener("scroll", function () {
    if (lockY !== null && window.scrollY !== lockY) window.scrollTo(window.scrollX, lockY);
  }, { passive: true });
  function phoneWheel() {
    var f = $(".dm-phone .dm-frame, .tcs-embed .tcs-frame");
    if (!f) { pageLock(false); return; }
    var ph = f.parentNode;
    if (!ph.__d1lock) {
      ph.__d1lock = true;
      ph.addEventListener("mouseenter", function () { pageLock(true); });
      ph.addEventListener("mouseleave", function () { pageLock(false); });
      f.addEventListener("mouseenter", function () { pageLock(true); });
      f.addEventListener("mouseleave", function () { pageLock(false); });
    }
    if (!f.__d1load) { f.__d1load = true; f.addEventListener("load", function () { f.__d1wheel = false; wheelLock(f); }); }
    wheelLock(f);
  }

  /* #tasks → "Tasks", #new-hires → "New Hires", #step-3 → "step-3" */
  function fromHash() {
    var h = decodeURIComponent(String(location.hash || "").replace(/^#/, ""));
    if (!h) return "";
    if (MODE === "employee") return /^step-\d+$/.test(h) ? h : (h === "help" ? "help" : "");
    var names = NAV.HIRING_MANAGER.map(function (x) { return x.id; });
    for (var i = 0; i < names.length; i++) if (NAV.slug(names[i]) === NAV.slug(h)) return names[i];
    return "";
  }

  /* ---- mirror the app's state into the shell ------------------------- */
  function sync() {
    raf = 0;
    if (!rail) return;
    var tabs = origTabs();
    if (!tabs.length) return;
    var act = activeId();
    var labels = MODE === "employee" ? tabs.map(tabLabel).join("|") : String(tabs.length);
    var counts = MODE === "employer" ? $$(".tf-root > .side .tf-newdocs").map(function (n) { return n.textContent; }).join("|") : "";
    var key = labels + "#" + counts + "#" + (msgMgmt() ? 1 : 0);
    if (key !== lastKey) { lastKey = key; paintRail(); }
    else NAV.setActive(rail, "hiring", act);

    if (MODE === "employer" && act === "Chief Aim") { go("Notes"); return; }   /* e.g. a dashboard link */
    /* v42: a removed onboarding step (e.g. a "Next" button inside the portal)
       moves on to the next step that's still shown. */
    if (MODE === "employee" && act) {
      var ai = parseInt(act.replace(/\D/g, ""), 10) - 1;
      if (tabs[ai] && NAV.stepHidden(tabLabel(tabs[ai]))) {
        for (var k = ai + 1; k < tabs.length; k++) if (!NAV.stepHidden(tabLabel(tabs[k]))) { go("step-" + (k + 1)); return; }
        for (k = ai - 1; k >= 0; k--) if (!NAV.stepHidden(tabLabel(tabs[k]))) { go("step-" + (k + 1)); return; }
      }
    }
    var label = act;
    NAV.HIRING_MANAGER.forEach(function (x) { if (MODE === "employer" && x.id === act) label = x.label; });
    if (MODE === "employee") {
      var i = parseInt(act.replace(/\D/g, ""), 10);
      label = act === "help" ? "Message Management" : i ? tabLabel(tabs[i - 1]) : "Onboarding";
    }
    var crumb = (MODE === "employer" ? "HIRING / " : "ONBOARDING / ") + String(label || "").toUpperCase();
    if (MODE === "employee" && /^onboarding$/i.test(String(label || "").trim())) crumb = "ONBOARDING";
    var bar = MODE === "employer" ? $(".tf-root .main > .topbar") : $(".tc-main > .tc-top");
    if (bar && bar.getAttribute("data-d1-crumb") !== crumb) bar.setAttribute("data-d1-crumb", crumb);

    /* Dashboard greets by name, like the Training hub. */
    if (MODE === "employer") {
      var t = $(".tf-root .content .page-title");
      if (t) {
        var want = act === "Dashboard" ? "Hi " + firstName() + " 👋" : "";
        if (want && t.getAttribute("data-d1-title") !== want) t.setAttribute("data-d1-title", want);
        if (!want && t.hasAttribute("data-d1-title")) t.removeAttribute("data-d1-title");
      }
    }
    if (MODE === "employer") { accountCard(); repairTeamIfNeeded(); }
    phoneWheel();
    if (location.hash !== "#" + NAV.slug(act) && act) {
      try { history.replaceState(null, "", "#" + NAV.slug(act)); } catch (e) {}
    }
  }
  function schedule() { if (!raf) raf = requestAnimationFrame(sync); }

  /* ---- v32: employer tools ------------------------------------------- */
  function api(payload) {
    var tok = window.dmIdToken ? window.dmIdToken() : Promise.resolve(null);
    return Promise.resolve(tok).then(function (t) {
      return fetch("/.netlify/functions/hiring-accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + (t || "") },
        body: JSON.stringify(payload)
      });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (b) { b.httpOk = r.ok; return b; });
    }).catch(function () { return { httpOk: false, error: "Couldn't reach the server. Check your connection." }; });
  }

  /* Live sync fails when this account's teams/{teamId} record is missing.
     Recreate it (server side, checked) once, then press TeamFlow's own retry. */
  var repairTried = false;
  function repairTeamIfNeeded() {
    if (repairTried) return;
    var pill = $(".tf-root .cloud-pill.error");
    if (!pill) return;
    var why = (pill.getAttribute("title") || "") + " " + (document.body.textContent.indexOf("there is no teams/") >= 0 ? "noteam" : "");
    if (!/noteam|there is no teams\//.test(why)) return;
    repairTried = true;
    api({ op: "repair-team" }).then(function (r) {
      if (!r || !r.ok) { console.warn("[d1] team repair:", r && r.error); return; }
      var p = $(".tf-root .cloud-pill");
      if (p && !p.classList.contains("live")) p.click();
    });
  }

  /* "Create login" card under the Team ID card, matching Training's New Hires. */
  function accountCard() {
    var anchor = $(".tf-root .content > .dash-teamid");
    var card = document.getElementById("d1-hire-acct");
    if (!anchor) { if (card) card.remove(); return; }
    if (card && card.previousElementSibling === anchor) return;
    if (card) { anchor.parentNode.insertBefore(card, anchor.nextSibling); return; }
    card = document.createElement("section");
    card.id = "d1-hire-acct";
    card.className = "d1a-panel";
    card.innerHTML =
      '<header><h3>Create login</h3><span class="d1a-pill">Team access</span></header><div class="d1a-pad">' +
      '<p class="d1a-intro">Create a Hiring account for someone on your team. Employees open the onboarding portal; managers open this hiring workspace.</p>' +
      '<form id="d1a-form" autocomplete="off" novalidate><fieldset><div class="d1a-grid">' +
        '<div class="d1a-field"><label for="d1a-first">First name</label><input id="d1a-first" autocomplete="given-name" maxlength="100" required></div>' +
        '<div class="d1a-field"><label for="d1a-last">Last name</label><input id="d1a-last" autocomplete="family-name" maxlength="100" required></div>' +
        '<div class="d1a-field"><label for="d1a-email">Email</label><input id="d1a-email" type="email" autocomplete="off" maxlength="254" required></div>' +
        '<div class="d1a-field"><label for="d1a-role">Login as</label><select id="d1a-role"><option value="employee">Employee</option><option value="manager">Manager</option></select></div>' +
        '<div class="d1a-field d1a-pw"><label for="d1a-password">Password</label><div class="d1a-pwrow"><input id="d1a-password" type="password" autocomplete="new-password" minlength="6" maxlength="128" required>' +
          '<button type="button" class="d1a-btn ghost" id="d1a-show" aria-pressed="false">Show</button></div>' +
          '<p class="d1a-help">At least 6 characters. Your project\u2019s password policy also applies.</p></div>' +
      '</div><button type="submit" class="d1a-btn" id="d1a-create">Create account</button></fieldset></form>' +
      '<div class="d1a-result" id="d1a-result" role="status" aria-live="polite" hidden></div></div>';
    anchor.parentNode.insertBefore(card, anchor.nextSibling);
    var f = card.querySelector("form"), out = card.querySelector("#d1a-result"), btn = card.querySelector("#d1a-create");
    var pw = card.querySelector("#d1a-password");
    card.querySelector("#d1a-show").onclick = function () {
      var h = pw.type === "password"; pw.type = h ? "text" : "password";
      this.textContent = h ? "Hide" : "Show"; this.setAttribute("aria-pressed", String(h));
    };
    function show(kind, html) { out.hidden = false; out.className = "d1a-result " + kind; out.innerHTML = html; }
    f.onsubmit = function (e) {
      e.preventDefault();
      var v = function (id) { return card.querySelector(id).value.trim(); };
      var data = { op: "create", firstName: v("#d1a-first"), lastName: v("#d1a-last"), email: v("#d1a-email"),
                   password: pw.value, role: card.querySelector("#d1a-role").value };
      if (!data.firstName) return show("error", "Enter a first name.");
      if (!data.lastName) return show("error", "Enter a last name.");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) return show("error", "Enter a valid email address.");
      if (data.password.length < 6) return show("error", "Password must be at least 6 characters.");
      btn.disabled = true; btn.textContent = "Creating\u2026"; out.hidden = true;
      api(data).then(function (r) {
        btn.disabled = false; btn.textContent = "Create account";
        if (!r || !r.ok) return show("error", NAV.esc((r && r.error) || "Couldn't create the login. Try again."));
        show("success", "<b>" + NAV.esc(r.name) + "</b> can now sign in at <b>dialed1n.com</b> with <b>" + NAV.esc(r.email) +
          "</b> as " + (r.role === "manager" ? "a Hiring manager" : "an employee (onboarding portal)") +
          ". Share the password with them privately." + (r.role === "employee" ? " They\u2019re already in New Hires." : ""));
        f.reset(); pw.type = "password"; card.querySelector("#d1a-show").textContent = "Show";
      });
    };
  }

  /* ---- boot ---------------------------------------------------------- */
  function mount() {
    if (top) return;
    document.body.classList.add("d1-shell", "d1-" + MODE);
    top = document.createElement("header");
    top.className = "d1-top";
    rail = document.createElement("aside");
    rail.className = "d1-rail";
    rail.setAttribute("aria-label", "Dialed1n sections");
    document.body.insertBefore(rail, document.body.firstChild);
    document.body.insertBefore(top, document.body.firstChild);
    paintTop();
    paintRail();

    var root = document.getElementById("root") || document.body;
    new MutationObserver(schedule).observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"], characterData: true });

    /* Honour a deep link (#tasks) once the app has drawn its tabs. */
    var want = fromHash(), tries = 0;
    if (want) {
      var iv = setInterval(function () {
        if (++tries > 100) { clearInterval(iv); return; }
        if (!origTabs().length) return;
        clearInterval(iv);
        if (want === "help") { var h = $(".tc-help"); if (h) h.click(); }
        else go(want);
        schedule();
      }, 100);
    }
    window.addEventListener("hashchange", function () { var w = fromHash(); if (w && w !== activeId()) go(w); });
    schedule();
  }

  /* v40: Esc closes the Questions details panel. */
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape" || MODE !== "employer" || document.getElementById("d1-unlock")) return;
    var x = $(".tq-drawer .tq-dh button");
    if (x) x.click();
  });

  window.addEventListener("dm-profile", function (e) {
    profile = (e && e.detail) || window.__dmProfile || profile;
    if (top) paintTop();
    if (rail) { lastKey = ""; schedule(); }   /* v49: Message Management depends on the company */
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();
