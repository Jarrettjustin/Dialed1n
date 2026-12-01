# Dialed1n Call Training v9: keep partial results, finish later

## 1. See what's separated, even if it doesn't finish
When speaker separation stops partway, the message now has a
**Review what's separated so far** button. The review screen shows:
- every finished section as normal Agent/Client cards (edit them as usual);
- a yellow banner: "Separated up to 17:30 — 3 sections aren't separated yet";
- a "Not separated yet" box at the bottom with the rest of the transcript,
  untouched.

**Continue separating** (on that banner) does only the missing sections
and adds them at the end. Your edits to the cards above are kept.

## 2. Save it as a draft and finish later
**Save as draft & finish later** saves the separated part as an ordinary
draft scenario (same format as always) and keeps the not-yet-separated
transcript with it.
- Training Content shows **Import unfinished · N sections left** and a
  **Finish import** button on that draft.
- Finish import: choose the same recording again (it's never stored online,
  for privacy), click **Separate the rest & add to draft**. Only the missing
  sections are separated and added to the END of the draft. Nothing earlier
  is changed, including coaching notes you added.
- If it stops again, what finished is added and the rest stays saved for
  next time.
- Publishing a scenario that still has unfinished sections asks first; if
  you publish anyway, the unfinished part is discarded (it never stays on a
  published scenario).

## 3. "HTTP 429 RESOURCE_EXHAUSTED" is handled properly
That error means your Google API key hit its **requests-per-minute limit**,
not that Google is overloaded. v8 retried after 3-15 seconds, which only
used up more of the limit. Now:
- the server tries the backup model once (it has its own limit), then stops;
- the page **waits as long as Google says** (usually 30-60 s; shown as a
  countdown) and continues, up to 6 times per piece;
- after a 429 it sends one request at a time instead of three;
- the message names the real cause.

**If you see 429 often:** in Google AI Studio / Google Cloud, make sure
**billing is turned on** for the project your key belongs to. The free tier
allows only a few requests per minute; the paid tier allows far more.

## Files changed
training/import-call.js, training/manager.html (Finish import button, badge,
publish guard, editor notes), training/store.js (new saveImportDraft; the
existing save is unchanged), training/styles.css, netlify/lib/call-import.mjs
(429 handling). No Firebase rule changes. No new settings.
