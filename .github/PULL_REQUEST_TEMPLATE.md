## What this changes

<!-- One or two sentences. Link the issue it answers, if there is one. -->

## Why

## Kind of change

- [ ] Vocabulary correction (a patch file in `docs/audit/patches/`)
- [ ] New word families (through `npm run import-batch`)
- [ ] Translation
- [ ] Bug fix
- [ ] Feature
- [ ] Accessibility
- [ ] Documentation
- [ ] Database (a new migration, with tests)

## Checks

- [ ] `npm run check` passes (or, for a content-only change, `npm run validate` and `npm test`)
- [ ] `npm run check-secrets` passes
- [ ] Logic I added or changed has tests
- [ ] No new dependency, or it was agreed in an issue and added to `THIRD_PARTY_NOTICES.md`

## For content changes

- [ ] Every definition, example and translation is my own wording. Nothing is copied from a dictionary, a textbook, a website or an exam publication
- [ ] I did not edit `src/data/families/` by hand: corrections are in a patch file, new families came through `npm run import-batch`
- [ ] New families are recorded as `unreviewed`, and the import report in `docs/audit/imports/` is included
- [ ] `docs/COVERAGE.md` is regenerated (`npm run coverage`) if the vocabulary changed
- [ ] I checked every line of the text myself

## For interface changes

- [ ] Plain English, sentence case, no emojis, no exclamation marks
- [ ] Works with the keyboard, and I said below what I tested with
- [ ] Works for guests, with no account
- [ ] No figure is shown that is not computed from real data

## Notes for the reviewer

<!-- How you tested it. Anything you are unsure about. -->

By opening this pull request I confirm that I have the right to contribute this work, and that I offer the code under the MIT licence and the content under CC BY 4.0, as described in `CONTRIBUTING.md`.
