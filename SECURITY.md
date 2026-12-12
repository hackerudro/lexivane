# Security policy

## Supported versions

Lexivane is a static website and a client-side app. An optional Supabase project adds accounts and sync. Security fixes are made on the main branch and released in the next version.

| Version | Supported |
|---|---|
| Main branch (3.0, in progress) | Yes |
| 2.x (latest release) | Yes |
| 1.x (WordFamily) | No. Open its saved progress in 2.x or later; it loads unchanged. |

If you run your own copy, you are responsible for keeping it up to date, for your own Supabase project and its settings, and for your hosting.

## Reporting a vulnerability

**Please do not report a security problem in a public issue, discussion or pull request.**

Report it privately, in one of these ways:

1. **GitHub private vulnerability reporting.** Once the repository is public and the feature is switched on, use "Report a vulnerability" under the repository's Security tab. This is the preferred way. (At the time of writing the repository has not been published, so this is not available yet.)
2. **Email:** [contact address not configured — set before publishing]

Please include:

- what the problem is and what an attacker could do with it;
- the steps to reproduce it, or a proof of concept;
- which part is affected (the website, the workspace, the database functions, a script) and which version or commit;
- whether you tested against your own copy. Please test only against a copy and a Supabase project that you own. Do not test against other people's accounts or data.

What to expect: this is a volunteer project and it has no paid security team. The maintainers will try to confirm that they received your report within seven days, and will tell you what they found and what they plan to do. Please give them a reasonable time to fix the problem before you publish details. You will be credited in the release notes if you want to be. There is no bug bounty.

## What is in scope

- **Row-level security and database functions** (`supabase/migrations/`): any way for one account to read or change another account's profile, learning state, reports or metrics; any way for an ordinary account to become an editor or administrator; any way around suspension; any admin function that answers a caller who is not an administrator; any function that returns an email address or other data it should not.
- **Authentication and sessions** (`src/lib/cloud.jsx`): sign-in with Google and Microsoft, redirect handling, session storage, the move from guest to account, account deletion.
- **Cross-site scripting in rendered content**: vocabulary entries, corrections published by editors, imported files, learners' own notes and sentences, error reports shown in the admin workspace, and the Markdown pages of the website. Content must never be able to run script in a visitor's browser.
- **The import pipeline**: `scripts/import-batch.mjs`, the JSON and CSV import in the app, and `scripts/pull-patches.mjs`. A crafted file must not be able to write outside the data folders, overwrite existing vocabulary, or put executable content into the library.
- **Privacy promises**: anything that sends data to a third party, stores an address or a fingerprint, or counts guests as people rather than sessions, against what `docs/ARCHITECTURE.md` and the privacy page say.
- **The presence and rate-limit functions**: ways to flood them or to learn who is online.
- **Secrets in the repository or in a build**: see the next section.

Out of scope: problems in Supabase, Google, Microsoft or your hosting provider themselves (report those to them); attacks that need control of the victim's own device or browser; a missing security header on a copy that someone else hosts; denial of service by sheer volume against a free hosting plan; and the fact that the Supabase URL and anon key are visible, which is by design (below).

## What never belongs in the repository

Never commit these, in any file, on any branch, in an issue or in a pull request:

- a Supabase **service-role key** or any other secret key (`sb_secret_…`), a Supabase access token, or a database password or connection string;
- an **OAuth client secret** for Google or Microsoft. Client secrets are entered in the Supabase dashboard and nowhere else;
- any private key, signing key or personal access token;
- a **database dump or backup**, or any export of the `auth` schema;
- **user data** of any kind: email addresses, profiles, learning states, error reports, logs with addresses;
- a filled-in `.env` file. Only `.env.example`, with empty values, is in the repository.

Before every push, run:

```
npm run check-secrets
```

It scans everything that is not ignored by `.gitignore` for JWT-shaped strings, provider keys, private keys, assigned secrets, connection strings, environment files, dumps, large files and real email addresses, and exits with an error if it finds any. The pull-request workflow runs it too. A reviewed false positive is recorded in `scripts/check-secrets.allow.json` with the exact text and a reason. A whole file cannot be allowed.

**If a secret was pushed, removing the line is not enough.** The secret is still in the history and must be treated as public. Revoke or rotate it at the provider at once, then tell the maintainers.

## What is public by design

Only two values from Supabase are ever used by the frontend: the **project URL** and the **anon (publishable) key**. Both are compiled into the JavaScript that every visitor downloads. They are not secrets. What protects the data is row-level security on every table, enforced by the database, together with functions that check the caller's role in the database on every request (`docs/DATABASE.md`).

Nothing in Lexivane needs the service-role key: no page, no build step and no script. If a change appears to need it, the design is wrong. The service-role key bypasses row-level security completely.

Administrator access is decided by the database (`profiles.role`), not by hiding links. A hidden link is not a security control.

Even though the URL and the anon key are public, do not commit them: they belong in the build environment (`.env.local`, or the host's build variables), so that each copy of Lexivane points at its own project.

## Things a person running a copy should check

`docs/DEPLOYMENT.md`, `docs/DATABASE.md` and `docs/ACCOUNTS.md` have the full lists. In short: row-level security is on for every table (there is a query for it); email-and-password, one-time-code and magic-link sign-in are switched off in the Supabase dashboard; the redirect addresses list only your own site; the first administrator was made by the documented SQL and nobody else has that role; and the OAuth applications ask only for identity, email and basic profile.

Accounts, sync and the admin workspace have been tested against an in-process database, not against a live Supabase project. Treat a first deployment as untested until you have worked through the checklist in `docs/DEPLOYMENT.md`.
