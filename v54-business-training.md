# v54 — Training add-on is chosen per business

* Admin portal → Create Business Account: new **Training add-on** checkbox (also on Edit). Saved on the team record (`teams/{id}.trainingAddon`).
* Create New User: the Training checkbox is gone. The Users table's Training column is now read-only ("Included" / "Hiring only") and follows the business.
* Business with the add-on: every manager and employee on that Team ID can use Hiring and Training with one login.
* Business without it: Hiring pages hide the Training section (sidebar + header), and the server refuses Training tokens.
* Older businesses with no setting yet keep their old per-user ticks until the admin console is opened once; it then writes the setting onto each business.
* hiring/firestore.rules rewritten: both owner IDs, full document paths, and users cannot change their own `trainingAddon`. Paste it into Firebase → Firestore → Rules → Publish.
* Test: node tests/v54-business-training.cjs
