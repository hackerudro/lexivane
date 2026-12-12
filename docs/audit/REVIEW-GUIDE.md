# Editorial review guide

How a set of word families is reviewed. A review never edits the data files directly: it produces one patch file, and `scripts/apply-patches.mjs` applies the corrections and records each one in `src/data/meta/history.json`.

A review by an automated reviewer moves a family to `auto-reviewed`. Only a review by a person moves it to `editor-reviewed`.

## The review sheet

`node scripts/review-view.mjs` writes the families as plain-text sheets. Each `## base` block is one word family; each `- word | pos | role | level | freq` line starts one member, followed by its fields. Read the whole sheet.

## What to check, for every family and member

1. Spelling of every English word, form (`forms`), variant (`alt`), synonym, antonym and collocation.
2. Definition (`def`): accurate for that word AND that part of speech, simple English, not circular.
3. Pronunciation: `ipa` is a plausible standard pronunciation for the word (General American or British are both fine); `say` (respelling) matches it and marks the stressed syllable in capitals.
4. Word-family classification: every member must be a genuine morphological relative of the base (same root, formed by prefix/suffix/conversion). A synonym or merely similar-looking word is an error. Non-words and extremely rare derivatives are errors.
5. Part of speech matches how the word is defined and used in its examples.
6. Example sentences: grammatical, natural, and they really use this member (or one of its `forms`) in this part of speech.
7. Collocations: natural, common word partnerships that include this member.
8. Bengali (`bn`): a correct, natural Bengali meaning for this sense and part of speech, correctly spelled.
9. `grammar`, `mistakes`, `memory`, `formation`, `affixes`: factually correct (etymology and affix claims included). `relation`, `root`, `usage.*`, `related`, `lookalike` notes: correct and consistent.
10. `forms`: correct inflections (plural, third person, past, -ing, comparative) for this part of speech only.

## Rules

- Be conservative. Patch only what you are confident is wrong. If you are unsure, add a flag instead of a patch.
- Never "fix" a valid British or American spelling into the other variety.
- Keep the style: short, simple English that an intermediate learner understands. Do not rewrite text that is merely different from how you would write it.
- Do not change the `level` / `freq` values: they are editorial estimates and cannot be verified here.
- Do not rename a word or change its part of speech with a patch (that changes its identity). Flag it instead.
- Everything you write must be original wording. Do not copy dictionary definitions.
- Do not invent facts. No statistics, no named real people or organizations in examples.

## The patch file

Write exactly one file: `docs/audit/patches/batch-NN.json` (NN = the number of the review sheet, two digits), valid UTF-8 JSON:

```json
{
  "batch": "07",
  "reviewed": ["family-id-1", "family-id-2"],
  "patches": [
    { "family": "establish", "word": "establishment", "pos": "noun", "field": "ex.speaking",
      "old": "exact current text of that field", "new": "corrected text",
      "category": "example", "reason": "one short sentence" }
  ],
  "flags": [
    { "family": "establish", "word": "reestablish", "pos": "verb", "field": "member",
      "category": "derivation", "issue": "what looks wrong and what you would do" }
  ]
}
```

- `reviewed`: the id (from `[family=...]`) of every family that was fully checked. List all of them.
- `field` for a member: `def`, `bn`, `ipa`, `say`, `ex.everyday`, `ex.professional`, `ex.speaking`, `ex.writing`, `grammar`, `mistakes`, `memory`, `formation`, or a list field `forms`, `alt`, `syn`, `ant`, `col`, `affixes`.
- `field` for a family (omit `word` and `pos`): `relation`, `root.form`, `root.origin`, `root.meaning`, `usage.basic`, `usage.improved`, `usage.target`, `usage.why`, `usage.avoid`, `related:<word>` (the note of that related word), `lookalike:<word>`.
- For list fields, `old` and `new` are the complete list joined with `; ` exactly as shown in the sheet (new = the full corrected list).
- `old` must be copied exactly from the sheet (it is checked by a script; a patch whose `old` does not match is rejected).
- To propose removing a member that is not a real family member or not a real word: `{ "family", "word", "pos", "field": "member", "action": "remove", "category": "derivation", "reason" }` (no old/new). Use this only when it is clearly wrong.
- `category`: one of `spelling`, `definition`, `pronunciation`, `pos`, `example`, `collocation`, `translation`, `grammar`, `derivation`, `inflection`, `etymology`, `other`.

Check that the file parses before you hand it in:

```
node -e "JSON.parse(require('fs').readFileSync('docs/audit/patches/batch-NN.json','utf8'))"
```

With the patch file, report the families reviewed, the number of patches by category, the number of flags, and the most serious problems found.
