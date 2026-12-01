/* ===========================================================================
   d1-nav.js — the shared Dialed1n sidebar: "Training" and "Hiring" groups.

   One file, used by every signed-in page so the sidebar is identical
   everywhere:
     /training/manager.html      Training ▾ (manager tools)   Hiring ▸
     /training/index.html        Training ▾ (practice)        Onboarding ▸
     /hiring/employer/           Training ▸                   Hiring ▾ (TeamFlow)
     /hiring/employee/           Training ▸                   Onboarding ▾

   Plain script, no imports, no network. Exposes window.D1Nav.
   ========================================================================= */
(function () {
  "use strict";

  var P = 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';
  function svg(d) { return '<svg viewBox="0 0 24 24" ' + P + ' aria-hidden="true">' + d + '</svg>'; }

  var I = {
    cap:      svg('<path d="M22 9 12 4 2 9l10 5 10-5Z"/><path d="M6 11.2V16c0 1.4 2.7 3 6 3s6-1.6 6-3v-4.8"/><path d="M22 9v6"/>'),
    headset:  svg('<path d="M3 14v-2a9 9 0 0 1 18 0v2"/><path d="M21 15a2 2 0 0 1-2 2h-1v-6h1a2 2 0 0 1 2 2Z"/><path d="M3 15a2 2 0 0 0 2 2h1v-6H5a2 2 0 0 0-2 2Z"/>'),
    people:   svg('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9"/><path d="M16 3.1a4 4 0 0 1 0 7.8"/>'),
    home:     svg('<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1Z"/>'),
    square:   svg('<rect x="4" y="4" width="16" height="16" rx="2.5"/>'),
    user:     svg('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
    userPlus: svg('<circle cx="10" cy="8" r="4"/><path d="M2 21a8 8 0 0 1 13.3-6"/><path d="M19 15v6M16 18h6"/>'),
    file:     svg('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h6"/>'),
    target:   svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/>'),
    calendar: svg('<rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>'),
    clip:     svg('<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="M9 10h6M9 14h6M9 18h3"/>'),
    check:    svg('<rect x="3" y="3" width="18" height="18" rx="3"/><path d="m8 12 3 3 5-6"/>'),
    zap:      svg('<path d="M13 2 4 14h7l-1 8 9-12h-7Z"/>'),
    phone:    svg('<path d="M22 16.9v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7l.5 3a2 2 0 0 1-.6 1.8L7 10.2a16 16 0 0 0 6.8 6.8l1.7-2a2 2 0 0 1 1.8-.6l3 .5a2 2 0 0 1 1.7 2Z"/>'),
    chat:     svg('<path d="M21 11.5a8.4 8.4 0 0 1-9 8.5 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7A8.5 8.5 0 1 1 21 11.5Z"/>'),
    book:     svg('<path d="M12 7c-2.8-2.3-6.6-2.5-10-1.5v14c3.4-1 7.2-.8 10 1.5 2.8-2.3 6.6-2.5 10-1.5v-14c-3.4-1-7.2-.8-10 1.5Z"/><path d="M12 7v14"/>'),
    help:     svg('<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>'),
    chevDown: svg('<path d="m6 9 6 6 6-6"/>'),
    num:      function (n) { return '<span class="d1-num">' + n + '</span>'; }
  };

  var LOCK = svg('<rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>');

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  /* ---- the menus ------------------------------------------------------ */

  var TRAINING_MANAGER = [
    { id: "dash",    label: "Dashboard",         icon: "home",    href: "/training/manager.html#dash" },
    { id: "content", label: "Training",          icon: "square",  href: "/training/manager.html#content" },
    { id: "subs",    label: "Agent Submissions", icon: "headset", href: "/training/manager.html#subs" },
    { id: "hires",   label: "New Hires",         icon: "user",    href: "/training/manager.html#hires" }
  ];
  var TRAINING_EMPLOYEE = [
    { id: "calling",    label: "Calling",    icon: "phone", href: "/training/index.html#calling" },
    { id: "objections", label: "Objections", icon: "chat",  href: "/training/index.html#objections" },
    { id: "scenarios",  label: "Scenarios",  icon: "book",  href: "/training/index.html#scenarios" }
  ];
  /* Labels match TeamFlow's own tab names exactly — the hiring page clicks
     the (hidden) TeamFlow tab with the same text. */
  var HIRING_MANAGER = [
    { id: "Dashboard", label: "Dashboard", icon: "home" },
    { id: "New Hires", label: "Onboarding", icon: "userPlus" },
    { id: "Documents", label: "Documents", icon: "file" },
    { id: "Chief Aim", label: "Chief Aim", icon: "target", hidden: true },   /* now under Calendar */
    { id: "Notes",     label: "Calendar",  icon: "calendar" },
    { id: "Tasks",     label: "Questions", icon: "check" },
    { id: "DirectMe",  label: "DirectMe",  icon: "zap" }
  ].map(function (x) { x.href = "/hiring/employer/#" + slug(x.id); return x; });
  /* Default onboarding steps. The employee portal page replaces these with
     the live step names from the portal itself (they can be white-labelled). */
  var ONBOARDING_STEPS = ["Onboarding", "Switch Uplines", "Messages", "Managers",
    "Carrier onboarding", "Check RTS", "Join training", "Start working"];
  /* v42: steps removed from the employee sidebar (matched by name). */
  var HIDDEN_STEPS = ["switch uplines", "managers", "carrier onboarding", "check rts",
    /* v49: removed from the employee sidebar too */
    "join training", "start working"];
  function stepHidden(name) { return HIDDEN_STEPS.indexOf(String(name || "").trim().toLowerCase()) !== -1; }
  /* v49: "Message Management" opens the portal's Need Help page (questions /
     messages to management). It is the same page as the "Need help?" card. */
  function onboardingItems(names, messageMgmt) {
    var shown = 0;
    var items = (names || ONBOARDING_STEPS).map(function (n, i) {
      if (stepHidden(n)) return null;
      shown++;
      return { id: "step-" + (i + 1), label: n, num: shown, href: "/hiring/employee/#step-" + (i + 1) };
    }).filter(Boolean);
    if (messageMgmt) items.push({ id: "help", label: "Message Management", num: shown + 1, href: "/hiring/employee/#help" });
    return items;
  }

  function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }

  /* ---- markup --------------------------------------------------------- */

  /* cfg: {
       role: "manager" | "employee",
       current: "training" | "hiring",        which group this page belongs to
       active: item id that is on,
       open: "training" | "hiring" | null     (defaults to current; null collapses all)
       counts: {itemId: n},
       onboardingSteps: [names]               employee only
       messageMgmt: false                     employee: leave out "Message Management"
       training: false                        business has no Training add-on: hide that group
       help: {href} or {action:true}
     } */
  function groups(cfg) {
    var mgr = cfg.role !== "employee";
    var list = [
      { id: "training", label: "Training", icon: cfg.current === "training" ? "cap" : "headset",
        style: "boxed", items: mgr ? TRAINING_MANAGER : TRAINING_EMPLOYEE },
      { id: "hiring", label: "Onboarding", icon: "people",
        style: "tree", items: mgr ? HIRING_MANAGER : onboardingItems(cfg.onboardingSteps, cfg.messageMgmt !== false) }
    ];
    /* v59: employees see Onboarding first; manager navigation is unchanged. */
    if (!mgr) list.reverse();
    /* cfg.training === false: this business doesn't include the Training
       add-on, so only the Hiring / Onboarding section is shown. */
    return list.filter(function (g) {
      return g.id === "training" ? cfg.training !== false : cfg.onboarding !== false;
    });
  }

  function html(cfg) {
    var open = cfg.open === undefined ? cfg.current : cfg.open;
    var out = '<div class="d1nav" data-current="' + esc(cfg.current) + '" data-role="' + (cfg.role === "employee" ? "employee" : "manager") + '">';
    groups(cfg).forEach(function (g) {
      var isOpen = g.id === open, isCur = g.id === cfg.current;
      out += '<div class="d1g d1g-' + g.style + (isOpen ? " open" : "") + (isCur ? " current" : "") + '" data-group="' + g.id + '">' +
        '<button type="button" class="d1g-head" aria-expanded="' + isOpen + '" aria-controls="d1g-' + g.id + '">' +
          '<span class="d1g-ic">' + I[g.icon] + '</span><span class="d1g-label">' + esc(g.label) + '</span>' +
          '<span class="d1g-chev">' + I.chevDown + '</span></button>' +
        /* Shown only while this workspace isn't unlocked (d1-access.js). */
        '<button type="button" class="d1g-lock"><span class="d1g-lock-ic">' + LOCK + '</span><span>' +
          esc(g.label) + ' workspace requires a separate login.</span></button>' +
        '<div class="d1g-items" id="d1g-' + g.id + '" role="list">' +
        g.items.filter(function (it) { return !it.hidden; }).map(function (it) {
          var on = isCur && it.id === cfg.active;
          var n = cfg.counts && cfg.counts[it.id];
          var ic = it.num ? I.num(it.num) : I[it.icon];
          return '<a role="listitem" class="d1i' + (on ? " on" : "") + '" href="' + esc(it.href) + '" data-item="' + esc(it.id) + '"' +
            (on ? ' aria-current="page"' : '') + '><span class="d1i-ic">' + ic + '</span><span class="d1i-label">' +
            esc(it.label) + '</span>' + (n ? '<span class="d1-cnt">' + n + '</span>' : '') + '</a>';
        }).join("") +
        '</div></div>';
    });
    var help = cfg.help || { href: "/#contact" };
    out += '<a class="d1help" ' + (help.action ? 'href="#" data-help="1"' : 'href="' + esc(help.href) + '" target="_blank" rel="noopener"') + '>' +
      '<span class="d1help-ic">' + I.help + '</span><span><b>Need help?</b><small>Visit our Help Center</small></span></a>';
    return out + '</div>';
  }

  /* Wire the group toggles (accordion) and the item clicks.
     onItem(groupId, itemId, event) may return true to say "handled here"
     (same-page navigation); otherwise the link's href is followed. */
  function unlockFor(g, href) {
    if (!window.D1Access) return false;
    window.D1Access.unlock(g.getAttribute("data-group"), href || "",
      (g.querySelector(".d1g-label") || {}).textContent || "");
    return true;
  }

  function bind(root, onItem, onHelp) {
    if (!root) return;
    Array.prototype.forEach.call(root.querySelectorAll(".d1g-lock"), function (b) {
      b.onclick = function () { unlockFor(b.parentNode); };
    });
    Array.prototype.forEach.call(root.querySelectorAll(".d1g-head"), function (h) {
      h.onclick = function () {
        var g = h.parentNode, willOpen = !g.classList.contains("open");
        if (g.classList.contains("locked") && willOpen) unlockFor(g);
        Array.prototype.forEach.call(root.querySelectorAll(".d1g"), function (o) {
          o.classList.remove("open");
          o.querySelector(".d1g-head").setAttribute("aria-expanded", "false");
        });
        if (willOpen) { g.classList.add("open"); h.setAttribute("aria-expanded", "true"); }
      };
    });
    Array.prototype.forEach.call(root.querySelectorAll(".d1i"), function (a) {
      a.onclick = function (e) {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;   /* new tab */
        var gEl = a.closest(".d1g"), g = gEl.getAttribute("data-group");
        if (gEl.classList.contains("locked")) { e.preventDefault(); unlockFor(gEl, a.getAttribute("href")); return; }
        if (onItem && onItem(g, a.getAttribute("data-item"), e) === true) e.preventDefault();
      };
    });
    var hb = root.querySelector("[data-help]");
    if (hb) hb.onclick = function (e) { e.preventDefault(); if (onHelp) onHelp(); };
    if (window.D1Access) window.D1Access.attach(root);
  }

  function setLocked(root, groupId, locked) {
    var g = root && root.querySelector('.d1g[data-group="' + groupId + '"]');
    if (g) g.classList.toggle("locked", !!locked);
  }

  /* Move the "on" highlight without re-rendering. */
  function setActive(root, groupId, itemId) {
    if (!root) return;
    Array.prototype.forEach.call(root.querySelectorAll(".d1i"), function (a) {
      var on = a.closest(".d1g").getAttribute("data-group") === groupId && a.getAttribute("data-item") === itemId;
      a.classList.toggle("on", on);
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
  }

  window.D1Nav = { stepHidden: stepHidden, html: html, bind: bind, setActive: setActive, setLocked: setLocked, icons: I, slug: slug, esc: esc,
                   HIRING_MANAGER: HIRING_MANAGER, ONBOARDING_STEPS: ONBOARDING_STEPS };
})();
