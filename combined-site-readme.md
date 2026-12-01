# Dialed1n website + training + hiring

Version 29 adds Hiring (the DirectMe / TeamFlow platform from
onboarding.affordacareaca.com) under /hiring/. See V29-TRAINING-HIRING.md.

The main domain shows the public website. The top-right Login button opens
training/login.html in the same tab. Existing saved sessions continue to use
the training app's original employee/manager routing.

## Deploy on Netlify

The ZIP contains the site files directly at its root. Extract it and deploy
the ENTIRE extracted folder to your existing Netlify site using your existing
Git-based or Netlify CLI workflow that builds/deploys Functions.
For CLI deployment from this folder: netlify deploy --prod.
The existing netlify.toml publishes this folder and deploys netlify/functions.
Static-only uploads may show pages without deploying the training backend;
use a Functions-capable deployment for AI operations and account creation.
Keep existing Netlify environment variables and Firebase authorized domains.
If using a new domain, authorize it in the existing Firebase project.
This merge does not change accounts, stored scenarios, Firebase configuration,
security rules, API environment variables or training sign-in behavior.

## Future updates: preserve both parts

| Area | Owned files |
| --- | --- |
| Public website | index.html, style.css, app.js, assets/, clinical-demo/, cms-demo/ |
| Training | training/ and netlify/ |
| Hiring | hiring/, netlify/functions/chat.js, netlify/functions/delete-agents.js |
| Shared sidebar | portal/ |
| Usage + limits (v46) | netlify/lib/usage.mjs, netlify/lib/usage-admin.mjs, netlify/functions/admin-usage.mjs, hiring/usage/ |
| DirectMe AI assistant (v46) | netlify/lib/assistant.mjs, netlify/functions/assistant.mjs, hiring/assistant/ |
| Shared configuration | netlify.toml, firebase.test.json, package.json, _headers, _redirects |

Website updates: replace only website-owned files. Keep Login linked to
training/login.html and preserve all training/backend files.

Training updates: replace only training-owned files and relevant tests. NEVER
copy the standalone training ZIP's root index.html into this package: that old
file redirects away from the website. Preserve website files and assets.

After either update, deploy the complete combined folder. Deploying a smaller
website-only or training-only folder can remove the other part. The two apps
have separate frontend scripts/styles. AGENTS.md and the root HTML comment
repeat these maintenance boundaries for future editors.

## Verification

From this directory run:

    node tests/v22-entry.mjs
    node tests/v26-employee-hub.mjs
    node tests/v27-manager-hub.cjs
    node tests/v20-accounts.mjs

Verify / shows the website and Login opens /training/login.html. Test manager
and employee sign-ins on the deployed site with existing accounts. Live
Firebase, microphone/audio and AI operations require your existing service
configuration and are not covered by these isolated regression checks.
Historical V*-*.md files describe older training versions; this README and
AGENTS.md take priority for combined entry points and deployment layout.
