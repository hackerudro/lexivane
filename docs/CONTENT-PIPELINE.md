# Content pipeline: how the vocabulary grows

The library reached the size the owner set for it, 8,000 entries, on 2026-12-12 (the earlier figure was 10,000). Whenever it grows, it grows **in batches, one at a time, each one validated and reviewed before the next begins**. It never grows by one large unverified import.

The real size of the library is always in `docs/COVERAGE.md`, which is generated from the data.

## The steps, in order

```
plan  ->  write  ->  import-batch --check  ->  fix  ->  import-batch
      ->  validate and audit  ->  editorial review  ->  coverage  ->  build
```

### 1. Plan the batch from the coverage report

```
npm run coverage
```

Read `docs/COVERAGE.md`: the topics with no families, the thin categories, the levels where the band pathways are short of their planning targets, and the suggested order at the end. The report counts; it does not know which words matter most to learners. A person chooses the word list for the batch.

Write the list of base words before any entry is written, and check each one against the library (search `src/data/families/`, or the Explorer in the app). A base word that is already a member of another family does not get a family of its own.

Batch size: **150 families or fewer.** The importer refuses more. A smaller batch (30 to 60 families) is easier to review well, and review is the slow step. At the present average of about four members per family, 150 families is roughly 600 entries.

### 2. Write the entries

Follow `docs/EDITORIAL-RULES.md` and `docs/SCHEMA.md` exactly. The finished example is the family "analyze" in `src/data/families/core-0.json`.

- Write original text. Never copy a definition or an example from a dictionary or any other source. `docs/SOURCES.md` says what open resources may be consulted and on what terms; none has been imported.
- Real, common family members only. Inflected forms go in `forms`, not in `members`.
- Levels and frequency are estimates. Use `null` for a level you are not confident about.
- Put the batch in **one JSON file outside `src/data/`**: a JSON array of family objects. A scratch folder outside the repository is the right place. The candidate file is not part of the library and is not committed.

It does not matter how the draft was produced or by how many people. The same checks apply to all of it, and the provenance is recorded at import.

### 3. Check the batch

```
npm run import-batch -- path/to/batch.json --check
```

`--check` writes nothing. It prints a report: which families would be accepted, which are rejected and why, and notes for the reviewer. A family is rejected when any of these finds an error:

| Check | What it is |
|---|---|
| `schema` | `scripts/validate.mjs` itself, run on the candidate: the same rules as `npm run validate`. Every required field present, known lists, topics, levels and parts of speech, Bengali in Bengali script, IPA between slashes, at least two collocations, and every example sentence containing the word or one of its forms. |
| `audit` | `auditFamilies` from `src/lib/audit.js`, the checks the editors' workspace uses. |
| `duplicate` | The family id already exists, or is used twice in the batch. A `word|part of speech` is already a member of another family, in the library or earlier in the batch. |
| `family` | Word-family relationships. Exactly one base, it is the family's base word and it comes first. Two to eight members, every one a different word. A derived member is named in its own `formation` note or in the family's `relation`. No member that is only an inflection of another member: a plural, a third-person form, an -ing form or an -ed form. |
| `placeholder` | Unfinished text: "TODO", "TBD", "lorem", "example sentence here", a definition that is only the word, an example that is only the word, the same example twice, a field holding only "n/a" or dots. |

Notes do not block an import, but the reviewer must look at each one. The usual notes: a member that has the shape of a verb form but is entered as an adjective or a noun ("established", "building"), which is allowed only for a word that is common in its own right; the same spelling entered as two parts of speech; a member with no level of its own; the same spelling already in the library as another part of speech.

A plural or participle that really is a word in its own right ("customs", "savings") is refused by default, because a machine cannot tell it from a plain plural. When an editor is sure, pass `--allow "customs|noun"`. Each use is recorded in the report.

### 4. Fix and check again

Fix the candidate file and run `--check` again until the report is clean or until what remains is a deliberate rejection. Do not edit a family into shape just to pass: if a word does not have a real family, leave it out.

### 5. Import

```
npm run import-batch -- path/to/batch.json --name <prefix>
```

`<prefix>` names the new files and the report: lower-case letters, digits and hyphens, for example `ag` or `psychology-1`. The importer then:

- writes the accepted families to `src/data/families/<prefix>-1.json`, `<prefix>-2.json`, … in files of five, continuing the numbering if the prefix is already in use. **It never overwrites or edits an existing file.**
- leaves out every rejected family. Rejected families never enter the library.
- records each accepted family in `src/data/meta/review.json` as `unreviewed`, with the date and a `source` label (`import:<date>-<prefix>` unless `--source` gives another, such as the name and version of a resource from `docs/SOURCES.md`);
- records the same provenance in `docs/audit/imports/ledger.json`;
- writes the report to `docs/audit/imports/<date>-<prefix>.md`.

Add `--strict` to import nothing unless the whole batch passes. The exit code is 0 when every family was accepted, 1 when at least one was rejected, 2 when the batch could not be read.

Commit the new family files, `review.json`, the ledger and the report together.

### 6. Validate and audit the whole library

```
npm run validate
npm run audit
npm test
```

`validate` must show 0 errors. `audit` lists what an editor still has to look at across the whole library (`npm run audit -- --list` for every finding). `npm test` confirms, among other things, that every family has a review record and every word has a unique key.

### 7. Editorial review

New families are `unreviewed`. Review changes that.

1. Write review sheets: `node scripts/review-view.mjs <folder outside the repository> [families per sheet]`. Each family's heading shows its file, so the sheets for the new batch are the ones that mention `file=<prefix>-`.
2. A reviewer reads every sheet in full against `docs/audit/REVIEW-GUIDE.md` and writes one patch file per sheet in `docs/audit/patches/`: the families read (`reviewed`), exact corrections (`patches`) and open questions (`flags`). The format is in `docs/SCHEMA.md` under "Corrections".
3. `npm run apply-patches -- --check` shows what would change. `npm run apply-patches` applies it, records each correction in `src/data/meta/history.json`, sets the review status and rewrites `docs/audit/REPORT.md`.
4. `npm run import-batch -- --restamp`. See the note below.

The status a family gets depends on who reviewed it, and the difference matters:

- `auto-reviewed`: an automated reviewer re-read the whole entry. **This is not a human sign-off.**
- `editor-reviewed`: a person checked it. Set only by a patch file whose `reviewer` is `editor`.

Corrections that editors publish in the admin workspace of a hosted copy are brought into the files with `node scripts/pull-patches.mjs` and then `npm run apply-patches`.

**Note on `--restamp`.** `scripts/apply-patches.mjs` rebuilds `review.json` from the patch files alone. A family that no patch file lists as reviewed loses its record, and `npm test` then fails, because it expects one record per family. `npm run import-batch -- --restamp` puts an `unreviewed` record back for every family that has none, taking the source and date from the ledger. Run it after every `apply-patches` while unreviewed families exist. (A small change to `apply-patches.mjs`, keeping existing `unreviewed` records, would make this step unnecessary.)

### 8. Coverage

```
npm run coverage
```

This rewrites `docs/COVERAGE.md`. Commit it. `node scripts/coverage.mjs --check` exits with an error when the file is out of date, and the pull-request workflow runs it.

### 9. Release and build

1. Bump `src/data/meta/content-version.json` (version and date).
2. Add the batch to `CHANGELOG.md`: how many families and entries, which categories, and the review status they have.
3. `npm run check` (validate, tests, database tests, build, site check).

The build reads the vocabulary from the files. Nothing else needs to be told about the new entries.

## What "validated" means, and what it does not

**Machine-validated is not human-reviewed.** The words are used precisely in this project:

| Word | Means | Does not mean |
|---|---|---|
| validated, accepted | The importer's checks passed: the entry is complete, well-formed, not a duplicate, not a placeholder, and its family is consistent. | That the definition is right, the examples are natural, the Bengali is correct, or the level is sensible. A machine cannot judge those. |
| `unreviewed` | Drafted and machine-validated. Nobody has re-read it. | |
| `auto-reviewed` | An automated reviewer re-read it in full and corrections were applied. | That a person has checked it. |
| `editor-reviewed` | A human editor checked it. | That it can never be wrong: corrections stay open. |

The app shows the review status on every entry, and the website and the README say plainly how much of the library a person has reviewed. Do not describe a batch as "verified", "checked" or "reviewed" in release notes unless a person reviewed it. Say which status it has.

The goal of 8,000 means 8,000 **validated** entries whose review status is stated honestly. It is not a promise about dates, and it is not reached by lowering the checks.

## How the count shown to learners is computed

Nobody types the size of the library anywhere it is shown to learners.

- **In the app**, the numbers of families and entries come from the vocabulary files that the build bundles (`src/lib/library.js` loads every file in `src/data/families/`, and `buildIndex` in `src/lib/data.js` counts them).
- **On the website**, `site/build.mjs` counts the same files at build time and fills in the `{{families}}` and `{{words}}` placeholders in `site/content/`.
- **In the documentation**, `docs/COVERAGE.md` is generated by `npm run coverage`.

A family is one object in a file in `src/data/families/`. An entry is one member of a family, identified by `word|part of speech`. So an accepted batch changes every count at the next build, and a rejected family changes none.

Two places still hold numbers written by hand, and they must be updated at each content release: the vocabulary section of `README.md` and the entries in `CHANGELOG.md`. Take the figures from `docs/COVERAGE.md`.

Band pathway targets (`src/data/bands.json`) are planning targets, not counts. Wherever a target is shown, the real number of entries available is shown beside it, with the note from that file.

## Files

| File | Role |
|---|---|
| `scripts/coverage.mjs` | Counts the library and writes `docs/COVERAGE.md` |
| `scripts/import-batch.mjs` | Checks a candidate batch and imports what passes |
| `scripts/validate.mjs` | The schema rules (used by `npm run validate` and by the importer) |
| `src/lib/audit.js` | The content audit (used by `npm run audit`, the admin workspace and the importer) |
| `scripts/review-view.mjs` | Writes review sheets |
| `scripts/apply-patches.mjs` | Applies reviewed corrections and sets review status |
| `scripts/pull-patches.mjs` | Fetches corrections published in a hosted admin workspace |
| `docs/audit/imports/` | One report per import, and `ledger.json` |
| `docs/audit/patches/` | Reviewed corrections |
| `src/data/meta/` | Content version, review status, correction history |
