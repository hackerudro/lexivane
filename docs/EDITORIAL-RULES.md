# Lexivane editorial rules

These rules apply to every vocabulary entry in Lexivane, whoever writes it. The learner they are written for is an intermediate (B1 to B2) learner of English who wants to reach a high IELTS band, speak fluently and write well at work. Every entry also carries a Bengali meaning.

## Read first

- `docs/SCHEMA.md`: the exact data schema and the content rules.
- `src/data/families/core-0.json`: a finished example family ("analyze"). Match its depth, tone and use of fields.
- `docs/CONTENT-PIPELINE.md`: how a batch of new families is checked and imported.

## Where entries live

Families are JSON files in `src/data/families/`. Each file is a JSON array of up to five families. New families are never added by editing those files by hand: write a batch file and import it with `scripts/import-batch.mjs`, which checks it first.

## Quality rules
- Follow SCHEMA.md exactly; every member needs every required field.
- Give each family its full set of real, common members: usually 3-6 (base word plus the common noun / verb / adjective / adverb forms and a genuinely common negative). Do not stop at 2 when other common members exist. But NEVER invent a word or add a rare derivative just to fill a slot; a 2-member family is fine when that is the truth. Very common, transparent compounds (e.g. workplace, homeless) may be members.
- Negative forms (role "negative") only when genuinely common.
- Inflections (-s, -ed, -ing, plurals, irregular past forms, comparatives) go in "forms", not as members. Exception: -ing / -ed participles that are true, common adjectives (boring / bored) may be members; make the difference very clear.
- The same spelling may appear twice with different parts of speech (e.g. "stress" noun and verb) only when both are high-frequency and behave differently.
- If one of your base words is really a member of another base word in the same batch, merge them into one family and say so when you submit the batch.
- All definitions, examples and memory tricks are your own original wording. Never copy dictionary text. Use simple English an intermediate learner understands.
- "ex": four different, natural sentences. Each MUST contain the word itself or one of its listed "forms" (the validator checks this). "speaking" = a natural first-person IELTS Speaking answer sentence; "writing" = a formal IELTS Writing Task 2 style sentence.
- American spelling for "word"; British variants in "alt". IPA = General American, wrapped in slashes. "say" = simple respelling with the stressed syllable in CAPITALS.
- "bn" = natural, correct Bengali in Bengali script (how an educated Bengali speaker would actually say it), never a transliteration of the English.
- "usage.improved" must contain "usage.target". "usage.avoid" must give a real, concrete case where the word sounds wrong, too formal or too informal.
- "related" = words related in meaning but NOT in the family; "lookalikes" = words that look similar but are not family members (only when a real trap exists).
- "lists": choose honestly from the allowed values; "awl" only for words you are confident are on the Academic Word List; "oxford3000"/"oxford5000" only when confident. Fill "topics" carefully from the allowed topic ids: the app groups families by topic.
- "level" and "cefr": your best reliable estimate; use null for a member's cefr if unsure.

## Check your work

Before you submit a batch:

```
node scripts/import-batch.mjs <your batch file> --check
npm run validate
```

- Fix every error. Read every note the checker prints.
- If the checker says one of your words already belongs to another family, remove that member from your family and mention the word in "related" or in a grammar note instead. If your base word is already a member of an existing family, do not add the family.
- When you submit, list the families you wrote, any base word you left out or merged, and anything you are unsure about.

## Honesty rules

- Levels (`level`, `cefr`) and `freq` are estimates. Use `null` for `cefr` when you are not confident; never guess to fill it.
- Do not name real people, companies or institutions in examples or notes, and do not state statistics or research findings as fact.
- Do not describe the content as official for any exam or word list. Lexivane is not affiliated with IELTS, TOEFL, Oxford or Cambridge.
- Do not call acceptable English wrong. If a pattern is merely less common or less formal, say that.
- New entries start as `unreviewed`; they become `auto-reviewed` or `editor-reviewed` only through a patch file (see `docs/SCHEMA.md`).
