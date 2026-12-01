/* ===========================================================================
   firebase-config.js — WHICH FIREBASE PROJECT THIS APP TALKS TO.

   This is the only file with project credentials in it. store.js and
   login.html both import from here, so there is one place to change and no
   way for the two to drift apart and leave you signing in against one
   project and reading data from another.

   ---------------------------------------------------------------------------
   HOW TO FILL THIS IN
   ---------------------------------------------------------------------------
   Firebase Console -> pick the project -> the gear beside "Project Overview"
   -> Project settings -> scroll to "Your apps".

   If a Web app is listed, click the </> icon and copy the firebaseConfig
   object. If none is listed, click "Add app" -> Web, give it any nickname,
   skip Hosting, and copy what it shows you.

   Paste the values below. Every field matters; storageBucket especially,
   because a wrong one fails at upload time rather than at sign-in, which is
   a much more annoying place to find out.

   A web config is meant to be public — it ships in the browser no matter
   what you do. The rules files are what protect the data, not this.
   ========================================================================= */

export const FIREBASE_CONFIG = {
  apiKey:            "AIzaSyAKpe8-48NcyU3kdIXBTtTFcpoRGPfwHgo",
  authDomain:        "ai-training-12b27.firebaseapp.com",
  projectId:         "ai-training-12b27",
  storageBucket:     "ai-training-12b27.firebasestorage.app",
  messagingSenderId: "423612663947",
  appId:             "1:423612663947:web:d997c84e6e0b62df89ac8e"
};

/* measurementId is for Google Analytics, which this app doesn't use, so it
   is left out on purpose rather than forgotten. */

/* Loud, early failure beats a silent misconfiguration. Without this you'd
   get "auth/invalid-api-key" buried in the console and a blank page. */
if (String(FIREBASE_CONFIG.apiKey).indexOf("PASTE_") === 0) {
  const msg =
    "Firebase isn't configured yet.\n\n" +
    "Open training/firebase-config.js and paste the web config from\n" +
    "Firebase Console -> Project settings -> Your apps -> Web.";
  document.addEventListener("DOMContentLoaded", function () {
    document.body.innerHTML =
      '<pre style="font:14px/1.7 ui-monospace,monospace;padding:40px;' +
      'white-space:pre-wrap;color:#0f2038">' + msg + '</pre>';
  });
  throw new Error(msg);
}
