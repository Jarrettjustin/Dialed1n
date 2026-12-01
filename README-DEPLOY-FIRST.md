> **Version 51:** every redeploy signs everyone out; Training and Hiring can never be two different people or two different companies; new Team IDs start empty; one login opens Training too; Chief Aim edit window fixed; AHIP/PDB cards on Onboarding only. See `v51-sessions-and-new-teams.md`. Deploy the same way as below.

> **Version 50:** Questions page: real-team scoreboard, new column order, dropdown filters, conversation threads both ways, and a Q&A download. See `v50-questions.md`. Deploy the same way as below.

> **Version 49:** employee onboarding page: GT-Agencies invite, Alliance card, help-obtaining picker, Onboarding / Messages / Message Management tabs, and the onboarding assistant fix. See `v49-onboarding-tabs.md`. Deploy the same way as below.

> **Version 48:** fixes "Request could not be completed" when deleting accounts (and manager logins, Training add-on, role changes). See `v48-delete-fix.md`. Deploy the same way as below.

> **Version 47:** adds techbrojustenn@gmail.com as a second platform admin. See `v47-new-admin.md`. Deploy the same way as below.

> **Version 46:** company usage, API cost and monthly limits in the admin portal, plus the DirectMe AI assistant. See `v46-usage-and-assistant.md`. Deploy the same way as below, with the whole ZIP including `netlify/functions`.

# Dialed1n Hiring manual calls

## Use the feature

1. Sign in as a manager and open **Hiring → DirectMe → Call**.
2. Under **Manual**, search your team's active new hires, select one person, then press **Call**. Allow microphone access when prompted.
3. The new hire sees your name and **Answer** and **Decline** in their open, signed-in Hiring portal or standalone DirectMe web app. Answer enables their microphone. Both people can mute and end the call.

The call uses an internet connection on each device. It rings inside the open app. Mobile browsers can suspend background tabs and locked screens. A phone number is optional and its last four digits, when present, help distinguish employees with the same name. The AI receptionist tab is reserved for a future release.

## Deploy to the existing Dialed1n Netlify site

This ZIP is the complete source build, including the website, Training, Hiring, media assets, Netlify Functions and their shared libraries. A static-only drag-and-drop deployment will omit the calling service.

Use the existing connected repository with build command `npm run build`, publish folder `dist` and Functions directory `netlify/functions`. Alternatively, extract the ZIP and, with Node.js 22, run these commands from the folder containing `netlify.toml`.

```sh
npm install
npx netlify-cli login
npx netlify-cli link
npx netlify-cli build
npx netlify-cli deploy --no-build
```

Choose the existing Dialed1n site when linking. The last command creates a draft. To publish the same build to production, run `npx netlify-cli deploy --no-build --prod`.

## Calling configuration

- **Hiring authentication.** The `hiring-calls` function reads `HIRING_FIREBASE_SERVICE_ACCOUNT` or the existing fallback `FIREBASE_SERVICE_ACCOUNT` from the site's Functions environment. Use the service account for the Hiring project `directme-d5216`, with access to Firebase Authentication and Firestore. Calls use the existing rules for each user's own profile. The backend manages private signaling slots and team authorization. There is no additional Firebase rules deployment for calls.
- **Wi-Fi relay.** Set `TWILIO_ACCOUNT_SID` and `TWILIO_AUTH_TOKEN` in the same site's Functions environment to enable Twilio Network Traversal. The function obtains temporary relay credentials. A relay helps connect people on restrictive office, mobile and home networks. If both variables are absent, Dialed1n attempts a direct connection using STUN. A Twilio phone number and AI credentials are unnecessary for manual calls.
- **Device access.** Serve the included `_headers` on HTTPS so the page can request microphone access. Some browsers require a tap to play audio. Dialed1n displays **Enable call audio** when needed.
- **Two-device check.** Use a manager login and an employee login on the same team. Keep the employee's Hiring page visible on their phone. Place a call from the manager's computer, answer, speak in both directions, then try Mute and End call. To check the deployment's relay settings, use two different networks.

## Verification

The packaged call logic checks can be repeated with `node --test tests/hiring-manual-calls.mjs`. They cover roles, team membership, busy calls, multiple tabs, declines, missed calls, expired reservations and relay configuration.

Browser verification used separate Chromium sessions, simulated microphones, and local Firebase Auth and Firestore emulators loaded with the supplied Hiring rules. The checks exercised the actual employer menu, the employee Hiring portal, the standalone DirectMe app, and the new Netlify handler. Both browsers received and played audio. The test was repeated through a local TURN relay. Production Firebase credentials, a live Twilio account, and physical handset audio require a check on the deployed site.

The source archive's older `tests/v29-combined.cjs` references a missing `tests/fake-firebase` folder. The call verification above uses the Firebase emulators independently.
