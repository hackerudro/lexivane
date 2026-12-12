# Changelog

Notable changes to Lexivane are recorded here, newest first.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Version numbers follow the `version` field in `package.json`. The vocabulary has its own content version in `src/data/meta/content-version.json`, and every correction to an entry is recorded in `src/data/meta/history.json`.

Versions 1.0 and 2.0 were reconstructed from the project's own documents (`README.md`, `docs/`, `docs/audit/REPORT.md` and the website's changelog). The project was not under version control when they were made, so there are no commit records behind those two entries.

## [3.0.0] - 2026-12-12

The first public release: a free, open-source, offline vocabulary trainer. Each release publishes `Lexivane.zip`, which holds the whole app as one file that opens in a browser. The optional parts for a hosted copy (sign-in with Google or Microsoft, sync, presence and the administration workspace) are built and pass the project's checks (`npm run check`), but they have been tested only against an in-process database and are **not verified against live services**.

### Added

- Three ways in: "Continue with Google", "Continue with Microsoft" and "Continue as guest". The two providers are asked only for identity, email and basic profile. Built; not verified against live services.
- An eight-step set-up for new learners (objectives, level, target band, language, daily time, deadline, summary), stored in the learner's own state and never repeated. Goals can be changed later in Settings.
- Nine band pathways from 5.0 to 9.0 and a deterministic pathway engine (`src/lib/pathway.js`). The pathways are Lexivane's own planning guide. Each shows its planning target beside the number of entries the library really holds, and none promises a result. A pathway orders what is taught first and hides nothing.
- A roadmap in six stages with 31 milestones, each measured from the learner's own answers (`src/lib/roadmap.js`), with dates, weekly checkpoints and a readiness checklist.
- Exam language: 17 sets of ready-made phrases with 102 practice questions. Speaking practice as its own screen. Timed tests. Listening practice for numbers and dates.
- Presence (sessions active now) and admin analytics. Guests are counted as sessions, never as people. No address is stored in readable form, and the learner can switch the heartbeat off. Built; not verified against live services.
- An administration workspace of thirteen sections, with access enforced by the database. A figure that cannot be measured is shown as "Not measured", never as zero. Built; not verified against live services.
- Database migration `0002_oauth_presence_admin.sql` with its rollback, and 193 database tests.
- Support and open-source pages on the website and in the workspace. Support is voluntary and unlocks nothing. A provider is shown only when the owner has configured it; none is configured.
- Website: an IELTS hub, nine band pages, a roadmap page and a vocabulary index. The home page prints the counted number of entries.
- In-app reminders, optional browser notifications, a privacy card with a statistics switch, export and deletion.
- Content pipeline: `scripts/import-batch.mjs` (checks a batch of new families and imports what passes), `scripts/coverage.mjs` (counts the library and writes `docs/COVERAGE.md`), `docs/CONTENT-PIPELINE.md` and `docs/SOURCES.md`.
- Vocabulary: 1,238 new word families (4,644 entries), imported through the pipeline in thirty-five batches. Four batches (110 families, 422 entries) open five new topics and bring each past 20 families: psychology, literature, philosophy, research and politics. Thirty-one batches (1,128 families, 4,222 entries) add everyday words at B1 and below and general words up to C1, following the level shortfalls in `docs/COVERAGE.md`. All 1,238 families are machine-validated and recorded as "unreviewed"; none has been read by a person. The library now holds 2,071 families and 8,021 entries. The owner set the goal for the finished library at 8,000 entries on 2026-12-12 (it was 10,000), so the goal is reached by count; review by a person is still to do.
- Open-source project files: `LICENSE` (MIT, for the code), `CONTENT_LICENSE.md` (CC BY 4.0, for the content, confirmed by the owner on 2026-12-12), `THIRD_PARTY_NOTICES.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `ROADMAP.md`, `docs/CHECKLIST.md`, issue and pull-request templates.
- `scripts/check-secrets.mjs`: looks for keys, tokens, dumps, environment files and real email addresses before publishing.

### Changed

- The support page has a "Follow me" card with the author's LinkedIn, X, Facebook and GitHub links, set in `site/site.config.json` (`social`).
- Brand: the new Lexivane symbol and wordmark replace the earlier mark in the workspace, the icons and the website header. The brand files are in `public/brand/`.
- The support page is titled "Support me" and links to the author's support page. The sidebar footer is shorter: Settings, Support me and the website.
- `README.md` is now a guide for learners, with download steps and screenshots. The technical guide moved to `docs/DEVELOPMENT.md`. The writing rules are `docs/EDITORIAL-RULES.md` and the review guide is `docs/audit/REVIEW-GUIDE.md`.
- The review status "automated review" is stored as `auto-reviewed`.
- Workspace navigation: the sidebar has eight destinations instead of seventeen (Home, Today, Review, Practice, Library, Roadmap, My words, Progress). A destination with several pages shows them as tabs at the top of the page. A new Practice page lists the six ways to practise with one plain sentence each. Every page and every old address still works, and so does every keyboard shortcut ("g" then "u" opens Practice).
- Plainer names: Overview is Home, Smart Review is Review, Vocabulary Explorer is All words, Learning Pathways is Word lists (so "pathway" now means only the study plan for a band), Word Builder is Word parts, Sentence Lab is Sentences, Reading Lab is Reading, Exam Language is Exam phrases, Personal Dictionary is My own words, Bookmarks is Saved words, Analytics is Progress. "Recognition" and "production" are written as "understanding" and "using". With no sign-in provider configured, the first button says "Start learning", not "Continue as guest".
- Motion: pages and their blocks ease in, progress bars fill, numbers on stat tiles count up to their real value, buttons and cards answer the pointer, and the change between light and dark fades. All of it is switched off for learners who ask their device for reduced motion.
- The goal for the finished library is 8,000 entries (it was 10,000), set by the owner on 2026-12-12. Every band's planning figure was scaled by the same 0.8, from 2,000-10,000 to 1,600-8,000. `docs/COVERAGE.md` says when the goal is reached instead of printing a gap of zero.
- The order of new word families follows the learner's pathway when goals are set. Learners without goals keep the earlier order.
- The practice mix follows the pathway: the share of production questions grows with the target band.
- Merging two copies of a learner's progress now also merges practice counts, roadmap ticks and the set-up, so a learner is asked the set-up questions once, not once per device.
- The privacy policy, terms and storage page are rewritten for the new sign-in. They remain drafts until a legal review.
- Website: a letter of the vocabulary index with more than 400 words is split into pages of even length (`/vocabulary/c/`, `/vocabulary/c/2/`), so that no page passes the 200 KB limit as the library grows.
- `docs/DEPLOYMENT.md`, `docs/DATABASE.md`, `docs/ACCOUNTS.md` and `docs/ARCHITECTURE.md` are rewritten for the new sign-in; `docs/OAUTH.md` is new.

### Removed

- Email-and-password sign-up, emailed sign-in links and password recovery. Lexivane sends no email of any kind.

### Not changed

- The 833 word families and 3,377 entries of 2.0, and every learner's saved progress. Progress saved by 1.0 or 2.0 opens unchanged.

## [2.0.0] - 2026-12-06

The project was renamed from WordFamily to Lexivane. Progress saved by 1.0 opens unchanged.

### Added

- A public website: home, how it works, explorer, pathways, word of the day, about, FAQ, contact, changelog and draft legal pages.
- Public vocabulary pages for words, families, comparisons, prefixes, suffixes, roots and topics, with a sitemap and structured data.
- A word-family graph explorer.
- Five mastery stages: Discovered, Recognized, Recalled, Applied and Mastered. Recognition and production are tracked separately.
- Sentence Lab and Reading Lab, with original reading passages.
- Onboarding for new learners.
- Optional accounts with sync between devices, available only where the operator has configured a Supabase project. In this version sign-in was by email. Database schema, row-level security and tests in `supabase/`.
- Error reporting from any word, and an administration workspace for editors.
- Review status on every family, a correction history, and a content version (vocabulary schema 2).
- An installable, offline-capable hosted workspace, beside the single-file edition (`Lexivane.html`; `WordFamily.html` is kept as a copy under the old name).

### Changed

- A new design system and the new name.
- The library grew from 152 to 833 word families (3,377 entries).
- Levels are labelled as editorial estimates. Pathway names describe Lexivane's own selections. They are not the word lists published under similar names.

### Fixed

- An automated editorial review read all 833 families and applied 166 corrections. Each one is listed in `src/data/meta/history.json`. The review left 220 open questions for a human editor, listed in `docs/audit/REPORT.md`. It was an automated pass, not a human review, and no entry has been reviewed by a human editor.

## [1.0.0] - 2026-12-05

The first version, under the name WordFamily: a personal vocabulary app.

### Added

- 152 word families.
- Lessons.
- Spaced revision.
- Ten practice modes.
- Progress kept in the browser, with no account.
