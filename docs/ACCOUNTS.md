# Accounts, sync and the administration workspace

Lexivane is a complete guest app. Accounts are an optional layer that the site operator
switches on by giving the build two public values. There are three ways in: **Google**,
**Microsoft**, or **no account** (guest). There is no email-and-password sign-in, no email
link, no code by email or phone, no password to reset, and Lexivane never sends email.

This document explains what the account layer does, how sync decides what to keep, what the
presence signal sends, what the administration workspace shows, and which flows must be
checked by hand against a real project before launch.

- The database (tables, security rules, functions, the two migrations, the first
  administrator) is described in `docs/DATABASE.md`. Read that first.
- Setting up Google and Microsoft sign-in is described in `docs/OAUTH.md`.

**Status.** Supabase, Google and Microsoft are not configured for this project, and nothing
here has been run against the real services. Section 11 says exactly what was exercised and
how.

## 1. What is on and what is off

| Build | Accounts | What the learner sees |
|---|---|---|
| No `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` | off | The first-run screen offers "Continue as guest" only. The Account page says progress stays in this browser and links to backup. "Report a problem" saves the report on the device only. The Administration page says it is not available. No request is sent anywhere. |
| Both values set | on | "Continue with Google", "Continue with Microsoft" and "Continue as guest"; the full Account page; reports sent to the editors; the Administration link for staff. Learning as a guest works exactly as before. |
| `npx vite build --mode single` | always off | The single-file edition ignores the values, contains no Supabase code and no presence code, and never contacts a server. |

`VITE_AUTH_PROVIDERS` (default `google,azure`) decides which provider buttons are shown.

The Supabase library is loaded with a dynamic `import()` only when both values are present,
so a guest build never downloads it (a separate file of about 230 kB in the hosted build,
absent from the single-file build).

Only the **anon** (publishable) key is used. The service-role key and the providers' client
secrets must never appear in this project: not in `.env.local`, not in a build variable,
not in a script. See `.env.example`.

Files:

- `src/lib/cloud.jsx`: the client, sign-in, every database call a learner makes, sync, profile sync, the presence signal, `CloudProvider` and `useCloud()`.
- `src/components/SignIn.jsx`: `SignInOptions`, the three buttons, used by the first-run screen and the Account page.
- `src/pages/Account.jsx`: the Account page.
- `src/pages/Admin.jsx` and `src/pages/admin/`: the administration workspace.
- `src/lib/merge.js`: `mergeStates`, `summarize`, `storedSize`. Pure, tested in `src/lib/merge.test.js`.

## 2. Signing in

`SignInOptions` (props `onGuest`, `compact`, `note`) shows one button per provider in
`useCloud().providers`, and "Continue as guest" when `onGuest` is given. Without an account
server it shows no provider button.

Pressing a provider button:

1. saves the learner's work on the device;
2. asks the sign-in service whether that provider is switched on (a short, best-effort
   check, so a provider that is off gives a sentence here instead of an error page there);
3. sends the browser to the provider through Supabase, using the PKCE flow. The app asks
   to come back to `location.origin + location.pathname`. For Microsoft it asks for the
   scopes `email profile`; for Google it sends no scopes and relies on the service's
   defaults. It never asks for mailbox, calendar, contacts, files or offline access.

Coming back:

- **Success**: the address carries `?code=...`. The library exchanges it for a session
  and the code is removed from the address. No token ever appears in the address, and the
  `#...` part stays free for the app's own pages.
- **Cancelled or refused**: the address carries `error`, `error_code` and
  `error_description`. `cloud.jsx` reads them before the router does, rewrites the address
  to `#account`, and shows one sentence (`useCloud().notice`, cleared with `clearNotice()`).
  A cancelled sign-in reads "Sign-in was cancelled, so nothing changed. You can try again,
  or keep learning as a guest."

`useCloud().firstSync` is `idle` (nobody signed in), `pending` (signed in, the first sync
of this page load has not finished), `done` or `error`. The app shows "Loading your
account…" while it is `pending`. It is `done` while the merge question of section 5 is
open, and for a suspended account.

Signing out signs out this browser only and keeps the progress on the device. It works
offline: the session is removed from the device first, and the server is told if it can be
reached.

## 3. The Account page

Signed out: what an account adds (sync between devices, nothing else), the provider
buttons, a statement of what a guest keeps and where, and a link to backup.

Signed in:

- picture, display name, sign-in provider, member since, last sync;
- the **email address**, marked "Only you see this". It comes from the session. It is not
  stored in any table an editor or administrator can read;
- the **account ID** with a copy button (this is what an administrator needs to find the
  account);
- display name, preferred language and an optional country. The country help says that
  administrators can see it;
- sync status and "Sync now"; "Choose now" while the merge question is waiting;
- "Export my data": the same backup file that Settings makes and restores;
- the switch "Count my activity in the site's usage statistics" (`settings.privacy.analytics`);
- sign out; reset progress; delete account;
- a banner when the account is suspended (section 7).

### What is copied to the profile

After the first sync has finished, changed values are copied from the learner's settings
to their own `profiles` row, 2.5 seconds after the last change, only the fields that
differ, and only columns that exist in the row.

| Setting | Column |
|---|---|
| `name` | `display_name` (an empty name is not sent, so the name the provider supplied is kept) |
| `nativeLang` | `preferred_language` and `native_language` |
| `country` | `country` (two-letter code, or null) |
| `privacy.analytics` (off) | `analytics_opt_out` (true) |
| `goals` | `objectives`, `proficiency`, `prior_ielts`, `target_band`, `ielts_module`, `daily_minutes`, `deadline` |
| `onboardedAt` | `onboarding_completed_at`, written once and never cleared. The first-run screen sets `onboardedAt` when the set-up is finished and also when it is skipped |

The role, the status and the sign-in provider are never sent: the database decides them.

## 4. The presence signal and privacy

An open workspace tells the server that it is open by calling `heartbeat(session)`:

- only while the page is visible and the learner pressed a key, clicked, scrolled or
  touched in the last five minutes;
- only when `settings.privacy.analytics` is on. When the learner has not chosen, a browser
  that sends "Do Not Track" or "Global Privacy Control" counts as off;
- at the interval the server answers with (60 seconds by default, never more often than
  every 30 seconds, never less often than every 15 minutes), one timer per tab;
- each failure doubles the wait, up to 15 minutes; failures are never shown to the learner;
- the session id is a random value kept in `sessionStorage` under `lexivane-session`. It
  lasts until the tab is closed and is replaced at sign-out. For a guest it is the only
  thing sent. For a signed-in learner the server takes the account from the session, never
  from the client;
- `end_session(session)` is sent, best effort, when the page is hidden for good and at
  sign-out.

Nothing else is part of it: no page address, no browser details, nothing typed.

Switching the choice off stops the signal at once, tells the server to end the session, and
sets `analytics_opt_out` on the profile. The database then deletes that account's presence
rows, activity days and learning totals and leaves the account out of the figures.

Guests are counted as sessions, never as people. One guest with two tabs is two sessions.

## 5. How sync works

### The model

The whole learning state (the object the store keeps on the device) is one row in
`user_state`, with a revision number `rev` that the server increases on every save. There
is no per-field sync on the server. A small record outside the learning state, in
`localStorage` under `lexivane-sync`, remembers `{ userId, rev, at, pushedUpdated }`: which
account this device is linked to, the last revision it saw, when it last synced, and the
`updated` stamp of the state it last uploaded. The device has unsent changes when the
state's `updated` differs from `pushedUpdated`.

### When it runs

- 4 seconds after the last change (debounced), and when the page is hidden or closed;
- on sign-in, when the window gets focus (at most every 30 seconds), when the browser
  comes back online, and every 5 minutes while the page is visible;
- when the learner presses "Sync now".

Learning never waits for any of this. Offline, the status is "Offline" and the changes are
sent later.

### One round

1. Ask the server for the row's `rev` only.
2. Same `rev` as the device knows: upload if there are unsent changes, otherwise nothing.
3. Different `rev`, no unsent changes: download and adopt the account's copy.
4. Different `rev` and unsent changes: download, merge with `mergeStates`, adopt the result
   and upload it with the server's `rev` as the expected revision.
5. If the upload answers `conflict` (another device saved in between): download, merge,
   upload again, at most three times.

### Merge rules

`mergeStates(local, remote)` in `src/lib/merge.js` decides, part by part, what is kept:
the more recently studied copy of each word, the union of families, bookmarks and own
words, the larger daily counters, and the more recently changed settings. The rules and
their tests live with that file. The function never changes its arguments and tolerates
missing or malformed parts.

Consequence to know: because bookmarks and own words are merged as a union, something
deleted on one device while another device still had unsent changes can come back.

### The first sign-in on a device

- The account has no saved copy: the device's state is uploaded.
- The device has nothing: the account's copy is adopted.
- Both have data: nothing is changed and the learner is asked. The dialog shows what each
  side holds and offers *Merge both* (recommended), *Keep this device's progress* and *Keep
  the account's progress*, with a button to download a backup first. "Decide later" pauses
  sync (the Account page shows "Choose now"); learning continues on the device.
- The device was last synced with a **different account** and holds data: the learner is
  always asked, even when the new account is empty, so one person's progress is never
  copied into another person's account silently. With an empty account the choices are
  *Copy this device's data into this account* and *Start this account empty*. A name,
  goals or a country left in the settings by the other account count as data here, because
  they would otherwise be copied to the new account's profile.
- A **suspended** account is not asked: every answer ends in a write, which the database
  refuses. The device stays as it is until the account is active again.

### Reset and delete

- **Reset progress** (Account page) clears the review schedule, activity log, mistakes and
  assessment on the device, stores the time in `settings.progressResetAt` and syncs.
  `mergeStates` drops progress older than that mark, so another device cannot bring the old
  progress back. A reset made from Settings instead has no such mark; with a signed-in
  second device holding unsent changes, old progress can return.
- **Delete account** asks the person to type `delete my account`, calls
  `delete_my_account()`, signs out and forgets the link to the account. The database
  removes the profile, the synced state, the learning totals, the presence rows and the
  activity days. Progress on the device is kept; a second, separate confirmation offers to
  erase the device as well. Reports the person sent stay with the editors without the
  account attached. The account at Google or Microsoft is not touched, and signing in
  again later creates a new, empty Lexivane account.

### Size

The server refuses a state over 4 MB (measured on the stored text). The app estimates that
size before every upload: above about 3 MB the Account page shows a warning, above 3.9 MB
the upload is not attempted and the status says why. Only very large vocabulary imports
get near this.

### Status values

`useCloud().status` is one of `off`, `signed-out`, `syncing`, `synced`, `offline`, `error`.
`error` comes with `useCloud().error`, a sentence for the learner.

## 6. Error reports

"Report a problem" on a word opens `ReportDialog`. The report is always saved on the device
first (it is listed in My words, My own words, under "Reported problems"). With accounts on,
it is also sent with `submit_report`, signed in or not, together with the page and the
content version; an optional reply address is sent but not stored on the device. A refusal
by the rate limiter (`rate_limited`, detail `hour`, `day` or `global`) is explained in
words and the report can be sent again from the open dialog.

## 7. Suspension

An administrator suspends an account in the Users section, with a reason, and restores it
there. The database enforces what follows; the app only explains it.

A suspended account can still sign in, learn on the device, read and export what the
account holds, and delete itself. It cannot save progress to the account, change its
profile or send reports while signed in. The Account page shows a banner with the reason
and the date, the sync card says "Paused: account suspended", and no upload is attempted.

A suspended editor or administrator has no staff access: `useCloud().isStaff` and `isAdmin`
are false, and the Administration page shows a refusal and loads nothing.

An administrator cannot suspend their own account, and the last active administrator can be
neither suspended nor demoted. The workspace shows the database's refusal in a sentence.

## 8. Content corrections

Editors do not edit the vocabulary files. They write rows in `content_patches`; a published
row reaches every visitor as an overlay on the built-in text the next time they open the
workspace (the app reads up to 500 published patches, newest first, without signing in).

Shapes written by the workspace:

| `kind` | `word_key` | `patch` | Effect |
|---|---|---|---|
| `edit` | `word|pos` | `{ "fields": { "def": "...", "ex": { "everyday": "..." }, "col": ["..."] } }` | word-level overlay |
| `edit` | null | `{ "fields": { "relation": "...", "usage": { ... }, "related": [ ... ] } }` | family-level overlay |
| `translation` | `word|pos` | `{ "fields": { "bn": "..." } }`, `locale` set | word-level overlay |
| `new_family` | null | `{ "family": { ...one family in the format of docs/SCHEMA.md... } }` | none until the next release |
| `retire` | `word|pos` or null | `{ "reason": "..." }` | none until the next release |

Only changed fields are stored. When several published patches touch the same field, the
most recently published one wins; `ex` is merged per kind of example, so two patches can
each correct one example. `node scripts/pull-patches.mjs` folds published `edit` and
`translation` patches into the built-in files for the next release and lists the kinds it
leaves for a person to apply.

Workflow, enforced by the database and mirrored by the buttons: an editor saves a draft or
submits for review and can change their own draft; only an administrator approves,
publishes, rejects, unpublishes or deletes. A published patch cannot be edited until it is
unpublished. **Everything in a published patch is public, including the note.**

## 9. The administration workspace

`#admin` opens the overview; `#admin-<section>` opens a section. The page refuses, and
sends no request, when accounts are off, when nobody is signed in, when the role is
"learner", and when the account is suspended. The refusal in the app is a convenience; the
database rules are what protect the data. The addresses of the earlier nine tabs still
lead to the section that now holds them.

| Section | Address | Who | What it shows |
|---|---|---|---|
| Overview | `#admin` | staff; account figures for administrators | `admin_overview()`: accounts, activity, set-up, learning totals, open content work. A value the server sends as null is shown as "Not measured", never as 0. Editors see the library counts only |
| Live activity | `#admin-live` | administrators | `admin_live()`: sessions, signed-in users and guest sessions now, and the last 30 minutes. Asked at the server's interval, never more often than every 30 seconds, and only while the tab is visible |
| Users | `#admin-users` | administrators | `admin_users(...)`: search by display name or account ID, filters, sorting and paging done by the database; a detail panel from `admin_user()`; suspend and restore; role changes. No email address anywhere |
| Learning analytics | `#admin-analytics` | administrators | `admin_analytics(days)` for 30, 90 or 365 days. Days before activity was first recorded are drawn as gaps. Word statistics (`admin_word_stats`) are loaded only when the administrator asks, because the server reads whole saved states; "Hardest families" is labelled an estimate |
| Vocabulary | `#admin-vocabulary` | staff | find a word and correct its fields; import families (`#admin-vocabulary-import`) |
| Word families | `#admin-families` | staff | family-level text; propose retiring a family or a member |
| IELTS pathways | `#admin-pathways` | staff | read-only view of `src/data/bands.json` next to what the library holds. Nothing is stored in the database |
| Roadmap management | `#admin-roadmap` | staff | read-only view of `src/data/roadmap.json`: stages, milestones and how each is measured |
| Translations | `#admin-translations` | staff | coverage per language, entries without a translation, translation patches |
| Content review | `#admin-review` | staff | the patch queue across all kinds; the library's quality checks (`#admin-review-quality`) |
| User feedback | `#admin-feedback` | staff | error reports; set status and resolution; "Create a correction" |
| System settings | `#admin-settings` | administrators | the sign-in providers the service reports (a red line if Email or Phone is on); the five presence and retention settings in `app_settings`; "Run retention now"; feature flags; staff roles |
| Audit logs | `#admin-audit` | staff | the audit log written by the database |

Every list has a loading state, an empty state, and an error state with "Try again"; while
the browser is offline the error says so and the list reloads when the connection returns.

**Pathways and roadmap are read-only on purpose.** They ship as files with the build. The
sections say where to edit them; they do not pretend to save anything.

**Granting a role.** Email addresses are kept by the sign-in service and are not visible to
the workspace, so an administrator finds an account by its **account ID** (the person
copies it from their Account page) or by display name. Roles change through
`admin_set_role`. The first administrator is made with SQL: see "Making the first
administrator" in `docs/DATABASE.md`.

## 10. Known limits

- Two tabs of the same browser share one saved state; the last tab to write wins.
- Changes made in the last few seconds before a tab is closed may be uploaded only at the
  next visit. They are never lost from the device.
- A deletion (bookmark, own word) can be undone by a merge with another device that still
  had unsent changes.
- The sign-in must finish in the browser that started it. A provider page opened in a
  different browser or profile ends with "The sign-in was started in another browser or
  has expired."
- After signing in, the workspace opens at its start page, not at the page the learner was
  on.
- Every page load sends one presence report straight away, so reloading a tab repeatedly
  sends more than one per interval; the server ignores reports that come too soon.
- The suspension banner appears when the profile has loaded. On a first sign-in to a device
  that holds another account's data, the merge question can show for a moment before it is
  withdrawn.
- Pressing Escape closes every open dialog of the workspace at once, including the sync
  choice dialog; that counts as "Decide later".
- Sync moves the whole state. Very large imported vocabularies make every upload large.

## 11. What was verified without a real project

There is no Supabase project, Google client or Microsoft app registration to test against.
What was done instead:

- `npm test`: 126 tests pass, including the merge rules.
- The hosted build and `npx vite build --mode single` both succeed. The single-file build
  was searched for the Supabase client, the auth and REST paths and the presence calls:
  none are in it. In the hosted build the library is a separate file that an unconfigured
  build never requests (checked in a browser: no request other than the app's own files).
- The screens were exercised in a browser against a small local stand-in for the Supabase
  HTTP API (not part of this repository), with the dev server pointed at it:
  the sign-in redirect for both providers (the request carried the provider, the return
  address, a PKCE challenge, `email profile` for Microsoft and no scopes for Google); a
  cancelled sign-in and a provider error; a successful return and the clean address; the
  first upload; saving the profile; the question for a device linked to another account;
  the suspended view; the refusal for a learner with no request sent; every administration
  section as administrator; the sections an editor sees, with no `admin_*` request sent;
  suspend with a reason; the refusal to demote the last administrator; a settings change
  and its range check; a retention run; the error state with "Try again"; the presence
  signal following a changed interval, backing off while the server failed, stopping when
  statistics were switched off, and continuing for a guest after sign-out.

A stand-in proves that the screens and the request shapes are consistent with
`docs/DATABASE.md`. It proves nothing about the real services. In particular these were
**not** verified: the real Google and Microsoft consent screens and the scopes they show;
which scopes Supabase adds by default; `GET /auth/v1/settings` on a real project; that a
real project sends no email; row-level security seen from this client; and the timing of a
real token refresh.

## 12. To verify by hand against the real project

Do these once on a staging project before launch, after the test script in
`docs/OAUTH.md`, section 9. Each line is one flow.

Sign-in

1. First sign-in with Google and with Microsoft: a `profiles` row exists with the display name, `avatar_url` and `auth_provider`; the role is `learner`.
2. Cancel at the provider: the Account page shows the cancelled message and the address is clean.
3. No email arrives at any point, and the Auth logs show no mail event.
4. Leave a tab open for more than an hour: the session refreshes and sync continues.
5. Start a sign-in, then finish it in a different browser: the message says to start again in one browser.

Sync

6. First sign-in on a device with progress and an empty account: the progress is uploaded (`user_state` has one row, `rev` 1) and `user_metrics` has a row for the account.
7. Sign in on a second, empty browser: the progress appears.
8. Study on both devices while one is offline, then reconnect: both end with the merged result.
9. Sign in on a device with its own progress while the account also has some: the dialog appears; try each of the three choices; "Decide later" pauses sync and "Choose now" brings the dialog back.
10. Sign out, sign in with a different account on the same device: the dialog appears even though the second account is empty.
11. A real conflict (two devices saving within the same second) ends merged, not in an error.
12. Reset progress on one device: the other device loses the old progress at its next sync.
13. Import enough vocabulary to pass 3 MB: the warning appears; past 3.9 MB the upload is refused locally with the explanation.
14. Pause the Supabase project: the app says the server cannot be reached, learning continues, and sync resumes after the project is restored.

Profile sync

15. Finish the first-run set-up signed in: `objectives`, `proficiency`, `target_band`, `ielts_module`, `daily_minutes`, `deadline` and `onboarding_completed_at` appear in the profile within a few seconds.
16. Change the goals later: the columns follow; `onboarding_completed_at` does not change.
17. Change display name, preferred language and country on the Account page; reload; they persist. Clear the country: the column is null.
18. From the browser console, with the learner's session, try to update `role`, `status` and `auth_provider` on the own row: role and status are refused, the provider is unchanged.

Presence

19. With the workspace open and in use, `presence` has one row for the tab and `last_seen_at` moves about once a minute; the Network panel shows at most one `heartbeat` per interval.
20. Hide the tab for ten minutes: no `heartbeat` is sent. Come back: one is sent.
21. Leave the tab visible but untouched for more than five minutes: the heartbeats stop; they start again at the next click.
22. Change `presence_interval_seconds` to 120 in System settings: open workspaces follow after their next report.
23. As a guest: the row has `user_id` null, and nothing in the request identifies the person. Two guest tabs make two rows.
24. Sign out: the session's row gets `ended_at`, and the guest visit that follows uses a new session id.
25. Block the `heartbeat` request in the browser: the waits double and the learner sees no error.

Privacy opt-out

26. Switch off "Count my activity" on the Account page: no further `heartbeat` is sent; `analytics_opt_out` is true; the account's `presence`, `user_activity_days` and `user_metrics` rows are gone.
27. The opted-out account is missing from the learning figures, and its row in Users shows "not measured" for sessions.
28. Switch it back on: heartbeats resume within one interval and totals return at the next sync.
29. In a browser that sends Global Privacy Control, as a new guest: no `heartbeat` is sent until the learner chooses otherwise.

Suspension

30. Suspend an account with a reason: within one sync the learner sees the banner with the reason; `save_state` is not called again; a report sent while signed in is refused with the suspension sentence; export and delete still work.
31. Restore the account: the banner goes after a reload and what was done on the device meanwhile is uploaded.
32. Suspend an editor: their Administration page shows the suspension refusal and sends no request.
33. Try to suspend yourself and to demote the last administrator, from the workspace and with a direct update: both are refused.

Account

34. Delete account: the `auth.users`, `profiles`, `user_state`, `user_metrics`, `presence` and `user_activity_days` rows are gone, reports the person sent remain with `user_id` null, the device keeps its progress, and "Erase this device too" asks separately.
35. Export my data produces a file that Settings can restore.

Reports

36. Send a report signed out and signed in: the row appears in User feedback with page and content version; the signed-in one carries the user id.
37. Send more than the hourly limit: the refusal names the last hour, the report is kept on the device, and "Send again" works once the limit allows.

Administration

38. As a learner and as a guest, open `#admin` and `#admin-users`: the refusal appears and the Network panel shows no request to staff tables or `admin_*` functions.
39. Make the first administrator with the SQL in `docs/DATABASE.md`; the Administration link appears after a reload.
40. Overview: every figure matches a direct count in SQL. On a project with no heartbeat yet, the activity figures read "Not measured", not 0.
41. Live activity: open the workspace in a second browser; the counts rise within a minute. Hide the administration tab: its `admin_live` requests stop.
42. Users: search by part of a name and by a whole account ID; each filter; each sortable column in both directions; paging past 25; the list never shows an email address, and the response in the Network panel contains none.
43. User detail: goals and learning totals match the tables; an opted-out account shows "Not measured".
44. Learning analytics: 30, 90 and 365 days; days before the first heartbeat are gaps in the two activity charts and "Not measured" in their tables; retention cells without a figure say so. "Load word statistics" sends one `admin_word_stats` request and nothing before the button is pressed.
45. As an editor: Live activity, Users, Learning analytics and System settings are absent from the navigation, their addresses show "Administrators only", and no `admin_*` request is sent.
46. Vocabulary as an editor: save a draft, edit it, submit for review; the approve and publish buttons are absent, and a direct update of `status` to `published` is refused by the database.
47. Content review as an administrator: approve, publish, unpublish, reject, return to draft, delete. After publishing, a signed-out visitor sees the corrected text after reloading.
48. Two published patches on the same field: the later one is shown. Unpublishing it restores the earlier one.
49. Translations, Word families and the import (one valid family, one duplicate, one broken family; a patch larger than 256 KB) behave as their sections describe.
50. System settings: the provider table shows Google and Microsoft on, Email and Phone off; switch the Email provider on for a moment and confirm the red line appears, then switch it off again.
51. System settings: a value outside its range is refused with the range; a saved value appears in the audit log as "Setting changed"; "Run retention now" reports rows per table and is listed as "Retention run".
52. Feature flags and staff roles: add, edit, switch and delete a flag; grant "editor" by account ID and by display name; remove it again; the person's Administration link follows after a reload.
53. Audit logs: every action above is listed with the right person; each filter works; paging works past 25 entries. A status change shows from and to, and not the reason.

Build

54. With the two values set, the hosted build's Network panel shows the Supabase file loading only after the app starts; without them it is never requested.
55. The single-file build opened from disk never contacts the network.
