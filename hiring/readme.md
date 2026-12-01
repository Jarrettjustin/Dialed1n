# DirectMe — unified login

One Netlify site, three doors. Sign in once at `/`, land in the right app.

```
/                  DirectMe sign-in + admin console (companies, users, roles)
/?c=<TEAM-ID>      the same page wearing that company's branding
/employer/         TeamFlow Employer CRM      (role: employer)
/employee/         the onboarding portal      (role: agent)
/directme/         the DirectMe web app
brand.js           per-company branding (CRMs + DirectMe; NOT the sign-in page)
firestore.rules    paste into Firebase Console  ** changed in build 41 **
storage.rules      paste into Firebase Console  ** changed in build 41 **
netlify/functions/ server-side account deletion ** rewritten in build 41 **
_headers           Netlify security headers (HSTS, CSP, nosniff)
icon-*.png         sign-in page favicon / home-screen icon (the round mark)
onboarding-card.png the card shown when a sign-in link is shared
version.txt        which build is live — curl it to check a deploy landed
tests/             security and authorization tests — see tests/README.md
```

One platform, many companies. See **Running more than one company** below;
if you are about to add a second one, read that section and the build 41
note under **Deploy** first.

## What a shared link looks like

The sign-in page's `<title>` is **"Onboarding — Sign in"**, and `/index.html`
carries a favicon, an apple-touch-icon and an `og:`/`twitter:` block pointing
at `onboarding-card.png`. Before that it had a title of "DirectMe — Sign in"
and no icon at all, so a link pasted into Messages showed the platform's name
next to a grey compass.

```
icon-32.png / icon-192.png    tab and bookmark icon (the round mark)
icon-180.png                  what iOS saves to a home screen
onboarding-card.png           1024x1024 card for Messages, Slack, etc.
affordacare-logo.png          the full lockup
```

**Square image, compact card.** Messages draws two different previews and
the image's shape is what picks between them: a wide image (1200x630) gets
the big photo layout with the picture stacked above the title, a square one
gets the compact row — small icon on the left, title and domain beside it.
The card image is therefore the round mark at 1024x1024, and `twitter:card`
is `summary` rather than `summary_large_image`, which asks for the big
layout. It is transparent so it sits on the message bubble rather than in a
white box; `icon-180.png` is the exception and keeps a white plate, because
iOS composites a transparent home-screen icon onto black.

**The address.** `/onboarding` is rewritten to the sign-in page in
`_redirects` with a 200, so a link texted as `…/onboarding` keeps that path
in the bubble and in the address bar instead of collapsing to `/`. Every
asset on that page is referenced from the site root, so it renders
identically from either address.

Link previews are fetched by scrapers that **do not run JavaScript**, so a
preview is whatever is static in `<head>` — the per-company branding below
never reaches it. That is why the title there is neutral: the same page is
every company's front door, and it is an onboarding sign-in whoever opens it.
The images are AffordaCare's, because that is whose onboarding domain this
is; a second company sharing its own domain would get the same card until
its images are swapped in (one static head per site — per-domain previews
would need an edge function).

In an actual browser nothing is lost: once the brand prefetch resolves the
door, `applyBrand()` sets the title to "<Company> — Sign in" and swaps the
tab icon to that company's mark, exactly as it already did for the logo on
the card. An unmapped door falls back to "Onboarding — Sign in" and the
default icon.

## Why one site and not three

Firebase Auth stores its session per origin. If the login page lived on
`login.netlify.app` and the CRM on `crm.netlify.app`, signing in on one would
be invisible to the other and you'd be asked to log in twice. Keeping all
three under one domain means one session, and the redirects are plain
relative paths — nothing to configure.

DirectMe now lives at `/directme/` for the same reason. Hosted on its own
domain it was a separate origin, so signing in on the portal meant signing in
to DirectMe *again*. Same origin means the session carries over — click
DirectMe and you're already in.

The DirectMe page inside both CRMs embeds `/directme/` directly, so it's the
live app rather than a snapshot. That also removed ~1.2 MB of inlined base64
from each CRM file, and updating DirectMe now only means dropping a new build
into `/directme/`.

The **admin approval portal** (`directme-admin-deploy.zip`) stays on its own
site. It does a different job — approving employer teams — and its
`_redirects` rule would swallow the other paths if merged in.

## Deploy

> ### Build 41 — READ THIS ONE BEFORE YOU DEPLOY
>
> This build makes the platform safe to put a second company on. Both rules
> files changed substantially and **the site and the rules must go out
> together.**
>
> Deploying the site without republishing the rules leaves every hole open,
> including one that is being actively exploitable today: any signed-in user
> could rewrite their own `teamId` and walk into another company's data.
>
> Republishing the rules without deploying the site breaks the admin console,
> because the console now writes a public branding record that the old rules
> have no entry for.
>
> **Do steps 4 and 5 in the same sitting as step 1.** There is also one line
> to check first — see *Before you publish* below.
>
> ### One visible change for TrueCare's people
>
> The bare `/` sign-in page is now **DirectMe**, not TrueCare. It has to be:
> TrueCare is a tenant like any other now, and a platform whose front door
> wears one client's logo cannot host a second one.
>
> TrueCare staff who have `/` bookmarked will notice. Give them their branded
> link (**Copy link** on TrueCare's row), or map a domain to them, before you
> deploy — not after the first confused phone call. Their portal and CRM are
> unchanged; this is only the sign-in card.

### Before you publish

Open `firestore.rules` and find `isOwner()`. It pins the platform owner by
Firebase Auth UID:

```
request.auth.uid in [
  'EQI1dWuLdoRsG4XUdLS9xHrM5wh1'
]
```

Confirm that is really your UID: Firebase Console → Authentication → Users →
the **User UID** column for `justin@truecarehealths.co`. If it differs, fix
it in **three** places before publishing — `firestore.rules`,
`storage.rules`, and `OWNER_UIDS` near the top of `index.html`. They must
match. `node tests/audit-rules.js` checks that they do.

Getting this wrong locks you out of your own admin console. It is recoverable
— edit the rules in the Firebase Console and republish — but it is an
unpleasant five minutes.

### Steps

1. Deploy the site **with a method that installs dependencies and builds the
   functions** — the Netlify CLI or a connected Git repository. See
   *Deploying, properly* below.

   > Dragging the folder into the Netlify dashboard is **not** enough any
   > more. Drag-and-drop uploads files as they are: it runs no `npm install`,
   > so `netlify/functions/*.js` deploy without `firebase-admin` and both
   > functions fail at runtime — account deletion, and the employee
   > assistant. The static pages would look perfectly fine while doing it.
2. Firebase Console → Authentication → Sign-in method → enable
   **Email/Password**.
3. Firebase Console → Authentication → Settings → Authorized domains → add
   your Netlify domain.
4. Firebase Console → Firestore → Rules → paste `firestore.rules` → Publish.
5. Firebase Console → Storage → Rules → paste `storage.rules` → Publish.
   This one is what lets employees upload their onboarding documents.
   Skip it and the checklist still sends, but no file goes with it —
   and the employee is told so rather than left assuming it worked.
   See **Secure document uploads** below for what to test afterwards.
6. Sign in to `/` as yourself. The console backfills a `publicBranding`
   record for every existing company on load — that is what makes branded
   links work for companies created before this build. It is automatic;
   you only need to open the console once.
7. Check the console for a red banner. If one appears saying this account is
   not the platform owner, the UID in the rules is wrong — see *Before you
   publish*.

### Deploying, properly

Two ways. Both install `package.json` and build `netlify/functions/` server
side; neither needs you to upload `node_modules` yourself.

**Netlify CLI** — good for a one-off deploy from this folder:

```
npm install -g netlify-cli     # the CLI itself, once per machine
npm install                    # THIS FOLDER's dependencies (firebase-admin)
netlify login
netlify link                   # choose the EXISTING onboarding.affordacareaca.com site
netlify deploy --build --prod
```

`npm install` in this folder is not optional and not the same command as the
one above it. It creates `node_modules/` from `package.json`, which is what
gives `netlify/functions/*.js` their `firebase-admin`. Skip it and both
functions deploy broken — the assistant and account deletion — while every
static page looks perfectly fine.

**`netlify link`, not `netlify init`.** `link` attaches this folder to the
site you already have. `init` creates a *new* site, which would give you a
second deploy of the same portal on a different URL, without your environment
variables and without your custom domain. At the prompt choose **Use current
git remote / Search by full or partial site name**, and pick the site serving
`onboarding.affordacareaca.com`. To skip the menu entirely:

```
netlify link --name <the site name shown in Netlify>
```

Confirm you are pointed at the right one before deploying:

```
netlify status        # Site name / URL must be your existing project
```

**Connected Git repository** — better, because every push redeploys:

```
git init && git add -A && git commit -m "restore assistant backend"
git remote add origin <your repo url>
git push -u origin main
```

Then in Netlify: **Add new site → Import an existing project**, pick the repo,
leave the build command empty, publish directory `.`, functions directory
`netlify/functions`. `netlify.toml` already declares both.

`node_modules/` should not be committed; Netlify runs `npm install` from
`package.json` on its own.

#### Verifying the deploy

Two stages, and **the first one does not prove the assistant works.**

**Stage 1 — the function exists and is protected.** Netlify's **Functions**
tab must list **two**: `chat` and `delete-agents`. If it lists one, or none,
the deploy did not build them — almost always a drag-and-drop, or a missing
`npm install`.

```
curl -s -i -X POST https://onboarding.affordacareaca.com/.netlify/functions/chat
```

- `401` — the function is deployed and refuses unauthenticated callers.
- `503` — deployed, but an environment variable is missing; the body names it.
- `404` — it did not deploy at all.

**A `401` proves only that the endpoint is protected.** It says nothing about
whether your Gemini key works, whether the model exists, whether the service
account can verify a token, or whether Firestore is readable from the
function — every one of those is checked *after* authentication, so an
unauthenticated request never reaches them. Do not read a 401 as "working".

**Stage 2 — a real answer, signed in.** This is the only verification that
counts, and it takes four minutes:

1. **Employee, text.** Sign in at `/employee/` as a real Affordacare
   employee. Ask something an onboarding bot could not have canned, e.g.
   *"Explain the difference between FFM certification and AHIP in two
   sentences."* You want a specific, fluent answer — not an error, and not
   something that reads like a template.
2. **Employee, screenshot.** Paste or drag a screenshot in and ask *"what
   should I click here?"* The answer must describe what is actually on that
   screen. This is the end-to-end proof: image encoding, the request size
   budget, and the model's vision all at once.
3. **Employer, text.** Sign in at `/employer/` as an Affordacare employer,
   click **Need Help?** in the sidebar, ask a question, get an answer.
4. **Employer, screenshot.** Same panel, drag a screenshot in, ask about it.
5. **Another company is still refused.** Sign in as a non-Affordacare
   employee. There must be no **Need Help?** button in that CRM, and the
   employee portal's chat must answer *"The assistant isn't enabled for your
   company."* — a refusal from the server, not a crash.
6. **Nothing else regressed.** Delete a test agent from **All Joined Agents**
   (that is the other function, and it shares `FIREBASE_SERVICE_ACCOUNT`),
   and send a document from the employee portal.

If step 1 fails, the function log tells you which of the four it was: a
status line like `[chat] upstream status 429` or `[chat] token rejected:
auth/argument-error`. See *If it stops working* below.

### Environment variables

Netlify → Site configuration → Environment variables. These are read
server-side only and never reach the browser.

> **Both credentials must exist on THIS Netlify project.** Environment
> variables belong to a site, not to your Netlify account: setting them on
> the old project does nothing for this one, and neither does having the
> service account working in Firebase. `GEMINI_API_KEY` is already on the new
> project — **`FIREBASE_SERVICE_ACCOUNT` has to be added there too**, or the
> assistant returns *"isn't configured yet"* to every employee and account
> deletion stays broken.
>
> When Netlify asks for a **scope**, both need at least **Functions**. The
> safe choice is *Functions* only: that is the only place they are read, and
> a variable scoped to Builds or Post-processing is exposed to more of the
> pipeline than it needs to be. Do **not** scope either to anything that
> reaches the browser. Neither value is in this ZIP, and neither should ever
> be pasted into a file inside it.
>
> Setting them by CLI instead of the dashboard:
>
> ```
> netlify env:set GEMINI_API_KEY "<key>" --scope functions
> netlify env:set FIREBASE_SERVICE_ACCOUNT "$(cat service-account.json | tr -d '\n')" --scope functions
> ```
>
> Keep `service-account.json` outside this folder, or `.gitignore` it — it is
> a private key.

| Variable | Required | What it does |
|---|---|---|
| `GEMINI_API_KEY` | yes, for the assistant | Google AI Studio key. Read by `chat.js` via `process.env` at call time. It is never sent to the browser, never logged, and never written into this repo. |
| `FIREBASE_SERVICE_ACCOUNT` | yes, for both functions | The service-account JSON, as one line. Already required by `delete-agents.js`; `chat.js` uses the same value to verify ID tokens. |
| `GEMINI_MODEL` | no | Defaults to `gemini-3.5-flash` — current, generally available, and image-capable. Set it to another current model (`gemini-3.8-flash`, `gemini-2.5-pro`, …) without touching code. |
| `CHAT_ALLOWED_TEAMS` | no | Comma-separated team IDs allowed to use the assistant. **Defaults to Affordacare's ID alone**, so switching the function on does not start billing your Gemini key for every tenant. `*` allows any signed-in employee who has a company. |
| `GEMINI_TIMEOUT_MS` | no | Defaults to 20000. Keep it under the site's function timeout (10s on the default Netlify plan — raise the timeout or lower this if answers get cut off at exactly ten seconds). |
| `PLATFORM_OWNER_UIDS` | no | Shared with `delete-agents.js`. Note that setting it stops `audit-rules.js` being able to verify the owner, since it reads source, not your Netlify settings. |

Changing any of these needs a redeploy (or **Trigger deploy → Clear cache and
deploy site**) before the functions see the new value.

## The employee assistant

`netlify/functions/chat.js` backs the chat box in the employee portal —
Step 1, the Affordacare Step 2 page, and **Need Help?**. The page POSTs
`{prompt, imageBase64, history}` to `/.netlify/functions/chat` and renders the
`answer` field that comes back. It had been missing from the build entirely,
which is why the box only ever said *Unable to reach the assistant right now*.

### It is a second front door, like account deletion

Same lesson as the section above, and it applies for the same reason: the
Admin SDK ignores `firestore.rules`, so this function has to authorise itself.

**The team ID in the request body is ignored.** It has to be — a request body
is whatever the sender typed, and `curl` can type anything. Every request
must carry a Firebase ID token in an `Authorization: Bearer` header; the
function verifies it with `checkRevoked` (so a revoked session or an account
disabled in Firebase Auth is rejected), reads `users/{uid}` with the Admin
SDK, and takes the company from **that** record. A disabled account, an
account with no profile, an account with no company, and a company that is
not on the allowlist are all refused before Gemini is called — which matters
for the bill as much as for access.

`role: "admin"` is not a shortcut here either. The only identity with reach
beyond its own company is the platform owner, by UID, exactly as in
`delete-agents.js`.

### What it can and cannot do

It calls **Google's Gemini API** with your own key. That is not the same
product as the Gemini website, and it will not always give the same answer to
the same question: different model version, different system instruction, no
chat history beyond what this page sends, and none of the website's extra
tooling.

**Live web search is a separate Gemini feature and it is not enabled here.**
The assistant answers from the model's training plus whatever is in the
conversation. It cannot look up a carrier's current requirements, today's
CMS deadlines, or anything else on the live web, and it is told to say so
rather than guess. If you want that, it is the Google Search grounding tool
on the `generateContent` call — a deliberate addition, with its own cost and
its own accuracy caveats, not a switch that is off by accident.

It is a **general assistant**, not a checklist bot. The system instruction
gives it the Affordacare onboarding context and tells it to answer whatever
is asked; it is explicitly told never to say a question is out of scope. It
is also told not to invent policies, deadlines, commission figures, or
carrier requirements, and to point people at their contracting manager for
those.

There are **no canned fallback answers**. If Gemini cannot be reached, the
employee is told that in plain words. Nothing in this function will ever hand
someone a scripted reply that reads like a real answer.

### In-flight requests are cancelled on sign-out

Clearing the messages is not enough on its own. Aborting a `fetch` is
asynchronous, so a reply that is already on the wire when somebody signs out
will still resolve — and without a guard it paints one person's answer into
the next person's freshly emptied panel.

Both portals therefore raise `dm-chat-reset` on sign-out and whenever the
signed-in UID changes, and `chat-client.js` does two things with it: it
aborts every request in flight, **and** it moves a session counter on. Each
send remembers the counter it started with; if it has moved by the time the
response resolves, the answer is dropped rather than rendered. Tests cover
both halves, including the case where the token was fetched just before the
reset landed.

### Conversation state is temporary, on purpose

The chat lives in React state in the open tab and nowhere else:

- **Not in Firestore.** No chat, question, or screenshot is written to any
  collection.
- **Not in `localStorage`.** The onboarding checklist uses `localStorage`;
  the chat deliberately does not.
- **Not on the server.** `chat.js` keeps nothing between requests. This is
  why the page sends `history` with every request — the conversation exists
  only in the browser, and replaying it is the only way the model has any
  context at all. Closing the tab ends the conversation.
- **Cleared on sign-out and on an account change,** in both portals —
  including anything still in flight. See the section above. The reset
  button in the employee chat header and **Clear** in the employer panel do
  the same thing on demand.

Screenshots are held in memory, sent once, and dropped. Nothing goes to
Firebase Storage.

### Screenshots, and the size budget

Three ways in, in both portals: the paperclip, drag-and-drop, and paste from
the clipboard (Print Screen → Ctrl-V). PNG, JPG, WebP, GIF, and HEIC.

**The limit that matters is Netlify's, not Google's.** Netlify rejects a
function request over 6 MB and measures the *encoded* body — and base64
inflates a file by 4/3. The first cut of this allowed 5 MB decoded, which is
about 6.7 MB on the wire: refused by the platform before the function ran at
all, so the employee saw an opaque failure instead of the polite "too large"
message, and nothing reached the function log to explain it.

So screenshots are now shrunk **in the browser before they are sent**
(`chat-client.js`, shared by both portals): scaled to 1600px on the longest
side and recompressed until they fit ~1.4 MB encoded. A 2400×1600 screenshot
lands at about 1 MB — roughly a sixth of the cap, leaving the rest for the
conversation history. Small images are sent untouched, so a crisp 200 KB PNG
of small print stays crisp.

The numbers, worked backwards from the cap:

| | |
|---|---|
| Netlify's hard limit | 6.0 MB encoded |
| Backend refuses the whole body past | 4.5 MB (`MAX_BODY_BYTES`) |
| Backend refuses an image past | 3.0 MB encoded ≈ 2.25 MB decoded |
| Browser refuses to send an image past | 2.5 MB encoded (`HARD_MAX_B64`) |
| Browser shrinks everything down to | ~1.4 MB encoded |

Anything that still will not fit after compressing comes back as a sentence
asking for a crop — in the chat box, before anything is sent. The backend
enforces its own limits again regardless, because a browser is not a place to
enforce anything: a hand-made `curl` gets a 413 with the same explanation.

### Answers are sanitized before they are rendered

The model returns Markdown, the page converts it to HTML and injects it with
`dangerouslySetInnerHTML`. `marked` does not sanitize, so **DOMPurify** now
runs over the result with a narrow tag and attribute allowlist. If the
DOMPurify script fails to load, the renderer falls back to escaped plain
text rather than unsanitized HTML — the safe direction.

### What gets logged

Status codes and error codes, nothing else. Never the API key, never a
prompt, never a screenshot, never an upstream error body (a Gemini error can
quote the prompt back at you). A failing assistant looks like
`[chat] upstream status 429` in the function log, which is enough to tell a
rate limit from a dead model from a bad key.

### If it stops working

| What the employee sees | What it means |
|---|---|
| *isn't configured yet (missing GEMINI_API_KEY)* | The variable isn't set on this site, or it was set after the last deploy. |
| *isn't configured yet (missing FIREBASE_SERVICE_ACCOUNT)* | Same, for the service account. Account deletion will be broken too. |
| *its API key was refused* | The key is wrong, revoked, or the Generative Language API isn't enabled on that Google project. |
| *model isn't available* | Google retired the model. Set `GEMINI_MODEL` to a current one from ai.google.dev/gemini-api/docs/models. |
| *over its rate limit* | Free-tier quota. It resolves on its own; a paid tier raises it. |
| *took too long to answer* | Hit `GEMINI_TIMEOUT_MS`, or the site's function timeout is lower than it. |
| *isn't enabled for your company* | Working as designed — that team isn't in `CHAT_ALLOWED_TEAMS`. |
| *signed out / session expired* | The ID token was missing or stale. A refresh fixes it. |

### The employer side: "Need Help?" in the sidebar

Affordacare employers get the same assistant from the CRM: a **Need Help?**
button at the bottom of the sidebar opens a panel on the right with typed
questions, screenshot upload, drag-and-drop and paste. Esc or the backdrop
closes it; **Clear** empties it.

Two files, both plain scripts, neither inside the compiled React bundle:

- `chat-client.js` — shared with the employee portal. The size budget, the
  authenticated request, cancellation, and Markdown sanitising live here
  once, so the two portals cannot drift apart. They already had different
  size limits for about an hour, which is why this file exists.
- `employer-assistant.js` — the button and the panel.

**Why not in the bundle.** The CRM is compiled; `tf-docs-modal.js` already
augments that same sidebar from outside it (the new-documents badge) with a
MutationObserver, because React re-renders the nav and puts back what it
thinks belongs there. The assistant button follows that pattern, so a
re-render cannot lose it.

**Other companies are untouched.** The button is drawn only when the
signed-in profile's `teamId` is Affordacare's; for anyone else the script
does one comparison and stops — no button, no panel, no styles injected.
That gate is cosmetic, though: authorisation is the function's job, from a
verified token, and an employer of another company who calls the endpoint by
hand gets a 403 from the server.

## Portal uploads -> the Documents tab

An employee ticks their checklist and/or attaches files, taps **Send to my
employer**, and the portal writes ONE record to `docSubmissions/sub_{uid}`:
who they are, the checklist items, and a list of the files it managed to
store. The CRM's bridge watches that collection for its own `teamId`, and
`TFapplyPipes` ticks the matching A–F columns on the employee's New Hires
row and files the submission into the panel under the Documents table.

Files themselves go to Firebase Storage at
`users/{uid}/documents/{category}/{timestamp}_{name}`, or into `docFiles`
(chunked base64) when Storage cannot be reached at all. Both are readable by
the employee who owns them and by active staff of the same company, and by
nobody else — that is `storage.rules` and `firestore.rules`, unchanged.

### What was broken: the columns were matched on wording

Every column has a positional code — A, B, C… — and the CRM can resolve a
column by that code whatever it is called. But the portal only ever sent the
checklist item's **label**, and the CRM matched on the words. That holds
right until the two sides word a column differently, which they already did
twice:

| the portal said | the CRM's column said | result |
|---|---|---|
| E&O Certificate | E&O Certificate (optional) | never matched |
| FFM Certification | AHIP Certification | never matched |

The second is Affordacare's own rename — they sell ACA, so their portal says
FFM where the shipped workflow says AHIP. So **columns C and D never ticked
from the portal** and somebody had to tick them by hand.

Now every checklist item and every uploaded file carries its category id and
its column code, decided in the portal from one table:

| Employee category | id | Column | Code |
|---|---|---|---|
| Government-issued ID | `government_id` | 1. Government-issued ID | A |
| Insurance License Certificate | `insurance_license` | 2. Insurance License Certificate | B |
| E&O Certificate | `eo_certificate` | 3. E&O Certificate (Optional) | C |
| FFM Certification | `ahip` | 4. FFM Certification | D |
| PDB Form | `pdb` | 5. PDB Form | E |
| Other document | `other` | 6. Any other requested documents | F |

`ahip` keeps its id even where Affordacare shows the words "FFM
Certification": the id is in the Storage path and in the rules allowlist, so
renaming it would move every file that already exists.

The CRM now resolves a column in this order — **code**, then **category
id**, then the old normalised-name match. That last step is kept so
submissions sent by an older portal build still land. The two maps
(`TC_DOC_CODES` in the portal, `TF_DOC_CODES` in the CRM) are checked
against each other by `node tests/audit-rules.js`, because if they ever
disagree a document ticks the wrong column, which looks like it worked.

Renaming a column in the CRM no longer breaks anything: codes are
positional, so the words are free to change.

### What was broken: an uploaded file ticked nothing

Ticking boxes was wired up; uploading a file was not. A file categorised FFM
Certification landed in the panel but left column D empty, so a row could
show a document sitting right there and an unticked box above it. Files now
tick their own column, whether or not the employee also remembered to tick
the box.

### A ticked box is not a document

The two are deliberately kept apart, because conflating them is how an
employer ends up believing they hold a licence certificate they have never
seen:

- The submission record carries `withFiles` (columns with a real file) and
  `checkedOnly` (columns ticked with nothing attached).
- A submission with ticks and no files shows **"Checklist only — no files
  uploaded yet."** in the panel.
- Clicking that employee's name opens a window that says *"No documents
  uploaded yet — this employee sent checklist selections only"* and then
  lists what they ticked, labelled as checklist claims.
- Ticking a box never creates a file record anywhere.

### The count, and the Submitted Documents window

The panel's badge used to count **submissions**, so three files from one
employee read as "1" and a checklist-only send also read as "1". It now
counts documents, with the submissions spelled out beside it ("3 files from
2 employees").

Clicking an employee's name in the Documents table opens their Submitted
Documents window (`tf-docs-modal.js`), which now shows, per file: the
category **under the employer's own column name**, the filename, the
submission date, and a Download button that goes through the CRM's existing
storage helper — so the real access rules run, unmodified.

### Re-sending

- The portal keeps the files from earlier sends and appends; it never
  replaces the list, so a second send cannot lose the first send's files.
- Files are de-duplicated on name + size, so re-sending after a failure
  uploads only what is missing.
- The send button is disabled while a send is in flight, so a double-click
  cannot produce two records.
- The CRM keeps a ledger of which submission-and-timestamp it has already
  applied, so a re-firing feed cannot tick the same box twice. The ledger is
  per browser, but it only suppresses duplicate *activity entries* — the
  ticks themselves are idempotent, so a second manager on a second device
  sees the same result.
- A previously ticked column is never unticked by a later send.

### If files still do not arrive

The wiring above is verified by tests. What it cannot do is store a file in
a Firebase project that will not accept one. If the panel shows a submission
with the checklist ticked and **no files**, the upload is being refused, and
the portal's own **Upload check** link (under Send to employer, on the
employee's page) will say which layer refused it and with what status. The
usual causes are Storage never being enabled for the project, or
`storage.rules` never being published. See *Secure document uploads* and
*When an upload sits at 0%* below — and note that the portal falls back to
storing the file in Firestore (`docFiles`) when Storage cannot be reached,
so publishing `firestore.rules` matters even if you never turn Storage on.

## The Manager Scoreboard

On the CRM's Tasks page, below the questions/messages table. Build 42 reset
it and cut it down to the two managers who actually use it. Build 41.9 makes
that reset **per company**: AffordaCare's board clears, TrueCare's stands.

### What the numbers used to be

`TQ_SCORES()` returned four hardcoded managers with demo figures — Josue
Nord on 98/48, and so on — and the seed carried `scoreTotal: 301`. None of
it was ever earned; it was sample data that shipped, and real completions
were being added on top of it.

### The roster

```js
var TQ_MANAGERS = ["Roberto Gutierrez", "Justin Jarrett"];
```

That array is the scoreboard, in the order the two rank while tied. A name
not on it is left out of the table **and** out of the four summary cards.
Leaving someone off deletes nothing: their account, tasks, replies and
completion history are untouched, and if they complete an item their credit
is still recorded in state — it just is not displayed here. Add a name back
and they reappear with whatever they had.

### How the reset works

The counts live in the persisted CRM state — `localStorage` per user, and
`crmState/{teamId}` in Firestore — so zeroing the seed would not have been
enough on its own. Every existing workspace would have loaded its old 301
straight back out of the cloud on the next refresh.

So it is a stamped migration rather than an edit — and the schedule is
keyed by Team ID, because a platform with more than one company in it needs
to clear one board without touching another:

```js
var TQ_RESET_TEAMS = {
  "709D-37M-1W6A-A79": "2026-09-20-affordacare-reset-2"    /* AffordaCare */
};
```

`TQreset(state, teamId)` runs wherever state enters the app — the initial
load and the Firestore snapshot listener. If that company has a reset
scheduled and its state does not carry that reset's marker, it zeroes
`scores` and `scoreTotal` and stamps it. **A company that is not in the map
is returned untouched, whatever its state carries.** The stamp is saved with
everything else, so this happens **exactly once per company**: refreshing,
signing out and signing back in all keep the zeros, and anything earned
after the reset is never touched.

The Team ID is compared trimmed and upper-cased. The connected Team ID wins
where the caller has one (the snapshot listener and every cloud write pass
it); the initial load from `localStorage` has not connected yet, so the
state's own `teamId` answers it, then the signed-in profile.

### Why AffordaCare needed a second one

The first reset was global and stamped with `TQ_SCORE_EPOCH`. It also ran
*before* `TQout()` existed, so unreset demo counts got written to the cloud
carrying a valid-looking marker — and `TQreset()` is idempotent on the
marker, so those numbers froze. That is how AffordaCare, where nobody has
answered anything, opened the scoreboard on 78 questions / 36 messages /
114 resolved: two of the four demo figures that used to ship.

AffordaCare's entry above is a marker that record does not carry, so the
board zeroes once on its next load. TrueCare is not in the map, so its
counts and its stamp are never looked at again.

`TQout()` stays exactly as it was, now team-aware: nothing writes the score
block directly, so counts can only ever be stamped after they have been
through the reset. Unreset state writes zeros, not a false stamp.

### The merge that brought the numbers back

Fixing the reset helpers was not enough, and build 41.9 shipped with the
board still able to return to 78/36/114. State arrives from Firestore
through a field-by-field merge, and the three score fields each chose their
own source:

```js
scores:     $e.scores     || je.scores
scoreTotal: $e.scoreTotal != null ? $e.scoreTotal : je.scoreTotal
scoreEpoch: $e.scoreEpoch || je.scoreEpoch
```

On a cloud record written before `scoreEpoch` existed, arriving into local
state that had already been reset, the counts came from the cloud and the
marker came from **local state** — so the legacy numbers arrived wearing an
"already reset" stamp. `TQreset()` honoured the marker and passed them over,
and `TQout()` then wrote them back stamped. Restored and frozen, by a merge,
with every reset helper behaving correctly.

**The rule now:** `scores`, `scoreTotal` and `scoreEpoch` are one value in
three fields. `TQapplyCloudScores()` takes the whole block from whichever
side supplies it and never mixes the two, and `TQcloudScores()` treats a
record with counts but no marker as **unreset** — a missing marker is
information, not a gap to fill in from somewhere else. The initial load out
of `localStorage` follows the same rule through `TQapplyStoredScores()`.

Because a contaminated record already carries a valid-looking marker, the
merge fix alone cannot clear it. AffordaCare's entry is therefore bumped to
`-2`: a marker nothing stored can be wearing, so the board zeroes once more
and this time stays zero.

### How the corrected data reaches the cloud

The snapshot handler sets a ref that tells the next autosave "this was our
own write echoing back, skip it". Set unconditionally — as it was — a reset
performed *while loading a snapshot* would sit in the browser and never
reach Firestore, so the next device to open the CRM would be served the bad
numbers again.

That flag is now conditional:

```js
Xn.current = !TQneedsWriteBack(tfSt.current || {}, $e, v)
```

`TQneedsWriteBack()` compares what the reset produces against what the cloud
record actually stores. When they differ the skip is withheld, the ordinary
500ms debounced save runs, and it writes the corrected `scores`,
`scoreTotal` and `scoreEpoch` through `TQout()`. It is the same save the CRM
already used for everything else, writing the same full document — the
non-score fields in it were merged from that snapshot moments earlier, so
nothing unrelated is overwritten. When the record is already correct the
flag is set as before and ordinary echoes stay quiet.

No Firestore rules change, and no record needs deleting by hand: the
repaired app corrects AffordaCare's own record on its next load. TrueCare is
not in `TQ_RESET_TEAMS`, so `TQneedsWriteBack()` returns false for it and
nothing is ever written back on its behalf.

### New companies start clean

The path that seeds a company's first `crmState/{teamId}` record used to
copy whatever state was in the browser at that moment — so connecting a new
Team ID from a browser that still held another workspace handed that
workspace's scores to the new company. It now seeds from `TQfresh(teamId)`:
zeros, always. There is nothing of theirs to carry in yet.

It zeroes the counters and nothing else. Questions, messages, replies,
completion records and the `scored` flags are all left alone — and that flag
is the baseline that stops history repopulating the board, because every
item completed before the reset is already marked `scored` and can never
award a point again.

> **The stamp has to be persisted.** `scoreEpoch` is written in all four
> places the CRM saves to Firestore. If it is ever dropped from one of those
> payloads, the migration stops being a one-time reset and becomes a wipe on
> every reload — which looks perfectly correct on the day and quietly loses a
> week of counts. `tests/scoreboard.test.js` reloads the state ten and
> twenty-five times over and asserts the counts survive, for exactly this
> reason — and asserts alongside it that TrueCare's 301 is still 301 after
> the same treatment.

> **Test the path, not just the helper.** The 41 helper tests all passed
> while the merge above was putting 78/36/114 back on the board, because
> none of them ever ran the merge. The snapshot suite now lifts the setState
> updater **out of `employer/index.html` by balancing its parentheses** and
> runs whatever the source actually passes — a legacy record with no marker,
> a record already stamped by the broken build, stale local state, earned
> points echoing back ten times, and a TrueCare record that must come
> through untouched. The stored-state load is lifted the same way. Change
> the merge and these run against the change rather than quietly matching
> nothing.

**To reset a company later:** give it an entry in `TQ_RESET_TEAMS`, or
change the marker string it already has to today's date. That is the whole
procedure, and it moves nobody else's board.

### Live counting

Unchanged, and it already did the right thing. When a manager marks an item
complete, `onInboxComplete` credits the signed-in user — **whoever actually
answered it, not whoever it was assigned to** — awards a point to `q` or `m`
by the item's type, and sets `scored: true` on the item so the same
completion can never be counted twice. Re-completing an item awards nobody.

The **Total Responses** card is summed from the rows on the board rather
than from `state.scoreTotal`, so it always agrees with the table underneath
it and excludes anyone off the roster. `scoreTotal` is still maintained in
state; nothing else changed about it.

### The layout

The four cards used to drop to a 2×2 block below 1300px, which is wide
enough that an ordinary laptop window got the stacked version. They now stay
on one row across the desktop range, tightening their padding below 1150px
rather than wrapping; 2×2 is a tablet layout and single column a phone one.
Long names ellipsize instead of pushing the row apart.

One cosmetic pin: `tqColor()` hashes a name into an eight-colour palette,
which would have put Roberto on the same dark blue as Justin — two blue
circles side by side. `TQ_MANAGER_AV` pins his avatar to the violet in the
reference design. Anyone without an entry still gets the hash.

### Migrating TrueCare's existing data

Nothing to migrate, and nothing is deleted or rewritten. The new rules read
the same fields the old ones did; they just compare more of them. Specifically:

- Existing `users/` records already carry `teamId`, so every TrueCare account
  keeps working with no change.
- Existing `teams/` records gain optional fields (`contacts`,
  `contractingCc`, `uplineName`, `customDomain`) the first time you save that
  company in the console. Until then **TrueCare's portal is unchanged whether
  or not you touch it** — its fallback is keyed to TrueCare's Team ID. Any
  *other* company with those fields empty shows its employees a "not set up
  yet" notice rather than TrueCare's details; the console flags what is
  missing on that company's row.
- `publicBranding/` and `publicDomains/` are new. The first is written for
  you on step 6; the second only exists once you map a custom domain.

The one behaviour that genuinely changes for existing users is covered under
*What stops working on purpose* below.

## What's at each URL

| URL | What it is |
|---|---|
| `/` | Sign-in for everyone, and the accounts console once an admin is in |
| `/approvals/` | Employer approvals dashboard (pending/approved employers, team codes) |
| `/employer/` | TeamFlow CRM |
| `/employee/` | TrueCare onboarding portal |
| `/directme/` | DirectMe messaging |

The console header links to all of them, so you never have to type a URL.

## Running more than one company

One Firebase project, one Netlify site, as many companies as you like. A
company is a `teams/{teamId}` record; every piece of data anywhere on the
platform carries that `teamId`, and the security rules compare it on every
read and every write.

### Adding one

**Create Business Account** → name, **Generate Team ID**, two logos, and the
onboarding team. Then **Create New User** against that Team ID for each of
their people. Then **Copy link** on the company's row and send it to them.

That's it. No second Firebase project, no second deploy, no copy of this ZIP.

### Three tiers, and they are not the same thing

| | What it is | How it's granted |
|---|---|---|
| **Platform owner** | You. Creates companies and accounts, edits branding, reaches across companies for support. Belongs to no company. | A Firebase UID hardcoded in both rules files. Cannot be granted from a browser. |
| **Staff** | `role: employer` inside one company. Full run of that company. | A field on their `users/` record, which only you can write. |
| **Member** | `role: agent` — what the console calls an Employee. Their own records plus the shared company surfaces. | Same. |

The distinction between the first two is the fix for the biggest hole in the
old build. `isAdmin()` used to mean "this account's document says admin", and
a document is a thing that can be wrong, forged, or left over. Ownership is
now a UID in the rules, which the client cannot influence at all. An account
carrying `role: "admin"` gets exactly nothing from it any more.

### Branded login links

Every company gets `https://your-site/?c=<TEAM-ID>`, which paints their name
and logo on the sign-in card. **Copy link** in the console puts it on your
clipboard.

What the link does not do is the important half:

- It does not grant, imply or affect membership. After sign-in the
  destination comes from the account's own `users/{uid}.teamId`. An
  AffordaCare employee who opens TrueCare's link lands in AffordaCare,
  wearing AffordaCare's branding.
- It reads `publicBranding/{teamId}`, a deliberately thin mirror holding a
  name and two logo URLs. The private `teams/` record — owner, email,
  contacts, settings — is not readable before sign-in, and is not readable by
  another company after it either.
- It cannot be used to discover your client list. `get` on an exact Team ID
  is public; `list` is denied, so the collection cannot be enumerated.
- An unknown or malformed code shows the neutral door, the same as a code for
  a company with no branding on file. It does not confirm what exists.

The plain `/` with no `?c=` is still the neutral door, and still works.

### A company on its own domain

Three steps, and all three are required — the third is the one people skip.

1. **Point the domain at this site.** Netlify → Domain management → add a
   custom domain, then the CNAME (or A record) it gives you, at your
   registrar. Netlify issues the certificate.
2. **Authorize it in Firebase.** Firebase Console → Authentication → Settings
   → **Authorized domains** → add the hostname. Miss this and sign-in is
   refused on that domain with an unhelpful error.
3. **Map it to the company.** Admin console → the company → **Custom domains**
   → type the hostname → Save.

Step 3 is a lookup table, not configuration: it writes
`publicDomains/{hostname} → teamId`, and the sign-in page reads it when there
is no `?c=` in the URL. Typing a domain there cannot do steps 1 and 2 for you
— DNS, TLS and Firebase's authorized-domain list are three separate services
and none of them can be configured from a web page.

### Several domains for one company

The box takes **one hostname per line**, and a company can hold as many as you
like. All of them open that company's sign-in page and land its people in the
same portal — there is one company record behind them.

```
onboarding.affordacareaca.com
equitycoresolutiononboarding.com
```

Each hostname still needs steps 1 and 2 of its own: added to this Netlify site
(as a domain alias is fine) and listed under Firebase → Authorized domains.
Netlify pointing a domain at the site is not the same as this platform knowing
which company it belongs to — a domain that reaches the site but is not in
this box gets the neutral DirectMe door, which is exactly what you would see
if you added it in Netlify and stopped there.

Removing a line unmaps that hostname on the next save. Adding one never
disturbs the ones already working, and the whole change is a single atomic
write, so a half-applied state is not possible.

A hostname belongs to exactly one company; the console refuses to take one
that another company already claims, and says which. If a domain should later
move to its own company, remove it from the first company, save, then add it
to the second.

> **An earlier draft of this file told you to use a Netlify rewrite for step 3:**
>
> ```
> https://portal.affordacare.com/   /?c=AFFO-1234-5678-9ABC   200
> ```
>
> **That does not work, and it is worth knowing why.** A `200` rewrite is
> server-side — Netlify serves the content of the rewritten path while the
> browser's address bar, and therefore `location.search`, still shows what was
> actually requested. The page would have looked for a `?c=` the browser never
> had, and quietly shown the neutral door on every visit. A `301` would put it
> there, but then a query string appears on the company's own domain, which
> rather defeats the point of giving them one. Hence the lookup table. If you
> have that rewrite in your `_redirects`, delete it.

One more thing worth being clear about: keep the login page and the portal on
the **same** domain. Firebase Auth sessions are per-origin, so bouncing
someone from `login.affordacare.com` to `portal.yoursite.com` signs them out
on arrival. One origin, relative paths, no redirect.

A domain points at exactly one company; the console refuses to repoint one
that is already in use, and clears the old mapping when you change or remove
it. The **Copy link** URL keeps working either way.

### Why the company's logo is there in the first frame

A branded door has to answer "whose door is this?" before it can be drawn,
and the answer lives in two Firestore documents: the hostname gives a Team
ID, the Team ID gives a name and two logo URLs.

Until build 41.7 that question was asked late — after the Firebase SDK had
loaded and the session had resolved — and the sign-in card was already on
screen by then, wearing DirectMe. Employees at a company on its own domain
watched the platform's name for roughly a second before their own replaced
it. Nothing was broken; it just looked like it was.

Three changes, none of which alter what is shown:

- **The question is asked sooner.** A small script in `<head>` fetches both
  documents over the Firestore REST API at parse time, before the SDK is
  even requested. They are the two `allow get: if true` collections in
  `firestore.rules` — readable without signing in is the entire reason they
  exist — so no SDK and no session are needed to read them. The answer is
  normally in hand before the card is ready to be shown.
- **The card is not shown wearing the wrong name.** The logo and company
  name start blank, with their space reserved, and are filled in and
  revealed together — including the logo bitmap itself, so the card arrives
  finished rather than assembling itself.
- **A returning employee pays nothing.** The answer is cached in the
  browser under the exact hostname (or `?c=` code) it was resolved for, so
  the second visit is correct in the first frame with no network at all.
  Keyed that way, one company's logo cannot be painted on another's door;
  a door that stops being mapped drops its cache and returns to neutral.

If any of it fails — offline, a blocked request, a browser refusing
`localStorage` — the original two-round-trip path over the SDK still runs,
and a 2.5-second timeout reveals the neutral door rather than leaving
someone looking at a card with no name on it. The neutral DirectMe door on
an unmapped address is unchanged and still correct.

Nothing here grants access. It is a picture; membership still comes from
the signed-in account's own record.

### The Manager Scoreboard showed numbers nobody earned

Build 41.8. A company whose CRM had never had a single question answered
opened the scoreboard and found a manager sitting at 78 questions and 36
messages. Those are two of the four demo figures that used to ship with the
CRM (98/48, 78/36, 61/27, 42/18) -- sample data, never earned by anybody.

Build 41.5 already zeroed them, through a stamped migration: `TQreset()`
clears the counts unless the state already carries the current
`TQ_SCORE_EPOCH`, and runs on every load and every snapshot. That part
worked.

What undid it was the save. Every cloud write built the score block as
`scoreEpoch: st.scoreEpoch || TQ_SCORE_EPOCH` -- so state that had NOT been
through the reset, and therefore had no epoch, got the current one supplied
by the `||`. The demo counts went to the cloud stamped as though they had
already been cleared, and `TQreset()` -- idempotent on the epoch, which is
what makes it safe to run on every snapshot -- passed over them from then
on. They were frozen in permanently.

The path that did it is the one that seeds a company's cloud record the
first time someone connects its Team ID. It seeds from whatever state is in
the browser at that moment, so a workspace still carrying the demo scores
handed them to the new company on the way in.

Two changes:

- **`TQout()` now owns the score block.** Nothing writes `scores`,
  `scoreTotal` or `scoreEpoch` directly any more; they come from
  `TQreset()`'s output, so the epoch can only ever be written next to counts
  that have actually been through the reset. Unreset state writes zeros
  instead of a false stamp.
- **The epoch was bumped to `-2`.** `TQout()` stops it recurring but cannot
  undo what is already stored -- those records carry the current epoch, so
  the reset passes over them. Bumping it is the documented way to reset
  again: every workspace zeroes once, on the next load, and never again.

Counts genuinely earned before 41.8 are zeroed too; there is no way to tell
them apart from the demo numbers they were added on top of. Replies,
questions, messages, completion history and the `scored` flags are all
untouched, so nothing is lost but the tally, and `scored` is what stops
history repopulating -- anything already answered can never award a point a
second time.

### What stops working on purpose

**DirectMe's "Connect Team ID".** The app let any signed-in user type a Team
ID and move their own account into that company. That is the exploit the old
rules allowed, and it is now refused at the database. The button has been
patched to say so plainly — *your company is assigned by your administrator* —
rather than surfacing a raw permission error. Assigning and moving accounts is
a console job now.

**DirectMe's self-signup.** Creating a team or joining one from the app's own
sign-up screen is refused, because both need writes only you can make.
Accounts are provisioned in the console, which is what the console has always
said. Someone who tries anyway ends up with a Firebase Auth login and no
record, which lands on *No workspace assigned* and can reach nothing.

**Cross-company listing.** Nothing but the owner's console can list the whole
`users` or `teams` collection. In-company listings still work — DirectMe's
roster already filters by `teamId`, which is exactly what the rules require.

### Company-specific copy

The employee portal used to hardcode TrueCare's five onboarding staff and
tell every agent to cc TrueCare's contracting manager. With one company that
was fine. With two it means AffordaCare's new hires email TrueCare.

These come off the company record now, edited in **Create Business Account**:

- **Onboarding team** — one person per line, `Name | Role | Email | Phone`.
- **Contracting cc address** — who employees cc on a carrier request.
- **Upline / hierarchy name** — the organization named on a carrier release
  form. The Aetna template in the portal writes it into the letter, where it
  used to say *Truecare & Assurance* for everybody.

**A company with these empty inherits nothing.** Its employees see a plain
"not set up yet — ask your administrator" notice where the instructions
should be, and the company list flags what is missing.

That is deliberate, and it is a correction: the first pass at this let any
unconfigured company fall back to TrueCare's values. That is a worse failure
than showing nothing, because it is silent and it looks right — AffordaCare's
new agent would have emailed TrueCare's contracting manager and named
TrueCare's hierarchy on an Aetna release form. Wrong instructions that look
official are worse than missing ones.

TrueCare itself still falls back to its own details, keyed to its Team ID, so
TrueCare's portal is unchanged whether or not you ever open their record. If
you want another company to use the same people, put them in that company's
record. Nothing inherits by accident.

Edits land on open tabs without a reload, the same as a logo swap.

### Account deletion is a separate front door

`netlify/functions/delete-agents.js` removes Firebase Auth accounts, which
needs the Admin SDK — and **the Admin SDK ignores security rules entirely**.
Nothing in `firestore.rules` protects that path; it has to authorise itself,
and it was the weakest thing in the build.

It used to let any account whose Firestore record said `role: "admin"` delete
accounts in any company, and never checked whether the caller was disabled or
what the target was. It now matches the rules: the platform owner is a UID,
and an employer's reach stops at active employees of their own company. The
owner's own account cannot be deleted through it at all, and nobody can delete
themselves. 33 tests cover it, and they run with no emulator.

Two further things it now gets right, both of which looked fine until somebody
made a second request:

- **Deleting an account is two steps, and they are reported separately.**
  Revoking sign-in can succeed while removing the Firestore profile fails,
  which leaves an account that cannot sign in and is still in every roster.
  That used to be reported as a clean success. It now comes back as a partial
  failure naming the account, and **running the same deletion again finishes
  the job** — the second attempt finds the Auth account already gone and
  carries on to the profile.
- **Netlify keeps a function instance warm.** The Firebase initialisation
  helper cached the wrong thing, so the first request an instance served
  worked and every one after it died with *Cannot read properties of
  undefined*. Intermittent, nothing to do with permissions, and very easy to
  misdiagnose as one. Fixed, and the tests now make three requests in a row
  through the real handler rather than one.

If you ever add another server-side function, remember it is another front
door with the same problem.

### Checking it yourself

```
cd tests && npm run test:local        # 186 tests + the audit, no install needed
cd tests && CHROMIUM_PATH=... node browser-check.js   # optional, needs playwright
cd tests && npm install && npm test   # the real rules engine, in the emulator
```

`tests/README.md` explains what each covers and, more importantly, what the
quick ones do *not* prove.

## Who can open the admin console

Three constants near the top of `index.html`, and they do different jobs:

```js
const ADMIN_EMAILS = ["justin@truecarehealths.co"];       // which screen the browser draws
const ADMIN_UIDS   = ["EQI1dWuLdoRsG4XUdLS9xHrM5wh1"];    // same, by UID
const OWNER_UIDS   = ["EQI1dWuLdoRsG4XUdLS9xHrM5wh1"];    // what the DATABASE enforces
```

`ADMIN_EMAILS` and `ADMIN_UIDS` decide which screen this browser draws. That
is routing, and a browser can be lied to. `OWNER_UIDS` mirrors `isOwner()` in
the two rules files, and that is the one that grants anything.

The practical consequence: adding somebody to `ADMIN_EMAILS` opens the
console for them and **nothing else**. Every write they attempt is refused by
the rules. The console detects the mismatch on load and says so in a red
banner rather than letting them discover it halfway through creating a
company.

To genuinely hand over ownership you must edit `isOwner()` in
`firestore.rules` **and** `storage.rules`, republish both in the Firebase
Console, and add the UID to `OWNER_UIDS`. There is deliberately no way to do
it from the browser: if the client could grant ownership, so could anyone who
opened the client. `node tests/audit-rules.js` verifies the three agree.

Sign in at `/` with that email and you land straight on the console. An
account with `role: admin` whose email is *not* on the list gets "Access
restricted" rather than being let in — and since build 41 that role grants
nothing at the database either, so a stale admin record is not a back door in
either direction. Employers and employees signing in at the same page are
routed to their own CRM as before.

Note that Firebase allows exactly one password per email address, so the same
address cannot mean "admin" with one password and "employer" with another.
The admin account can, however, open the Employer CRM and Employee Portal
directly from the links in the console header — those apps already admit an
admin. For the DirectMe **mobile app**, which reads the role off the user
record, you need a real employer account on its own email address.

The password is **not** in the code, and shouldn't be. This is a static site;
anything written into the JavaScript is readable by anyone who opens View
Source on the live URL. Firebase Auth checks the password, so you can rotate
it from the Firebase Console without touching the site.

If that account doesn't exist in Firebase Auth yet, create it once under
Authentication → Add user, sign in, and the console offers a button to write
its admin record. That record is now a convenience rather than the source of
your access — ownership comes from `isOwner()` in the rules, which is why the
console keeps working even if the record is missing or wrong. There is a test
for exactly that case.

## Creating accounts

`/` → **Create New User**. The role you pick decides where they land when they
sign in — the employer CRM or the employee portal — on the website *and* in
DirectMe, using the same email and password for both.

| Field | Employee | Employer |
|---|---|---|
| First name | ✓ | ✓ |
| Last name | ✓ | ✓ |
| Email | ✓ | ✓ |
| Phone number | ✓ | ✓ |
| Password | ✓ | ✓ |
| Company name | — | ✓ |
| Team ID | ✓ | ✓ |

**Team ID is what ties everyone together.** Create the employer first: type a
company name and either enter a Team ID or click **Generate Team ID**. Then
create their employees using that same Team ID. Start typing and existing
companies autocomplete; the field confirms with a green ✓ and the company name
when the ID matches something real.

An employee **cannot** be created against a Team ID that doesn't exist yet.
That's deliberate — they'd sign in to an empty portal and their Need Help
messages would have no CRM to arrive in. Create the employer first.

The Team ID and company name stay filled in after each create, so adding
several people to the same firm is quick. Admins need no company at all.

Creating a user normally signs the admin *out*, because the Firebase client
SDK switches the active session to whoever was just created. This console
spins up a throwaway secondary Firebase app to do the creation, so your
session is untouched.

The Users table lets you change someone's role, edit their Team ID, disable
an account, or send a password reset. A Team ID that matches no company is
refused rather than saved — that would drop the person into an empty
workspace with nowhere for their Need Help messages to go. You cannot change
your own role or disable yourself; that's the one way to lock yourself out.

### One account, three apps

The account created here is the *same* account in DirectMe. The console
writes the user doc in DirectMe's own schema, so nothing extra is needed:

| Created as | Stored role | Also gets |
|------------|-------------|-----------|
| Employee   | `agent`     | `teamId`, `firstName`/`lastName`, `phone`, `fcmTokens[]` |
| Employer   | `employer`  | the same, plus ownership of `teams/{code}` |

DirectMe refuses to let an agent join a team that isn't approved, so
companies created here are marked `approved` immediately. The login page
treats `agent` as employee when routing. Team codes are generated in
DirectMe's own format (`1A2B-3C4D-5E6F-7890`), so codes made here and codes
made inside DirectMe are indistinguishable.

### The dashboard fills itself in

When an employer signs in, the CRM reads their `teamId` from their own
profile and connects to that company automatically — no more typing a Team
ID. Employees you provision for that company appear in **Employees Joined**,
**Total Team Members** and **New This Week** as soon as they're created.

## Roles

| Role       | Lands on     | Notes                                    |
|------------|--------------|------------------------------------------|
| `admin`    | `/`          | Admin console; may open either CRM       |
| `employer` | `/employer/` | TeamFlow CRM                             |
| `employee` | `/employee/` | Onboarding portal                        |
| `agent`    | `/employee/` | Legacy value from the DirectMe app, treated as employee |

A signed-in user with no role sees "No workspace assigned" instead of a
broken screen.

## A note on what the gates do

The script at the top of each CRM checks Firebase Auth, reads the user's
role, and either lets the page render or redirects. It stops honest people
from landing in the wrong app — it is **not** the security boundary.
`firestore.rules` is. Publish the rules.

## Sign out

Bottom-right of both CRMs. Also available as `window.dmSignOut()` if you
ever want to wire it into the existing profile menu.

### It no longer redirects on a failed sign-out

The handler used to be, in both portals:

```js
try { await signOut(auth); } catch(e){}
toLogin();
```

The redirect ran whether or not the sign-out worked. When `signOut()`
rejected — offline, a blocked request, storage the browser refused to write
— the session stayed live in that origin's storage while the login page came
up, so it *looked* signed out. The next visit to that domain found a valid
session and went straight into the CRM without asking for a password.

That is not an authentication bypass: the gate still required a real
Firebase session and a matching role on the user record. It is a sign-out
that silently did not happen.

Now it retries once (a transient network failure is the usual cause) and
only leaves once `auth.currentUser` is actually `null`. If the session
survives both attempts the page stays put and says so — **"Couldn't sign you
out"**, with a Try again button — rather than sending you to a login page
that will bounce you straight back in. The accounts console at `/` does not
redirect on sign-out, so there it just retries and then tells you.

### Opening a second domain and landing in the CRM

Expected, if that domain has a session. Firebase Auth stores its session
**per origin**, so each custom domain keeps its own: signing in on one never
signs you in on the other, and signing out of one never signs you out of the
other. A domain you signed into before — or signed out of while the sign-out
was failing, per above — still holds a valid session, and `/` forwards a
signed-in employer straight to `/employer/` by design.

To check which it was on a given machine, open the domain that let you in
and look at **Application → Local Storage → `firebase:authUser:…`** in
devtools: an entry there is that origin's saved session. To clear every
domain deliberately, sign out on each one (now that sign-out reports
failure) or clear site data for each.


## Carriers

`/employer/` → **Carriers**. Every carrier you contract with, its status
(Contracted / Pending / Not Started / Terminated), writing number, agent
support line, portal link and notes.

It ships with 26 Medicare, PDP, ACA and ancillary carriers common to a
Florida book — all marked **Not Started** deliberately. That list is
scaffolding to edit, not a record of who you're actually appointed with.
Add, edit and delete freely; deleting takes two clicks.

## "Need Help?" goes straight into Tasks

When an employee sends a question or message from **Need Help?** in the
onboarding portal, it is written to a shared `helpRequests` collection and
appears in the employer's **Tasks** page within a second or two.

Where it lands depends on which button the employee picked:

| Employee picked | Employer tab it files under |
|-----------------|-----------------------------|
| **Question**    | Questions (and All)         |
| **Message**     | Messages (and All)          |

It arrives as **Needs Response**, pre-assigned by topic (ACA → Justin,
Medicare → Ellard) — change the assignee from the Tasks page like any other
item. The **All** tab shows both, and the red badge on each tab counts what's
still waiting on a response.

The pipe runs both ways. Replying marks it **In Progress** in the CRM; marking
it complete flips the employee's **Previous Questions / Messages** table from
*Waiting* to **Answered** and fills in the *Answered On* date. The employee
sees this without refreshing.

Two things worth knowing:

- **Employees must have a company.** The request is stamped with their
  `teamId`, which is how it finds the right CRM. An employee created without a
  company gets a red "we couldn't reach the team inbox" message instead of a
  silent failure.
- **Nothing is clobbered on re-sync.** The CRM matches incoming items by ID,
  so a reconnect updates the existing row rather than adding a second copy,
  and your reply, assignee and status survive. Employees cannot edit or
  withdraw a request after sending — management sees exactly what was asked,
  and when.

This is a new collection, so **the rules must be republished** (step 4 under
Deploy) or every send will be rejected.

## The New Hire Code: DirectMe ticks the CRM for you

Every message an employer writes in DirectMe now has a **New Hire Code**
box on it. Type the letter — or the letter and number — printed under the
column heading in **New Hires**: `A` for Offer Accepted, `B` for Background
Check, `E3` for the third Heartland sub-step, and so on. The codes are the
same ones the step builder shows on the left of each step.

The box appears twice, on purpose:

| Where | What it does |
|---|---|
| **Create Message** | Saved with the message, so the code travels with the template |
| **Send a message** | Pre-filled from that template and editable, so you can send the same wording for a different step without writing a second message |

Then the pipe runs itself:

1. The employee gets the message in DirectMe with the code shown as a small
   blue chip next to the title.
2. They tap **Mark Complete**.
3. TeamFlow matches them to a row in New Hires and ticks the box that code
   points at — `Yes` for a yes/no step, a green check for a checkbox step —
   and logs it in Activity History with **DirectMe** as the source.

Matching is by work email first, then personal email, then full name, then
the last ten digits of the phone number. If none of those find a row, the
message is left alone rather than guessed at; add the person to New Hires
with the email they signed in with and the next completion will land.

A message sent without a code still sends and still shows Mark Complete —
it just doesn't tick anything. That's the right behaviour for "read this",
"call me back" and everything else that isn't an onboarding step.

Two things worth knowing:

- **Employees can't fake a tick.** The rules let the recipient change the
  status of their own message and nothing else, so the code they were sent
  is the only box they can report on. Editing it to tick something juicier
  is rejected by Firestore, not by the browser.
- **Nobody has to be watching.** Completions sit in Firestore until an
  employer opens the CRM, and get applied on the next load. Un-tick
  something by hand afterwards and it stays un-ticked; the CRM remembers
  what it has already applied.

## Documents go straight into the Documents tab

The onboarding portal's **Required Document Checklist** now has a
**Send to my employer** button under Submission Progress.

When an employee ticks what they've done and taps it:

- the matching columns fill in on their row in the employer's **Documents**
  page — matched on the document name, so *Government-issued ID* on the
  portal finds *Government-Issued ID* in the CRM regardless of casing or
  punctuation;
- anything they uploaded on the **Upload Documents** card is uploaded to
  Firebase Storage and appears in a **Submitted from the employee portal**
  panel under that table, alongside the date, the document type, its
  review status and which items they checked. Clicking one asks Storage
  for a fresh, authenticated link at that moment — see
  **Secure document uploads**;
- it's logged in Activity History with **Portal** as the source.

There are now **two** buttons that do this, and they run the same code:
one under Submission Progress as before, and a second directly under the
**Upload Documents** card, above *My Documents*. That second one exists
because it is where people look — they have just dropped a file in, and
the send button used to be in a different card further down the page.
Pressing either one sends the checked items *and* the staged files.

Re-sending updates the same record rather than piling up duplicates, and
files from earlier sends are kept, so an employee can send what they have
now and add the rest later.

If Storage rules haven't been published (step 5 under Deploy), the
checklist still goes through but the files do not. A file that failed to
upload is no longer listed as if it arrived — the employee is told which
files didn't make it and why, so nobody is left assuming a licence was
delivered when it wasn't. (Records from older builds that only ever had
a filename still show as *named only*.)

Rows that don't match anyone in New Hires still show up in the panel,
flagged **unmatched**, so a document submission is never silently dropped
because of a typo in an email address.

Both of these are new collections, so **the rules must be republished**
(steps 4 and 5 under Deploy) or every send will be rejected.

## Secure document uploads

Employees upload their ID, insurance license, E&O certificate, AHIP and
PDB form from the **Upload Documents** card. This section is what makes
that flow safe to hand real identity documents to.

### Where a file goes

```
Storage    users/{uid}/documents/{documentType}/{timestamp}_{filename}
Firestore  users/{uid}/documents/{docId}      <- audit record, one per file
Firestore  docSubmissions/sub_{uid}           <- summary the CRM reads
```

`documentType` is one of exactly six values, and both the Storage rules
and the Firestore rules check it: `government_id`, `insurance_license`,
`eo_certificate`, `ahip`, `pdb`, `other`. The employee picks it from a
dropdown next to each file they've staged.

Each audit record holds `type`, `originalName`, `storagePath`,
`contentType`, `size`, `uploadedAt`, `status`, `uploadedBy` — so every
file answers who, what and when on its own. The same who/what/when is
also written into the Storage object's own custom metadata, which means
the trail survives even if Firestore is restored from an older backup.

### What is deliberately *not* stored

`getDownloadURL()` returns a link with an access token baked into it.
That link works for anyone holding it, forever, no matter what the rules
say afterwards. The old build called it once at upload time and wrote
the result into Firestore, which quietly turned every backup file,
screenshot and JSON export into a permanent working link to somebody's
driver's licence.

So the URL is never stored. Firestore holds the `storagePath` instead,
which is inert on its own. When an employer clicks a document, their
browser asks Storage for a URL *at that moment*, inside their own
signed-in session, Storage re-checks the rules, and the link is handed
straight to the new tab and forgotten.

### Paste into Firebase Console

Two files, two places. Both must be published or uploads fail.

1. **Firestore Database → Rules** → replace everything with the contents
   of `firestore.rules` → **Publish**.
2. **Storage → Rules** → replace everything with the contents of
   `storage.rules` → **Publish**.

The Console syntax-checks as you paste. If it reports an error, don't
publish — the previous ruleset stays live until you do.

`storage.rules` uses cross-service rules (`firestore.get`) so Storage can
check that an employer is on the same `teamId` as the employee who owns
the file. Two notes on that:

- It reads **at most two** Firestore documents per check, which is the
  hard ceiling. The two are the reader's profile and the owner's
  profile. Adding a third lookup breaks every read.
- Those reads count against your normal Firestore quota, the same as any
  other read.

### Testing it

Do these in order. Each one should fail where it says it fails.

**Uploads work**
1. Sign in as an employee, open **Upload Documents**, drop in a PDF.
2. It appears in the staged list with its size and a document-type
   dropdown. Set the type.
3. **Send to my employer** → a progress bar runs → the file shows up
   under **My Documents** with a `pending` badge.
4. Firebase Console → Storage → confirm the file is at
   `users/<uid>/documents/<type>/<timestamp>_<name>`.
5. Console → Firestore → `users/<uid>/documents` → confirm the record.

**Employers can see it, and only theirs**
6. Sign in as an employer on the same team → **Documents** → the file is
   listed under *Submitted from the employee portal* with a type chip and
   a status badge. Click it: it opens in a new tab.
7. In Console → Storage → Rules → **Rules Playground**, simulate a `get`
   on that path as an employer from a *different* `teamId`. It must be
   denied. This is the check that matters most — the old rules allowed
   any signed-in user on the project to read any file.

**Bad files bounce**
8. Rename a `.exe` to `.pdf` and try to upload it. Rejected in the
   browser, before anything is sent, with the reason shown.
9. Rename an `.html` or `.svg` file to `.png` and try. Also rejected —
   the check reads the file's actual first bytes, not its name.
10. Try a file over 10 MB. Rejected, with the actual size named.

**Headers are live**
11. `curl -sI https://YOURSITE.netlify.app | grep -i -E 'strict|content-security|x-content'`
    should return three lines. If it returns nothing, `_headers` didn't
    make it into the deploy root.

### When an upload sits at 0%

This used to be the failure mode with no error attached: the progress bar
froze at 0%, the button said *Sending…* forever, and nothing ever reached
the Documents tab.

The cause was not the upload failing. It was the upload **retrying**.
`uploadBytesResumable` retries a failed request for `maxUploadRetryTime`,
which defaults to ten minutes, and says nothing while it does. Anything
that stops the request — an ad blocker, a network filter, a missing CORS
rule on the bucket — therefore looked identical to a very slow upload.

Three things changed:

- **The SDK gives up in 20 seconds**, not ten minutes
  (`store.maxUploadRetryTime`).
- **A stalled upload falls back to a simple one.** If no bytes have moved
  for 9 seconds the resumable task is cancelled and the file is sent again
  with `uploadBytes` — a single POST with the bytes inline, no session
  handshake and no custom `X-Goog-Upload-*` headers. That handshake is the
  part that usually gets blocked, so the plain route often goes straight
  through. Once one file in a batch falls back, the rest skip the
  resumable attempt entirely, so only the first file pays the 9 seconds.
- **Errors say what to do.** `storage/unauthorized` now reads as *publish
  storage.rules in the Firebase Console*, a blocked request reads as a
  blocked request, and a partial send says how many files made it instead
  of reporting success.

A rules rejection is deliberately **not** retried the simple way. It would
be rejected the same way, and the second attempt would only slow the
answer down.

### The route of last resort: the file goes into Firestore

Some machines block `firebasestorage.googleapis.com` outright — an
extension, a DNS filter, a corporate network — and then every Storage
route dies the same way while the rest of the app works fine, because
Firestore lives on a different host. Build 40 adds a fourth route for
exactly that case: the file is base64-encoded, split into chunks under
Firestore's 1 MiB document limit, and written to `docFiles/{id}/chunks/{i}`
over the connection the app is already using. The employer's browser
reassembles the chunks into the file on click; the popup's Download
button and the panel's links both know about these files.

It only runs when resumable, simple and the direct REST call have all
failed, so a healthy setup never pays for it. Same privacy shape as
Storage: every chunk carries the owner's uid and teamId, and the rules
admit only the owner and same-team staff.

**This route needs the updated `firestore.rules` published** (Firebase
Console → Firestore Database → Rules → paste → Publish). Skip that and
the Upload check will say so in as many words.

### Diagnosing it with one click

Sign in as the employee and click **Upload check**, the small link under
the *Send to employer* button. No console needed — it shows the report on
screen with a Copy button. (`await tcDocs.diagnose()` in the browser
DevTools console — not the macOS Terminal — gives the same answer.)

The check sends a 1×1 test image up each of the three upload routes:
the SDK's resumable upload, the SDK's simple upload, a direct call to
the Storage REST API, and the Firestore fallback. That third one matters because it reports the
raw HTTP status the SDK hides — 403 is the rules saying no, 404 is a
missing bucket, and a request that throws never left the browser.

It writes a 1×1 PNG into that employee's own documents folder — which the
rules allow — and reports the bucket, the signed-in uid and teamId, and
what each of the two upload routes did:

```
{ bucket: "...firebasestorage.app", signedIn: true, uid: "...",
  resumable: "FAILED tc/stalled — the request ... never got through",
  simple:    "ok in 380ms",
  result:    "Storage is reachable. ..." }
```

Read it like this:

| What you see | What it means |
|---|---|
| both `ok` | Storage is fine; the problem is the specific file |
| `resumable` failed, `simple` ok | resumable handshake is blocked — the fallback is doing its job, nothing more to fix |
| both `FAILED storage/unauthorized` | `storage.rules` hasn't been published (step 5 under Deploy) |
| both `FAILED ... bucket wasn't found` | Storage isn't switched on for the project, or `storageBucket` is wrong |
| both stalled/timed out | the request never leaves the browser — ad blocker, network filter, or a CORS rule needed on the bucket |

For that last row: set a CORS rule on the bucket once, allowing `GET`,
`POST` and `PUT` from your site's origin (Google Cloud Console → Cloud
Storage → your bucket, or `gsutil cors set`). The same rule is what makes
the employer's **Download** button save a file rather than open a tab.

### What free tier still can't do

Worth knowing before this goes anywhere near a compliance conversation.

- **No malware scanning.** The Spark plan has no Cloud Functions, so
  nothing inspects file *contents* beyond the signature check. That
  check stops a renamed executable; it does **not** stop a genuinely
  malicious PDF from someone who knows what they're doing. If you ever
  need real scanning, that's a Blaze-plan Cloud Function calling
  something like ClamAV or VirusTotal.
- **Download URLs are long-lived, not short-lived.** True expiring
  signed URLs need the Admin SDK, which needs a server. Minting on
  demand and never persisting is the strongest version of this available
  on free tier. If a URL does leak, revoke it in Console → Storage →
  the file → *Revoke access token*, which invalidates that link.
- **No server-side virus/content scanning of the upload path itself**,
  so the browser is doing the validation. The Storage rules are the real
  enforcement — they re-check size and content type independently of
  whatever the browser claimed.
- **No automatic deletion or retention policy.** Nothing expires these
  documents. If you need a retention window, that's a Storage lifecycle
  rule set in the Google Cloud Console.
- **Deletes are blocked from the browser** on purpose, so an employee
  can't remove their own paper trail. Removing a document is a Console
  job.
- **`'unsafe-inline'` stays in the CSP** for scripts, because the three
  apps ship as inline bundles and static hosting has no server to stamp
  a per-request nonce. Everything else is pinned to a named host.
- **Rules are the boundary, not the UI.** The dropdown, the size cap and
  the file-type check are there so people get a fast, clear answer. None
  of them are what stops a determined person — that's `storage.rules`
  and `firestore.rules`, which is why both have to be published.

## When the badge says "Sync error"

The pill in the top right is the CRM's connection to `crmState/{teamId}`.
Clicking it retries. When it fails, a banner names the reason instead of
leaving you with the word "error" and nothing else.

**Your work is never at risk while it says this.** Everything still saves
to the browser; only the cross-device copy is paused.

The two reasons it fails, and what each means:

| Banner says | What's actually wrong | Fix |
|---|---|---|
| There is no `teams/{id}` record | Your user profile points at a team that doesn't exist in Firestore | Recreate the team in the accounts console at `/`, or correct the `teamId` on that user |
| Firestore denied access to `crmState/{id}` | Rules aren't published, or this account's role isn't `employer`/`admin`, or it's disabled | Publish `firestore.rules`, then check the user record |
| Signed-in session not ready | Auth didn't restore within 5 seconds | Reload; if it persists, sign out and back in |
| Live sync hit an internal error (…) | A bug in the CRM, not your connection | Save & back up, then report the message |
| Could not reach Firestore (…) | Network, or an offline browser | Press Retry |

### The one that bit us: `Cannot read properties of null (reading 'workflow')`

Worth writing down, because it looked like a network fault and wasn't.

`pe()` creates the `crmState/{teamId}` document the first time a team
connects, building it from the CRM state. But `pe` is a `useCallback` over
`[t, Q]`, and the auto-connect interval closed over the **first** `pe` —
the one built on render 1, while the CRM state was still `null`. That
payload is only evaluated when `crmState/{teamId}` does *not* already
exist, so it went unnoticed on every team that had already connected once,
and broke every team connecting for the first time.

The TypeError was caught by the same `catch` that handles network faults
and reported as "Could not reach Firestore", which sent everyone looking
at rules and connectivity. Meanwhile `v` never got set, and everything
gated on it — the helpRequests feed, the users feed, cloud writes — stayed
dark. One null reference took down the entire employee-to-employer pipe.

Three things changed:

- `pe()` reads the CRM state through a **ref**, which is resolved at call
  time and cannot go stale, with fallbacks to the captured state and then
  to fresh defaults. It can no longer throw.
- The connect waits for the CRM to finish loading, removing the race
  instead of merely surviving it.
- A `TypeError` is now labelled an internal error rather than a
  connection problem.

While fixing it: the first cloud record for a team used to be written with
only `workflow`, `contacts` and `activity`. Tasks, inbox, scores, carriers,
docSubs and docsWorkflow were all omitted, so a team's very first cloud
save was born missing half the CRM. It now writes the full shape.

If you'd rather read it straight from the source, open DevTools →
Console and look for lines starting `[tf] sync` — each one names the team
ID and the underlying error.

Three things were wrong with the old behaviour, all fixed:

- **It never retried.** The connect ran once; one blip left the CRM stuck
  on "Sync error" until a full page reload. It now retries five times with
  a widening gap, and the pill is a manual retry button.
- **It hid the reason.** The explanation appeared in a toast for 2.2
  seconds and was then gone for the rest of the session.
- **It could open a Google popup.** If the auth session wasn't ready it
  called `signInWithPopup` — inside an app already behind an auth gate,
  which could only ever be a blocked popup and a baffling error code. It
  now waits up to 5 seconds for the gate's own session.

## Messages and Questions land in Tasks

When an employee sends something from **Need Help?** in the onboarding
portal, it is written to `helpRequests` with their `uid` and `teamId`.
The employer CRM watches that collection for its own team and drops each
item into the **Tasks** inbox:

| Employee sends | Lands in |
|---|---|
| Question | Tasks -> **Questions** tab |
| Message | Tasks -> **Messages** tab |

Replies and *Mark complete* flow back down the same pipe, so the employee
sees the answer on their own Need Help page.

**This used to break whenever cloud sync did.** The listener sat inside an
effect guarded by the crmState connection, so if `teams/{id}` was missing
or the rules weren't published, the whole employee-to-employer message
pipe went dark — items were written to Firestore correctly and simply
never read. Reading `helpRequests` never needed crmState; it only needs to
know which company you are, and the auth gate supplies that on every page
load. The feed now keys off that instead, so messages arrive even while
the badge says "Sync error".

If Questions and Messages are still empty, check in this order:

1. The employee's account has a `teamId`, and it matches yours. The portal
   refuses to send without one and says so.
2. `firestore.rules` is published — the `helpRequests` create rule requires
   `status: "needsresponse"` and an empty `reply`, which the portal sets.
3. DevTools -> Console on the CRM, look for `helpRequests sync failed`.

## Save & back up

There is a **Save & back up** button in the top bar, next to the save
badge. One click writes every layer that can hold your CRM at once:

1. **This browser** — localStorage, which a redeploy does not clear.
2. **Your team's cloud record** — `crmState/{teamId}` in Firestore, which
   Netlify deploys never touch.
3. **A JSON file** — downloaded to your computer, which nothing can touch.

It tells you which of the three actually succeeded, so if the cloud write
fails you find out immediately rather than assuming it worked.

**Press it before any app upgrade.** Layers 1 and 2 already survive a
redeploy on their own — dropping new HTML into Netlify does not clear
site storage or Firestore. Layer 3 is the one that protects you from the
cases those two don't cover: clearing site data, switching machines, or a
bad restore.

*Restore Backup* stays on the **Carriers** page, since it replaces
everything currently in the CRM and is not something to put one click away
from a save button.

## What autosaves, and where

Every app saves without anyone pressing anything. What differs is where
the save lands, because the apps hold different kinds of state.

| App | Autosaves to | Scope |
|---|---|---|
| Admin console (`/`) | Firestore, on every action | n/a — Firestore is the record |
| Approvals (`/approvals/`) | Firestore, on every action | n/a |
| DirectMe (`/directme/`) | Firestore, on send | per message |
| Employer CRM (`/employer/`) | `crmState/{teamId}` + local slot | per **team** |
| Employee portal (`/employee/`) | `employeeState/{uid}` + local slot | per **account** |

The admin console, Approvals and DirectMe hold no local state at all —
every action is a direct Firestore write, so there has never been
anything to lose there and nothing to configure.

### Per-account save slots

Local keys are suffixed with the signed-in uid:

```
teamflow_crm_state_v1::{uid}     employer CRM
truecare_onboarding_v1::{uid}    employee checklist
truecare_help_v1::{uid}          employee help drafts
```

Before this they were fixed strings shared by every account that ever
signed in on that browser. On the employer side that was actively
dangerous: sign in as a second employer and you booted holding the first
one's CRM, and the 500ms autosave then pushed it up into the **second**
team's `crmState` — one team's data written into another team's cloud
record, with no error anywhere.

**Your existing CRM is not lost in the upgrade.** The first account to
sign in after deploying adopts whatever sits under the old shared key and
copies it into its own slot, recording which uid claimed it. Accounts
signing in afterwards start clean rather than all inheriting the same
data, which would have recreated the bug.

### Employee checklist now follows the person

`employeeState/{uid}` holds the checklist ticks, written on a 700ms
debounce. The cloud copy wins on load; the local slot is the fast path so
the page paints before the network answers. An employee can tick boxes on
a laptop and see them on a phone, which was never true before — the ticks
previously lived in one browser and nowhere else.

The employer can read their team's `employeeState` rows to see onboarding
progress, but cannot write to them. The employee owns their own record.

### About team 840F-A110-259B-8C78

None of this is hardcoded to that team, deliberately. Autosave keys off
whichever `teamId` the signed-in account carries, so that team is covered
by definition — and so is every team you add later. Hardcoding an ID
would have meant a code change for each new employer you onboard.

## Signing out

Three ways, all doing the same thing:

- The **name chip in the top right** of either CRM opens an account menu
  with the signed-in email and **Sign out**.
- In TeamFlow, the **name at the bottom of the sidebar** opens the same
  menu, upward.
- The floating **Sign out** button, which is unchanged.

The chip was already drawing a chevron before this, but nothing happened
on click — the affordance promised a menu that did not exist. The menus
close on outside click, on Escape, and after signing out, and both the
chip and the menu item are keyboard reachable.

While wiring this up: the employee onboarding header had the name and
initials hardcoded as "Jordan Wells" / "JW", so every employee saw that
name regardless of who was signed in. It now reads the live profile, the
same way the Need Help header already did.

## Reading a manager's reply

In **Need Help?**, every row in *Previous Questions / Messages* opens.
Click it (or tab to it and press Enter) to see the full thread.

- **Answered** — the meta strip shows Topic, Asked On, Answered On and who
  answered, then the original question above the manager's reply.
- **Waiting** — the strip shows Status and *Assigned To: Management Team*,
  and the thread ends with a note that no response has been added yet.

**Send Another Question / Message** returns to the compose form with the
type and topic already matching what was being read, so a follow-up takes
one click. **Back to All Questions / Messages** and the back link at the
top both return to the list.

The row was already drawing a chevron before this, but it had no click
handler. So when a manager answered, the employee watched the status flip
to "Answered" and had no way to read what was said — the reply was
arriving from the CRM and being stored, just never shown. The status
column had been quietly promising something the page could not deliver.

If the manager marks a request complete without typing a reply, the
thread says so rather than showing an empty green box.

## Company accounts and branding

**Create Business Account** in the admin console makes a company and
assigns its Team ID and logos in one step.

1. **Company Name** — what the company is called.
2. **Team ID** — type one or press *Generate Team ID*. Employees join the
   company by having this ID on their account.
3. **Image 1** — the logo with the company name in it, for the sidebar.
4. **Image 2** — the logo on its own, for tight spaces.

Both images are PNG or JPG, under 2 MB. The bytes are checked, not just
the extension, so a file renamed `.png` is refused before it uploads.
SVG is deliberately not accepted anywhere in this bucket — it can carry
script and would be served from a googleapis.com origin.

Everything lands on `teams/{teamId}`:

```
name, code, status: "approved", createdAt, createdBy
logoWide: {url, path, contentType, size}
logoMark: {url, path, contentType, size}
```

Files go to `teams/{teamId}/branding/{kind}_{timestamp}_{name}` in
Storage. Admins write; anyone on that team reads; nobody else, and no
public read.

**Why logo URLs are stored when document URLs are not.** A Firebase
download URL carries a permanent access token, which is why the employee
documents store only a `storagePath`. A logo is the opposite case: it
exists to be looked at by everyone on the team, so a durable link is the
point rather than a leak. The distinction is intentional, not an
oversight — don't copy the logo pattern back onto documents.

A duplicate Team ID is refused and names the company already using it,
so two companies can't quietly end up sharing one code.

A company with no logos on file is not a broken state — the stock
DirectMe look is the fallback, and you can add the images later by
clicking the company in the list under the panel.

### Fixing a company whose logos didn't upload

The panel writes in two steps: the `teams/{id}` record first, so the
Storage rules can see the team exists when the logo uploads are checked,
then the logos. If the second step fails the company exists with no
branding — and the duplicate-ID guard then refused to let you fix it,
because from its point of view you were creating a company that already
existed.

### Editing a company

Every company in the list under the panel has an **Edit** button.

Press it and the panel becomes that company's: the name and Team ID fill
in, the Team ID locks (it is the company's identity, and employees have
already joined with it), and each picker shows the logo currently on
file, labelled *On file*. Change the name, drop in a new Image 1 or
Image 2, press **Save changes**. Anything you leave alone stays as it
is — replacing one logo does not clear the other.

**Saving rebrands their people immediately.** The CRMs watch the team
record with `onSnapshot`, so every signed-in browser on that team
repaints within a second: logos, headings, nav labels, tab title. Nobody
reloads anything. That includes a rename — an open tab already showing
*Acme Health* will follow to a new name, because `brand.js` remembers
what it has painted as well as what shipped.

This is also how you repair a company whose logos failed to upload.
Those are labelled `no Image 1` / `no Image 2` in the list.

`storage/retry-limit-exceeded` is the error this used to produce. It is a
**timeout, not a refusal** — the browser spent its retry budget and gave
up. Uploads now run as resumable transfers that report a percentage as
the bytes land and retry once by themselves.

The retry ceiling itself is left alone. Firebase's modular default is ten
minutes, which is plenty; an earlier build tried to "raise" it to three
and would have cut it. If you ever do need to change it, it is a property
on the instance — `store.maxUploadRetryTime = ms` — not the
`setMaxUploadRetryTime` import, which does not exist outside the compat
SDK. Importing it is what left the console stuck on *Checking your
session…*: a named import that resolves to nothing is a link-time
failure, so the whole module never runs. `npm run check` catches that
class of mistake now.

### The admin list and the Storage rules are two different tests

Worth knowing before you debug an upload, because it is the likeliest
reason one fails.

This console admits you on `ADMIN_EMAILS`. **Storage does not care about
that list.** `storage.rules` reads `users/{uid}` out of Firestore through
a cross-service `firestore.get` and requires `role == 'admin'`. So an
account can be all the way inside this console, creating companies and
users, and still have every logo upload refused.

If `users/{uid}` is missing entirely it is worse than a plain refusal:
the `firestore.get` inside the rule errors rather than returning false,
and Storage hands back something the SDK retries. Retried to exhaustion,
that surfaces as `storage/retry-limit-exceeded`, which reads like a
network fault and sends you looking in the wrong place.

The panel now checks this before it uploads anything, and says so in a
sentence. The fix is the **First-run setup** button at the top of the
console, which writes the admin record.

### When an upload fails

| Error | What it means | What to do |
|---|---|---|
| `app/upload-stalled` | Not one byte moved in 20s | `storage.rules` isn't published, or Storage isn't switched on for the project |
| `storage/unauthorized` | Refused outright | Publish `storage.rules`, and check this account's record says `role: admin` |
| `storage/retry-limit-exceeded` | Retried to exhaustion | Same causes as a stall — it is rarely the connection |
| `storage/quota-exceeded` | Out of Storage quota | Check the Firebase Console |
| `permission-denied` | Firestore, not Storage | Publish `firestore.rules` |

The full error object, `serverResponse` included, goes to the browser
console every time. The sentence in the panel is a best guess; that is
the record.

Uploads give up after **45 seconds** of retrying, and after **20 seconds**
with no bytes moving at all. The SDK's own default is ten minutes, and an
earlier build retried once on top of it — so a doomed upload sat on
"0%" for twenty minutes without saying a word.

### Applying the branding

`brand.js` does this. The employer CRM, the employee portal and DirectMe
load it. **The sign-in page and this console deliberately do not** — see
*What is never rebranded* below.

Nothing is hardcoded to one company. The CRM auth gates already know the
signed-in account's `teamId`, so they read `teams/{teamId}` and hand the
result to `brand.js`, which paints. Every company you add later is
covered by definition. Admins, and anyone not assigned to a company, get
the stock look.

| Asset | Where it lands |
|---|---|
| **Image 1** (logo with the name) | The top-left app header on both CRMs — the whole lockup, as one image |
| **Image 2** (logo alone) | The circular icon throughout DirectMe, the employee portal's chat header, and the browser tab icon |
| **Company Name** | Every occurrence of *DirectMe*, *TrueCare* and *TeamFlow* in the page copy — headings, nav labels, `DirectMe AI`, `Reply to DirectMe AI…`, `DirectMe Main Channel`, `DirectMe - My Channel`, tab titles |

**A logo swapped here reaches open tabs without a reload.** The team
record is read with `onSnapshot`, so a change repaints every signed-in
browser on that team within a second.

### brand.js fetches nothing, on purpose

It is a plain `<script defer>` with no imports, no Firebase and no
network of its own. The branding is handed to it: the CRM gates already
hold an open Firestore connection and already know the `teamId`, so they
do the lookup and call `window.dmBrand.apply(…)`. Everything `brand.js`
does is synchronous DOM work.

For the record, this was not what caused the two builds that hung — that
was a bad import in `index.html`, described above, and `index.html` never
loaded `brand.js` at all. But keeping branding off the critical path is
worth having on its own: a cosmetic feature should not be able to sit in
front of a page load, and this way it cannot.

Two consequences:

- **Deleting `brand.js` from the deploy turns branding off and breaks
  nothing else.** Every caller is wrapped in `window.dmBrand && …`. If
  you ever need to rule it out of a problem, that is the one-file test.
- **DirectMe has no gate of its own**, so it is fed two ways, neither of
  which touches the network: the CRM that embeds it posts the company
  into the frame, and a `localStorage` copy covers a standalone visit.
  A brand-new browser opening `/directme/` directly, having never been
  in a CRM, shows the stock look until it has.

### How it rewrites without fighting React

Three of the four apps are React. Adding or removing nodes inside a React
tree from outside makes React throw on its next render, so `brand.js`
never does. It only sets `nodeValue` on text that already exists, sets
`src`/`alt`/`href` on elements that already exist, and appends its own
`<style>` to `<head>`, which React does not own.

React overwrites those on re-render; a `MutationObserver` notices and
puts them back. The loop cannot run away, because rewriting is
idempotent: once *DirectMe* has become *Acme* there is nothing left to
match. If it ever throws five times it disconnects and stands down —
branding is cosmetic and must not be able to take the app down with it.

## Documents: employee uploads, employer sees them

The employee portal's **Upload Documents** card writes the file to Cloud
Storage at `users/{uid}/documents/{type}/{ts}_{name}` and a record to
`docSubmissions/sub_{uid}`. The employer CRM holds a live `onSnapshot` on
`docSubmissions` filtered to its own team, so when an employee presses
**Send to my employer** the Documents columns tick and the files appear in
the panel underneath — no reload on either side.

### Clicking a name to see their documents

On the employer **Documents** page a person's name is clickable. It opens
their submitted files as *Document 1, Document 2…*, each with its own
**Download** button, so you can take one file without taking all six.

`tf-docs-modal.js` does this from outside the React app. It reads the
"Submitted from the employee portal" panel the app already renders and
never writes anything, so it cannot corrupt CRM data; if it finds nothing
it does nothing.

Two details worth knowing:

- **Matching is by email first.** The panel tags each card with
  `data-tfx-sub-email` and `data-tfx-sub-name`. Email wins because a CRM
  row and a portal profile routinely spell the same person's name
  differently, and that used to show an empty popup for someone who had
  in fact submitted.
- **Download really downloads.** `window.tfDocs.download()` mints the same
  fresh authenticated link `open()` does, fetches it, and hands the browser
  a blob with the original filename. That fetch needs a CORS rule on the
  bucket; without one it falls back to opening the file in a tab, which is
  exactly what the button did before. Nothing gets worse if you skip the
  CORS step.

To get real saving rather than a new tab, set a CORS rule on the bucket
once (Google Cloud Console → Cloud Storage → your bucket, or `gsutil cors
set`) allowing `GET` from your site's origin.

### Knowing something arrived

The **Documents** item in the employer sidebar carries a red count: how many
people have submitted since this browser last opened that page. Opening the
page clears it. Sitting on the page when something lands clears it too.

"Seen" is stored per browser, keyed by the signed-in uid — deliberately not
in `crmState`, which syncs across the team. If it lived there, the first
employer to open the page would clear the badge for everyone else.

It counts people, not files. Three new hires submitting eleven documents
between them reads as 3, because that is the number you act on.

The badge is a standalone script rather than part of the bundle. Adding a
hook to a minified React component risks the hook order, and the badge has
to clear itself on click — the app only re-renders when pipe data changes,
so a React-side badge would sit there stale after being read. A
MutationObserver puts it back after each re-render, the same pattern
`brand.js` uses on this page.

### What the upload actually enforces

Worth knowing, because none of it changed when Blaze went on — it was
already this way:

- **Content type comes from the bytes, not the filename.** `tcSniffType`
  reads the first 12 bytes and matches the PDF, JPEG and PNG magic numbers.
  Renaming `payload.exe` to `id.pdf` gets rejected before it is uploaded,
  and the sniffed type is what the object is stored and served as.
- **Storage rules re-check independently.** A file can only be written to
  `users/{your-own-uid}/documents/...`, under a document type the portal
  knows, at 10 MB or less, and only as PDF/JPEG/PNG. A client that lies
  about any of it is refused by the server.
- **Reads are `get` only, never `list`.** You can fetch a file you know the
  path of; nobody can enumerate a folder. Staff can read a file only if
  they are on the same team as its owner.
- **Who, what and when travel on the object itself** as custom metadata, so
  the audit trail survives a Firestore restore from an older backup.
- **Every file also gets an immutable record** at
  `users/{uid}/documents/{docId}` — type, original name, storage path,
  size, uploader, team, timestamp.

**This needs the Blaze plan**, because Cloud Storage left the free tier in
February 2026. Two things to get right after upgrading:

- **Bucket region.** Choose `us-central1`, `us-east1` or `us-west1` — those
  three carry Google Cloud's "Always Free" tier. Any other region bills
  from the first byte.
- **Bucket name.** The Firebase config in every app points at
  `directme-d5216.firebasestorage.app`. If the bucket ends up named
  anything else, the config has to change to match.

Then publish `storage.rules` (Firebase Console → Storage → Rules). Without
it every upload returns `storage/unauthorized`.

### Logos stay in Firestore either way

Branding does not use Storage even on Blaze. The logos are downscaled on a
canvas and stored in the team record as data URLs — see below. That keeps
branding working regardless of plan, bucket region or whether the rules
have been published yet, which is worth more than the few kilobytes it
costs.

## Plan requirements

Everything except document uploads runs on the free Spark plan. Documents
need Blaze, for the reason below.

**Cloud Storage is no longer on the free tier.** On Spark, every call to a
bucket — including the default one — comes back 402 or 403. The SDK has no
mapping for 402, so it treats it as worth retrying and grinds through its
budget. That is what produced the logo upload stuck at 0% and then
`storage/retry-limit-exceeded`. It read like a network fault, then like a
rules problem. It was neither: the bucket was switched off.

So this deploy does not use Cloud Storage at all.

| What | Where it lives | Free? |
|---|---|---|
| Employee onboarding state | `employeeState/{uid}`, 700 ms debounce | yes |
| Employer CRM state | `crmState/{teamId}`, 500 ms debounce, live cross-device sync | yes |
| Questions and messages | `helpRequests` | yes |
| Company name and logos | `teams/{teamId}`, logos as data URLs | yes |
| Onboarding documents | Dropbox, via the Zapier webhook | yes |
| Sign-in | Firebase Auth | yes, to 50k monthly users |

### Autosave, per account

Both portals already save per signed-in account, not per browser. The
employee checklist writes to `employeeState/{uid}`; the employer CRM writes
`crmState/{teamId}` and holds a live listener so a second employer's tab
follows along. `localStorage` is only a paint-fast cache in front of both —
sign in on a new machine and the cloud copy wins.

### Logos without a bucket

The picker downscales each logo on a canvas and stores it in the team record
as a data URL, at `teams/{id}.logoWide.url` — the same field Storage used to
fill. That field name is load-bearing: `brand.js`, both CRM gates and the
company list all read `.url`, and none of them care whether the string is an
https link or a data URL. `img-src` in `_headers` already allows `data:`.

Image 1 is kept at 480px wide, Image 2 at 256px — display size doubled, so
they stay sharp on a retina screen and no sharper. PNG always, because a
transparent logo turns into a white box as a JPEG and both sit on dark navy
bars. Anything still over 120 KB gets halved and retried.

In practice a normal logo lands around 5–10 KB. That matters more than it
sounds: the team record is re-read by every signed-in browser, so an
oversized logo would eat the 10 GiB/month egress allowance rather than the
1 MiB document cap.

`storage.rules` still ships and still has a branding block. Nothing uses it
now — it is left in place so that turning Blaze on later is a one-line
change back, not an archaeology exercise.

### If you do turn on Blaze later

Nothing breaks. Blaze keeps every Spark quota, so the bill stays at zero
until you cross them. The one thing to do first is set a budget alert in the
Google Cloud billing console — Blaze has no hard spending cap.

## Onboarding Documents: the AHIP and PDB cards

Under the chat row on step 1 there are two cards:

- **Need an AHIP sponsorship?** — the four steps for requesting one through
  the Need Help tab, plus how to check whether a Dropbox request already
  went out, and the promise that finishing Dropbox earns the sponsorship.
- **NIPR PDB Report step by step tutorial** — the ten steps from the NIPR
  walkthrough in a scroll box. Each step expands to its screenshot; opening
  one closes the others and scrolls it to the top of the box.

**The copy is plain HTML, not buried in the bundle.** It lives in
`<template id="tc-extras-tpl">` in `employee/index.html`, and the bundle
does one thing with it: reads its `innerHTML`. Edit the wording there and
it ships — no rebuild, nothing minified to pick through. Styles are in
`<style id="tc-extras-css">` in the same file.

Screenshots are in `/employee/pdb/step1.jpg` … `step10.jpg`, ~570 KB for
all ten and `loading="lazy"`, so they cost nothing until someone scrolls
to them. Replacing one is a matter of dropping a new file over it.

Steps expand with `<details>`/`<summary>` rather than React state — native,
keyboard accessible, and nothing to thread through a minified component.
The accordion script is delegated from `document` in the capture phase,
because `toggle` does not bubble and the cards sit inside a node React can
replace at any time.

The TrueCare mention in the Dropbox note is rebranded like everything else,
so a client company sees their own name there.

### What is never rebranded

- **The sign-in page.** Sign-in happens before any Team ID is known, so
  there is nothing to load. It stays DirectMe. `index.html` does not load
  `brand.js` at all.
- **This console.** It is the tool that supplies the assets, so the
  *DirectMe Accounts* title stays as it is.
- **The Terms and Privacy overlay in DirectMe.** That is a legal document
  naming the operator of the platform. Renaming it to the client would
  misstate who they contracted with.
- **Whatever someone is typing.** Only text already on the page is
  touched, never the contents of a field.
- **Stored data.** `source: "DirectMe"` on an activity record still says
  `DirectMe` in Firestore; only the display changes. Backups, exports and
  the Mark Complete pipe are untouched.

To shield anything else, put `data-dm-keep` on the element.

## Not losing your work

Three layers, so a future rebuild can't wipe what you've typed in:

1. **Autosave** — every change writes to this browser immediately.
2. **Cloud sync** — the same change writes to `crmState/{teamId}` in
   Firestore, keyed to your company. Deploying new HTML does not touch it,
   so a rebuild reconnects to the same record and your data is still there.
3. **Backup file** — *Download Backup* on the Carriers page saves the entire
   CRM as JSON: carriers, new hires, documents, notes, tasks inbox, manager
   scoreboard, workflow steps, and the document submissions that came in
   from the portal. *Restore Backup* puts it all back.

**Before asking for any rebuild, click Save & back up in the top bar and
keep the file.** That is the guarantee; the other two layers are
convenience.

One bug worth naming: the cloud write used to omit the Tasks inbox, the
manager scoreboard and its running total. Those lived only in the browser
and would have been lost by clearing site data or switching machines. The
write now includes them.
