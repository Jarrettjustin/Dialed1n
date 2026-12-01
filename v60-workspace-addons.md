# Dialed1n v60 — Independent workspace add-ons

## Admin portal
In `/hiring/`, Create Business Account and Edit Business Account now have two independent checkboxes, Onboarding add-on and Training add-on. New businesses start with both unchecked and must select at least one. Older businesses without `onboardingAddon` keep Onboarding enabled. The existing `trainingAddon` setting and legacy fallback remain intact. Both values are written on `teams/{teamId}` and apply to every manager and employee in that company. Company rows show included add-ons.

## Login and navigation
- Both: show Onboarding and Training. Existing role-specific landing pages are preserved (manager Training dashboard, employee Onboarding page).
- Onboarding only: show Onboarding and open the role's onboarding portal (the existing Hiring CRM for managers).
- Training only: show Training and open the role's Training portal. Direct links to Onboarding redirect to Training rather than opening its workspace.
- Existing standalone Training accounts: their authenticated Training profile's Team ID is checked server-side against Hiring company settings; standalone Training teams with no Hiring record retain Training-only access. If both products are enabled but the user only has a Training session, the Onboarding group may require its existing separate Hiring login.
- Platform administrators retain both workspaces.

The new authenticated `training-policy` operation in the existing Netlify `training-addon` function reads the signed-in Training account's own team; it does not accept a client-supplied Team ID. This controls navigation and page routing. It is not a replacement for Firestore/Storage rules or a comprehensive backend entitlement audit. The owner-only team settings rules remain unchanged in behavior.

## Deploy
Use the complete **source** ZIP in the existing Netlify-connected Git repository, retaining existing environment variables, especially `FIREBASE_SERVICE_ACCOUNT` (or `HIRING_FIREBASE_SERVICE_ACCOUNT`) and `TRAINING_FIREBASE_SERVICE_ACCOUNT`. Netlify's existing configuration runs `npm run build` and bundles `netlify/functions`. A static drag-and-drop ZIP alone cannot publish the changed server function. A normal deploy may sign existing users out once under the site's pre-existing build-session policy.

## Validation
Run `node tests/v60-workspace-addons.cjs` plus `node tests/v54-business-training.cjs`, `node tests/v59-sidebar.cjs`, `node tests/v53-training-login.cjs`, `node tests/v33-training-addon.cjs`, `node tests/v45-admin-role.cjs`, and `npm run build`. Tests use mock Firebase authentication/data; live credentials were not used.
