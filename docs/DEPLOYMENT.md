# Deploying Lexivane

Lexivane is a folder of static files (`dist/`). Any static host can serve it. Accounts are optional and need a Supabase project. Nothing here requires a paid plan, but free plans have limits: they are listed below and they change, so check each provider's current terms before you rely on them.

There are three ways to run it, from least to most set-up:

| Way | What people get | What you need |
|---|---|---|
| A. One file | The workspace only, offline, progress in the browser | Send them `Lexivane.html` |
| B. Static site | Website, public vocabulary pages, workspace, installable app, offline use. Guests only | A static host and a domain |
| C. Static site with accounts | B, plus sign-in with Google or Microsoft, sync between devices, error reports to you, live activity and the administration workspace | B, plus a Supabase project, a Google OAuth client and a Microsoft app registration. No email sender: Lexivane sends no email |

## Before you publish: values only you can supply

Set these in `site/site.config.json`, or as environment variables at build time (the variables win):

| Setting | Variable | Why it matters |
|---|---|---|
| `siteUrl`, for example `https://example.org` | `SITE_URL` | Canonical links, the sitemap and social previews need the real address. While it is empty the build leaves them out and prints a warning. No domain is invented for you. |
| `operator`, the person or organisation responsible | `SITE_OPERATOR` | Shown on the privacy, terms and contact pages. While empty, those pages visibly say "[operator not configured]". |
| `contactEmail` | `SITE_CONTACT_EMAIL` | The address people write to. While empty, pages say "[contact address not configured]". |

Two more are optional, and everything that depends on them stays hidden while they are empty:

| Setting | Variable | Why it matters |
|---|---|---|
| `repoUrl`, the public source repository | `SITE_REPO_URL` | The "Source code" and "Open source" links on the website and in the workspace. |
| `support.buyMeACoffee`, `support.kofi`, `support.patreon`, `support.githubSponsors`, `support.other[{label,url}]` | (file only) | The support page lists only the providers given here, `https` addresses only. Add one only after you have created that account yourself and confirmed it works. Lexivane never handles payment details. |

`legalReviewed` stays `false` until a qualified person has reviewed the legal pages. While it is false, those pages carry a draft banner and are kept out of search engines.

## B. Static site

1. Install and build:

   ```
   npm install
   npm run check
   ```

   `npm run check` validates the vocabulary, runs all tests, builds everything and checks the built site. To build without the checks: `npm run build`.

2. Look at it locally: `npm run serve`, then open http://localhost:4173. Try the home page, a word page, the workspace at `/app/`, and the offline behaviour (load the workspace once, stop the server, reload).

3. Upload the `dist/` folder.

   - **Hosts that build for you** (for example Cloudflare Pages or Netlify, both of which had free plans when this was written): connect the repository, set the build command to `npm run build`, the output folder to `dist`, the Node version to 22, and add `SITE_URL`, `SITE_OPERATOR` and `SITE_CONTACT_EMAIL` as build variables.
   - **Any other host**: build on your computer and upload the contents of `dist/`.

4. Point your domain at the host and switch on HTTPS. The installable app and offline use need HTTPS.

### Things the host must do

- **Serve from the root of a domain or subdomain.** The site uses addresses such as `/words/create/` and `/app/`, so it does not work from a sub-folder like `example.org/lexivane/`. A subdomain (`learn.example.org`) is fine.
- **Serve `index.html` for folder addresses** (`/words/create/` serves `/words/create/index.html`). Every common static host does.
- **Serve `404.html` for unknown addresses.** Most hosts pick it up automatically.
- **Do not cache `sw.js` or the HTML pages for long.** Files under `/app/assets/`, `/assets/` and `/fonts/` have a content hash in their name or change rarely and can be cached for a long time. The build writes a `_headers` file with these rules in the format Cloudflare Pages and Netlify read; on another host, set the equivalent rules by hand.

### Updating the site

Build and upload again. The service worker's cache version changes with each build, so returning visitors get the new files on their next visit. Learners' progress is in their browser (or their account) and is not touched by a deployment.

## C. Adding accounts (optional)

Read `docs/DATABASE.md`, `docs/OAUTH.md` and `docs/ACCOUNTS.md` first. Creating the Supabase project, the Google client and the Microsoft registration, and accepting their terms, are things you do yourself; no script here does them and no credential is stored in this project. In short:

1. Create a Supabase project.
2. In the SQL editor, run the whole of `supabase/migrations/0001_init.sql`, then the whole of `supabase/migrations/0002_oauth_presence_admin.sql`. Check that every table has row-level security on, with the query in `docs/DATABASE.md`.
3. Follow `docs/OAUTH.md`: create the Google OAuth client and the Microsoft app registration (identity, email and basic profile only), paste their ids and secrets into the Supabase dashboard, **switch off the email provider and every other way in**, and set the Site URL and redirect list to your `siteUrl` plus `/app/`. The client secrets live only in the Supabase dashboard.
4. Give the build the project's public values, either in a file named `.env.local` in the project folder (see `.env.example`) or as build variables on the host:

   ```
   VITE_SUPABASE_URL=https://<project-ref>.supabase.co
   VITE_SUPABASE_ANON_KEY=<the anon / publishable key>
   VITE_AUTH_PROVIDERS=google,azure
   ```

   Use only the **anon** (publishable) key. It is designed to be public; the database rules are what protect the data. **Never put the service-role key, or an OAuth client secret, in any file of this project or in any build variable.** Nothing in Lexivane needs them. `npm run check-secrets` looks for mistakes of this kind before you publish.
5. Build and deploy again. A new visitor now sees "Continue with Google", "Continue with Microsoft" and "Continue as guest".
6. Sign in once yourself, then make that account an administrator with the SQL in `docs/DATABASE.md` ("Making the first administrator"). The Administration link appears in the sidebar for staff, at `/app/#admin`. Access is enforced by the database (row-level security and `security definer` functions that check the caller's role), not by hiding the link: a learner who types the address gets a refusal from the server.
7. Run the test script at the end of `docs/OAUTH.md` with three people or three browsers: a guest, a normal account and the administrator.

The single-file edition never contacts a server, whatever the settings.

### What the free plans mean in practice

Lexivane is built to run at no cost: static files on a free static host, the vocabulary served as static JSON (never from the database), sign-in through free OAuth, no email service, no paid online service and no paid analytics. Figures below are as published when this was written; check the current ones.

- **Static host.** The whole site is about 60 MB in roughly 4,300 files. The workspace's vocabulary file is about 1.8 MB compressed and is cached by the service worker, so a returning learner downloads almost nothing. Bandwidth, not requests, is what a free static plan limits.
- **Database size is the binding limit** (500 MB on the free plan). Each account's synced copy is capped at 4 MB, and typical copies are far smaller. Watch it with the size query in `docs/DATABASE.md`.
- **Writes are kept few on purpose.** Sync runs after a change, not on a timer; reading and idle tabs cause none. The heartbeat is one small call a minute per active, visible session, is throttled on the server, and stops when the learner switches statistics off. Presence rows are short-lived and removed by retention.
- A project with no activity for about a week is paused, and signed-in features stop until someone resumes it in the dashboard. Guests are unaffected.
- There are no automatic backups on the free plan. Take your own (below).
- Monthly active sign-ins on the free plan are limited (50,000 when this was written).

### Watching the limits, and what to do when one is near

| Watch | Where | When it gets close |
|---|---|---|
| Database size | Supabase dashboard, and the size query in `docs/DATABASE.md` | Run retention from the admin workspace (System Settings), shorten the retention periods, then consider the paid database plan |
| Active sessions, daily and monthly active accounts | Admin workspace: Overview and Live Activity | Nothing to do for guests (they cost nothing). For accounts, see the next row |
| Requests and egress | Supabase dashboard: Reports | Raise the heartbeat interval in System Settings; it is read by every client |
| Static bandwidth | The host's dashboard | Put the site behind the host's CDN cache (the `_headers` file already marks assets as immutable), or move the large files to a second free host |
| Slow admin pages | Admin workspace | "Word difficulty" reads many saved states; it loads only on demand and can be limited |

Scaling path, in order, with no code change needed: 1. tune retention and the heartbeat interval; 2. paid database plan; 3. a larger static plan or a CDN in front. The learning features never depend on the server, so a paused or overloaded database degrades sync and statistics only.

## Backup and rollback

- **Vocabulary and code**: the project folder is the source of truth. Keep it in version control or copy it somewhere safe before each release. `src/data/meta/history.json` records every correction applied to the vocabulary.
- **A bad release**: upload the previous `dist/` again. Hosts that build from a repository keep earlier deployments and can switch back with one click.
- **Learners' data, guests**: it lives in their browsers. Settings has a section called "Your data: backup and restore". Tell learners about it; you cannot recover a guest's data for them.
- **Learners' data, accounts**: back up the database before every migration and on a schedule, as described in `docs/DATABASE.md` ("Backup"). Keep the files private: they contain email addresses.
- **Database changes**: prefer a new numbered migration that corrects the problem. `supabase/rollback/0002_oauth_presence_admin.down.sql` undoes the second migration and must run before `supabase/rollback/0001_init.down.sql`, which removes the whole schema and all synced data. Use either only with a backup in hand.

## Launch checklist

Automated checks cover the vocabulary files, the learning logic, the database rules (against an in-process Postgres) and the built pages. These things still need a person:

**Content**
- [ ] A human editor has gone through `docs/audit/REPORT.md` (220 open questions) or has accepted them as known issues, and has read the families imported as "unreviewed" (`docs/audit/imports/`).
- [ ] The count on the home page ("Explore N Words") matches `docs/COVERAGE.md`. It is generated, so it does unless someone typed a number by hand.
- [ ] You have confirmed the content licence in `CONTENT_LICENSE.md` and verified the sources in `docs/SOURCES.md` before using any of them.
- [ ] A Bengali speaker has checked a sample of the Bengali meanings. They are shown as unverified until then.
- [ ] Nobody has added a testimonial, a user count, an award or a partner logo that is not real.

**Legal** (drafts only; none of this is legal advice)
- [ ] Privacy notice, terms, disclaimer and accessibility statement reviewed by a qualified person for the countries you serve, then `legalReviewed` set to `true`.
- [ ] `operator` and `contactEmail` are filled in and the contact address is monitored.
- [ ] If accounts are on: the privacy notice names your hosting provider and Supabase region, and says how long reports and messages are kept. Note that deleting an account keeps the text of reports and messages that person sent, without the link to them; the notice should say so.
- [ ] The accessibility page describes what was actually tested. It must not claim a conformance level that has not been audited.

**Open source**
- [ ] `npm run check-secrets` passes on the exact folder you are about to publish.
- [ ] `repoUrl` is set after the repository exists, and the contact address in `SECURITY.md` and `CODE_OF_CONDUCT.md` is yours.

**Site**
- [ ] `siteUrl` is set; `dist/sitemap.xml` exists; `robots.txt` names it and disallows `/app/`.
- [ ] Home page, one word page, one family page and one comparison page look right on a phone and on a desktop, in light and dark mode.
- [ ] The whole site can be used with the keyboard alone, and with a screen reader on at least one page of each kind.
- [ ] The workspace installs as an app and opens offline after one visit.
- [ ] Social preview (the link pasted into a chat app) shows the right title and image.

**Workspace**
- [ ] New visitor: set-up, first lesson, first review; the overview shows only what was done.
- [ ] A backup made in Settings restores correctly in another browser.
- [ ] An old WordFamily backup or an existing browser with old progress opens with nothing lost.

**Accounts (only for C)**
- [ ] Continue with Google and Continue with Microsoft both work; the consent screen asks only for name, picture and email; no email arrives from Lexivane at any point.
- [ ] A first sign-in goes through the set-up once; signing in again on another browser goes straight to the overview.
- [ ] The email provider is off in Supabase, and a direct sign-up request with an email and password is refused.
- [ ] A normal account that opens `/app/#admin` is refused; a suspended account can read and export but not save; the administrator sees real numbers and "not measured" where there are none.
- [ ] Guest progress is offered for merging at first sign-in, and nothing is lost on either side.
- [ ] Two devices on one account converge after edits on both.
- [ ] Signed in as a second account, try to read or change the first account's data through the browser console: it must fail.
- [ ] A learner account cannot open the Administration workspace by typing its address, and the same requests fail at the database.
- [ ] Sending a report and a contact message works, and the rate limit answers politely when exceeded.
- [ ] Account deletion removes the server copy and signs the person out.
- [ ] A database backup has been taken and opened once to confirm it is complete.
