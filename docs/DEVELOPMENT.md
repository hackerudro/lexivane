# Developing Lexivane

For people who want to build Lexivane from source, change it or add vocabulary. To simply use Lexivane, see the [README](../README.md).

## Quick start

```
npm install
npm run dev          # the workspace, with live reload, at http://localhost:5173
npm run build        # everything: dist/app, dist/, Lexivane.html
npm run serve        # the built files at http://localhost:4173
```

`npm run build:single` writes `Lexivane.html`, the single file that is published in each release.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Development server for the workspace |
| `npm run build` | Builds the workspace, then the website, then the single file (in that order; the order matters) |
| `npm run serve` | Serves `dist/` locally with the same clean addresses a static host uses |
| `npm run validate` | Checks every vocabulary, reading and exam-language file is well-formed |
| `npm run audit` | Lists what an editor still has to look at (`--list` for every finding) |
| `npm run coverage` | Counts the library by level, topic and pathway and writes `docs/COVERAGE.md` |
| `npm run import-batch -- <file> --check` | Checks a batch of new word families and reports; without `--check` it imports what passes |
| `npm run apply-patches` | Applies reviewed corrections from `docs/audit/patches/` and records them in the history |
| `node scripts/pull-patches.mjs` | Fetches corrections published in the admin workspace into a patch file |
| `npm run check-secrets` | Looks for keys, tokens, database dumps and real email addresses before anything is published |
| `npm test` | Unit tests: library, review scheduling, statistics, grading, pathways, roadmap, merge, import pipeline |
| `npm run test:db` | Database tests: tables, row-level security and functions, run in an in-process Postgres |
| `npm run check:site` | Checks the built website: links, titles, structured data, no private pages indexed |
| `npm run check` | Validation, both test suites, the full build and the site check, in order |

## The vocabulary

- The library holds what `docs/COVERAGE.md` says it holds (run `npm run coverage`): 2,071 word families and 8,021 entries on 2026-12-12. The goal the owner set for the finished library is 8,000 entries that pass the automatic checks (it was 10,000 until 2026-12-12), and it is reached. No entry has been read by a human editor yet. Lexivane never states a larger number than the files contain, and the website prints the counted figure. Each entry has a part of speech, a simple definition, pronunciation, examples for everyday, professional and academic use, collocations, grammar notes, common mistakes, synonyms and antonyms, and a note on how the word is formed.
- Also: 38 groups of commonly confused words, 64 basic-to-precise upgrades, prefixes, suffixes and roots, 14 exam topics, 17 exam language sets (233 phrases with practice questions), and original reading passages.
- Every entry is original text, written for Lexivane under written rules (`docs/EDITORIAL-RULES.md`).
- **Review status.** The 833 families of the first library have been through an automated check and an automated editorial review, which applied 166 corrections (listed in `src/data/meta/history.json`). Families added later through the import pipeline are machine-validated and recorded as "unreviewed" until someone reads them. **No entry has been reviewed by a human editor yet**, and the app says so on every entry. `docs/audit/REPORT.md` lists 220 open questions for a human editor.
- **Levels are editorial estimates.** They are not taken from the CEFR, the English Vocabulary Profile or any published list, and the app labels them "est.". Pathway names describe Lexivane's own selections; they are not the Academic Word List, the Oxford 3000 or any exam board's list.
- **Translations.** Bengali meanings exist for the built-in vocabulary and are marked as unverified. The interface is in English. Ten more interface languages are listed as planned and cannot be selected until a translation is complete (`src/i18n/`).
- Lexivane is not affiliated with or endorsed by IELTS, TOEFL, Cambridge, Oxford or any exam board, and it gives no official scores.

### Adding or correcting vocabulary

- **For yourself, in the app:** My words, My own words, Add a word; or Settings, Import (JSON or CSV).
- **In the built-in library:** write a batch file in the `docs/SCHEMA.md` format and run `npm run import-batch -- <file> --check`. The checker runs the schema validator, the audit, duplicate detection, word-family relationship checks and a placeholder check; only families with no error are imported, in files of five, each recorded as "unreviewed" with its source. The whole process, including the review an editor still has to do, is in `docs/CONTENT-PIPELINE.md`. Sources that may be used, and the licence status of each, are in `docs/SOURCES.md`.
- **Corrections with a record:** write a patch file in `docs/audit/patches/` and run `npm run apply-patches`. A patch is applied only when its "old" text matches what is stored, and each one is added to the correction history.
- **With accounts switched on:** editors correct entries in the admin workspace. A published correction reaches signed-in and guest learners at once as an overlay, and `node scripts/pull-patches.mjs` folds it into the files for the next release.

## Goals, pathways and the roadmap

- **Goals.** The set-up asks what the learner is studying for (twelve objectives, any number), their level (a self-estimate, with an optional placement test), a target IELTS band when an IELTS objective was chosen, daily minutes and an optional date. Levels and band scores are asked separately and never converted into each other.
- **Band pathways (5.0 to 9.0).** Each band has its own content settings in `src/data/bands.json`: the levels it draws from, the lists that come first, which exercise types are used, how often the learner must produce the word instead of recognising it, and the reading level. The entry counts on each band (1,600 to 8,000) are **Lexivane's internal planning targets, not IELTS requirements**, and every screen that shows one also shows how many entries the library really holds at that level.
- **Nothing is locked.** A pathway decides what is offered first. Every family stays reachable under Library, in Word families and All words.
- **The plan is honest about time.** If the date and the daily minutes do not fit the pathway, the set-up says so and offers a revised plan (more minutes, a later date, or the most useful families first). It promises no result.
- **The roadmap** has six stages (Foundation, Vocabulary expansion, IELTS core preparation, Skill development, Advanced application, Examination preparation) and 31 milestones in `src/data/roadmap.json`. A milestone is measured from saved activity (families started, days with reviews, answers of a given kind at a given accuracy, passages finished, language sets practised, timed tests completed). Only the final readiness checklist is ticked by hand.
- The rules are in `src/lib/pathway.js` and `src/lib/roadmap.js` and are covered by `src/lib/pathway.test.js`.

## How learning is measured

- A word moves through five stages: Discovered, Recognized, Recalled, Applied, Mastered. Looking at a word never moves it.
- Recognition (choosing an answer) and production (typing or building an answer) are tracked separately.
- Mastered means: the 30-day review step reached, at least four correct recalls, at least 80% accuracy, and production practice done.
- Every answer is graded by a fixed rule. Where a rule cannot judge something (the quality of a sentence you wrote, your pronunciation), the app says what it checked and shows a model answer instead of a score.
- Every figure on the overview, the roadmap and in Analytics is computed from saved activity. A new learner sees zeros and an empty state, not sample data.
- Lexivane gives no IELTS band scores and no official level. The placement test and the timed tests are practice, and say so.

## Project layout

```
index.html, src/           the workspace (React, Vite)
  src/pages/               screens (Onboarding, Overview, Roadmap, Language, Admin, …)
  src/components/          shared interface parts, including the sign-in buttons
  src/lib/                 storage, review scheduling, statistics, exercises, pathways, roadmap, import and export, accounts
  src/i18n/                interface text and the language registry
  src/styles/              design tokens and the stylesheet
  src/data/                the vocabulary, readings, band pathways, roadmap, exam language, review status, correction history
site/                      the public website generator, its content (Markdown in site/content/) and site.config.json
public/                    manifest, service worker template, icons
supabase/                  database migrations, rollback scripts and tests
scripts/                   validation, audit, coverage, batch import, patches, secret check, local server
docs/                      checklist, architecture, data schema, database, accounts, OAuth set-up, content pipeline, deployment, audit reports
.github/                   issue forms, pull-request template, the check workflow
```

## Documentation

- `docs/CHECKLIST.md`: every feature of the platform, marked completed, pending or blocked
- `docs/DEPLOYMENT.md`: putting it online, step by step, free-tier limits, monitoring, and the launch checklist
- `docs/OAUTH.md`: creating the Google and Microsoft sign-in apps and connecting them to Supabase
- `docs/ACCOUNTS.md`: sign-in, sync, guest-to-account migration, roles, the administration workspace
- `docs/DATABASE.md`: tables, security rules, functions, the first administrator, backup, rollback, retention
- `docs/ARCHITECTURE.md`: how the parts fit, and what data the product handles
- `docs/SCHEMA.md`: the vocabulary format, identifiers and versioning
- `docs/CONTENT-PIPELINE.md`, `docs/COVERAGE.md`, `docs/SOURCES.md`: growing the library, what it holds today, and which sources may be used
- `docs/audit/REPORT.md`: the vocabulary review and its open questions
- `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `ROADMAP.md`, `CHANGELOG.md`

## Limits to know about

- **The library reached its 8,000-entry goal by count, not by review.** See the count above and `docs/COVERAGE.md`. 833 families were checked by an automated reviewer; the 1,238 families added in December 2026 passed the automatic checks only, and no entry has been read by a human editor. Every entry shows its review state.
- No human editor has reviewed the vocabulary, the Bengali meanings, the reading passages or the exam language sets.
- **Nothing has been run against a real Supabase, Google or Microsoft project.** Sign-in, sync, presence and the administration workspace were tested against an in-process Postgres and a stub of the Supabase client. `docs/OAUTH.md` and `docs/DEPLOYMENT.md` list what to verify by hand after configuration.
- The legal pages (privacy, terms, accessibility, disclaimer) are drafts. They carry a draft banner and are kept out of search engines until `legalReviewed` is set after a real legal review. Lexivane claims no legal compliance, accessibility certification or educational accreditation.
- Sentence writing and pronunciation are not graded by a person or by an online service. Pronunciation checks rely on the browser's speech recognition (Chrome and Edge).
- Reminders appear inside the app, and as a browser notification only while Lexivane is open in a tab. Lexivane sends no email and runs no notification server.
- Guest progress lives in one browser on one device. A backup file, or an account when the operator offers them, moves it.
- The vocabulary file the workspace loads is about 1.8 MB compressed. It is cached after the first visit.
- `Lexivane.html` is a build product (`npm run build:single`) and is not kept in the repository; publish it as a release file.
