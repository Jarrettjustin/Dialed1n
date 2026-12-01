# Dialed1n v52 — trainee practice layouts

Based on the supplied complete v51 source deployment. One by one remains the default; the trainee can select A–Z before opening any Calling, Objections or Scenarios exercise. The browser remembers the chosen layout. Existing manager-authored scenario mode still determines the customer audio policy; existing script-visibility, re-record and completion settings are preserved. A–Z shows the entire ordered conversation (agent scripts hidden if required), with active turn highlighting, final words emphasized, automatic scrolling, recording state and script-match progress.

A–Z uses browser SpeechRecognition / webkitSpeechRecognition and conservative ordered matching with a stable last-one/two-word anchor. Pauses alone do not advance the call. If the recognizer is unsupported, blocked, inaccurate or offline, the trainee can click Done Speaking. Speech recognition may use the browser provider's online service; no new API keys, cloud endpoints, or database rules are added. Agent audio stays in memory until the existing submit workflow, and customer playback ends before recognition/recording begins again. The existing One by one pause-based training remains available.

## Deployment
Use the same Netlify source build configuration as v51 (`npm run build`, publish `dist`, functions `netlify/functions`). The supplied archive includes all original site files and functions; no new Firebase rules to publish. v51's deploy-session behavior still applies: a new deployment signs users out once.

## Verification
`npm run build`, `npm run test:site`, and `node tests/v52-az-speech.cjs` passed. A local Chromium fixture with mocked microphone, recognition, customer media and Store tested A–Z selection, suffix-only guard, automatic switching, customer/agent isolation, manual fallback after recognition failure, review and submission, mobile overflow, and switching back to One by one. Real browser microphone permissions, recognition service, audio and Firebase must be smoke-tested after deployment. Browser recognition availability and accuracy vary; the manual control is intentional.
