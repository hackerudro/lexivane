# Roadmap

Where Lexivane stands and what comes next. This is a volunteer project, so the roadmap is in order of priority and **has no dates**. Nothing here is a promise of a result, for the project or for any learner.

## Where the project stands

Figures are from `docs/COVERAGE.md`, which is generated from the data (content version 2026.12.0, dated 2026-12-06). Run `npm run coverage` for the current ones.

| | |
|---|---|
| Word families | 2,071 |
| Entries (one word as one part of speech) | 8,021 |
| Unique spellings | 7,443 |
| Goal | 8,000 entries that pass the automatic checks (10,000 until 2026-12-12) |
| Reached | Yes, on 2026-12-12: 8,021 entries |
| Reviewed by an automated reviewer | 833 families |
| Machine-validated only, not yet reviewed by anyone | 1,238 families (4,644 entries), imported in thirty-five batches between 2026-12-06 and 2026-12-12 |
| Reviewed by a human editor | 0 families |
| Bengali meanings | present for all 8,021 entries, not yet verified by a qualified person |
| Interface languages | English only |

What works today: the guest edition (lessons, practice, spaced review, progress, the single-file edition), the public website and vocabulary pages, and the content checks. What has been built but **not yet verified against live services**: accounts, sync, presence and the admin workspace. They are tested against an in-process database only.

## 1. Finish and release version 3

- Complete the work listed under "Unreleased" in `CHANGELOG.md`.
- Publish the repository, after the owner's decisions listed at the end of this file.

## 2. Verify accounts against live services

Until this is done, the project does not say that accounts work.

- Apply both migrations to a real Supabase project and run the row-level security check from `docs/DATABASE.md`.
- Configure Google and Microsoft sign-in and test each: first sign-in, return visit, sign-out, the move from guest to account without duplicate records, account deletion, suspension.
- Confirm that email-and-password and emailed-link sign-in are switched off in the dashboard.
- Work through the launch checklist in `docs/DEPLOYMENT.md` and record what was tested, on which date, with which browsers.

## 3. The library: 8,000 entries reached, review still to do

The owner set the size of the finished library at 8,000 entries on 2026-12-12 (the earlier figure was 10,000). The count passed 8,000 the same day. What is left is review, not growth: most entries have passed the automatic checks only. Any later batch follows the same process, `docs/CONTENT-PIPELINE.md`, and is never one unverified import.

- Each batch holds 150 families or fewer and goes through checking, import, validation, review and a coverage update before the next one starts.
- First, the five topics the owner asked for. This first aim is met: four small batches on 2026-12-06 brought each of them past 20 families (today: psychology 182, literature 91, philosophy 45, research 74, politics 129). They are still the smallest topics in the library and should keep growing.
- Then the levels where the band pathways were furthest below their planning targets. Thirty-one batches of everyday and general families (1,128 families, 4,222 entries) went in between 2026-12-06 and 2026-12-12. When the goal changed from 10,000 to 8,000, every band's planning figure was scaled by the same 0.8 (now 1,600 to 8,000), and every pathway now holds at least its figure: the pathways with a B1 ceiling have 2,219 entries against 1,600 and 2,000, and the 9.0 pathway has 8,021 against 8,000. Against the earlier figure of 2,500, band 5.5 would be 281 entries short at B1 and below. The figures are Lexivane's own planning numbers, not exam requirements.
- If the library grows again, the smallest existing categories come first: urbanization (97 families), transportation (110), globalization (74) and the technology pathway (114).
- The number shown to learners is always counted from the data. It goes up only when a batch has passed the checks.

"Validated" means machine-validated. It does not mean reviewed by a person: see the next item.

## 4. Human editorial review

No entry has been reviewed by a human editor. This is the largest gap in the project's quality.

- Find editors: people qualified to check English definitions, examples and pronunciation, and Bengali speakers qualified to check the meanings.
- Work through the 220 open questions in `docs/audit/REPORT.md`.
- Review the library family by family and record it, so entries move from `auto-reviewed` to `editor-reviewed`. The app already shows the status on every entry.
- Review new batches before or soon after they are imported, so the unreviewed share does not grow without limit.
- Have a person check the reading passages and the exam-language sets.

## 5. Translations of the vocabulary

- Have the Bengali meanings verified by a qualified person, then mark the language as verified.
- Add further languages only when someone fluent can write and check them. A language is not offered to learners while it covers only part of the library, unless that is stated.

## 6. Interface languages

The interface is in English. Ten more languages are listed as planned in `src/i18n/` and cannot be selected. A language becomes selectable when its translation is complete and checked by a fluent speaker, starting with whichever language has a volunteer.

## 7. Accessibility audit

Lexivane claims no accessibility certification. Planned: an audit of the website and the workspace with a keyboard only, with at least two screen readers, at high zoom, in high-contrast mode and with reduced motion, by someone who uses those tools; fixes for what it finds; and an accessibility page that lists honestly what still does not work.

## 8. Engineering needed as the library grows

From `docs/SCHEMA.md`:

- Beyond roughly 10,000 entries, split the vocabulary bundle by pathway or level and load it on demand.
- Keep the single-file edition practical, with a chosen subset if needed.
- Keep validation, audit, review sheets and the website build fast as the page count grows.
- A measured frequency source to replace the editorial `freq` judgement, if one with a suitable licence is found and verified (`docs/SOURCES.md`).

## 9. Legal review

The privacy policy, terms, accessibility statement and disclaimer are drafts, marked as drafts and kept out of search engines. They need review by a qualified person before `legalReviewed` is set.

## Not planned

These follow from the project's rules and are not open for change: paid tiers or locked content, advertisements, tracking, features that depend on a paid online service, official-looking exam scores, and any claim of affiliation with an exam board or publisher.

## Decisions waiting for the owner

- Confirm the content licence (`CONTENT_LICENSE.md`): that the owner holds the rights needed to offer the content under CC BY 4.0.
- Set a contact address for conduct and security reports (`CODE_OF_CONDUCT.md`, `SECURITY.md`, `CONTRIBUTING.md`) and the site settings in `site/site.config.json` (`siteUrl`, `operator`, `contactEmail`, `repoUrl`).
- Verify the copyright notice of the Source Serif 4 font, and ship the font licence files with the fonts (`THIRD_PARTY_NOTICES.md`).
- Decide whether the single-file builds are committed or attached to releases. The recommendation is releases; `.gitignore` is set up that way.
- Decide the trademark position for the name "Lexivane".
