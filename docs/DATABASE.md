# Lexivane database

Lexivane works without a database. When the operator configures a Supabase project, this schema adds accounts (Google and Microsoft sign-in), cross-device sync, error reports, a contact inbox, editorial content patches, feature flags, an audit log, anonymous presence and activity counts, per-account learning totals, operator settings and the functions behind the administration workspace.

| What | Where |
|---|---|
| Accounts, sync, reports, patches, flags, audit log | `supabase/migrations/0001_init.sql` |
| OAuth profiles, suspension, presence, activity, metrics, settings, admin functions | `supabase/migrations/0002_oauth_presence_admin.sql` |
| Undo scripts (destructive, run by hand) | `supabase/rollback/0002_oauth_presence_admin.down.sql`, `supabase/rollback/0001_init.down.sql` |
| Tests | `supabase/tests/*.test.mjs`, harness in `supabase/tests/helpers/` |
| Test runner config | `vitest.db.config.mjs` |

Nothing here has been run against a real Supabase project, a real OAuth provider, PostgREST or the Auth service. Everything was exercised in PGlite only. [What the tests cannot prove](#what-the-tests-cannot-prove) lists what the operator must check by hand.

Contents: [Security model](#security-model) · [Tables](#tables) · [Who can do what](#who-can-do-what) · [Suspension](#suspension) · [Presence and activity](#presence-and-activity) · [Learning metrics](#learning-metrics) · [RPC functions](#rpc-functions) · [Administration functions](#administration-functions) · [Errors](#errors) · [Rate limiting](#rate-limiting-and-reporter-identity) · [Settings and retention](#settings-and-retention) · [Applying migrations](#applying-migrations) · [First administrator](#making-the-first-administrator) · [Backup](#backup) · [Rollback](#rollback) · [Free-tier notes](#free-tier-notes) · [Tests](#tests) · [Decisions worth knowing](#decisions-worth-knowing)

## Security model

- The browser only ever holds the project's `anon` key. Requests run as the database role `anon` (signed out) or `authenticated` (signed in). The `service_role` key is never shipped to the frontend.
- Every table has row-level security switched on. Table grants are the outer wall, policies the inner wall. Supabase grants everything on new `public` objects to `anon` and `authenticated` by default; each migration revokes that for every object it creates and grants back only what the policies need.
- A person's application role (`learner`, `editor`, `admin`) lives in `profiles.role` and is looked up in the database on every request through `is_admin()` and `is_staff()`. It is never read from the token or from sign-in metadata, so a role change takes effect immediately. A suspended account is never staff, whatever its role.
- Nobody can make themselves an administrator. An owner cannot change their own `role` or `status`; a trigger raises. The first administrator is made in the SQL editor.
- Every administration function is `security definer` with a fixed `search_path` and checks `is_admin()` itself before doing anything. Hiding a link in the interface is never what protects them.
- No administration function returns an email address, a learning state, a learner's notes or a network address. Email addresses stay in `auth.users` and are not copied anywhere.
- Presence stores a random session id, an optional account id and three timestamps. No address, no user agent, no page. Guests are counted as sessions, never as people. The address is only ever used as one input of a salted hash for rate limiting (see [Rate limiting](#rate-limiting-and-reporter-identity)).
- `heartbeat()` takes the account from the token (`auth.uid()`). It has no argument through which a client could name an account.
- Columns the server owns (`rev`, timestamps, authorship, review stamps, `auth_provider`, the status stamps) are overwritten by `BEFORE` triggers whenever a write carries a signed-in user. A client may send those columns; the values are ignored rather than rejected. `role` and `status` are the exception: changing them without the right raises.
- Writes made with no JWT at all (the Supabase SQL editor, a restore) are taken as written. That is what makes restores and the first-administrator step possible. The triggers trust a superuser, a role with `BYPASSRLS`, and the role that owns the table.
- Helper code, trigger functions and the rate-limit salt live in schema `private`, which the API does not expose and the API roles cannot enter.

## Tables

All in schema `public` unless noted.

### `profiles`

One row per account, created by a trigger when Supabase Auth inserts into `auth.users` (existing accounts are backfilled by the migrations).

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` PK | references `auth.users(id)`, `on delete cascade` |
| `display_name` | `text` | 1–80 characters or null. Filled at creation from the provider's `full_name`, then `name`, then `display_name` |
| `role` | `text` | `learner` (default), `editor`, `admin`. Administrators only |
| `native_language` | `text` | up to 40 characters |
| `created_at` | `timestamptz` | server-owned |
| `last_seen_at` | `timestamptz` | set by `heartbeat()` (at most every two minutes) and by `touch_last_seen()` |
| `avatar_url` | `text` | `https://` only, no spaces, double quotes, angle brackets or backslashes, up to 500. Filled at creation from `avatar_url`, then `picture`; a value that does not fit is dropped |
| `auth_provider` | `text` | server-owned. Whatever `auth.users.raw_app_meta_data->>'provider'` said at creation, lower case, up to 40 (`google`, `azure`, …) |
| `country` | `text` | two upper-case letters or null |
| `preferred_language` | `text` | up to 35 |
| `objectives` | `text[]` | up to 12 items, each one of `ielts-academic`, `ielts-general`, `toefl`, `everyday`, `speaking`, `professional`, `academic-writing`, `business`, `vocabulary`, `study-abroad`, `interviews`, `general` |
| `proficiency` | `text` | `beginner`, `A1`, `A2`, `B1`, `B2`, `C1`, `C2`, `unsure` or null |
| `prior_ielts` | `numeric(2,1)` | 0 to 9 in steps of 0.5, or null |
| `target_band` | `numeric(2,1)` | 5 to 9 in steps of 0.5, or null |
| `ielts_module` | `text` | `academic`, `general` or null |
| `daily_minutes` | `integer` | 5 to 240, or null |
| `deadline` | `date` | null allowed |
| `onboarding_completed_at` | `timestamptz` | the owner sets it once. After that it cannot be changed or cleared through the API. A time in the future is stored as now |
| `status` | `text` | `active` (default) or `suspended`. Administrators only |
| `status_reason` | `text` | up to 500. Administrators only. The owner can read it |
| `status_changed_at` | `timestamptz` | server-owned |
| `status_changed_by` | `uuid` null | server-owned; references `auth.users(id)`, `on delete set null` |
| `analytics_opt_out` | `boolean` | default false. The owner's choice; an administrator cannot change it through the API |

What an API user may change is decided by the trigger `profiles_guard`:

- Everyone: never `id`, `created_at` or `auth_provider` (the sent value is ignored).
- The owner: every goal column, name, picture and their analytics choice. Not `role` (raises), not `status` (raises), not the status stamps or reason (ignored). Nothing at all while suspended (raises `forbidden: suspended`).
- An administrator: any row, including `role` and `status`, with the same safeguards as `admin_set_role()` and `admin_set_status()`. Not another person's `analytics_opt_out` or `onboarding_completed_at` (ignored).

Role and status changes are written to `audit_log`.

When an owner sets `analytics_opt_out` to true, a trigger deletes that account's presence rows, activity days and metrics at once. Setting it back to false rebuilds the metrics from the saved state.

### `user_state`

One synced copy of the learning state per account.

| Column | Type | Notes |
|---|---|---|
| `user_id` | `uuid` PK | references `auth.users(id)`, `on delete cascade` |
| `state` | `jsonb` not null | at most 4 MB (4,194,304 bytes of the jsonb text form) |
| `schema_version` | `integer` | the client's state format version |
| `rev` | `bigint` | server-owned: 1 on insert, +1 on every update |
| `updated_at` | `timestamptz` | server-owned |
| `device` | `text` | up to 200 characters |

Owner-only for select, insert, update and delete. Staff cannot read it through the API. A suspended owner can read but not write. Every insert or update also refreshes the owner's `user_metrics` row; deleting the state deletes the metrics.

### `user_metrics`

Totals the server works out from the saved state (see [Learning metrics](#learning-metrics)). One row per account that has synced and has not opted out.

`user_id` (PK, `on delete cascade`), `updated_at`, `sessions`, `minutes`, `exercises`, `exercises_ok`, `reviews`, `reviews_ok` (all `bigint`), `families_started`, `words_started`, `words_mastered`, `active_days` (`integer`), `last_activity` (`date`).

The owner can read their own row. Nobody writes it through the API, administrators included. Administrators see it only through `admin_user()` and as sums in `admin_overview()`.

### `presence`

One row per browser session that sends the heartbeat.

| Column | Type | Notes |
|---|---|---|
| `session_id` | `uuid` PK | a random id the client keeps for the life of the tab |
| `user_id` | `uuid` null | the account, taken from the token; null for a guest; `on delete cascade` |
| `started_at` | `timestamptz` | |
| `last_seen_at` | `timestamptz` | the last heartbeat that was not throttled |
| `ended_at` | `timestamptz` null | set by `end_session()`, cleared by the next heartbeat |

`ended_at` is not in the shared contract; see [Decisions worth knowing](#decisions-worth-knowing). No API role has any access to this table. Rows older than `presence_retention_days` are deleted.

### `user_activity_days`, `activity_daily`, `activity_hourly`

- `user_activity_days (user_id, day)`: which accounts were seen on which UTC day. One row per account per day, whatever the number of tabs. `on delete cascade`.
- `activity_daily (day, guest_sessions, user_sessions)`: counters per UTC day.
- `activity_hourly (day, hour, sessions)`: counters per UTC hour, 0–23.

Counters only. No API role has any access. Rows older than `activity_retention_days` are deleted.

### `app_settings`

`key` (PK, 1–100), `value` (jsonb, up to 16 KB, may be null), `public` (boolean), `updated_at`, `updated_by` (both server-owned). Rows with `public = true` are readable by everyone, signed out included, so never put a secret in one. Administrators read and write everything. Changes are audited. See [Settings and retention](#settings-and-retention) for the keys the server reads.

### `error_reports`

| Column | Type | Notes |
|---|---|---|
| `id` | `bigint` identity PK | |
| `created_at` | `timestamptz` | |
| `user_id` | `uuid` null | the reporter if signed in; `on delete set null` |
| `reporter_hash` | `text` | salted hash used for rate limiting; not an address |
| `family_id` | `text` not null | 1–120 |
| `word_key` | `text` | up to 160 |
| `field` | `text` | up to 60 |
| `message` | `text` not null | 1–2000 |
| `suggestion` | `text` | up to 2000 |
| `contact` | `text` | up to 200; whatever reply address the reporter chose to give |
| `page` | `text` | up to 300 |
| `content_version` | `text` | up to 60 |
| `status` | `text` | `new` (default), `triaged`, `accepted`, `rejected`, `fixed` |
| `resolution` | `text` | up to 2000 |
| `resolved_by`, `resolved_at` | `uuid`, `timestamptz` | server-owned: set when status becomes `accepted`, `rejected` or `fixed`; cleared when it goes back to `new` or `triaged` |

Rows are inserted only by `submit_report()`. Staff may change `status` and `resolution`; everything the reporter wrote is pinned. Status changes are audited.

### `contact_messages`

`id`, `created_at`, `user_id` (null, `on delete set null`), `reporter_hash`, `name` (≤120), `email` (≤200), `subject` (≤200), `body` (1–4000), `status` (`new`, `read`, `archived`). Inserted only by `submit_contact()`. Administrators read them and may change `status` only.

### `content_patches`

| Column | Type | Notes |
|---|---|---|
| `id` | `bigint` identity PK | |
| `family_id` | `text` not null | 1–120 |
| `word_key` | `text` | up to 160 |
| `kind` | `text` | `edit`, `translation`, `new_family`, `retire` |
| `locale` | `text` | up to 35 |
| `patch` | `jsonb` not null | at most 256 KB |
| `note` | `text` | up to 2000 |
| `status` | `text` | `draft` (default), `in_review`, `approved`, `published`, `rejected` |
| `created_by`, `created_at` | | server-owned |
| `reviewed_by`, `reviewed_at` | | server-owned: set on `approved` / `rejected`, and on `published` if not already reviewed; cleared when sent back to `draft` / `in_review` |
| `published_at` | | server-owned: set while status is `published`, null otherwise |
| `report_id` | `bigint` null | references `error_reports(id)`, `on delete set null` |

Workflow:

- An editor (or admin) inserts a patch as `draft` or `in_review`, edits their own drafts, and moves their own draft to `in_review`. After that it is out of their hands.
- Only an administrator may set `approved`, `published` or `rejected`, edit a patch in any state, or delete one. There is no two-person rule: an administrator can publish their own patch.
- Rows with status `published` are readable by everyone, signed out included. **Every column of a published row is public**, including `note`, `created_by` and `reviewed_by`. Do not write anything private in `note`.
- Every insert, content edit, status change and delete is audited.

### `feature_flags`

`key` (PK, 1–100), `enabled`, `value` (jsonb, ≤16 KB), `description` (≤500), `updated_by`, `updated_at` (both server-owned). Readable by everyone, so never put a secret in `value`. Only administrators write. Changes are audited.

### `audit_log`

`id`, `at`, `actor` (the user id, or null for SQL-editor changes), `action`, `entity`, `entity_id`, `detail` (jsonb).

Written only by triggers and by `admin_run_retention()`. Actions:

| Action | Entity | Detail |
|---|---|---|
| `profile.role` | `profiles` | `from`, `to` |
| `profile.status` | `profiles` | `from`, `to` (the reason is not copied: editors can read the log) |
| `report.status` | `error_reports` | `from`, `to`, `family_id` |
| `patch.create`, `patch.edit`, `patch.status`, `patch.delete` | `content_patches` | |
| `flag.create`, `flag.update`, `flag.delete` | `feature_flags` | |
| `setting.create`, `setting.update`, `setting.delete` | `app_settings` | the value and the `public` switch, before and after |
| `retention.run` | `retention` | the number of rows deleted from each table |

Staff read it. Nobody can update or truncate it, and nobody can delete from it by ordinary means: there is no grant or policy for that, and a trigger raises for every role including `service_role` and `postgres`. The one exception is the retention run described under [Settings and retention](#settings-and-retention): rows older than 30 days, and only when the operator has set `audit_retention_days`.

`actor` has no foreign key on purpose: the log cannot be updated, so it keeps the bare id of an account even after that account is deleted.

### `rate_limits` and `private.settings`

`rate_limits` (`id`, `action`, `bucket`, `at`) is the sliding-window log behind the submission limits and the new-session limit (`action` is `report`, `contact` or `presence`). `private.settings` holds the `reporter_salt`. Neither is reachable by `anon` or `authenticated`. These tables, `presence` and the three activity tables have row-level security on with no policies; Supabase's advisor reports that as informational, and it is intended.

### Indexes

| Use | Index |
|---|---|
| Reports by status | `error_reports (status, created_at desc, id desc)` |
| All reports | `error_reports (created_at desc, id desc)` |
| A learner's own reports | `error_reports (user_id, created_at desc)` |
| Patches by status | `content_patches (status, created_at desc, id desc)` |
| Patches for a family | `content_patches (family_id)` |
| Published patches | `content_patches (published_at desc, id desc) where status = 'published'` |
| Contact inbox | `contact_messages (status, created_at desc, id desc)` |
| Audit log | `audit_log (at desc, id desc)`, `audit_log (entity, entity_id)` |
| Account list, growth | `profiles (created_at desc, id)`, `profiles (last_seen_at desc nulls last, id)`, `profiles (status)`, `profiles (role) where role <> 'learner'` |
| Live sessions, presence clean-up | `presence (last_seen_at)`, `presence (user_id) where user_id is not null` |
| Daily, weekly, monthly active accounts | `user_activity_days (day)` plus its primary key `(user_id, day)` |
| Newest synced states (`admin_word_stats`) | `user_state (updated_at)` |

`admin_users` searches the display name with `ILIKE '%…%'`, which reads every profile. That is fine for thousands of accounts; a trigram index would be the next step beyond that.

## Who can do what

R = select, I = insert, U = update, D = delete. "own" means the row belongs to the caller. A suspended account keeps every R below and loses every I, U and D on its own rows; a suspended editor or administrator counts as a learner.

| Table | Signed out | Learner | Editor | Admin |
|---|---|---|---|---|
| `profiles` | – | R own, U own (not `role`, `status*`, `auth_provider`, `created_at`) | same as learner | R all, U all including `role` and `status` |
| `user_state` | – | R/I/U/D own | own only | own only |
| `user_metrics` | – | R own | R own | R own (others through `admin_user`) |
| `presence` | – | – | – | – (through `admin_live`, `admin_overview`) |
| `user_activity_days`, `activity_daily`, `activity_hourly` | – | – | – | – (through `admin_overview`, `admin_analytics`) |
| `app_settings` | R public rows | R public rows | R public rows | R/I/U/D all |
| `error_reports` | – (RPC to insert) | R own (RPC to insert) | R all, U `status` + `resolution` | same as editor |
| `contact_messages` | – (RPC to insert) | – (RPC to insert) | – | R all, U `status` |
| `content_patches` | R published | R published | R all, I draft/in_review, U own draft | R/I/U/D all |
| `feature_flags` | R | R | R | R/I/U/D |
| `audit_log` | – | – | R | R |
| `rate_limits` | – | – | – | – |

Functions:

| Function | Signed out | Signed in | Admin |
|---|---|---|---|
| `heartbeat`, `end_session`, `submit_report`, `submit_contact` | yes | yes | yes |
| `save_state`, `delete_my_account`, `touch_last_seen`, `is_admin`, `is_staff`, `is_suspended` | – | yes | yes |
| `admin_*` (all of them, `admin_stats` included) | – (no grant) | raises `forbidden: administrators only` | yes |

## Suspension

An administrator suspends an account with `admin_set_status(user, 'suspended', reason)` and lifts it with `admin_set_status(user, 'active', null)`.

A suspended account:

- can sign in, read its profile (including `status` and `status_reason`), read and export its synced state and metrics, send a contact message, and delete itself with `delete_my_account()`;
- cannot write: `save_state()`, `submit_report()`, `touch_last_seen()` and direct inserts, updates and deletes on its own `user_state` and `profiles` rows raise `forbidden: suspended` (code `42501`);
- cannot lift its own suspension by any route;
- has no staff powers: `is_admin()` and `is_staff()` are false, so an editor or administrator who is suspended sees and does what a learner can.

The client can check `profiles.status` or call `is_suspended()`.

Safeguards, in the function and in the trigger behind direct updates alike:

- an administrator cannot suspend their own account (`forbidden: cannot suspend yourself`);
- the last active administrator cannot be demoted or suspended (`forbidden: last administrator`). A suspended administrator does not count as "another administrator";
- the SQL editor is not bound by these, so it remains the way out.

Deleting an account is not blocked: if the only administrator deletes their own account, make a new one in the SQL editor.

## Presence and activity

The client calls `heartbeat(session)` about once a minute while the page is visible and the learner has been active, and `end_session(session)` when the page is hidden or the learner signs out. It sends nothing when the learner has switched off anonymous usage statistics.

What the server does with a heartbeat:

1. Signed in and opted out (`profiles.analytics_opt_out`): nothing. Returns `{ "ok": true, "skipped": "opt_out" }`.
2. Same session, same account, less than about 45 seconds since the last one: nothing is written. Returns the normal answer.
3. A session id it has not seen: checks the new-session rate limit, inserts the row, and counts the session for the day and the hour.
4. A known session: moves `last_seen_at`. The counters change only if this is the session's first heartbeat on a new UTC day or in a new UTC hour.
5. A guest session whose visitor has signed in: the row gets the account. If it was already counted today as a guest session, the day's guest count goes down by one and the account count up by one.
6. A session whose account changed, or signed out: treated as a new session under the same id (rate-limited and counted as such).
7. Signed in: adds the account's row for today in `user_activity_days` and refreshes `profiles.last_seen_at`, at most every two minutes per account.
8. Roughly one new session in fifty (decided by the last byte of the session id) also deletes expired presence and activity rows.

Definitions used by the administration functions:

- A session is **active** when it has not been ended and its `last_seen_at` is within `presence_window_seconds` (default 300).
- `sessions` counts rows; `users` counts distinct accounts among them; `guest_sessions` counts rows with no account. Three tabs of one account are three sessions and one user.
- A session that lasts past midnight UTC is counted on both days; one that lasts past the hour is counted in both hours.
- DAU, WAU and MAU are distinct accounts in `user_activity_days` for today, the last 7 days and the last 30 days (UTC, today included). Accounts that opted out are not in them, and guests never are.
- Nothing can be said about days before the first heartbeat was recorded. `measured_since` is the earliest day in `activity_daily`, and values that depend on it are `null` until it exists.

Write volume: an open tab causes at most one row update about every 45 seconds, plus one profile update every two minutes when signed in. A new session writes one presence row, one rate-limit row and up to three counter rows. Throttled calls write nothing.

## Learning metrics

`user_metrics` is recomputed by the server on every write to `user_state`, inside the same statement as `save_state()` (trigger `user_state_metrics`). The client never writes it.

| Column | Source in the state |
|---|---|
| `sessions`, `minutes` | sum of `log[day].sessions` and `log[day].minutes` |
| `exercises`, `exercises_ok` | sum of `log[day].ex` and `log[day].exOk` |
| `reviews`, `reviews_ok` | sum of `log[day].reviews` and `log[day].correct` |
| `active_days`, `last_activity` | days on which any of `sessions`, `minutes`, `ex`, `reviews`, `newFam`, `newWords`, `mastered` is above zero |
| `families_started` | number of keys in `families` |
| `words_started` | number of cards in `words` |
| `words_mastered` | cards with `stage >= 5`, `ok >= 4`, `ok / (ok + bad) >= 0.8` and `prod >= 50`, the same rule as `isMastered()` in `src/lib/srs.js` |

Things to know:

- **The client remains the authority.** A learner's own screens use the numbers computed in the browser. The server's numbers are an aggregate estimate for the administration workspace: they come from whatever state was last synced, and a learner can put anything in their own state.
- To limit what one edited state can do to the totals, values are clamped: per day at most 500 sessions, 1,440 minutes, 20,000 reviews and 20,000 exercises; correct answers never exceed attempts; negative numbers and values that are not numbers count as zero; keys that are not `YYYY-MM-DD` days, days before 2000 and days after tomorrow are skipped.
- A state the server cannot read (`log`, `words` or `families` present but not an object, or the state itself not an object) never makes the save fail. The save succeeds and the metrics from the last readable state are kept.
- An account that opted out has no metrics row. `admin_user` returns `metrics: null` for it and `admin_users` returns `sessions: null`.
- Cost: one pass over the words and the log on every save. In the PGlite test build a state with 3,400 words and a year of log saved in about 55 ms instead of about 30 ms without the trigger. Real Postgres will differ; the proportion is the useful part.

## RPC functions

Call them with `supabase.rpc(name, args)`.

### `save_state(p_state jsonb, p_expected_rev bigint, p_schema_version int, p_device text)`

Returns `table(rev bigint, updated_at timestamptz, conflict boolean)`: one row. Signed-in users only. Raises `forbidden: suspended` for a suspended account.

- No row yet: inserts it; returns `rev = 1`, `conflict = false` (whatever `p_expected_rev` was).
- Row exists and `p_expected_rev` equals its `rev`: writes; returns `rev + 1`, `conflict = false`.
- Row exists and `p_expected_rev` differs: writes nothing; returns the current `rev` and `updated_at` with `conflict = true`. Fetch the server copy, merge, and save again with the new `rev`.
- `p_expected_rev = null`: always writes. Use only for an explicit "overwrite the server copy". All four arguments are required, so a forced write is always deliberate.

```js
const { data, error } = await supabase
  .rpc('save_state', { p_state: state, p_expected_rev: lastRev, p_schema_version: 4, p_device: 'Chrome on Windows' })
  .single()
// data: { rev: 8, updated_at: '2026-12-06T…', conflict: false }
```

The table can also be written directly by its owner; the `rev` and `updated_at` columns stay correct either way, but only `save_state` detects conflicts.

### `submit_report(p_family_id, p_word_key, p_field, p_message, p_suggestion, p_contact, p_page, p_content_version)` returns `bigint`

All `text`. Signed out or signed in. Trims every value, turns empty strings into null, checks lengths, applies the rate limits, stores `user_id` when signed in, and returns the new report id. `p_family_id` and `p_message` are required; the others default to null and may be omitted. Raises `forbidden: suspended` for a suspended account.

### `submit_contact(p_name, p_email, p_subject, p_body)` returns `bigint`

Same idea. Only `p_body` is required. If an email is given it must look like one (`something@something`, no spaces). A suspended account may still use it.

### `heartbeat(p_session uuid)` returns `jsonb`

Signed out or signed in. See [Presence and activity](#presence-and-activity).

```json
{ "ok": true, "interval": 60, "window": 300 }
```

`interval` and `window` are the current `presence_interval_seconds` and `presence_window_seconds`; the client should follow `interval`. For an account that opted out the answer is `{ "ok": true, "skipped": "opt_out" }`. A throttled call returns the normal answer.

Errors: `invalid_input: session` for a null id; `rate_limited` (`PT429`) when the caller has opened too many new sessions. The client should ignore heartbeat errors: nothing else depends on them.

### `end_session(p_session uuid)` returns `void`

Signed out or signed in. Marks the session as ended, so it leaves the live count at once. Knowing the random session id is what allows it. An unknown or null id is ignored. The row is kept, so a tab that comes back is the same session and is not counted twice.

### `delete_my_account()` returns `void`

Deletes the caller's row in `auth.users`, suspended or not. With it go the profile, the synced state, the metrics, the presence rows and the activity days. The daily and hourly counters are not changed: they hold no identity. Reports and contact messages the person sent stay, with `user_id = null` (their text, and any reply address they typed into `contact` or `email`, is kept). Patches, resolutions, flags and settings they authored stay with the authorship column set to null. After calling it, sign the client out: the access token keeps verifying until it expires, but it no longer opens anything.

### `touch_last_seen()` returns `void`

Sets the caller's `profiles.last_seen_at = now()`. Kept from 0001; `heartbeat()` now does the same. Raises `forbidden: suspended` for a suspended account.

### `is_admin()`, `is_staff()`, `is_suspended()` return `boolean`

Used by the policies; signed-in clients may also call them to decide what to show. `is_staff()` is true for editors and administrators. Both are false for a suspended account.

## Administration functions

All of them: granted to `authenticated` only, `security definer`, fixed `search_path`, and the first thing each does is raise `forbidden: administrators only` (`42501`) unless the caller is an active administrator. All are read-only except `admin_set_status`, `admin_set_role` and `admin_run_retention`. Timestamps are ISO strings with an offset, days are `YYYY-MM-DD`, days and hours are UTC, shares are numbers from 0 to 1 rounded to four places.

**Null versus zero.** A value that could not be measured is `null`. A zero is a real zero.

### `admin_overview()` returns `jsonb`

```json
{
  "users_total": 128, "users_new_today": 2, "users_new_7d": 11, "users_new_30d": 40, "users_suspended": 1,
  "active_now": { "sessions": 9, "users": 4, "guest_sessions": 5, "window_seconds": 300 },
  "dau": 21, "wau": 60, "mau": 97, "guest_sessions_today": 143, "returning_users_7d": 18,
  "onboarding_completed": 90, "onboarding_rate": 0.7031,
  "learning": {
    "accounts_counted": 88, "sessions": 1420, "minutes": 21900, "avg_session_minutes": 15.4,
    "exercises": 9100, "exercises_ok": 7300, "reviews": 30400, "reviews_ok": 25100, "recall_accuracy": 0.8257
  },
  "reports_new": 3, "patches_in_review": 1,
  "measured_since": "2026-12-06", "generated_at": "2026-12-20T10:00:00+00:00"
}
```

(The numbers above only show the shape.)

- `users_new_today` uses the UTC day; `users_new_7d` and `users_new_30d` the last 7 and 30 times 24 hours. Deleted accounts are not counted anywhere.
- `dau`, `wau`, `mau`, `guest_sessions_today` and `returning_users_7d` are `null` until the first heartbeat has been recorded (`measured_since` is `null`).
- `returning_users_7d`: accounts seen on two or more different days in the last 7 days.
- `onboarding_rate`: `onboarding_completed / users_total`.
- `learning` sums `user_metrics`. `accounts_counted` is the number of rows summed (accounts that have synced and not opted out). With no rows every sum is `null`. `avg_session_minutes` is minutes divided by sessions over the accounts that reported at least one session, and `null` when none has. `recall_accuracy` is `reviews_ok / reviews`, `null` when there are no reviews.

### `admin_live()` returns `jsonb`

`{ window_seconds, interval_seconds, sessions, users, guest_sessions, by_minute: [{ minute, sessions }], generated_at }`

`by_minute` has 30 entries, oldest first, the last being the current minute. A session counts for a minute when it had started before the minute ended and had neither ended nor been silent for longer than the window before the minute began. It is rebuilt from each session's start, last heartbeat and end, so a pause inside a session does not show, and the last entry can be slightly above `sessions`.

### `admin_users(p_search, p_status, p_role, p_provider, p_sort, p_dir, p_limit, p_offset)` returns `jsonb`

`{ total, rows: [{ id, display_name, created_at, auth_provider, last_seen_at, status, role, objectives, target_band, proficiency, sessions, onboarded }] }`

Every argument may be null or left out.

| Argument | Meaning |
|---|---|
| `p_search` | part of the display name (case-insensitive; `%` and `_` are ordinary characters), or a complete account id. Email addresses cannot be searched: they are not in the table |
| `p_status` | `active` or `suspended` |
| `p_role` | `learner`, `editor` or `admin` |
| `p_provider` | exact `auth_provider`, for example `google` or `azure` |
| `p_sort` | `created_at` (default), `last_seen_at`, `display_name` or `sessions` |
| `p_dir` | `desc` (default) or `asc`. Nulls come last either way; ties are broken by id |
| `p_limit` | default 25; values below 1 or above 100 are brought to 1 and 100 |
| `p_offset` | default 0 |

`total` is the number of accounts that match the filters. `sessions` comes from `user_metrics` and is `null` for an account with no metrics. An unknown filter or sort key raises `invalid_input: status`, `role`, `provider`, `sort` or `dir`.

### `admin_user(p_user uuid)` returns `jsonb`

The row above plus `country`, `preferred_language`, `daily_minutes`, `deadline`, `status_reason`, `status_changed_at` and `metrics` (the `user_metrics` row without the id, or `null`). Returns JSON `null` when there is no such account. Never the state, notes or email.

### `admin_set_status(p_user uuid, p_status text, p_reason text)` returns `void`

`p_status` is `active` or `suspended`; `p_reason` is optional, up to 500 characters, and replaces the stored reason. Stamps `status_changed_at` and `status_changed_by`. Audited as `profile.status` when the status changes. Setting the status and reason an account already has does nothing. See [Suspension](#suspension) for the safeguards.

### `admin_set_role(p_user uuid, p_role text)` returns `void`

`p_role` is `learner`, `editor` or `admin`. Audited as `profile.role`. Refuses to demote the last active administrator. A direct `update public.profiles set role = …` by an administrator still works and is audited the same way, with the same safeguard.

### `admin_analytics(p_days int)` returns `jsonb`

`p_days` from 7 to 365 (default 30), otherwise `invalid_input: days`. The period is the last `p_days` UTC days, today included.

| Key | Content |
|---|---|
| `days` | the argument |
| `growth` | one entry per day: `{ day, new_users, total_users }`. Counts accounts that still exist |
| `active` | one entry per day: `{ day, users, guest_sessions }`; both `null` for days before `measured_since` |
| `hourly` | 24 entries `{ hour, sessions }`, UTC, summed over the period; `null` when nothing has ever been measured |
| `objectives`, `proficiency` | `[{ id, users }]`, most common first; accounts that opted out are left out |
| `bands` | `[{ band, users }]` by target band, lowest first; accounts that opted out are left out |
| `providers` | `[{ id, users }]` for every account; `unknown` when no provider was recorded |
| `funnel` | `{ registered, onboarded, first_session, active_7d }` over every account, not only those created in the period. `first_session`: accounts with at least one recorded activity day or a synced state with at least one study session. `active_7d`: accounts seen in the last 7 days |
| `retention` | one entry per sign-up week (Monday, UTC) in the period: `{ cohort_week, size, w1, w2, w3, w4 }`. `wN` is the share of the cohort seen in the N-th week after the sign-up week. It is `null` when that week has not finished, when it ended before measuring began, or when the cohort is empty. Accounts that opted out are not in the cohorts |
| `corrections` | one entry per week: `{ week, reports, patches }` by creation date |
| `generated_at` | |

### `admin_word_stats(p_limit int)` returns `jsonb`

`{ accounts_counted, capped, most_studied: [{ key, learners, answers }], most_missed: [{ key, learners, ok, bad, accuracy }], hardest_families: [{ family_id, learners, accuracy }], generated_at }`

`p_limit` is the length of each list (default 20, between 1 and 100).

- It reads the 500 most recently synced states of accounts that have not opted out. `accounts_counted` is how many it read; `capped` is true when there were more.
- `key` is `word|pos`. Only cards with at least one answer count. `answers` is `ok + bad`.
- `most_missed` is ordered by wrong answers, then by accuracy.
- `hardest_families` is an approximation. A state does not say which family a word belongs to, so a word is matched to the family that was started at the same millisecond in the same state, when exactly one family was. Words that cannot be placed are left out, families with fewer than five answers are left out, and so are learners' own families (ids beginning `my-`).
- A learner's own words can appear in `most_studied` and `most_missed` as keys. Nothing else from a state is returned.
- **Cost.** This is the most expensive function here: it reads whole states. In the PGlite test build it took about 23 ms per full-size state (3,400 words), so 500 full states would be around 12 seconds there. Typical states are far smaller. Call it by hand, not on a timer, and expect Supabase's statement timeout for API requests to cancel it if the states are large (check the current documentation for the timeout and how to raise it for one role).

### `admin_run_retention()` returns `jsonb`

Deletes what the settings say is too old and reports how many rows went:

```json
{ "presence": 12, "user_activity_days": 0, "activity_daily": 0, "activity_hourly": 0, "rate_limits": 40, "audit_log": null, "generated_at": "…" }
```

`audit_log` is `null` while `audit_retention_days` is null (keep everything). The run is written to the audit log as `retention.run`.

### `admin_stats()` returns `jsonb`

From 0001, kept for compatibility. Counts, no per-user data:

```json
{
  "generated_at": "2026-12-06T10:00:00+00:00",
  "accounts": 128,
  "active_7d": 41,
  "active_30d": 77,
  "reports": { "new": 3, "triaged": 1, "accepted": 0, "rejected": 2, "fixed": 9 },
  "patches": { "draft": 2, "in_review": 1, "approved": 0, "published": 14, "rejected": 1 },
  "contact_messages": { "new": 1, "read": 6, "archived": 20 }
}
```

`active_7d` and `active_30d` here count accounts whose `user_state.updated_at` falls in the last 7 and 30 days, which is a different measure from `wau` and `mau` in `admin_overview`.

## Errors

Functions and triggers raise with a stable message and SQLSTATE. `supabase-js` surfaces them as `error.message` and `error.code`.

| Message | Code | Meaning | HTTP status PostgREST normally gives |
|---|---|---|---|
| `not_authenticated` | `42501` | the call needs a signed-in user | 401 or 403 |
| `forbidden: administrators only` | `42501` | an `admin_*` function called by someone who is not an active administrator | 403 |
| `forbidden: suspended` | `42501` | a suspended account tried to write | 403 |
| `forbidden: only an administrator can change a role` | `42501` | direct update of `profiles.role` | 403 |
| `forbidden: only an administrator can change a status` | `42501` | direct update of `profiles.status` | 403 |
| `forbidden: cannot suspend yourself` | `42501` | an administrator tried to suspend their own account | 403 |
| `forbidden: last administrator` | `42501` | demoting or suspending the last active administrator | 403 |
| `permission denied for …` | `42501` | the role has no grant on that table or function (for example a guest calling `admin_overview`) | 401 or 403 |
| `new row violates row-level security policy …` | `42501` | a policy rejected an insert or update | 403 |
| `invalid_input: <field>` | `22023` | a required value is missing, too long or not one of the allowed values. Fields: `state`, `family_id`, `word_key`, `field`, `message`, `suggestion`, `contact`, `page`, `content_version`, `name`, `email`, `subject`, `body`, `session`, `user`, `status`, `role`, `reason`, `provider`, `sort`, `dir`, `days`, `value` | 400 |
| `state_too_large` | `54000` | the state exceeds 4 MB | 413 |
| `rate_limited` | `PT429` | too many submissions or new sessions; `error.details` is `hour`, `day` or `global` | 429 |
| check constraint violations | `23514` | a value outside the allowed set or size on a direct table write (for example `target_band = 7.2`) | 400 |

Match on the whole message or on the prefix before the colon. An update that matches no row the caller may touch is not an error: it succeeds and changes nothing. Check the returned rows. The HTTP statuses are PostgREST's documented behaviour and were not tested here.

## Rate limiting and reporter identity

| Function | Per caller | Global |
|---|---|---|
| `submit_report` | 5 per hour and 20 per 24 hours | 300 per hour |
| `submit_contact` | 3 per hour | 100 per hour |
| `heartbeat`, new sessions only | 60 per hour | 2,000 per hour |

Windows slide: an entry counts for exactly 60 minutes (or 24 hours) from the moment it was accepted. Rejected and invalid calls do not count. Entries older than 25 hours are deleted as a side effect of later calls and by `admin_run_retention()`. A heartbeat for a session that already exists is never rate-limited.

The caller is identified by, in order:

1. the user id, when signed in;
2. otherwise the first address in the `x-forwarded-for` request header, as PostgREST exposes it in `request.headers`;
3. otherwise one shared bucket for everybody.

That identity is combined with a random salt from `private.settings` and hashed with SHA-256. Only the hash is stored (`rate_limits.bucket`, `error_reports.reporter_hash`, `contact_messages.reporter_hash`). The raw address is never written anywhere, and `presence` does not even hold the hash. Replacing the salt (`update private.settings set value = … where key = 'reporter_salt'`) detaches all earlier hashes and restarts every allowance.

Limits to this design:

- A client can put anything in `x-forwarded-for`, and proxies append to it rather than replace it, so the per-address limit slows down ordinary abuse but can be dodged. The global ceiling is the real backstop; it also means a flood can temporarily block genuine reports, or leave genuine new sessions uncounted.
- If the header never reaches the database, all signed-out visitors share one allowance: 5 reports an hour in total, and 60 new guest sessions an hour in total, after which further guest sessions are refused and not counted. Check this once after deployment: visit from two different networks, then run `select action, count(distinct bucket) from public.rate_limits group by 1`. Each action should show 2.
- A guest who clears the tab's storage on every page view opens a new session each time, up to the limit. That inflates `guest_sessions`; it is why guests are reported as sessions and never as people.

## Settings and retention

`app_settings` rows the server reads. The values are checked on every write, in the SQL editor as well; a value outside the range raises `invalid_input: value`.

| Key | Default | Public | Allowed | Meaning |
|---|---|---|---|---|
| `presence_interval_seconds` | 60 | yes | 15–3600 | how often the client should send the heartbeat. Calls sooner than three quarters of this (at most 45 seconds) are ignored |
| `presence_window_seconds` | 300 | yes | 60–86400 | how long after its last heartbeat a session counts as active. Keep it at least twice the interval |
| `presence_retention_days` | 2 | no | 1–90 | presence rows silent for longer are deleted |
| `activity_retention_days` | 400 | no | 30–3650 | `user_activity_days`, `activity_daily` and `activity_hourly` rows older than this are deleted |
| `audit_retention_days` | null | no | null or 30–3650 | null keeps the audit log for ever. A number lets `admin_run_retention()` delete older records |

If a row is deleted the server uses the default, and running the migration again puts the row back. Administrators may add other keys of their own; the server ignores them. Change a setting from the administration workspace or with, for example, `update public.app_settings set value = '90' where key = 'presence_interval_seconds';`.

How rows expire:

- Presence and activity rows are cleared opportunistically by `heartbeat()` (roughly one new session in fifty) and by `admin_run_retention()`.
- The audit log is only ever trimmed by `admin_run_retention()`, only when `audit_retention_days` is a number, and never for records younger than 30 days. The trigger that protects the log lets a delete through only when all of these hold: the retention flag is set for the current transaction, the role doing the delete owns the table, and the record is older than 30 days. API roles and `service_role` cannot use this. The owner (the SQL editor) could do the same by hand, as it could always disable the trigger.
- `user_metrics`, `profiles` and `user_state` are never expired. They go when the account is deleted.
- Nothing runs on a timer. If you want a daily run, call `admin_run_retention()` from the administration workspace, or schedule the equivalent deletes with `pg_cron` if your project has it (check the current documentation).

## Applying migrations

The scripts need nothing but a standard Supabase project. Run them in order: 0001, then 0002.

SQL editor:

1. Open the project, then the SQL editor, then a new query.
2. Paste the whole of `supabase/migrations/0001_init.sql` and run it. Then do the same with `supabase/migrations/0002_oauth_presence_admin.sql`. The editor may warn about destructive statements because the scripts contain `drop policy if exists` and `drop trigger if exists`; these only replace Lexivane's own policies and triggers.
3. Run them as the default `postgres` role.

Supabase CLI:

```
supabase link --project-ref <project-ref>
supabase db push
```

Both scripts are idempotent. Running one again keeps all data, the salt, every role and status, every setting an administrator changed, and re-creates policies, triggers, functions and grants. If a run stops part-way, fix the cause and run the whole script again.

What 0002 does to a database that already has data: every profile gets `status = 'active'` and `analytics_opt_out = false`; `auth_provider` is filled in from the auth metadata where there is any (if the role cannot read it the script says so in a notice and carries on); `user_metrics` is computed for every state that is already synced; display names and roles are left alone.

Check the result:

```sql
select tablename, rowsecurity from pg_tables where schemaname = 'public' order by 1;  -- 14 tables, all true
select count(*) from public.profiles;        -- equals the number of accounts
select count(*) from private.settings;       -- 1
select key, value, public from public.app_settings order by 1;  -- five rows
```

Later schema changes go into new numbered files (`0003_…sql`); do not edit a migration once it has been applied to a live project.

Not part of the SQL, set in the dashboard (labels change; check the current documentation):

- Switch on the Google and the Microsoft (Azure) sign-in providers and give each its client id and secret. Request only the basic identity scopes.
- Switch off email-and-password sign-up, email codes, magic links and phone sign-in. Lexivane uses none of them, and the database does not depend on any email being sent.
- Set the site URL and the allowed redirect URLs.

After the first real sign-in with each provider, look at what arrived, because the metadata keys could not be tested here:

```sql
select id, display_name, avatar_url, auth_provider, created_at from public.profiles order by created_at desc limit 5;
```

The name should be filled, `auth_provider` should be `google` or `azure`, and the picture is filled only if the provider sent an `https://` address under `avatar_url` or `picture`.

## Making the first administrator

1. Sign in to the app once with Google or Microsoft, so that the account and its profile exist.
2. In the SQL editor run:

```sql
update public.profiles
set role = 'admin'
where id = (select id from auth.users where email = 'you@example.com');
```

3. Confirm: `select id, role, status from public.profiles where role <> 'learner';`

The change is recorded in `audit_log` with `actor = null`, which is how SQL-editor changes appear. From then on, administrators promote and demote others from the administration workspace (`admin_set_role`). The last active administrator cannot be demoted or suspended through the API. If every administrator is gone all the same (for example the only one deleted their account), repeat this procedure.

## Backup

The free plan makes no automatic backups that you can rely on (check the current documentation), so take your own before every migration and on a schedule.

What has to be saved together:

- schema `public` (all data) and schema `private` (the salt);
- the accounts in schema `auth`. `profiles`, `user_state`, `user_metrics`, `presence` and `user_activity_days` rows are keyed by `auth.users.id` and are useless without them.

With the Supabase CLI (it runs `pg_dump` in Docker):

```
supabase db dump --linked -f backup/roles.sql --role-only
supabase db dump --linked -f backup/schema.sql
supabase db dump --linked -f backup/data.sql --data-only --use-copy
```

Or with `pg_dump` directly, using the connection string from the project's database settings:

```
pg_dump "<connection string>" --format=custom --no-owner --file=backup/lexivane.dump
```

Open the dump once and confirm it contains `auth.users` rows as well as the `public` tables; Supabase's guide to backing up and restoring with the CLI describes the current flags. Store backups somewhere private: they contain email addresses, learning data and reply addresses.

Restoring data into a project where the schema already exists: load it with triggers switched off, otherwise the audit triggers log every restored patch, flag and setting as if it were new. Supabase's restore guide does this with `SET session_replication_role = replica` for the loading session. Server-owned columns are not altered by a restore, because the triggers leave writes without a JWT alone. `presence` and `rate_limits` need not be restored at all.

A quick look at how much room the tables take (no contents shown):

```sql
select count(*) as accounts,
       pg_size_pretty(pg_total_relation_size('public.user_state')) as on_disk,
       pg_size_pretty(max(octet_length(state::text))::bigint) as largest_state
from public.user_state;

select relname, pg_size_pretty(pg_total_relation_size(oid)) as on_disk
from pg_class
where relnamespace = 'public'::regnamespace and relkind = 'r'
order by pg_total_relation_size(oid) desc;
```

## Rollback

Prefer rolling forward. Policies, triggers and functions can be replaced at any time without touching data, so a faulty rule is corrected by a new numbered migration that re-creates it (`drop policy if exists` then `create policy`, or `create or replace function`). A function whose arguments or return type change has to be dropped first.

To undo 0002 only:

1. Take a backup (above).
2. Paste `supabase/rollback/0002_oauth_presence_admin.down.sql` into the SQL editor and run it. It drops the presence, activity, metrics and settings tables, the new functions, and the profile columns 0002 added (picture, provider, goals, onboarding time, status, analytics choice), and puts back 0001's versions of the functions and policies that 0002 replaced. Suspended accounts become ordinary accounts again. Profiles, roles, synced states, reports, patches, flags and the audit log are kept.
3. If the project is managed with the CLI, mark the migration as not applied: `supabase migration repair --status reverted 0002`.

The database is then exactly as 0001 made it (the tests compare the catalogs). The frontend for version 3 will not work against it: it expects the 0002 functions and columns. Running 0002 again re-creates everything; goals, statuses and settings start from the defaults, while metrics and providers are rebuilt from the data that was kept.

To remove the schema entirely:

1. Take a backup.
2. Run `0002_oauth_presence_admin.down.sql` first and `0001_init.down.sql` second. The other order fails at `is_admin()`, because objects from 0002 depend on it; nothing is lost when that happens, but do not rely on a half-run script.
3. With the CLI: `supabase migration repair --status reverted 0002 0001`.

All profiles, synced states, reports, messages, patches, flags and audit records are deleted. Accounts in `auth.users` are kept, and sign-in keeps working. Guests are unaffected by a rollback; account features stop working until the schema is applied again. Running the migrations again gives every existing account a fresh `learner` profile; roles have to be assigned again.

If the operator must remove audit records outside the retention run (for example to meet a deletion request), that is a deliberate act in the SQL editor: `alter table public.audit_log disable trigger audit_log_no_update_delete;`, delete, then enable the trigger again.

## Free-tier notes

The figures in the first table are recalled from Supabase's published Free plan and may be out of date or wrong. **Check the current documentation** (pricing, limits, and the usage page of your project) before relying on any of them.

| Limit | Free plan, as recalled | What it means here |
|---|---|---|
| Database size | 500 MB per project | The binding limit. `user_state` is capped at 4 MB per account, so roughly 120 accounts at the maximum would fill it; typical states are far smaller, but watch the size with the queries above. When the limit is exceeded the project can become read-only. |
| Monthly active users | 50,000 | Counted by Supabase Auth. |
| Egress | 5 GB per month | Every sync download counts in full. Heartbeat answers are a few dozen bytes. |
| Backups | none automatic | See Backup. |
| Inactivity | projects are paused after about a week without activity | A paused project rejects every request until someone resumes it in the dashboard. Guests are unaffected; signed-in features and the heartbeat stop. |
| Active projects | 2 per organisation | |
| Rows per API response | 1,000 by default (project setting) | Table lists must paginate. The `admin_*` functions return one JSON value and page themselves. |
| Statement timeout for API requests | a few seconds | `admin_word_stats` is the function most likely to meet it. |
| Compute | small shared instance | Fine for this workload; a 4 MB state save is the heaviest write. |

No email is sent by Lexivane, so email sending limits do not apply.

What the 0002 tables cost, estimated from row sizes rather than measured on Supabase:

- `presence`: one small row per session, kept for two days by default. Even tens of thousands of sessions a day stay in the low megabytes.
- `activity_daily` and `activity_hourly`: at most 1 and 24 rows a day. Negligible.
- `user_activity_days`: one row per active account per day, roughly 100 bytes with its two indexes. A thousand accounts active every day for 400 days is in the region of 40 MB. If space is short, lower `activity_retention_days`; retention weeks older than the setting then become `null`.
- `user_metrics`: one narrow row per account. Negligible.
- `rate_limits`: new sessions add one row each, kept for 25 hours. At the ceiling of 2,000 an hour that is 50,000 rows, a few megabytes.
- Requests: each open tab makes about one small request a minute while the learner is active. If your plan counts or limits API requests, raise `presence_interval_seconds`.

The schema's own limits (4 MB state, 2,000-character messages, submission rate limits, the hourly ceilings) exist partly to keep a small project inside these numbers. At the report ceiling the worst case is about 7,200 reports a day, so an attack sustained for weeks could still fill the database; the report and contact tables are worth a glance in the dashboard.

## Tests

Run:

```
npm run test:db
```

No Supabase project, Docker or network is needed. Each test file starts PGlite (Postgres compiled to WebAssembly, in memory), loads a stand-in for what Supabase provides (`supabase/tests/helpers/supabase-stub.sql`), runs every file in `supabase/migrations/` in order and then replays requests the way PostgREST does: one transaction per request, `set local role …`, and `set_config('request.jwt.claims', …, true)` (plus `request.headers` where a test needs it). Time is moved by editing timestamps as a superuser.

The stand-in is deliberately strict:

- The migrations run as a non-superuser owner role that mirrors Supabase's `postgres` (no superuser, bypasses RLS, does not own `auth.users`). One test takes `BYPASSRLS` away from it and checks that the SQL-editor and function paths still work.
- `auth.users` is owned by a separate `supabase_auth_admin` role, which is also the role that inserts and deletes accounts in the tests. It has the two metadata columns the profile trigger reads (`raw_user_meta_data`, `raw_app_meta_data`).
- Supabase's default privileges are reproduced (everything in `public` granted to `anon`, `authenticated`, `service_role`), so the tests fail if a migration forgets a revoke.

### What the tests prove (193 tests)

From 0001 (still run with both migrations applied):

- **Migration**: applies as the non-superuser owner; every table has RLS on; the exact table-grant matrix for `anon`, `authenticated` and `PUBLIC`; no column-level grants; exactly which functions each API role can execute; `private` is closed; every function pins `search_path`; required indexes exist; no policy at all on `presence` and the aggregates; a second run keeps data, salt, policies, triggers and grants; pre-existing accounts get a profile; the undo scripts remove everything except accounts, and the migrations apply again afterwards.
- **profiles**: profile created at sign-up as `learner` (a `role` in the metadata is ignored); signed out sees nothing; a user reads and updates only their own row; cannot insert or delete profiles; cannot change `id` or `created_at`; a learner or editor cannot change any role, even hidden in a larger update; an admin can, and it is written to `audit_log`; the SQL-editor and `service_role` path for the first administrator; a forged token subject gains nothing.
- **user_state**: signed out sees nothing; user A cannot select, insert, update or delete user B's row, nor move their own row onto another account; staff cannot read learners' states; `rev` and `updated_at` are server-owned on direct writes.
- **save_state**: first write, matching revision, stale revision (conflict, nothing written), forced write, no existing row, signed-in requirement, null state, the 4 MB guard through the function (`state_too_large`) and on direct writes (check constraint), and that a state just under the limit is accepted.
- **Reports and contact**: `anon` cannot read `error_reports`, `contact_messages`, `audit_log`, `rate_limits` or `private.settings`, and neither `anon` nor any signed-in user can insert into them directly; `submit_report` works for `anon`, trims and validates; the 6th report in an hour is rejected and the window slides; the 21st in a day is rejected; the 300-per-hour ceiling; separate addresses get separate allowances; the raw address is stored nowhere; missing headers fall back to one bucket; signed-in reporters are counted per account; a learner reads only their own reports and cannot change them; staff read all, resolve, are stamped as resolver, and cannot rewrite the reporter's text; status changes are audited; `submit_contact` validation and its 3-per-hour limit; only admins read or update contact messages.
- **content_patches**, **feature_flags**, **audit_log**, **accounts**, **admin_stats**: as before (workflow, stamps, audit, append-only log for every role, account deletion and what it leaves behind, exact counts).

From 0002:

- **Profiles from OAuth metadata**: name from `full_name`, then `name`, then `display_name`; picture from `avatar_url`, then `picture`; provider from the app metadata; the email is never copied; a picture that is not a plain `https://` address is dropped; metadata of the wrong shape (arrays, strings, nested values, nulls) still yields a profile; `role`, `status` and the analytics choice cannot be smuggled in.
- **Profile columns**: the owner sets and clears every goal column; each check constraint rejects out-of-range values (18 cases), for administrators and the SQL editor too; the owner cannot change `role` or `status` (raises) nor `auth_provider`, `created_at` or the status stamps (ignored); `onboarding_completed_at` is set once, cannot be cleared or moved, and a future time becomes now; an administrator cannot flip another person's analytics choice; a learner and an editor still see only their own profile, and a guest none.
- **Suspension**: set by an administrator, stamped and audited without the reason; the suspended account reads its profile, state and metrics; `save_state` and `submit_report` raise `forbidden: suspended` and change nothing; direct insert, update and delete on `user_state`, profile updates and `touch_last_seen` raise the same; it cannot lift the suspension by direct update, mixed update or `admin_set_status`; it can send a contact message and a heartbeat and delete its account; lifting restores writing; a suspended editor or administrator loses every staff power; argument validation; self-suspension refused through the function and through a direct update; `status_changed_by` is cleared when that administrator leaves.
- **Roles**: `admin_set_role` promotes and demotes with one audit record per change; validation; direct updates by an administrator still work and are audited; the last active administrator cannot be demoted through the function or directly, a suspended second administrator does not count, and with two active administrators either can step down.
- **Who may call what**: every `admin_*` function is refused to a guest at the grant, and to a learner, an editor and a token without a subject inside the function; an administrator can call each one.
- **Heartbeat**: guest session (no account, no address stored anywhere, counted as a session); user session with the account from the token (there is no argument for it); throttling (nothing written, counters and `last_seen_at` unchanged); interval and window follow `app_settings`; opt-out (nothing written, earlier rows removed, counting resumes on opting back in); a token that outlived its account counts as a guest; guest-to-user conversion moves the day's counters; a change of account starts a new session.
- **Sessions over time**: a session silent for longer than the window is not counted by `admin_live` or `admin_overview`; three tabs of one account are three sessions and one user; `end_session` removes a session from the live count and a later heartbeat resumes it without counting it twice; `by_minute` for a known history.
- **Aggregates**: once per day and hour however many heartbeats; again in a new hour and on a new day; hours are UTC.
- **New-session limit**: the 61st new session in an hour from one address is refused, existing sessions keep beating, other addresses and signed-in users have their own allowance, the window slides; the 2,000-per-hour ceiling; one shared bucket when no address arrives.
- **Direct access**: no API role, administrators included, can read or write `presence` or the aggregates; a learner cannot see anyone's presence.
- **user_metrics**: exact values from a sample state; agreement with `isMastered()` from `src/lib/srs.js` over 720 generated cards; zeros for an empty state; seven kinds of malformed state leave the save working and the old metrics in place; clamping of impossible numbers; direct writes refresh it and deleting the state removes it; a full-size state; owner-only reading and no API writes; removed on opt-out and rebuilt on opt-in.
- **app_settings**: the seeds; guests, learners and editors see only public rows; only administrators write; stamps and audit records; value validation for the known keys (also in the SQL editor); defaults when a row is missing, and re-seeding on the next migration run.
- **Retention**: default and changed settings, exact counts, the audit record; the audit log is trimmed only when the setting is a number; the flag alone does not let `service_role` delete audit records, the owner cannot delete recent ones, and updates and truncates still fail.
- **delete_my_account**: removes presence, activity days and metrics for that account only; the same when Supabase Auth deletes the account; a departing administrator's settings stay, unattributed.
- **admin_overview, admin_users, admin_user, admin_analytics, admin_word_stats**: null rather than zero on an empty project; exact values on seeded data, including the funnel, retention cohorts (shares, unfinished weeks, weeks before measuring began, empty weeks, opted-out accounts), growth, hourly sums and corrections; search (name, exact id, `%` and `_` as ordinary characters, email not searchable), filters, every sort in both directions, paging, the 100-row cap, validation; no email, note, state or address in any result; word statistics leave out opted-out accounts and the 500-state cap is reported.
- **Migration 0002**: applies on top of a 0001 database with data and backfills providers and metrics; a second run changes neither the catalogs nor the data; the undo script leaves catalogs identical to a database that only ever had 0001 (tables, columns, constraints, indexes, function bodies and grants, triggers, policies), with 0001's behaviour and data intact; 0002 applies again afterwards; undoing 0001 while 0002 is in place fails.

A separate check, not part of the suite: eleven deliberate faults were put into 0002 one at a time (no throttle, `is_admin` ignoring status, no suspended check, and so on) and each made at least one test fail.

### What the tests cannot prove

Verify these by hand on the live project:

- **Real OAuth.** No Google or Microsoft sign-in was performed. The keys the profile trigger reads (`full_name`, `name`, `avatar_url`, `picture`, and `raw_app_meta_data.provider` being `google` or `azure`) are what Supabase Auth is understood to store; check them after the first sign-in with each provider (query under [Applying migrations](#applying-migrations)). A second provider linked to an existing account does not change `auth_provider`.
- **Supabase Auth itself**: token signing and expiry, session refresh, the dashboard switches that turn off email sign-in. The tests assume the JWT has already been verified and only set its claims.
- **PostgREST behaviour**: turning the token into a role and into `request.jwt.claims`, filling `request.headers`, mapping SQLSTATEs to HTTP statuses, calling functions with omitted default arguments, the schema cache, the row cap, request size limits.
- **What `x-forwarded-for` contains behind Supabase's gateway**, and so whether per-address limiting separates real visitors. Verify once (see [Rate limiting](#rate-limiting-and-reporter-identity)). If it does not, guest sessions are undercounted above 60 an hour.
- **The real privileges of Supabase's `postgres` role** on `auth.users` (`REFERENCES`, `TRIGGER`, `DELETE`, and `SELECT` on the metadata for the provider backfill). The stand-in grants them. If Supabase tightens them, the migration fails loudly at the foreign keys or the trigger, the backfill is skipped with a notice, or `delete_my_account` fails with a permission error; nothing fails silently.
- **Other things that hang off `auth.users` in a real project** (identities, sessions, MFA factors, storage objects). `delete_my_account` relies on Supabase's own cascades for those.
- **Concurrency.** PGlite is a single connection, so the advisory locks (rate limiter, role and status changes), the row lock in `save_state`, and two heartbeats for one session arriving at the same instant are exercised only sequentially.
- **Postgres version differences.** PGlite 0.6.1 reports PostgreSQL 19; Supabase projects run an earlier major version. The SQL uses nothing newer than PostgreSQL 14.
- **Performance at scale**: index use, the cost of the metrics pass on a real server, `admin_word_stats` against Supabase's statement timeout, table bloat from frequent presence updates (autovacuum is assumed to keep up).
- **The clock.** A few tests depend on "now" and could in principle straddle a UTC hour or midnight boundary between two statements.
- **Realtime, GraphQL and Storage.** Nothing here uses them. Tables are not added to a realtime publication.

## Decisions worth knowing

Points where the schema makes a choice the requirements left open, so nobody is surprised later.

From 0001:

- Server-owned columns are overwritten, not rejected. Sending `created_by`, `resolved_by`, `rev` and the like from the client is harmless and has no effect.
- Published patch rows are public in full, including `note` and the author and reviewer ids.
- Editors may insert a patch directly as `in_review`. Only administrators delete patches.
- `submit_report` and `submit_contact` accept omitted optional arguments. `submit_contact` requires only a body; name, email and subject are optional.
- `submit_contact` has a global ceiling of 100 per hour in addition to the 3 per hour per reporter.
- `save_state` with a non-null `p_expected_rev` still writes when no server row exists (for example after the learner deleted their server copy from another device); the result is `rev = 1`.
- The 4 MB limit is measured on Postgres's text rendering of the jsonb value, which is slightly longer than compact `JSON.stringify` output (a space after each `:` and `,`). Keep a margin on the client.
- `delete_my_account` keeps the text of reports and messages the person sent, including any reply address they typed. The privacy page should say so, or the operator should clear those fields on request.
- Staff see the `contact` reply address on reports. Only administrators see contact messages.
- Nobody, administrators included, can read another person's synced state through the API. The operator can through the SQL editor.
- The audit log keeps the user id of a staff member after their account is deleted.

From 0002:

- **`presence` has one column the contract does not list: `ended_at`.** Without it `end_session` would have to delete the row, and a tab that is hidden and shown again would be counted as a new session each time. No client reads this table, so nothing else is affected.
- **Metrics are refreshed by a trigger on `user_state`**, not by code inside the body of `save_state`. The effect asked for is the same (they are recomputed inside the save, by the server), and direct table writes are covered too. `save_state` stays `security invoker`.
- **A suspended editor or administrator loses staff powers** (`is_admin()` and `is_staff()` are false for them). The contract only says a suspended account cannot write.
- **A suspended account can still call `submit_contact`**, so that it can ask the operator why. It cannot call `touch_last_seen`; the client should not treat that error as a failure of sign-in.
- **`heartbeat` raises `rate_limited`** when the new-session limit is hit, rather than returning a quiet answer. The client should swallow heartbeat errors.
- **Opting out removes data, not only future counting**: presence rows, activity days and the metrics row are deleted at once, and no metrics are kept while the choice stands. Goal columns stay on the profile (the owner put them there) but are left out of the `objectives`, `bands` and `proficiency` breakdowns and of the retention cohorts. Provider counts, growth and the funnel's `registered` and `onboarded` include every account.
- **An administrator cannot change another person's `analytics_opt_out` or `onboarding_completed_at`** through the API.
- **The suspension reason is not written to the audit log**, because editors can read the log. It is on the profile, where its owner and administrators can read it. The owner can also read `status_changed_by`, which is the id of the administrator who acted.
- **`admin_user` returns `null` for an unknown id** rather than raising, and does not include `avatar_url`, `native_language`, `prior_ielts`, `ielts_module` or `analytics_opt_out`. An administrator can read those from `profiles` directly.
- **`hardest_families` is an approximation** (see `admin_word_stats`). If the client later stores the family id on each card, the function should use it.
- **`first_session` in the funnel and `returning_users_7d`** have the definitions given under the functions; the contract names them without defining them.
- **Deleted accounts leave the counters untouched.** `activity_daily` and `activity_hourly` are history without identity.
- **Deleting the last administrator's account is not blocked.** Demotion and suspension are.
- **The audit log can be trimmed by the retention run** when `audit_retention_days` is set. That changes "nobody can ever delete from it" into "nobody can, except the retention run, for records older than 30 days". Leave the setting null to keep the 0001 behaviour.
- **`app_settings` values for the known keys are validated everywhere**, the SQL editor included, so a typing mistake cannot switch the heartbeat off.
- **The guard triggers trust the table owner as well as roles with `BYPASSRLS`**, so the security-definer functions and the first-administrator step do not depend on which attributes Supabase gives its `postgres` role.
