# Current account creation: v20

For normal new hires, use **Manager portal → New Hires → Create login**. Choose Employee or Manager. The app creates the Firebase Authentication login plus its `users/{uid}` profile on your team. Read `../V20-ACCOUNTS-SETUP.md` for deployment and the required one-time rules update. The manual setup below remains useful for bootstrapping the first manager or recovering an incomplete account.

# Setting up the AI-training project

Training lives in its own Firebase project, `ai-training-12b27`, separate
from the Dialed1n / HealthAI one. That is a good call — a test submission
can't touch live data — but it means four things have to line up before
anyone can sign in.

## Step 0 — point the app at the right project

Console → `AI-training` → gear → **Project settings** → **Your apps**.

If a Web app is listed, click `</>` and copy the `firebaseConfig` object. If
none is listed, **Add app → Web**, any nickname, skip Hosting, copy what it
shows.

Paste the values into **`training/firebase-config.js`**. That is the only
file with project credentials in it — `store.js` and `login.html` both read
from it, so the two can't drift apart and leave you authenticating against
one project while reading data from another.

Until it's filled in, every page shows a message telling you so rather than
failing with a blank screen.

## Step 0b — turn on Storage and publish the rules

Console → **Storage** → Get started. Pick a region near your users; it can't
be changed later. Without this, exercises save fine and every audio upload
fails.

Then publish both files from `training/rules/`:

- `rules/firestore.rules` → Firestore Database → Rules
- `rules/storage.rules` → Storage → Rules

These are **complete files for a training-only project**. Select all, paste
over, Publish. Don't use the `merged-into-directme-*` files here — those are
for the other project and carry 21 collections this one doesn't have.

## Step 1 — the teamId

Every document in this platform is scoped by `teamId`, and both accounts must
have the **same** one or the manager won't see the employee's submissions.

For the pilot we are using:

```
truecare-training
```

That is a **new** team, deliberately separate from whatever your existing
TeamFlow CRM and onboarding data sit under. Test submissions can't touch real
data, which is what you want while finding out whether this works.

The trade-off: when real staff start using this, they need
`truecare-training` on their profiles too, or you re-point these two accounts
at your existing team's ID. Either is a one-field edit — just don't discover
it by surprise in three weeks.

Nothing needs to exist in the `teams` collection for training to work; that
collection is only used for branding.

Whatever you use, it is case-sensitive and a stray space will silently break
the match. Both accounts must carry the identical string.

---

## Step 2 — fix the role values

Both documents exist. Two things to change on each.

| Document | `role` is now | make it |
|---|---|---|
| `S0zTdNuujOUjkWZarJfdRW5iC432` (quickinsurancehelp) | `Manager` | **`employer`** |
| `pereFcF1xvOqxKwR89kmgTzcaM92` (techbrojustin) | `Employee` | **`employee`** |

Both are also missing `name`. Add it as a string — Justin Jarrett and Test
Employee, or whatever you want on the dashboard.

`teamId: truecare-training` is correct on both. Leave it.

### Why `employer` and not `Manager`

The code now compares roles lowercase and accepts `manager` as a synonym for
`employer`, so `Manager` would in fact work here. Use `employer` anyway:
every other app on this platform — the TeamFlow CRM, the onboarding portal,
the HealthAI provider portal — matches the exact string `employer`. Keep one
spelling everywhere and a profile stays portable between projects. A role
that works in training and nowhere else is a trap for whoever provisions the
next account.

`employee` is the plain default. Any active role that isn't in the staff list
gets the trainee view, so the exact spelling matters less there, but be
consistent.

---

## Step 3 — create the documents

Both documents already exist, so this is an edit rather than a create.
Console → Firestore Database → `users` → open each → fix `role`, add `name`.
All fields are type **string**.

### Manager — quickinsurancehelp@gmail.com

```
Document ID:  S0zTdNuujOUjkWZarJfdRW5iC432

name      Justin Jarrett
email     quickinsurancehelp@gmail.com
role      employer
teamId    truecare-training
status    active
```

### New hire — techbrojustin@gmail.com

```
Document ID:  pereFcF1xvOqxKwR89kmgTzcaM92

name      Test Employee
email     techbrojustin@gmail.com
role      employee
teamId    truecare-training
status    active
```

`role` must be spelled exactly `employer` and `employee`. Anything else and
the person gets the trainee view, because the manager check is a match
against a known list, not a guess.

Don't skip `name`. Everything that shows a person — the submissions table,
the New Hires list, the avatar initials, the review header — reads `name`
first and falls back to the email address. Leave it out and your dashboard
is a column of gmail addresses.

---

## Step 4 — check it worked

Open `/training/login.html` and sign in as each.

| You should land on | If instead you see |
|---|---|
| Manager → the dark-rail portal | "This page is for managers" → `role` isn't `employer` |
| New hire → the exercise list | "not attached to a company" → `teamId` is missing or blank |
| | "doesn't have a profile yet" → document ID doesn't match the UID, or you're pointed at the wrong project |
| | "Email or password is incorrect" for a password you know is right → `firebase-config.js` points at a project where that user doesn't exist |

Each message names one specific cause. They're worth reading rather than
guessing at.

---

## Afterwards

Change both passwords once the pilot is done. They've been typed into a chat
window, so treat them as known. The Forgot password link on the sign-in page
sends a reset email, which is the easiest way to hand an account to someone
without ever knowing their password yourself.
