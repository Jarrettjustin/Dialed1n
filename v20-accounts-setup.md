# Dialed1n v20 — create employee and manager logins

## Install

1. In Firebase Console, choose **ai-training-12b27 → Firestore Database → Rules**. Publish the updated **training/firestore.rules** from this folder. This is the complete file for your dedicated training project. If you have added custom rules/collections, merge the updated `users` block with your current rules instead of replacing your custom work.
2. Deploy this entire extracted folder through the same Netlify Git/CLI workflow used for the existing AI voice/import functions. Include the new `netlify/functions/training-account-create.mjs`, `netlify/lib/training-accounts.mjs`, and `training/accounts.js` files. A static Netlify Drop upload does not build server functions.
3. Save any unsaved scenario in your current browser tab, then refresh the manager portal. Open **New Hires**.

Keep the existing `training/firebase-config.js` values. No new key, service-account credential, npm production dependency, or environment variable is required. Email/Password authentication must remain enabled in the same Firebase project used by the existing login page. If you set `FIREBASE_PROJECT_ID` in Netlify, it must match `training/firebase-config.js`.

## Create an account

Enter **First name**, **Last name**, **Email**, and a **Password**. Choose **Employee** or **Manager**, then click **Create account**.

- Employee signs in through `/training/login.html` and opens the existing training app, `/training/index.html`.
- Manager signs in through the same existing login page and opens `/training/manager.html`.
- The chosen password is set in Firebase Authentication. It is never written to Firestore, browser storage, server logs, or the success message. The form clears it after every attempt. Use the Show/Hide button while typing if needed.
- The new person appears in the roster immediately, even before submitting training. Refresh list reloads all team profiles. Existing submission progress is retained, including historical submissions from users without a current profile.
- Creating an account keeps the manager signed in. It does not send an invitation or welcome email. Share the login link and chosen password with the person yourself. The existing Forgot password option remains available.

## Integration with the existing ZIP

The complete v19 ZIP was scanned, and the existing auth, profile, roles, rules, manager/employee pages, import/voice functions, and tests were reviewed before implementation. The existing login page and employee training page are unchanged. This feature creates the records those pages already expect:

```text
Firebase Authentication: email + password, unique UID
Firestore users/{same UID}:
  firstName, lastName, name, email
  role: employee or employer (Manager in the UI)
  teamId: copied from the signed-in manager
  status: active
  createdBy, createdAt, createdAtMs, provisioningId
```

Manager is stored as `employer` for compatibility with the current platform. Existing manager/provider/admin role aliases keep working. The client cannot select another team or create an admin role.

The authenticated Netlify function verifies the caller's Firebase ID token and active manager profile, checks that updated rules are present, creates Auth using Firebase's standard REST API, then creates the profile using the manager's own Firebase token. Firestore still enforces team and role restrictions; this does not use an Admin SDK credential or bypass the database rules.

The required rules change permits active trainers to create only employee/employer profiles on their own team with the allowed profile fields. Employees cannot create profiles or promote themselves. Managers cannot use this feature to modify another existing user's password, team, or role.

## Errors and recovery

- **Publish updated rules:** publish `training/firestore.rules` and retry. The function checks this before starting Auth creation for a non-admin manager.
- **Email already has an account:** no existing credentials/profile are changed. Use the existing login/forgot-password flow or inspect the user in Firebase. This feature intentionally does not claim or reset existing emails.
- **Password rejected:** choose a password meeting your Firebase project policy. The form requires at least 6 characters, up to 128.
- **Profile rejected:** the function removes the Auth account it just created, when cleanup is confirmed, and tells you it is safe to retry.
- **Could not confirm / partial account:** check Firebase Authentication for the email and Firestore `users/{uid}` before retrying. A timeout does not prove that the action failed. The service rechecks ambiguous profile writes and retains Auth when it cannot safely determine whether the profile committed. If Auth exists without a profile, complete its profile manually using the existing setup guide, or remove only that incomplete Auth user and retry. Do not remove an existing user's account.
- **Account service unavailable:** deploy the full folder with Netlify functions. The new endpoint is `POST /api/training/accounts`.

## Validation

- 21 authenticated endpoint cases pass with the actual function/token verifier and simulated Firebase HTTP: employee/manager creation, team binding, duplicate handling, validation, rollback, uncertain-write reconciliation, and password privacy.
- 28 assertions pass in the real Firestore rules emulator: authorized profile creation/listing, no employee self-promotion, no cross-team access, no admin-role creation, no password profile field, and training access for the new roles.
- Chromium integration passes using the real manager form, Store, account endpoint, and existing login routing with simulated Firebase: create both roles, sign in to the correct existing pages, keep the original manager session, preserve progress, handle errors/duplicate submits, clear passwords, and fit mobile screens.
- The existing Store save regression and 36 voice/backend checks pass. The prior save fix and three female voice presets remain included.

No live accounts were created and no production Firebase rules or Netlify deployment were changed during development.
