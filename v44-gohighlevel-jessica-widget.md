# v44 — External GoHighLevel Jessica widget test

The user supplied the official GoHighLevel embed snippet for widget `6aeecbfd3c83530a420d5b7e` and a screenshot of the **Embedded/Inline** variant containing its placement element and location ID.

- `/voice-roleplay/jessica.html`: dedicated page to test the *live* GoHighLevel “AI Sells Itself” voice widget in embedded/inline mode, using the official loader on that page only.
- `/voice-roleplay/`: adds a link to the live Jessica test alongside the existing guided Samantha demo.
- **No modifications** to `/training/`, `/hiring/`, authentication, Netlify functions, storage rules, or the manager's Individual/Full scenario editor. This page is not a substitute for Full scripted training.
- GoHighLevel controls the live agent's voice and responses. The widget cannot be used here to force each manager-written customer line, advance training audio, or record employee training submissions. The widget and its provider must be available online; functionality has not been validated against the user's live HighLevel account from this offline build.
- Before production deployment, the website owner should verify widget domain authorization, microphone permissions, call behavior, privacy and call usage costs. The user's HighLevel Voice AI editor indicated calls made using widget cannot be recorded.

This file is a whole-site Netlify deployment. Upload the *complete ZIP contents*, preserving the existing training/hiring areas and functions. Do not deploy the single page as a substitute for the whole site.
