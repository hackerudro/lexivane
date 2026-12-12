# Lexivane vocabulary data schema (schema 2)

All built-in vocabulary lives in `src/data/families/*.json`. Every file is a **JSON array of family objects**.
The app loads every file in that folder automatically. The same shape is used by the JSON bulk import.

Run `node scripts/validate.mjs` to check every file (structure, enums, duplicates).

## Family object

| field | type | required | meaning |
|---|---|---|---|
| `id` | string | yes | unique, lowercase, kebab-case — normally the base word (`"analyze"`) |
| `base` | string | yes | the base word of the family |
| `lists` | string[] | yes | one or more of: `essential`, `oxford3000`, `oxford5000`, `awl`, `ielts`, `business`, `healthcare`, `technology`, `science`, `leadership`, `everyday` |
| `topics` | string[] | yes (may be empty) | topics: `education`, `environment`, `technology`, `healthcare`, `government`, `society`, `employment`, `economy`, `globalization`, `science`, `culture`, `transportation`, `crime`, `urbanization` |
| `level` | string | yes | estimated level of the family as a whole: `A2`, `B1`, `B2`, `C1`, `C2` (an editorial estimate, see below) |
| `priority` | number | yes | `1` = learn first (very common and useful), `2` = important, `3` = useful later |
| `relation` | string | yes | very simple explanation of how the members relate ("Analyze is the action. Analysis is the process or result. …") |
| `root` | object | no | `{ "form": "...", "origin": "...", "meaning": "..." }` — only when the origin is well established |
| `usage` | object | yes | smart usage explanation — see below |
| `related` | array | no | `[{ "word": "examine", "note": "…" }]` — words related in MEANING but NOT in the family (synonyms etc.) |
| `lookalikes` | array | no | `[{ "word": "analogy", "note": "…" }]` — words that LOOK similar but are not in this family |
| `members` | array | yes | the real members of the family (2–8), base word first |

### `usage`

```json
{
  "basic": "A plain sentence using simple words.",
  "improved": "The same idea using a word from this family.",
  "target": "the family word used in `improved` (exactly as it appears)",
  "why": "One or two simple sentences: why the improved sentence is more precise.",
  "avoid": "When this word should NOT be used (too formal, wrong context, common misuse)."
}
```

## Member object

| field | type | required | meaning |
|---|---|---|---|
| `word` | string | yes | the word (American spelling) |
| `alt` | string[] | no | accepted spelling variants (British spelling), e.g. `["analyse"]` |
| `pos` | string | yes | `noun`, `verb`, `adjective`, `adverb` |
| `role` | string | yes | `base` (exactly one per family), `derived`, or `negative` (un-/in-/dis-/non- forms) |
| `def` | string | yes | very simple, original English definition (words an intermediate learner knows) |
| `bn` | string | yes | natural Bengali meaning, in Bengali script |
| `ipa` | string | yes | American IPA between slashes: `/ˈænəlaɪz/` |
| `say` | string | yes | easy pronunciation guide, stressed syllable in CAPITALS: `AN-uh-lyze` |
| `ex` | object | yes | `{ "everyday": "", "professional": "", "speaking": "", "writing": "" }` — four original sentences; `speaking` = spoken style (first person, natural), `writing` = formal academic style. **Every sentence must contain the word itself or one of its `forms`.** |
| `syn` | string[] | yes (may be empty) | common synonyms |
| `ant` | string[] | yes (may be empty) | common antonyms, only where natural |
| `col` | string[] | yes | 3–6 natural collocations (`"significant improvement"`) |
| `grammar` | string | yes | how it is used: patterns, prepositions, countable/uncountable, transitive/intransitive |
| `mistakes` | string | yes | a common learner mistake and the correction |
| `cefr` | string or null | yes | estimated level `A1`…`C2`, or `null` when not reliably known (shown as "Level not set") |
| `senses` | array | no | extra meanings of the same word, see "More than one sense" |
| `freq` | string | yes | `high`, `medium`, `low`: an editorial judgement of practical usefulness, not a corpus rank |
| `memory` | string | yes | a simple memory trick |
| `formation` | string | yes | how the word is formed: `"analyze (verb) + -ist → analyst (noun, a person)"`. Mention spelling changes. |
| `affixes` | string[] | yes (may be empty) | prefixes/suffixes visible in this word: `["-ical"]`, `["un-", "-able"]` |
| `forms` | string[] | yes (may be empty) | inflected forms only (plural, -s, -ed, -ing, comparative): `["analyzes","analyzed","analyzing"]` |

## Rules for content

1. Members must be real, commonly used English words. Do **not** invent words or add rare derivatives to fill a slot.
2. Inflected forms (`analyzed`, `analyses`) go in `forms`, never as separate members. Exception: a participle that is a true, common adjective (`established`, `developing`) may be a member.
3. Synonyms and merely related words go in `syn` / `related`, never in `members`.
4. Definitions and examples must be original — never copied from a dictionary.
5. Use simple English everywhere. Never explain a hard word with harder words.
6. Bengali meanings must be natural Bengali, not transliteration.

## Identifiers (stable)

| thing | identifier | example | rule |
|---|---|---|---|
| family | `id` | `analyze` | lowercase kebab-case; never reused, never renamed after release |
| word (entry) | `word\|pos` | `analysis\|noun` | the word in lowercase, a bar, the part of speech; unique in the whole library |
| sense | `word\|pos#n` | `bank\|noun#2` | `#1` is the entry itself; extra senses are numbered from 2 and never renumbered |

Learner progress, bookmarks, notes, reports and reading passages all refer to these identifiers, so changing one orphans saved data. To retire an entry, remove it in a release and list it in the changelog; do not reuse its identifier for something else.

## More than one sense (schema 2)

A member may carry extra meanings in `senses`. The entry's own `def`, `bn` and `ex` are sense 1.

```json
"senses": [
  { "id": "bank|noun#2", "def": "The land along the side of a river.", "bn": "নদীর তীর", "ex": "We sat on the bank and watched the boats." }
]
```

`id` and `def` are required; `bn` and `ex` are optional. The app lists extra senses under "Other senses". Exercises use sense 1 only.

## Levels, frequency and lists: what they are and are not

- `level` and `cefr` are **editorial estimates**. They are not taken from, and must not be presented as, an official CEFR classification. Use `null` when unsure; the app then shows "Level not set". Never guess to fill the field.
- `freq` (`high`, `medium`, `low`) is an editorial judgement of practical usefulness, not a corpus rank. The app labels it that way.
- `lists` are Lexivane's own pathway selections. The ids `oxford3000`, `oxford5000` and `awl` are historical identifiers kept so saved plans keep working; the pathways are shown as "Core vocabulary", "Extended core vocabulary" and "Academic vocabulary" and are not the lists published under those names.

## Translations

Vocabulary translations are separate from the interface language (`src/i18n/`).

- A translation is one field per language on each member (and sense). Only `bn` (Bengali) exists today.
- Each language is registered in `VOCAB_TRANSLATIONS` in `src/i18n/index.js` with a `status`: `unreviewed` (drafted and machine-checked) or `verified` (checked by a qualified human). The app says which.
- To add a language: add its field to the entries (for example `es`), register it with status `unreviewed`, and run the validator. A learner sees it only after choosing that first language. Do not register a language that covers only part of the library without saying so in its entry.

## Review status, provenance and correction history

These live outside the family files, in `src/data/meta/`, and are written by scripts.

| file | content |
|---|---|
| `content-version.json` | `{ "version": "2026.12.0", "date": "2026-12-06" }`: bump on every content release |
| `review.json` | per family id: `{ "status", "date", "corrections", "open"? }` |
| `history.json` | one record per applied correction: `{ id, date, source, reviewer, family, word, pos, field, category, reason, old, new }`, newest first |

`status` is one of:

- `unreviewed`: drafted, never re-read.
- `auto-reviewed`: re-read in full by an automated reviewer working from `docs/audit/REVIEW-GUIDE.md`. **Not a human sign-off.**
- `editor-reviewed`: checked by a human editor (set only by a patch file whose `reviewer` is `editor`).
- `personal`: the learner's own entry (set by the app, never stored here).

Provenance of the built-in content: every entry is original text, written for Lexivane under the written rules in `docs/EDITORIAL-RULES.md`. No dictionary or word list was copied. The app and the website state the review status of every entry.

## Corrections

Corrections are JSON patch files in `docs/audit/patches/`:

```json
{
  "batch": "editor-2027-01",
  "reviewer": "editor",
  "reviewed": ["analyze"],
  "patches": [
    { "family": "analyze", "word": "analysis", "pos": "noun", "field": "def", "old": "exact current text", "new": "corrected text", "category": "definition", "reason": "why" }
  ],
  "flags": [
    { "family": "analyze", "word": "analyst", "pos": "noun", "field": "ex.writing", "category": "example", "issue": "a question that needs a decision" }
  ]
}
```

- Member fields: `def bn ipa say grammar mistakes memory formation`, `ex.everyday|professional|speaking|writing`, and the list fields `forms alt syn ant col affixes` (written as one string joined with `; `; an empty string empties the list).
- Family fields (omit `word`): `relation`, `root.form|origin|meaning`, `usage.basic|improved|target|why|avoid`, `related:<word>`, `lookalike:<word>`.
- `node scripts/apply-patches.mjs --check` shows what would change. `node scripts/apply-patches.mjs` applies it, rewrites `review.json` and `history.json`, and writes `docs/audit/REPORT.md`. A patch is applied only when `old` matches the stored text exactly, and the run is repeatable.
- Removing a member is never automatic: it is listed in the report for an editor.
- Corrections published from the administration workspace (hosted edition) are stored in the database as `content_patches`; they reach learners as an overlay and should be folded into these files at the next content release.

## Growing to tens of thousands of entries

The format is one small JSON object per family, split across many files, with no cross-file references other than identifiers. What changes with size:

- **Bundle**: the hosted workspace loads the library as its own lazy chunk (about 6 MB of JSON for 3,400 words before compression). Beyond roughly 10,000 words, split that chunk by pathway or level and load on demand (`src/lib/library.js` is the only place that imports the files), or serve the library from the database with paginated, indexed queries.
- **Public pages**: `site/build.mjs` prerenders one page per word and per family. Build time and page count grow linearly; the sitemap is already split into files of at most 5,000 URLs.
- **Validation and audit**: `scripts/validate.mjs`, `scripts/audit.mjs` and the review sheets (`scripts/review-view.mjs`) are linear in the number of entries.
- **Single-file edition**: stays practical up to about 10,000 words; above that, ship it with a chosen subset.
