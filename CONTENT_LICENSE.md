# Content licence

Lexivane has two licences: one for the software and one for the educational content.

| What | Where | Licence |
|---|---|---|
| Application source code: the workspace, the website generator, the database scripts, the tools | everything except the content listed below | MIT, see `LICENSE` |
| Vocabulary and other educational content | `src/data/` | Creative Commons Attribution 4.0 International (CC BY 4.0), described here |
| Fonts and software libraries | `node_modules/` when installed, copied into builds | their own licences, see `THIRD_PARTY_NOTICES.md` |

## What the content is

The content covered by this file is the original educational text in `src/data/`:

- the word families in `src/data/families/`: definitions, example sentences, Bengali meanings, pronunciation guides, collocations, grammar notes, common-mistake notes, memory aids, word-formation notes, usage notes and the notes on related and look-alike words;
- the reading passages and their questions (`src/data/readings.json`);
- the exam-language sets (`src/data/functions.json`) and the exam-topic material (`src/data/ielts.json`);
- the notes on prefixes, suffixes and roots, the groups of commonly confused words and the basic-to-precise upgrades (`src/data/affixes.json`, `src/data/confused.json`, `src/data/converter.json`);
- the band pathway and roadmap descriptions (`src/data/bands.json`, `src/data/roadmap.json`);
- the review records and correction history (`src/data/meta/`).

## The licence

This content is offered under the **Creative Commons Attribution 4.0 International** licence (CC BY 4.0).

- Summary: https://creativecommons.org/licenses/by/4.0/
- Full legal text: https://creativecommons.org/licenses/by/4.0/legalcode

In short, and the legal text is what counts: you may copy, share and adapt the content for any purpose, including commercially, as long as you give appropriate credit, link to the licence and say whether you changed anything. You may not suggest that Lexivane endorses you or your use.

### Attribution line to use

> Vocabulary content from Lexivane, by the Lexivane contributors, licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).

Add a link to the project's repository or website once it has a public address, and say if you changed the content (for example: "adapted from …").

## Where the content comes from

This is an honest statement of provenance. Read it before you rely on the content.

- Every entry is **original text**. No dictionary, word list or other published source was copied, and nothing has been imported from the open resources listed in `docs/SOURCES.md`.
- The text was **written for Lexivane** under written editorial rules (`docs/EDITORIAL-RULES.md`).
- It was **checked by machine** (`npm run validate`, `npm run audit`) and then **re-read by an automated reviewer** working from a written guide (`docs/audit/REVIEW-GUIDE.md`). The corrections that review made are recorded in `src/data/meta/history.json`.
- It has **not yet been reviewed by a human editor**. Each family carries a review status (`unreviewed`, `auto-reviewed` or `editor-reviewed`) in `src/data/meta/review.json`, and the app shows it.
- Levels (`level`, `cefr`) and frequency labels are editorial estimates. They are not official CEFR ratings and not taken from any published list.
- Lexivane is not affiliated with or endorsed by IELTS, TOEFL, Cambridge, Oxford or any exam board or dictionary publisher.

The content is provided as it is, with no warranty that it is free of errors. Corrections are welcome: see `CONTRIBUTING.md`.

## Decision for the project owner before publishing

**This licence takes effect only when the project owner confirms it.** Before the repository is made public, the owner must confirm that they hold the rights needed to offer this content under CC BY 4.0, and that they want to.

Why the question exists: a Creative Commons licence can only license rights that exist and that the licensor holds, and how far a body of short definitions and example sentences is protected by copyright depends on the law of the country concerned. Where no copyright exists in a piece of text, the licence has nothing to restrict, and anyone may use that text freely in any case. If the owner has any doubt, they should take legal advice. This file is not legal advice.

Status: **not yet confirmed by the owner.**

## Contributions

By contributing content to Lexivane you agree that your contribution is offered under CC BY 4.0, and you confirm that you wrote it yourself. Never submit text copied from a dictionary, a textbook, a website or any other source you do not own. See `CONTRIBUTING.md`.

## The name and the logo

The name "Lexivane" and the Lexivane logo (the files in `public/brand/`) are **not** licensed for reuse as the name or brand of another project, product or service. You may use the name to say truthfully where content or code came from, as the attribution line above does. If you run a changed copy of the software or publish changed content, give it a different name and logo.

Names of third parties that appear in the project (exams, exam boards, publishers, fonts, software) belong to their owners and are used only to identify those things.
