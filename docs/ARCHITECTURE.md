# Lexivane architecture

Lexivane is a static website plus a client-side learning workspace. An optional Supabase project adds sign-in with Google or Microsoft, sync, presence, error reports and the administration workspace. Without Supabase everything still works for guests.

## Parts

| Part | Where | How it is built |
|---|---|---|
| Public website (home, how it works, vocabulary explorer, IELTS overview, band pathways, roadmap, support, open source, pathways, word of the day, about, FAQ, contact, legal pages, changelog) | `/` | Prerendered to plain HTML by `site/build.mjs` |
| Public vocabulary pages (`/words/<word>/`, `/families/<base>/`, `/compare/<a>-vs-<b>/`, `/prefixes/<id>/`, `/suffixes/<id>/`, `/topics/<list>/`, `/topics/ielts/<topic>/`) | `/` | Prerendered from `src/data` by `site/build.mjs`, with sitemap, robots.txt, canonical URLs, Open Graph and JSON-LD |
| Learning workspace (React single-page app, hash routes, `noindex`) | `/app/` | Vite build of `src/` |
| Single-file offline edition of the workspace | `Lexivane.html` | `npm run build:single` |
| Database, auth, row-level security | Supabase (optional) | SQL in `supabase/migrations/` |

## Data the product handles (facts for the legal pages)

Guest use (the default):

- All learning data stays in the visitor's browser: IndexedDB database `wordfamily` (object store `kv`), with `localStorage` key `wordfamily-state` as a fallback. The names are kept from the first version of the app so existing progress survives the rebrand.
- Stored there: settings, learning goals and study plan, practice counters, roadmap checklist ticks, each studied word's review schedule and scores, a daily activity log (counts of reviews and answers per day), recent mistakes (the last 400 wrong answers), bookmarks, personal notes and sentences, the learner's own added or imported words, writing drafts, placement-test result, and locally saved error reports.
- The public website stores two `localStorage` keys: `lexivane-theme` (light / dark choice) and `lexivane-bn` (whether Bengali meanings are shown).
- Lexivane sets no cookies. There are no advertising or analytics scripts and no third-party trackers. Fonts are served from the same site (self-hosted, SIL Open Font License).
- A service worker caches the site's own files so the workspace opens offline.
- Listening uses the browser's built-in speech synthesis. Some browsers use an online voice service for certain voices. Speaking practice uses the browser's speech recognition only when the learner presses the microphone button; in Chrome and Edge the audio is processed by the browser vendor's speech service. Lexivane never receives or stores audio.
- The static host (whichever the operator chooses) receives normal web requests and may keep server logs with IP addresses.

Optional account (only when the operator has configured Supabase):

- Sign-in is with Google or with Microsoft, through Supabase Auth. Lexivane asks the provider only for identity, email address and basic profile (name and picture). It never requests access to mail, contacts, calendars or files, and it never sees a password. There is no email-and-password sign-in, no emailed link or code, and Lexivane sends no email of any kind.
- Stored in the operator's Supabase project: the account (email, provider, sign-up time, last sign-in), a profile (display name and picture from the provider, role, status, preferred language, optional country, learning goals, the time the set-up was finished, the analytics choice), and one copy of the learning state described above so it can sync between devices.
- The Supabase session token is kept in the browser's `localStorage`.
- Error reports and contact messages a person chooses to send: the text, the entry it concerns, the page, an optional reply address, and a salted hash of the IP address used only for rate limiting.
- **Presence and usage statistics (optional, the learner can switch them off in Settings, and they start off when the browser sends Do Not Track or Global Privacy Control):** while a learner is active, the workspace calls `heartbeat` about once a minute with a random session id. A signed-in session is tied to the account; a guest session is only a random id kept in `sessionStorage` and is counted as a session, never as a person. From these the server keeps daily and hourly counts of active sessions, and per-account daily totals (study minutes, answers, new words). No browser fingerprint is taken, there is no advertising or third-party tracker, and nothing is sold. Switching the option off deletes that account's presence rows, activity days and metrics.
- Administrators see: aggregate statistics, the list of accounts (name, email, provider, role, status, dates, progress totals), and can suspend or restore an account and change a role. Every such action is written to the audit log. They cannot read a learner's notes, saved sentences or drafts through the administration functions. A figure that cannot be measured is shown as "not measured", never as zero or an estimate.
- The learner can export all data as a file, reset progress, sign out, and delete the account (which deletes the server copy).

## Learning engine

Everything that decides what a learner studies is a fixed rule in the browser. No model and no paid service is called.

| Step | Where | What it does |
|---|---|---|
| Goals | `settings.goals` in the saved state | Objectives, level, optional prior IELTS result, target band and module, daily minutes, deadline. Written by the set-up (`src/pages/Onboarding.jsx`), editable in Settings. |
| Pathway | `src/lib/pathway.js`, `src/data/bands.json` | Goals become a pathway: starting level (the learner's own), ceiling, lists that come first, exercise types, share of production practice, reading levels. Nine IELTS bands and five general profiles. |
| Order of new families | `orderFamilies` | Pathway levels first, then chosen and pathway lists, then level, then priority. Nothing is removed from the queue. |
| Daily plan | `planFromGoals`, `computeStats` in `src/lib/stats.js` | Minutes are divided between new families (about four minutes each) and reviews. Overdue reviews come first; new families are reduced automatically when reviews pile up or accuracy falls, and the screen says why. |
| Feasibility | `planFromGoals` | Compares the families left with the days and minutes available, and a large band step with the time given. Returns the issues in plain words and the revised plans offered. |
| Review schedule | `src/lib/srs.js` | Expanding intervals; five stages (Discovered, Recognized, Recalled, Applied, Mastered); recognition and production tracked separately. |
| Roadmap | `src/lib/roadmap.js`, `src/data/roadmap.json` | Six stages spread over the time between the start and the deadline (or the estimated finish). Each milestone has a `measure` evaluated against saved activity. Weekly checkpoints give the planned new families and the reviews already scheduled. |
| Practice counters | `state.practice` | How many answers of each exercise type, and how many correct. Feeds the roadmap and the pathway cards. |
| Activity | `act.touch` in `src/lib/store.jsx` | Study sessions and active minutes per day, counted only from real key presses and taps (an idle tab adds nothing). |

Band entry counts (1,600 to 8,000) are internal planning targets. `libraryFor` counts what the library really holds up to a band's ceiling, the public band pages count the same way, and both numbers are always shown together.

## Content

- Every vocabulary entry is original text written for Lexivane under written editorial rules (`docs/EDITORIAL-RULES.md`), checked by an automated validator and by an automated editorial review pass (`docs/audit/`). No entry has been reviewed by a human lexicographer yet; entries carry a review status and are shown as "not yet editor-reviewed".
- Difficulty levels (A2–C1) and priority labels are editorial estimates. They are not taken from the CEFR, the English Vocabulary Profile, or any published word list. Pathway names such as "Academic vocabulary" describe our own selection and are not the official Academic Word List, Oxford 3000 or any exam board's list.
- Lexivane is not affiliated with or endorsed by IELTS, TOEFL, Cambridge, Oxford or any exam board. It gives no official scores.
- Bengali meanings are the only vocabulary translations available today. Interface text is English only.

## Identity and stable identifiers

- Family id: lower-case slug of the base word (for example `establish`). Never reused.
- Word id: `word|part-of-speech` (for example `establishment|noun`). Learning progress is keyed by this id.
- Sense id: `word|pos#n` (`#1` is the primary sense and is implied when an entry has one meaning). Extra senses are listed under `senses` on a member; progress stays attached to the word id.
- Content version: `src/data/meta/content-version.json`; correction history: `src/data/meta/history.json`; review status: `src/data/meta/review.json`.
