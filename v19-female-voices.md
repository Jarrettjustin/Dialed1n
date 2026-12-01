# Dialed1n v19 — three female customer voices

The Customer character dropdown now offers three female presets alongside the existing male options:

| Character | Stock voice | Voice character |
| --- | --- | --- |
| Female · 50s | Aoede | Breezy |
| Female · 60s | Kore | Firm |
| Female · 70s | Zephyr | Bright |

Select a preset, then click **Generate missing / changed**. Selecting a female preset also selects its distinct stock voice and adds age-appropriate female delivery directions while retaining the exact customer words and per-line emotion notes. Age is a generation direction; these are synthetic stock voices, and the precise perceived age depends on the generated audio.

The editor also offers **Use female 60s voice + regenerate**. Manual uploaded/recorded overrides are kept. Changing character marks existing AI audio as needing regeneration. Saved drafts retain the female character and voice on reopen. The same options are available during Import Real Call review.

Deploy the full extracted folder through your existing Netlify workflow. No new API key or additional Firebase rule change is needed for female voices. This package retains the v18 save fix and its recovery instructions in `V18-SAVE-FIX.md`. Save any currently open unsaved scenario before reloading to use the updated version.

Verification passed in Chromium using the actual editor, importer, client voice code, and simulated Firebase/voice responses. It checks all three presets in both menus, distinct base voices and female age directions, exact words and emotion, stale-audio regeneration, manual-audio protection, save/reopen, the female shortcut, and mobile overflow. The actual Store serializer also passes persistence checks for all three female profiles. The v18 browser save regression and 36 existing backend checks pass. No production key or live subjective listening test was used.
