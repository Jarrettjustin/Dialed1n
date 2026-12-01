# DirectMe v45 — Netlify 4 KB function deploy fix

## Root cause from the deploy log
The site build finished, but Netlify rejected five **legacy Lambda-compatible functions** because all Function-scoped environment variables combined exceed the AWS Lambda 4 KB limit. The large Firebase service account JSON credentials are legitimate and must remain server-side.

## Change
Five function endpoints (`admin-update-role`, `chat`, `delete-agents`, `hiring-accounts`, `training-addon`) were migrated to Netlify's **modern Web Request/Response runtime**. Their tested business logic is preserved in `netlify/lib/legacy/*.cjs` and thin modern entrypoints are in `netlify/functions/*.mjs`. No endpoint URLs changed. All modern function entrypoints now use `export default`, so Lambda compatibility mode no longer applies. The new `netlify/lib/modern-adapter.mjs` translates request/response formats only. Original Firebase service-account secret variables remain unchanged.

Modern runtime: https://docs.netlify.com/build/functions/lambda-compatibility/
Environment variables: https://docs.netlify.com/build/functions/environment-variables/

## Upload
This is the **complete website project source**, NOT a `dist`-only bundle. Upload this ZIP via the existing Netlify project deploy uploader that runs a build from the project source. `netlify.toml` runs `npm run build`, publishes `dist/`, and Netlify bundles `netlify/functions/` separately. Do not upload just `dist/` if you need the five backend features.

- Do **not** remove `FIREBASE_SERVICE_ACCOUNT` or `TRAINING_FIREBASE_SERVICE_ACCOUNT`, paste these secrets in HTML, or change your DNS.
- Do **not** put secret values in `netlify.toml` or the repository.
- If any variables are Build-only scoped, update their scope to include Functions in Netlify Settings > Environment Variables.
- Do **not** upload the separate AI receptionist ZIP into this website project.

## Tests
`npm run build` and `npm run test:site`, plus `node tests/v32-hiring-accounts.cjs` and `node tests/v33-training-addon.cjs` and `node tests/v46-modern-adapter.mjs`. The packaging checks run locally, but the real Netlify deployment and live Firebase integration still need verification.
