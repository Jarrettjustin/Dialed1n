# v47: second platform admin

Adds techbrojustenn@gmail.com (UID hNZS2wE88qPnSohTa4BfWbEkDPv2) as a
platform owner next to justin@truecarehealths.co (UID EQI1dWuLdoRsG4XUdLS9xHrM5wh1).

Changed:
- hiring/index.html: ADMIN_EMAILS, ADMIN_UIDS, OWNER_UIDS
- hiring/sso.html: ADMIN_EMAILS, ADMIN_UIDS
- hiring/approvals bundle: admin email list
- hiring/firestore.rules, hiring/storage.rules: isOwner()
- netlify/lib/usage-admin.mjs and netlify/lib/legacy/{chat,delete-agents,
  admin-update-role,hiring-accounts,training-addon}.cjs: default owner list

The Firestore and Storage rules only take effect once published in the
Firebase Console (DirectMe project). If PLATFORM_OWNER_UIDS is set in the
Netlify environment it overrides the code defaults, so add the new UID there too.
