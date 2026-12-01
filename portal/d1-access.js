/* ===========================================================================
   d1-access.js — which workspaces this person has unlocked, and the
   "Unlock Hiring / Training Workspace" box.

   Training (ai-training-12b27) and Hiring (directme-d5216) are separate
   products with separate logins:
     · bought Training only  → a Training login; Hiring shows locked
     · bought Hiring only    → a Hiring login;   Training shows locked
     · bought both           → the same email + password in both, so one
                               sign-in on dialed1n.com opens everything
   A locked group can be unlocked in place with that workspace's own login.

   Talks to the other workspace through a hidden same-origin frame
   (/hiring/sso.html or /training/sso.html). Plain script; needs d1-nav.js.
   Exposes window.D1Access.
   ========================================================================= */
(function () {
  "use strict";

  var BRIDGE = { hiring: "/hiring/sso.html?v=60", training: "/training/sso.html?v=60" };
  var NAME = { hiring: "Hiring", training: "Training" };
  var frames = {}, statusP = {}, seq = 0;

  function bridge(ws) {
    if (frames[ws]) return frames[ws];
    frames[ws] = new Promise(function (resolve, reject) {
      var f = document.createElement("iframe");
      f.src = BRIDGE[ws];
      f.title = NAME[ws] + " sign-in";
      f.setAttribute("aria-hidden", "true");
      f.tabIndex = -1;
      f.style.cssText = "position:absolute;width:1px;height:1px;border:0;left:-9999px;top:-9999px";
      var t = setTimeout(function () { frames[ws] = null; reject(new Error("timeout")); }, 12000);
      window.addEventListener("message", function ready(e) {
        if (e.origin !== location.origin || e.source !== f.contentWindow || !e.data || e.data.type !== "d1-sso-ready") return;
        window.removeEventListener("message", ready);
        clearTimeout(t);
        resolve(f.contentWindow);
      });
      (document.body || document.documentElement).appendChild(f);
    });
    return frames[ws];
  }

  function call(ws, op, data) {
    return bridge(ws).then(function (w) {
      var id = "a" + (++seq);
      return new Promise(function (resolve) {
        var t = setTimeout(function () { window.removeEventListener("message", on); resolve({ ok: false, code: "timeout" }); }, 15000);
        function on(e) {
          if (e.origin !== location.origin || e.source !== w || !e.data || e.data.type !== "d1-sso-reply" || e.data.id !== id) return;
          window.removeEventListener("message", on);
          clearTimeout(t);
          resolve(e.data);
        }
        window.addEventListener("message", on);
        w.postMessage(Object.assign({ type: "d1-sso", id: id, op: op }, data || {}), location.origin);
      });
    }).catch(function () { return { ok: false, code: "unavailable" }; });
  }

  /* Cached per page: {ok, role, staff, code}. "unavailable" (bridge didn't
     load) is treated as unlocked so a slow network never locks anyone out —
     the workspace's own page still checks properly. */
  function status(ws) {
    if (!statusP[ws]) statusP[ws] = call(ws, "status");
    return statusP[ws];
  }

  /* Where to land once a workspace opens, given what was clicked. */
  function destination(ws, href, info) {
    var to = href || (ws === "hiring" ? "/hiring/employer/" : "/training/manager.html");
    if (ws === "hiring" && info.admin) return "/hiring/";
    if (ws === "hiring") {
      if (info.role === "employee" && to.indexOf("/hiring/employer/") === 0) to = "/hiring/employee/";
      if (info.role !== "employee" && to.indexOf("/hiring/employee/") === 0) to = "/hiring/employer/";
    } else {
      if (info.staff && to.indexOf("/training/index.html") === 0) to = "/training/manager.html";
      if (!info.staff && to.indexOf("/training/manager.html") === 0) to = "/training/index.html";
    }
    return to;
  }

  /* ---- the unlock box ------------------------------------------------- */
  var I = (window.D1Nav && window.D1Nav.icons) || {};
  var LOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
  var MAIL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>';
  var EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.8-7 10-7 10 7 10 7-3.8 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>';
  var MSG = {
    "auth/invalid-credential": "That email and password didn't work for {W}.",
    "auth/wrong-password": "That email and password didn't work for {W}.",
    "auth/user-not-found": "That email and password didn't work for {W}.",
    "auth/invalid-email": "That doesn't look like a valid email address.",
    "auth/too-many-requests": "Too many attempts. Wait a few minutes and try again.",
    "auth/network-request-failed": "Couldn't reach the server. Check your connection.",
    "auth/user-disabled": "This {W} account has been disabled.",
    noprofile: "That login works, but it has no {W} profile yet. Ask your administrator.",
    norole: "That login works, but no {W} role is assigned yet. Ask your administrator.",
    noteam: "That login isn't attached to a company in {W} yet. Ask your administrator.",
    disabled: "This {W} account has been switched off.",
    unavailable: "{W} sign-in couldn't load. Reload the page and try again.",
    othercompany: "That {W} login belongs to a different company than the account you're signed in with here. Use the {W} login for this company, or ask your administrator to move it.",
    "no-addon": "This business doesn't include Training. Ask your administrator to enable the Training add-on under Companies.",
    "profile-unreadable": "The {W} profile could not be read. Check Firebase permissions and try again.",
    "auth/custom-token-mismatch": "Training sign-in token belongs to the wrong Firebase project. Ask your administrator to check TRAINING_FIREBASE_SERVICE_ACCOUNT.",
    "auth/invalid-custom-token": "Training sign-in token was rejected. Ask your administrator to check the Training service account.",
    "addon-failed": "Training could not connect. Retry or ask your administrator to check the Netlify Training add-on function.",
    timeout: "{W} sign-in is taking too long. Try again."
  };

  function unlock(ws, href, label) {
    var old = document.getElementById("d1-unlock");
    /* Already open for this workspace: keep it (and what's been typed). */
    if (old && old.getAttribute("data-ws") === ws) { var f0 = old.querySelector("input"); if (f0) f0.focus(); return; }
    if (old) old.remove();
    var W = String(label || NAME[ws]).trim(), last = document.activeElement;
    var box = document.createElement("div");
    box.id = "d1-unlock";
    box.setAttribute("data-ws", ws);
    box.className = "d1u-back";
    box.innerHTML =
      '<form class="d1u" role="dialog" aria-modal="true" aria-labelledby="d1u-title" novalidate>' +
        '<button type="button" class="d1u-x" aria-label="Close">&times;</button>' +
        '<div class="d1u-ic">' + (ws === "training" ? (I.cap || LOCK) : LOCK) + '</div>' +
        '<h2 id="d1u-title">Unlock ' + W + ' Workspace</h2>' +
        '<p class="d1u-sub">Enter your ' + W.toLowerCase() + ' login to unlock the ' + W.toLowerCase() + ' workspace.</p>' +
        '<label for="d1u-email">' + W + ' email</label>' +
        '<div class="d1u-field"><span>' + MAIL + '</span><input id="d1u-email" type="email" autocomplete="username" inputmode="email" placeholder="Enter your ' + W.toLowerCase() + ' email" required></div>' +
        '<label for="d1u-pw">Password</label>' +
        '<div class="d1u-field"><span>' + LOCK + '</span><input id="d1u-pw" type="password" autocomplete="current-password" placeholder="Enter your password" required>' +
          '<button type="button" class="d1u-peek" aria-label="Show password">' + EYE + '</button></div>' +
        '<div class="d1u-msg" role="alert"></div>' +
        '<button type="submit" class="d1u-go">Continue to ' + W + ' <span aria-hidden="true">&rarr;</span></button>' +
        '<div class="d1u-foot">' + LOCK + ' Separate ' + W.toLowerCase() + ' login</div>' +
      '</form>';
    document.body.appendChild(box);
    var form = box.querySelector("form"), email = box.querySelector("#d1u-email"),
        pw = box.querySelector("#d1u-pw"), msg = box.querySelector(".d1u-msg"), go = box.querySelector(".d1u-go");
    function close() { box.remove(); document.removeEventListener("keydown", key); try { last && last.focus(); } catch (e) {} }
    function key(e) { if (e.key === "Escape") close(); }
    document.addEventListener("keydown", key);
    box.addEventListener("mousedown", function (e) { if (e.target === box) close(); });
    box.querySelector(".d1u-x").onclick = close;
    box.querySelector(".d1u-peek").onclick = function () {
      var h = pw.type === "password"; pw.type = h ? "text" : "password";
      this.setAttribute("aria-label", h ? "Hide password" : "Show password");
    };
    bridge(ws).catch(function () {});          /* warm up while they type */
    /* v39: each workspace remembers its own email (never the password), so
       the box starts with the Hiring email for Hiring and the Training email
       for Training. Chrome then fills the password saved for that email. */
    var KEY = "d1_login_email_" + ws, saved = "";
    try { saved = localStorage.getItem(KEY) || ""; } catch (e) {}
    form.setAttribute("name", "d1-" + ws + "-login");
    form.setAttribute("action", "/" + ws + "/");
    email.setAttribute("name", ws + "-email");
    pw.setAttribute("name", ws + "-password");
    if (saved) email.value = saved;
    (saved ? pw : email).focus();   /* now, not later: never move the cursor once someone is typing */
    /* v51: the remembered email can belong to whoever used this browser
       before (it showed 1example@gmail.com to a signed-in manager). The
       person signed in to the other workspace is who this box is for, so
       their email wins, unless someone has already started typing. */
    var shown = email.value, otherWs = ws === "hiring" ? "training" : "hiring";
    if (window.D1Session) window.D1Session.emailFor(otherWs).then(function (mine) {
      if (!mine || email.value !== shown) return;
      if (email.value.trim().toLowerCase() === mine) return;
      email.value = mine;
      if (document.activeElement === email || document.activeElement === pw || document.activeElement === document.body) pw.focus();
    }).catch(function () {});
    /* v51: a Hiring login with Training needs no Training password: the
       add-on opens it. Ask now, before anything is typed, so the box either
       opens Training straight away or says why it can't (not ticked in the
       admin portal, not set up on Netlify, another company's login). */
    if (ws === "training" && typeof window.dmIdToken === "function") {
      go.disabled = true; go.firstChild.textContent = "Checking Training access… ";
      addon(true).then(function (a) {
      if (!document.body.contains(box)) return;
      if (a && a.ok) {
        msg.textContent = ""; go.disabled = true; go.firstChild.textContent = W + " unlocked \u2713 ";
        location.href = destination(ws, href, a);
        return;
      }
      go.disabled = false; go.firstChild.textContent = "Continue to " + W + " ";
      if (!a) return;
      if (a.code === "no-addon") msg.textContent = MSG["no-addon"];
      else msg.textContent = a.error || (MSG[a.code] || MSG["addon-failed"]).replace(/\{W\}/g, W);
    }).catch(function () { go.disabled = false; go.firstChild.textContent = "Continue to " + W + " "; msg.textContent = MSG["addon-failed"]; });
    }
    form.onsubmit = function (e) {
      e.preventDefault();
      if (go.disabled) return;
      msg.textContent = "";
      if (!email.value.trim() && !(ws === "training" && typeof window.dmIdToken === "function")) { email.focus(); msg.textContent = "Enter your " + W.toLowerCase() + " email."; return; }
      if (!pw.value && !(ws === "training" && typeof window.dmIdToken === "function")) { pw.focus(); msg.textContent = "Enter your password."; return; }
      go.disabled = true; go.firstChild.textContent = "Unlocking… ";
      /* v51: one person per browser. The other workspace is already signed in
         as someone; unlocking this one with a different email would leave two
         people signed in at once. */
      var other = ws === "hiring" ? "training" : "hiring";
      var mineP = window.D1Session ? window.D1Session.emailFor(other) : Promise.resolve("");
      mineP.then(function (mine) {
        var typed = email.value.trim().toLowerCase();
        if (mine && typed && mine !== typed) {
          go.disabled = false; go.firstChild.textContent = "Continue to " + W + " ";
          msg.textContent = "Use the same email you're signed in with (" + mine + "). To use a different account, log out first.";
          email.focus();
          return { skip: true };
        }
        if (ws === "training" && typeof window.dmIdToken === "function") {
          return addon(true).then(function (a) {
            if (a && a.ok) return Object.assign({}, a, {viaAddon: true});
            // Only a separate Training account should need a separate password.
            if (a && a.code === "no-addon" && pw.value) return call(ws, "password", {email: email.value.trim(), password: pw.value, remember: true}).then(function (r) { return r && r.ok ? r : a; });
            return a || {ok:false, code:"addon-failed"};
          });
        }
        return call(ws, "password", { email: email.value.trim(), password: pw.value, remember: true });
      }).then(function (r) {
        if (r && r.skip) return r;
        if (r && r.ok) return otherCompany(ws, r).then(function (other) {
          if (!other) return r;
          return call(ws, "signout").then(function () { statusP[ws] = Promise.resolve({ ok: false, code: "othercompany" }); return { ok: false, code: "othercompany" }; });
        });
        return r;
      }).then(function (r) {
        if (r && r.skip) return;
        if (r && r.ok) {
          statusP[ws] = Promise.resolve(r);
          var em = email.value.trim();
          try { localStorage.setItem(KEY, em); } catch (e) {}
          go.firstChild.textContent = W + " unlocked \u2713 ";
          /* Ask the browser to save THIS login (Chrome shows "Save password?"),
             so it's offered next time instead of the other workspace's. */
          var saveP = Promise.resolve();
          try {
            if (!r.viaAddon && window.PasswordCredential && navigator.credentials && navigator.credentials.store)
              saveP = navigator.credentials.store(new window.PasswordCredential({ id: em, password: pw.value, name: em + " (" + W + ")" }));
          } catch (e) {}
          var dest = destination(ws, href, r);
          Promise.race([saveP.catch(function () {}), new Promise(function (res) { setTimeout(res, 1500); })])
            .then(function () { location.href = dest; });
          return;
        }
        go.disabled = false; go.firstChild.textContent = "Continue to " + W + " ";
        msg.textContent = (r && r.code !== "no-addon" && r.error) ? r.error : (MSG[r && r.code] || "Couldn't sign in to {W}. Try again.").replace(/\{W\}/g, W);
        pw.select();
      });
    };
  }

  /* Mark the group that isn't this page's own workspace as locked or open.
     Called by D1Nav.bind() after every sidebar render. */
  function attach(root) {
    if (!root) return;
    var nav = root.querySelector(".d1nav");
    var current = nav && nav.getAttribute("data-current");
    ["training", "hiring"].forEach(function (ws) {
      if (ws === current) return;
      if (!root.querySelector('.d1g[data-group="' + ws + '"]')) return;
      status(ws).then(function (r) {
        return otherCompany(ws, r).then(function (other) {
          if (!other) return r;
          statusP[ws] = Promise.resolve({ ok: false, code: "othercompany" });
          return call(ws, "signout").then(function () { return { ok: false, code: "othercompany" }; });
        });
      }).then(function (r) {
        var locked = !!(r && !r.ok && r.code !== "unavailable" && r.code !== "timeout");
        if (window.D1Nav) window.D1Nav.setLocked(root, ws, locked);
        /* Hiring account with the Training add-on: open Training silently. */
        if (locked && ws === "training") addon().then(function (a) {
          if (a && a.ok && window.D1Nav) window.D1Nav.setLocked(root, ws, false);
        });
      });
    });
  }

  /* v51: Training and Hiring must be the same company. Training shows the
     calls of whatever company its login belongs to, so a Training login
     from another company showed that company's calls (Jordan, Troy) next to
     a brand-new team in Hiring. `r` is the other workspace's status; this
     page's own workspace is asked through its bridge. Admins have no team
     and are never compared. */
  function tkey(x) { return String(x == null ? "" : x).trim().toUpperCase(); }
  function otherCompany(ws, r) {
    if (!r || !r.ok || r.admin || !r.teamId) return Promise.resolve(false);
    var mine = ws === "hiring" ? "training" : "hiring";
    return status(mine).then(function (m) {
      return !!(m && m.ok && !m.admin && m.teamId && tkey(m.teamId) !== tkey(r.teamId));
    }).catch(function () { return false; });
  }

  /* Training add-on (Hiring pages only — they hold the Hiring session). */
  var addonP = null, addonOk = false, addonPending = false;
  function addon(force) {
    if (addonP && (addonPending || addonOk || !force)) return addonP;
    if (typeof window.dmIdToken !== "function") return (addonP = Promise.resolve({ ok: false, code: "no-hiring" }));
    addonPending = true;
    addonP = Promise.resolve(window.dmIdToken(true)).then(function (t) {
      if (!t) return { ok: false, code: "signedout", error: "Your Hiring session expired. Sign in again." };
      return fetch("/.netlify/functions/training-addon", { method: "POST",
        headers: { Authorization: "Bearer " + t, "Content-Type": "application/json" }, body: "{}" })
        .then(function (r) { return r.json().catch(function () { return {}; }); });
    }).then(function (b) {
      /* v51: keep why it was refused, so the unlock box can say it. */
      if (!b || !b.token) return { ok: false, code: (b && b.code) || "addon-failed", error: (b && b.error) || "" };
      return call("training", "custom", { token: b.token }).then(function (r) {
        if (!r || !r.ok) return r || {ok:false, code:"addon-failed"};
        return otherCompany("training", r).then(function (other) {
          if (other) return call("training", "signout").then(function () { return {ok:false, code:"othercompany"}; });
          statusP.training = Promise.resolve(r); addonOk = true; return r;
        });
      });
    }).catch(function () { return { ok: false, code: "addon-failed" }; }).then(function (r) { addonPending = false; return r; });
    return addonP;
  }

  function trainingPolicy(me) {
    return status("hiring").then(function (h) {
      var same = h && h.ok && !h.admin && me && me.email && h.email &&
        String(me.email).trim().toLowerCase() === String(h.email).trim().toLowerCase() &&
        tkey(me.teamId) && tkey(me.teamId) === tkey(h.teamId);
      if (same) return { training: h.trainingAddon === true, onboarding: h.onboardingAddon !== false, hiringSession: true };
      if (h && h.ok && h.admin && me && me.role === "admin") return { training: true, onboarding: true };
      // No matching Hiring session: the server checks the Training token and
      // its own profile's Team ID, never a team supplied by the browser.
      return call("training", "idtoken").then(function (r) {
        if (!r || !r.ok) throw Error("No Training session");
        return fetch("/.netlify/functions/training-addon", {method:"POST",
          headers:{Authorization:"Bearer " + r.token, "Content-Type":"application/json"},
          body:JSON.stringify({op:"training-policy"})});
      }).then(function (r) {
        if (!r.ok) throw Error("Could not verify company add-ons");
        return r.json();
      }).then(function (p) {
        if (!p || p.ok !== true || typeof p.training !== "boolean" || typeof p.onboarding !== "boolean") throw Error("Invalid company add-ons");
        return p;
      }).catch(function () { return {training:false, onboarding:false, unverified:true}; });
    });
  }
  window.D1Access = { status: status, unlock: unlock, attach: attach, call: call, addon: addon, trainingPolicy: trainingPolicy };
})();
