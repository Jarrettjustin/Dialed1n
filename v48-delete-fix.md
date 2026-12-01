# v48: account delete fix (and three other server features)

Symptom: Delete selected in the admin console failed with
"Could not delete: Request could not be completed."

Cause: when Netlify packaged delete-agents, hiring-accounts, training-addon
and admin-update-role, it left out firebase-admin. Their shared code loads it
with a lazy require() the bundler can't trace, so each request crashed before
reaching any check and the adapter returned the generic error.

Fix: each of those four entry files in netlify/functions now has a static
`import 'firebase-admin';`, so the package is shipped with the function.
Reproduced with Netlify's bundler (@netlify/zip-it-and-ship-it): before, the
four bundles had 4 files and no firebase-admin; after, firebase-admin is
included and they answer with their normal auth checks.

Also fixed by this: managers creating logins, the Training add-on, and the
admin role dropdown.
