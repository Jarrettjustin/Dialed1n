# Version 46 — company usage and limits, plus the DirectMe AI assistant

## 1. Company usage and AI cost (your admin login)

When you sign in at dialed1n.com with the platform-owner account and open the admin portal (`/hiring/`), the first card is **Company usage & AI cost**. You can also jump to it with **Usage & limits** in the top bar.

- **Keys on this site.** Shows which provider keys are set in Netlify (Gemini, OpenAI, ElevenLabs, Twilio, both Firebase accounts). It only shows whether each key is set, never the key itself.
- **This month's totals.** The total AI cost, then the cost for each provider key: `GEMINI_API_KEY`, `OPENAI_API_KEY` and `ELEVENLABS_API_KEY`.
- **Companies table.** Every company you've added, plus any Training-only team that has used AI. Each row shows its managers and employees, AI requests, cost per provider, total, and a bar for how much of its limit it has used.
- **Click a company** to see its last 6 months, this month's cost per provider with token, minute and character counts, which features used the AI, and its **monthly limit**.
- **Monthly limit.** Choose from:
  - *Use default*: the default limit you set under Prices.
  - *Custom*: a dollar amount you choose.
  - *No limit*.
  - *Pause AI*: switches AI off for that company completely.

  When a company reaches its limit, its AI features stop with a message to ask you, until next month or until you raise the limit. DirectMe messages and calls keep working.
- **Prices.** Costs are estimates: the usage Dialed1n counted, multiplied by the prices under **Prices used for these estimates**. The starting prices are the providers' November 2026 list prices. Gemini 3.x Flash is at its introductory price until Dec 31, 2026. Update the prices when your bills change, and every month is recalculated.

What is metered: the AI assistant, the onboarding chat assistant, Import Real Call (transcribe, analyze, diagnostics), Gemini training voices, and the Jessica ElevenLabs voice. Firebase, Netlify and the Twilio call relay are shared site costs, so they aren't split per company.

## 2. DirectMe AI assistant (managers)

In DirectMe, open the menu and tap **AI assistant**. You can also open **Call** and tap the **AI** tab. Then tap the mic and talk, or type.

- "Text the new hires whose ID starts with 22 to finish their documents today."
- "Call Amanda Lewis."
- "Message everyone: team meeting at 3 PM on Zoom."
- "Text Aaron to send his license and call Amanda." Several actions in one request work.

The assistant shows a card for each action. You can edit the title and message, then tap **Send** or **Call**. Nothing is sent or dialed until you tap. Messages go to each person's DirectMe app, the same as **Send a message**. They are not SMS texts. The server checks every recipient against your own team before anything is written.

Voice: Chrome and Safari turn speech into text in the browser for free. Where they can't, for example in some home-screen apps, the recording is sent to OpenAI (`gpt-4o-mini-transcribe`). If no OpenAI key is set, it goes to Gemini instead. The reply is read aloud when you spoke the request.

**ID groups.** The ID is the number beside each name, which is currently the last four digits of the phone. "Starts with 22" matches the start of that number. When you switch to 6-digit IDs, store the ID as `users/{uid}.employeeId` and the assistant uses it automatically. See the future note in `agents.md`.

## Deploy

Deploy the **whole ZIP** to the existing Netlify site with the CLI or Git workflow in `README-DEPLOY-FIRST.md`. A drag-and-drop upload skips `netlify/functions`, so the dashboard and assistant would not work.

No new environment variables are required. The new features use the variables already on the site:

| Variable | Used for |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT` (Hiring, directme-d5216) | Storing usage, the admin dashboard, the assistant's sends |
| `GEMINI_API_KEY` | The assistant understanding requests |
| `OPENAI_API_KEY` | Voice-to-text when the browser can't do it |

Optional: `ASSISTANT_GEMINI_MODEL` (default `gemini-3.5-flash`, or your `HIRING_GEMINI_MODEL`/`GEMINI_MODEL`) and `ASSISTANT_TRANSCRIBE_MODEL` (default `gpt-4o-mini-transcribe`).

There are no Firestore rules or index changes. Usage is written only by the server, in `usage/`, `usage/{team}/months/` and `usageSettings/rates` in the Hiring project.

## After deploying, check

1. Admin portal → **Usage & limits** loads, with your companies listed.
2. As a manager in DirectMe → **AI assistant** → type "message everyone: test". Check the card, tap Send, and confirm an employee sees it.
3. Refresh the admin card. That company now shows a small Gemini cost.
4. Optional: set that company's limit to Custom $0 and try the assistant again. It should say the limit was reached. Set the limit back afterwards.

## Tests

`npm run test:v46` covers metering, limits, the owner check, pricing, assistant planning, the ID-prefix groups, same-team sending and voice-to-text billing. The browser checks used a local harness with real backend logic over an in-memory Firestore. Live Firebase, Gemini, OpenAI and phone microphones need a check on the deployed site.
