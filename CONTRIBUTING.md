# Contributing to Lexivane

Thank you for helping. Lexivane is a free English vocabulary platform built around word families. Most useful contributions need no programming: a corrected definition, a better example, a fixed translation.

Please read `CODE_OF_CONDUCT.md` first. To report a security problem, follow `SECURITY.md` and do not open a public issue.

## The project's rules

These apply to every contribution. A change that breaks one of them will not be merged.

- **Free forever.** No paid tier, no locked content, no feature that money unlocks. Voluntary support never changes what anyone can use.
- **No advertisements and no trackers.** No advertising scripts, no cross-site tracking, no fingerprinting.
- **No paid online services.** Nothing in the product may depend on a paid online interface, at build time or in the browser. Exercises are graded by fixed rules.
- **Honest numbers.** No invented statistics, testimonials, user counts, awards or partners. Every figure a learner sees is computed from real data. If something cannot be measured reliably, the interface says so.
- **Honest levels.** Levels are Lexivane's editorial estimates. They are never presented as official CEFR or IELTS ratings. Band pathways are a planning guide, their entry counts are internal targets, and nothing promises an exam result.
- **No false affiliation.** Lexivane is not connected with IELTS, TOEFL, Cambridge, Oxford or any exam board or publisher, and nothing may suggest that it is.
- **Honest status.** Never say something works before it has been configured and tested. Never call content "reviewed" unless a person reviewed it.
- **Plain English.** Interface text and documentation use simple words, sentence case, no emojis, no exclamation marks and no marketing superlatives.
- **Guests get everything.** Every learning feature works without an account.
- **No secrets in the repository.** See `SECURITY.md`.

## Set up

You need Node.js 22 or later.

```
npm install
npm run dev        # the learning workspace at http://localhost:5173, with live reload
npm run check      # validate the vocabulary, run all tests, build everything, check the built site
```

Other commands you will use:

| Command | What it does |
|---|---|
| `npm run validate` | Checks every vocabulary, reading and exam-language file is well-formed |
| `npm test` | Unit tests |
| `npm run test:db` | Database tests, in an in-process Postgres. No Supabase project is needed |
| `npm run audit` | Lists what an editor still has to look at |
| `npm run coverage` | Counts the library and rewrites `docs/COVERAGE.md` |
| `npm run import-batch -- <file> --check` | Checks a batch of new word families without writing anything |
| `npm run check-secrets` | Looks for keys, tokens, dumps and real email addresses before you publish |
| `npm run build` then `npm run serve` | Builds everything and serves it at http://localhost:4173 |

Nothing needs an account, a key or a paid service. Accounts are optional and are off unless you configure your own Supabase project (`docs/ACCOUNTS.md`).

Where things are: `README.md` has the layout. `docs/ARCHITECTURE.md` explains how the parts fit, `docs/SCHEMA.md` the vocabulary format, `docs/CONTENT-PIPELINE.md` how the library grows.

## Licences for contributions

- Code you contribute is accepted under the **MIT** licence (`LICENSE`).
- Vocabulary and other educational content you contribute is accepted under **Creative Commons Attribution 4.0 International** (`CONTENT_LICENSE.md`).

By opening a pull request you confirm that you have the right to contribute the work under these licences.

**Submit only text you wrote yourself.** Never copy a definition, an example sentence, a translation or a word list from a dictionary, a textbook, a website or an exam publication, and do not paraphrase one closely. This holds for free dictionaries too: their licences are usually not compatible with ours (`docs/SOURCES.md` explains why). Check every line yourself before you submit it.

## Correcting a vocabulary entry

A wrong meaning, an unnatural example, a bad pronunciation, a wrong part of speech, a level that seems off.

**Without code.** Use "Report a problem" on the word in the app, or open an issue with the "Wrong or unclear vocabulary entry" template. Give the word, its part of speech, what is wrong and what you think is right.

**With a pull request.** Do not edit the files in `src/data/families/` by hand. Corrections go through a patch file, so each one is recorded:

1. Find the entry: the family id and file are shown by `npm run audit -- --list`, or search `src/data/families/` for the word.
2. Create a file in `docs/audit/patches/`, for example `community-2027-01.json`:

   ```json
   {
     "batch": "community-2027-01",
     "reviewer": "community",
     "reviewed": [],
     "patches": [
       {
         "family": "analyze", "word": "analysis", "pos": "noun", "field": "def",
         "old": "the exact text stored now",
         "new": "the corrected text",
         "category": "definition",
         "reason": "why the old text is wrong"
       }
     ],
     "flags": []
   }
   ```

   The fields you can patch and the categories are listed in `docs/SCHEMA.md` under "Corrections". `old` must match the stored text exactly: that is what stops a correction overwriting something it was not written for. Leave `reviewed` empty and leave `reviewer` as shown. `reviewed` is for a reviewer who has re-read whole families, and only the project's editors set `"reviewer": "editor"`, which marks those families as checked by a person.
3. `npm run apply-patches -- --check` shows what would change. `npm run apply-patches` applies it and records it in `src/data/meta/history.json`.
4. `npm run validate` and `npm test`. If `npm test` says a family has no review record, run `npm run import-batch -- --restamp` (`docs/CONTENT-PIPELINE.md` explains why).
5. Open the pull request with the patch file and the files the script changed.

A word's spelling and part of speech are its identity (`word|pos`): learners' progress is stored under it. Do not rename a word or change its part of speech with a patch. Open an issue instead.

If you are unsure whether something is wrong, add it under `flags` in the patch file, or open an issue. A question is a useful contribution.

## Adding word families

New families are added in batches through the content pipeline. Read `docs/CONTENT-PIPELINE.md` in full first. In short:

1. **Propose before you write.** Open an issue with the "New word family proposal" template: the base word, its real family members, and where it fits (`docs/COVERAGE.md` shows where the library is thin). This avoids writing a family that already exists or that does not fit.
2. **Write the entries** by the rules in `docs/EDITORIAL-RULES.md`, in the format in `docs/SCHEMA.md`. Match the finished example, the family "analyze" in `src/data/families/core-0.json`. Real, common words only: never invent a word or add a rare form to fill a slot. A family of two members is fine when that is the truth. Inflected forms (plurals, -s, -ed, -ing) go in `forms`, not in `members`.
3. **Put your families in one JSON file outside `src/data/`** (a JSON array of families, 150 at most) and check it:

   ```
   npm run import-batch -- my-batch.json --check
   ```

   Fix everything it rejects, and read every note.
4. **Import:** `npm run import-batch -- my-batch.json --name <prefix>`. This writes new files in `src/data/families/`, records each family as `unreviewed`, and writes a report to `docs/audit/imports/`. Ask in your issue which prefix to use.
5. `npm run validate`, `npm run audit`, `npm test`, then `npm run coverage`.
6. Open the pull request with the new family files, `src/data/meta/review.json`, `docs/audit/imports/` and `docs/COVERAGE.md`. Do not commit your candidate file.

Passing the importer means the entries are complete and consistent. It does not mean they are right. A maintainer or reviewer reads new families before they are merged, and they stay labelled `unreviewed` until a review is recorded.

## Improving translations

Bengali is the only vocabulary translation today. It is marked unverified, because no qualified person has checked it yet.

- **Correcting a Bengali meaning.** Use the patch process above with `"field": "bn"` and `"category": "translation"`, or open an issue with the "Translation improvement" template. A good meaning is natural Bengali in Bengali script, the way an educated speaker would say it, for that sense and that part of speech. It is not a transliteration of the English word.
- **Starting a new language.** Open an issue first. A language is one extra field on every entry (for example `es`), registered in `VOCAB_TRANSLATIONS` in `src/i18n/index.js` with the status `unreviewed`. A language is not offered to learners while it covers only part of the library, unless its entry says so (`docs/SCHEMA.md`, "Translations").
- **Translating the interface.** Interface text lives in `src/i18n/`. A language can be selected only when its translation is complete. Open an issue before you start so two people do not do the same work.

Say in the pull request how well you know the language. Translations by fluent speakers are what the project needs: please do not submit machine translation that you cannot check yourself.

## Reporting a bug

Open an issue with the "Bug" template. Say what you did, what you expected and what happened, with your browser, its version and your device. Say whether you were a guest or signed in, and whether it was the website, the workspace or the single-file edition. A screenshot helps. Do not include personal data, passwords or keys.

## Suggesting a feature

Open an issue with the "Feature idea" template. Describe the problem before the solution: who has it and when. Ideas that need payment, advertising, tracking or a paid online service cannot be accepted (see the rules above).

## Contributing code

Talk before you build anything large: open an issue so the approach can be agreed first.

The style of the codebase:

- **Plain JavaScript**, ES modules. No TypeScript, no build step beyond Vite.
- **React function components** and hooks. No class components.
- **No new dependencies without discussion.** The dependency list is short on purpose. If you think one is needed, open an issue and say what it does, how large it is and what its licence is. A new dependency must be recorded in `THIRD_PARTY_NOTICES.md`.
- **Tests are required for logic.** Anything that computes, schedules, grades, merges, imports or validates needs a test (`src/**/*.test.js`, `scripts/**/*.test.mjs`, `supabase/tests/`). Tests must not write into `src/data/`.
- Match the code around you: two-space indentation, single quotes, no semicolons, small functions, comments that say why.
- Keep modules in `src/lib/` free of React and the DOM where they already are, so they stay testable and usable from scripts.
- Database changes go in a new migration file in `supabase/migrations/`, with tests. Row-level security stays on for every table. Read `docs/DATABASE.md` first.
- Interface text follows the plain-English rule above, and every new control must work with a keyboard and a screen reader.

Before you open a pull request:

```
npm run check
npm run check-secrets
```

Both must pass. Keep a pull request to one subject, describe what changed and why, and fill in the pull-request template.

## Improving accessibility

Accessibility problems are bugs. Open an issue with the "Accessibility problem" template: what you were trying to do, what stopped you, and what you use (keyboard only, a screen reader and which one, magnification, high contrast, reduced motion, voice control).

If you fix one in code: use real HTML elements before ARIA, keep a visible focus indicator, do not rely on colour alone, respect `prefers-reduced-motion`, and test with the keyboard. Say in the pull request what you tested with. Lexivane claims no accessibility certification. The accessibility page on the website lists what is known not to work, and it should be updated when that changes.

## Releases and large files

`Lexivane.html` and `WordFamily.html` are the single-file edition, generated by `npm run build:single`. They are about 7 MB each and are not committed (`.gitignore`). They are meant to be attached to a release as downloadable files.

## Questions

Open an issue. There is no private contact address yet: [contact address not configured — set before publishing].
