# Dialed1n v17 — older male customer voices

New imports default to Charon with a male customer in his 60s. Customer character also offers male 50s, male 70s, and original voice without age direction. Voice options now identify male/female presentation and include Algenib, a gravelly male alternative. Call analysis cannot override the selected age character.

For an existing scenario: open it, click **Use male 60s voice + regenerate** in the AI client voice panel, listen, then save or publish. This updates missing/changed AI clips; manual recordings/uploads are kept. To use 50s or 70s, choose that character and click **Generate missing / changed**.

Age, masculine register and phone delivery are generation directions, kept separate from the exact customer words. Per-line emotion and pacing notes remain in use. Age changes invalidate old AI clips and are part of the cache and asynchronous result checks. Saved scenarios retain the chosen character. Existing saved scenarios keep their old settings until changed.

Deploy the whole extracted folder, including Netlify functions. No new API key, accounts or Firebase rules are needed. Existing saved audio files change only after regeneration and saving. Automated verification uses simulated Google/Firebase services; exact perceived age and live voice quality require listening on the deployed app.
