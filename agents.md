# Dialed1n website/training maintenance boundaries

Read COMBINED-SITE-README.md before editing or deploying.

- Website owns index.html, style.css, app.js, assets/, clinical-demo/, cms-demo/.
- Training owns training/ and netlify/ (functions and shared backend libraries).
- Shared deployment configuration: netlify.toml. Preserve the publish root and functions directory.
- Training test configuration: firebase.test.json; regression tests: tests/.
- Hiring (DirectMe: TeamFlow CRM, onboarding portal, DirectMe app, approvals,
  admin console) owns hiring/ plus netlify/functions/chat.js and
  delete-agents.js. It talks to Firebase project directme-d5216; Training
  talks to ai-training-12b27. Do not merge their configs.
- Shared sidebar: portal/d1-nav.js + portal/d1-nav.css (used by training/
  and hiring/). hiring/d1-hiring-shell.* wraps the Hiring pages in the
  Dialed1n header/sidebar without changing the apps themselves.
- Single sign-in: training/login.html signs into both projects; the Hiring
  half goes through hiring/sso.html. Log out = login.html?signout=1.

Website-only updates MUST preserve training/, netlify/, Firebase configuration,
training tests and netlify.toml. Do not load training scripts/styles into the website.
Training-only updates MUST preserve all website-owned files. NEVER replace root
index.html with the standalone training ZIP's redirect page. Do not load website
scripts/styles into training pages. Keep training assets relative to training/.

Integration contract: / shows the public website; its top-right Login anchor
opens /training/login.html in the same tab. Preserve /training/index.html,
/training/manager.html, /api/call-import/* and /api/training/accounts.
Do not add a blanket redirect or SPA fallback to training.

Deploy the COMPLETE combined package after either kind of update. Replacing
an entire deployment with only one side can remove the other side. Rebuild
from the latest combined package, keeping the unaffected side's files intact.

After integration changes, run:
- node tests/v29-combined.cjs   (browser: sign-in, sidebar, Hiring pages)
- node tests/v22-entry.mjs
- node tests/v26-employee-hub.mjs
- node tests/v27-manager-hub.cjs
- node tests/v20-accounts.mjs

Verify the public home page and Login navigation as well.

## v46: usage metering, monthly limits, AI assistant

- Every paid API call (Gemini, OpenAI, ElevenLabs, future Twilio SMS) MUST be
  billed to the caller's Team ID through netlify/lib/usage.mjs:
  call `assertCanSpend(teamId)` (or `guardScope()` inside a call-import
  `handler`) before the provider call, and `recordUsage(teamId, …)` (or
  `recordScoped(…)`) after it. Skipping this makes a company's spend invisible
  in the admin dashboard and lets it go past its monthly limit.
- Usage lives in the Hiring Firebase project: usage/{teamId},
  usage/{teamId}/months/{YYYY-MM}, usageSettings/rates. Server-only (Admin
  SDK); the admin console reads it through /api/admin/usage (owner UID check).
- Admin console card: hiring/usage/usage-admin.{js,css}, mounted from
  hiring/index.html via the "d1:admin-ready" event.
- DirectMe AI assistant: netlify/functions/assistant.mjs + netlify/lib/assistant.mjs
  (server) and hiring/assistant/assistant.{js,css} (UI). It only PROPOSES
  actions; the manager taps Send/Call. `send` re-validates every recipient
  against the manager's team. Messages are DirectMe `notifications`, not SMS.
- Tests: `node --test tests/v46-usage.mjs tests/v46-assistant.mjs`.

## FUTURE NOTE — six-digit employee IDs / new-hire groups (from Justin)

The number beside each new hire's name (Call list, team list) is currently the
last four digits of their phone. It will become a SIX-digit ID where the FIRST
TWO digits identify the new-hire group. Example: "text the group of new hires
whose ID numbers begin with 22" = everyone whose six-digit ID starts with 22.
When this is built: store it as users/{uid}.employeeId. The assistant's
employeeNumber() in netlify/lib/assistant.mjs already prefers employeeId over
the phone digits, and group requests already filter by ID prefix. Also switch
the DirectMe lists (Gc() in the DirectMe bundle, `last` in hiring/calls/view.js)
to show employeeId so what managers see matches what the assistant matches.

## Hosted marketing media (v60.1)

Keep marketing videos on Cloudinary; do not put media files over 5 MB into Git.
Preserve the existing autoplay/muted/inline preview, click-to-restart-with-sound
behavior and poster images. When changing a video, update its playback source
and fallback link together. Run `npm run build`, `node tests/v60-workspace-addons.cjs`
and `node tests/v60-cloudinary-media.mjs` before deployment. Do not commit
`dist/`, `node_modules/`, environment secrets or ZIP archives.
