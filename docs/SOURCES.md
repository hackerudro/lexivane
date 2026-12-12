# Open linguistic resources: candidates, licences and status

## Status today

**None of the resources on this page has been imported. Every entry in the library today is original text**, written for Lexivane under `docs/EDITORIAL-RULES.md` (see `CONTENT_LICENSE.md` for the full provenance statement). No file in `src/data/` contains text, data or word lists taken from any of them.

This page exists so that, if the project ever decides to use one of these resources, the decision is made knowingly.

## Rules that apply to every source

1. **Verify before you import.** The licence notes below were written from general knowledge, without checking the sources on the day of writing. Each one is marked "not verified". Before importing anything, open the resource's own site, read the current licence text for the exact version and file you intend to use, and record the address, the version and the date in this file.
2. **No proprietary dictionaries, ever.** Do not copy, scrape or paraphrase closely from any commercial or otherwise restricted dictionary, learner's dictionary, word list or exam publication. That includes their definitions, example sentences, level labels and frequency markings. A word list published under a name such as "Oxford 3000" or the "Academic Word List" is someone's work: Lexivane's pathway lists are its own selections and are not those lists (`docs/SCHEMA.md`).
3. **Facts are not the problem; text is.** That a word exists, how it is spelled and what part of speech it is are facts about English. A definition, an example sentence or a gloss is someone's writing. Lexivane's rule is that definitions and examples are always written fresh (`docs/SCHEMA.md`, rule 4).
4. **Record provenance.** Anything that enters the library goes through `scripts/import-batch.mjs`, which records where each family came from (`docs/CONTENT-PIPELINE.md`). Use `--source` to name the resource and version when a batch draws on one.
5. **Check licence compatibility before mixing.** Lexivane's content is offered under CC BY 4.0. Material under a share-alike licence cannot simply be mixed into it: see Wiktionary below.
6. **Using a resource to check is different from copying it.** Looking a word up to confirm that it exists, or to check a part of speech, copies nothing. Even so, do not let a reference shape the wording of a definition.

## Candidates

### Princeton WordNet

- **What it is:** a lexical database of English built at Princeton University: words grouped into sets of synonyms, with short glosses and relations between the sets.
- **What it could be used for here:** checking that a proposed family member is a real word and what part of speech it is; suggesting candidates for `syn` and `ant`; finding words that a family is missing. Its glosses would not be copied as definitions: they are written for a different reader and Lexivane writes its own.
- **Licence, as understood: not verified.** WordNet is distributed under its own permissive licence (the "WordNet License"), which allows use, copying, modification and distribution, including commercially, provided the copyright notice and the licence text are kept, and which does not allow Princeton's name to be used in advertising. Read the licence file shipped with the exact version you download.
- **What that kind of licence would require:** keep the copyright notice and licence text with any copy of the data or anything derived from it; add an entry to `THIRD_PARTY_NOTICES.md`; state the version used. It is not a share-alike licence as understood, so derived data could sit beside CC BY 4.0 content, with its own notice.
- **Status:** not imported.

### Open English WordNet

- **What it is:** a community-maintained continuation of Princeton WordNet, developed in the open and released in yearly editions.
- **What it could be used for here:** the same checks as Princeton WordNet, with more recent vocabulary and corrections.
- **Licence, as understood: not verified.** It is published under Creative Commons Attribution 4.0 International, and because it derives from Princeton WordNet it also carries the WordNet License notice. Confirm both on the project's own site for the edition you use.
- **What that kind of licence would require:** attribution to the Open English WordNet project (name, edition, link, licence) and the Princeton notice kept alongside; a statement of any changes; an entry in `THIRD_PARTY_NOTICES.md` and an attribution line in `CONTENT_LICENSE.md` for the parts that draw on it. CC BY 4.0 is the same licence as Lexivane's content, so there is no share-alike conflict as understood.
- **Status:** not imported.

### Wiktionary data

- **What it is:** the collaboratively written dictionary run by the Wikimedia Foundation, with definitions, pronunciations, etymologies, inflections and translations. Structured extracts of it are published by third parties.
- **What it could be used for here:** checking IPA transcriptions, inflected forms and etymology claims by hand; finding translations to check against. It is the resource most likely to tempt someone into copying text, so read the next point carefully.
- **Licence, as understood: not verified.** Wiktionary's text is available under the Creative Commons Attribution-ShareAlike licence (and, for much of it, the GNU Free Documentation License). The exact version of the licence has changed over time: check the site's current terms of use. A third-party extract has the licence of the text it extracts, and may add terms of its own.
- **What that kind of licence would require, and why it does not fit:** attribution to the contributors, usually through a link to the page and its history, and **share-alike**: anything adapted from it must be released under the same or a compatible share-alike licence. **CC BY-SA text cannot simply be mixed into CC BY 4.0 content.** If a Lexivane entry copied or adapted Wiktionary text, that entry would have to be licensed CC BY-SA, and so would anything built from it. The library would then no longer be offered under one licence. There are only three clean choices: do not copy Wiktionary text at all (the current rule); keep any such material in a separate, clearly marked set of files with its own CC BY-SA licence and attribution, never merged into `src/data/families/`; or relicense the whole content under CC BY-SA, which is the owner's decision and cannot be undone for copies already released.
- **Status:** not imported. No Wiktionary text has been copied or adapted.

### Openly licensed frequency lists

- **What they are:** counts of how often words occur in a body of text, published by researchers or projects under an open licence or dedicated to the public domain. They differ greatly in what text they count (subtitles, web pages, books, news), in how they group word forms, and in their licence.
- **What they could be used for here:** replacing the editorial `freq` judgement with a measured one; choosing which words to add first (`docs/COVERAGE.md`); checking that a pathway really holds common words. A corpus rank would have to be stored and labelled as such: today `freq` is described everywhere as an editorial judgement, not a corpus rank (`docs/SCHEMA.md`), and the app must keep saying so until that changes.
- **Licence, as understood: not verified, and it differs for every list.** No specific list has been chosen or examined. Some lists are public domain or CC0, some are CC BY, some are CC BY-SA, some are free only for research or non-commercial use, and some are derived from a corpus whose own licence restricts what the list may be used for. A list being free to download does not make it openly licensed.
- **What to check for any one list:** the licence of the list itself; the licence of the corpus it was counted from; whether commercial use is allowed (CC BY 4.0 content may be used commercially, so a non-commercial list does not fit); whether it is share-alike (the same problem as Wiktionary); the attribution it asks for.
- **Status:** none chosen, none imported.

## If a source is ever used

1. Record in this file: the resource, the exact version or edition, the address it was fetched from, the date, the licence as read on that date, and what was taken from it.
2. Add its notice to `THIRD_PARTY_NOTICES.md`, and its attribution to `CONTENT_LICENSE.md` if any content draws on it.
3. Import through `scripts/import-batch.mjs` with `--source` naming the resource and version, so the provenance is recorded for each family.
4. Update the provenance statements that say "every entry is original text": `CONTENT_LICENSE.md`, `README.md`, `docs/SCHEMA.md`, `docs/ARCHITECTURE.md` and the website's attribution page. They are true today and must stay true.
