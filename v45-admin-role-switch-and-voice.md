# Version 45 — Admin role changes; keep DirectMe without GoHighLevel

## Admin role switching

In DirectMe Accounts > Admin > Users, a platform owner can change an existing account between **Employee** and **Manager** using the Role selector. The old "Employer" label is now shown as "Manager"; it still maps to the existing stored role `employer`. Employee maps to stored role `agent`, preserving all original DirectMe permission rules and routing.

- Saves the change through `/.netlify/functions/admin-update-role` after a confirmation prompt. Only the platform owner UID can invoke the endpoint, and it validates the signed Firebase token.
- Immediately stores the new role in `users/{uid}`. On the person's next login they are routed to `/hiring/employee/` or `/hiring/employer/`. If they remain logged in, they should sign out and back in (or refresh) to see their updated portal.
- Keeps Firebase Auth UID, email, password, team ID, existing records, submissions, documents, and training progress untouched.
- Keeps the existing Edit Name and password-reset UI intact.
- Does not permit changing platform administrator accounts or the owner's own role.
- Existing Training add-on accounts (`trainingAddon === true`) get their Training profile role synchronized when the Training service credentials are available. The add-on token endpoint also reconciles the Training role at their next SSO login. Non-linked Training accounts are not modified; conflicting team assignments are never silently merged.

## Deployment requirements

Deploy the **whole ZIP** to the *existing* Netlify project. The `netlify/functions/` folder must be deployed with the site (don't upload just `hiring/index.html`).

The server action reads the environment variable `HIRING_FIREBASE_SERVICE_ACCOUNT` or falls back to `FIREBASE_SERVICE_ACCOUNT`. Training synchronization optionally uses `TRAINING_FIREBASE_SERVICE_ACCOUNT`. Configure these only in Netlify environment variables, not inside website HTML or screenshots.

This ZIP was tested using in-memory Firebase service stubs plus existing static and unit checks. A full, live Firebase transaction and a true browser end-to-end run require deployment/credentials and should be tested with a non-critical account first.

## GoHighLevel cancelation

The DirectMe website, user management, Training pages, script-based Full conversations, and records stored in DirectMe Firebase are not themselves GoHighLevel features. They remain provided Netlify, Firebase, and any independent speech/API services remain active.

The separate Jessica live widget at `/voice-roleplay/jessica.html` uses GoHighLevel's external widget loader and GoHighLevel-hosted agent. Do not assume it will work after canceling GoHighLevel. The original scripted Full mode remains separate and does not require the GHL widget, but a browser voice may be used until an independent, licensed Jessica-equivalent voice model is configured. To keep the exact voice, confirm the voice's provider/ID and license before canceling.
