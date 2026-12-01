/* ===========================================================================
   d1-session.js (v51): keeps sign-ins honest on every signed-in page.

   Two rules, checked on every page load before the page is shown:

   1. A NEW DEPLOY SIGNS EVERYONE OUT.
      Each build writes /d1-build.json with a value unique to that deploy.
      This browser remembers the last one it saw. When it changes, and anyone
      is signed in here, both sessions (Training and Hiring) are ended and the
      person signs in again.

   2. ONE PERSON PER BROWSER.
      Training (ai-training-12b27) and Hiring (directme-d5216) keep separate
      sessions. If they ever belong to two different emails (one person's
      Training left behind under someone else's Hiring), both are ended at
      once. Nobody gets dropped into another person's account.

   Sessions are read straight from where Firebase keeps them (IndexedDB,
   localStorage, sessionStorage), so this needs no Firebase code and runs
   before the apps do. Ending a session = removing those records here, then
   /training/login.html?signout=1 signs both out properly as well.
   Plain script, no imports. Load it first, without defer or async.
   ========================================================================= */
(function () {
  "use strict";
  var KEYS = { training: "AIzaSyAKpe8-48NcyU3kdIXBTtTFcpoRGPfwHgo", hiring: "AIzaSyBgo05aEG-u1lhL14ruIUa2MZ-BMpnTa3E" };
  var LOGIN = "/training/login.html";
  var BUILD_KEY = "d1_build";
  var slot = function (ws) { return "firebase:authUser:" + KEYS[ws] + ":[DEFAULT]"; };

  var q;
  try { q = new URLSearchParams(location.search || ""); } catch (e) { q = { get: function () { return null; } }; }
  var onLogin = location.pathname === LOGIN;
  var signingOut = onLogin && q.get("signout") === "1";

  function parse(v) {
    if (!v) return null;
    if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { return null; } }
    return v && (v.uid || v.email) ? v : null;
  }

  /* IndexedDB: firebaseLocalStorageDb / firebaseLocalStorage, keyed by fbase_key. */
  function idbOpen() {
    return new Promise(function (resolve) {
      var done = false, finish = function (db) { if (!done) { done = true; resolve(db); } };
      setTimeout(function () { finish(null); }, 800);
      try {
        if (!window.indexedDB) return finish(null);
        var req = indexedDB.open("firebaseLocalStorageDb");
        req.onupgradeneeded = function () {
          /* No database yet: nothing stored. Don't create one for Firebase. */
          try { req.transaction.abort(); } catch (e) {}
        };
        req.onsuccess = function () {
          var db = req.result;
          if (!db.objectStoreNames.contains("firebaseLocalStorage")) { db.close(); return finish(null); }
          finish(db);
        };
        req.onerror = function () { finish(null); };
        req.onblocked = function () { finish(null); };
      } catch (e) { finish(null); }
    });
  }
  function idbGet(db, key) {
    return new Promise(function (resolve) {
      try {
        var r = db.transaction("firebaseLocalStorage", "readonly").objectStore("firebaseLocalStorage").get(key);
        r.onsuccess = function () { resolve(r.result ? parse(r.result.value) : null); };
        r.onerror = function () { resolve(null); };
      } catch (e) { resolve(null); }
    });
  }
  function idbDelete(db, key) {
    return new Promise(function (resolve) {
      try {
        var tx = db.transaction("firebaseLocalStorage", "readwrite");
        tx.objectStore("firebaseLocalStorage").delete(key);
        tx.oncomplete = tx.onerror = tx.onabort = function () { resolve(); };
      } catch (e) { resolve(); }
    });
  }
  function webGet(store, key) { try { return parse(store.getItem(key)); } catch (e) { return null; } }

  /* Who is signed in to each workspace in this browser: {training, hiring},
     each {email, uid} or null. */
  function read() {
    return idbOpen().then(function (db) {
      var ws = ["training", "hiring"];
      return Promise.all(ws.map(function (w) { return db ? idbGet(db, slot(w)) : null; })).then(function (fromIdb) {
        if (db) try { db.close(); } catch (e) {}
        var out = {};
        ws.forEach(function (w, i) {
          var u = fromIdb[i] || webGet(window.localStorage, slot(w)) || webGet(window.sessionStorage, slot(w));
          out[w] = u ? { email: String(u.email || "").trim().toLowerCase(), uid: u.uid || "" } : null;
        });
        return out;
      });
    }).catch(function () { return { training: null, hiring: null }; });
  }

  function clearAll() {
    ["training", "hiring"].forEach(function (w) {
      try { localStorage.removeItem(slot(w)); } catch (e) {}
      try { sessionStorage.removeItem(slot(w)); } catch (e) {}
    });
    return idbOpen().then(function (db) {
      if (!db) return;
      return Promise.all([idbDelete(db, slot("training")), idbDelete(db, slot("hiring"))]).then(function () { try { db.close(); } catch (e) {} });
    }).catch(function () {});
  }

  function signOutAll(why) {
    return clearAll().then(function () {
      location.replace(LOGIN + "?signout=1&why=" + encodeURIComponent(why));
    });
  }

  function currentBuild() {
    return fetch("/d1-build.json?t=" + Date.now(), { cache: "no-store", credentials: "same-origin" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { return j && j.build ? String(j.build) : ""; })
      .catch(function () { return ""; });
  }

  /* Hide the page until the checks finish, so nobody sees someone else's
     account for a moment. Never longer than 1.5 s, whatever happens. */
  var root = document.documentElement, shown = false;
  function reveal() { if (shown) return; shown = true; root.classList.remove("d1-checking"); }
  if (!signingOut) {
    try {
      var st = document.createElement("style");
      st.textContent = "html.d1-checking body{visibility:hidden!important}";
      (document.head || root).appendChild(st);
      root.classList.add("d1-checking");
    } catch (e) {}
    setTimeout(reveal, 1500);
  }

  var check = Promise.all([currentBuild(), read()]).then(function (r) {
    var build = r[0], who = r[1];
    var anyone = !!(who.training || who.hiring);
    var prev = "";
    try { prev = localStorage.getItem(BUILD_KEY) || ""; } catch (e) {}
    if (build) { try { localStorage.setItem(BUILD_KEY, build); } catch (e) {} }

    /* On the sign-out page itself the login page does the signing out. */
    if (signingOut) return { action: "none", who: who, build: build };

    /* Rule 1: a different deploy than this browser last saw. */
    if (build && build !== prev && anyone) return { action: "updated", who: who, build: build };

    /* Rule 2: two different people. */
    var t = who.training, h = who.hiring;
    if (t && h && t.email && h.email && t.email !== h.email) return { action: "mismatch", who: who, build: build };

    return { action: "none", who: who, build: build };
  }).then(function (res) {
    if (res.action === "updated" || res.action === "mismatch") {
      try { sessionStorage.setItem("d1_signout_why", res.action); } catch (e) {}
      return signOutAll(res.action).then(function () { return res; });
    }
    reveal();
    return res;
  }).catch(function () { reveal(); return { action: "none", who: { training: null, hiring: null } }; });

  window.D1Session = {
    ready: check,
    read: read,
    clearAll: clearAll,
    /* For the unlock box: the email already signed in to the other workspace. */
    emailFor: function (ws) { return read().then(function (w) { return (w[ws] && w[ws].email) || ""; }); }
  };
})();
