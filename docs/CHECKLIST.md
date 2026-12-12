# Implementation checklist

The state of the version 3 upgrade (free, open-source, Google / Microsoft / guest) on 2026-12-06. Four states are used:

- **Done**: built, and checked by the automated tests or in a browser.
- **Built, not verified live**: the code and the database rules exist and pass tests against an in-process database, but nobody has run them against a real Supabase project with real Google and Microsoft sign-in. Lexivane does not claim these work until that is done.
- **Blocked**: needs something only the project owner can supply or decide.
- **Pending**: not done yet, and nothing blocks it except time.

Counts in this file come from `docs/COVERAGE.md` (`npm run coverage`).

## 1. Mission and product rules

| Item | State | Notes |
|---|---|---|
| Free forever: no paid plan, no locked content, no premium flag anywhere in the code | Done | Every screen is open to guests. Support unlocks nothing. |
| No advertising, no trackers, no fingerprinting | Done | No third-party script is loaded. Fonts are bundled. |
| No paid online service | Done | The learning engine is plain arithmetic in `src/lib/`. Nothing is called at run time. |
| No mandatory registration | Done | "Continue as guest" gives every learning feature. |
| Open source | Done | Published at https://github.com/hackerudro/lexivane. |

## 2. Sign-in

| Item | State | Notes |
|---|---|---|
| Exactly three ways in: Google, Microsoft, guest | Done (interface) | With no project configured the screen offers the guest path only, and says why. |
| Google and Microsoft sign-in through Supabase OAuth | Built, not verified live | Needs a Supabase project, a Google client and a Microsoft registration. Steps: `docs/OAUTH.md`. |
| Minimum permissions (identity, email, basic profile; no mailbox access) | Built, not verified live | The scopes are fixed in the code. Confirm on the real consent screens. |
| No email and password, no codes, no emailed links, no password recovery, no SMTP, no phone | Done | Removed from the interface and the documentation. The email provider must also be switched off in the Supabase dashboard (`docs/OAUTH.md`, section 5). |
| First sign-in: profile, set-up, roadmap, dashboard | Done for guests. Built, not verified live for accounts | |
| Returning learner goes straight to the dashboard; set-up never repeats | Done | The set-up flag travels with the learner's state and survives a merge between devices (unit-tested). |
| Guest progress in IndexedDB, with a notice that it lives on this device | Done | |
| Guest signs in later and keeps progress, without duplicates | Built, not verified live | The merge is unit-tested (28 tests). The round trip through a real server is not. |

## 3. Set-up (eight steps)

| Item | State |
|---|---|
| Welcome, objectives, level, target band, language, daily time, deadline, summary, with the wording from the specification | Done |
| Feasibility check with plain warnings and alternative plans; never a promise of a result | Done |
| Placement test as an option instead of choosing a level | Done |
| Goals can be changed later in Settings without losing progress | Done |

## 4. Adaptive IELTS dashboard and band pathways

| Item | State | Notes |
|---|---|---|
| Nine pathways, 5.0 to 9.0, with planning targets 1,600 to 8,000 | Done | Shown as Lexivane's own planning figures, beside the number of entries the library really holds. |
| CEFR levels and bands never shown as equivalents | Done | |
| Pathway orders the queue but hides nothing | Done | Unit-tested. |
| Overview adapts to the learner's goals | Done | |

## 5. Vocabulary

| Item | State | Notes |
|---|---|---|
| Existing vocabulary preserved | Done | 833 families, 3,377 entries, unchanged. |
| Batch pipeline: validation, duplicate detection, source attribution, review record, coverage report | Done | `docs/CONTENT-PIPELINE.md`. |
| New categories opened: psychology, literature, philosophy, research, politics | Done (each past 20 families) | 110 families, 422 entries, in four batches. Today: psychology 182 families, literature 91, philosophy 45, research 74, politics 129. Machine-validated, recorded as "unreviewed". |
| Entries at B1 and below | Done (against the scaled figures) | Thirty-one batches: 1,128 everyday and general families, 4,222 entries, machine-validated, "unreviewed". 2,219 entries at B1 or below against planning figures of 1,600 and 2,000. The figures were scaled by 0.8 with the goal on 2026-12-12; against the earlier 2,500 for band 5.5 the library would be 281 short. |
| The real count is shown everywhere | Done | 2,071 families, 8,021 entries. The website computes "Explore N Words" at build time. |
| 8,000 entries that pass the automatic checks | Done (count only) | The owner changed the goal from 10,000 to 8,000 on 2026-12-12. The library holds 8,021 entries, counted by `npm run coverage`. This is a count, not a review: see the two rows below. |
| Human editorial review | Blocked | No entry has been read by a human editor. 220 open questions in `docs/audit/REPORT.md`, plus the 1,238 new families. |
| Bengali meanings checked by a qualified person | Blocked | Present for every entry, labelled unverified. |

## 6. Roadmap

| Item | State |
|---|---|
| Six stages with milestones measured from real answers (31 milestones) | Done |
| Dates from the learner's deadline, weekly checkpoints, "behind schedule" with a way to move the dates | Done |
| Exam language sets (17 sets, 233 items, 102 questions) with practice | Done |
| Readiness checklist ticked by the learner, everything else measured | Done |
| No band score is estimated or promised | Done |

## 7. Learning engine

| Item | State |
|---|---|
| Deterministic, documented rules (`docs/ARCHITECTURE.md`, "Learning engine") | Done |
| Practice mix follows the pathway; production share grows with the band | Done |
| Timed tests, numbers and dates listening practice | Done |
| 126 unit tests, including 33 for the pathway and roadmap rules | Done |

## 8. Administration

| Item | State | Notes |
|---|---|---|
| `/app/#admin` workspace with its sections | Built, not verified live | |
| Access enforced by the database (row-level security and role-checked functions), not by hiding the link | Done in tests | 193 database tests, including a learner trying to promote themselves. |
| Presence with a heartbeat about once a minute | Built, not verified live | Throttled on the server. Off when the learner switches statistics off. |
| Only measured statistics; "not measured" where there is no data | Built, not verified live | |
| User management: suspend, change role, audit log | Built, not verified live | |
| First administrator | Blocked | Made by the owner with one SQL statement after their first sign-in (`docs/DATABASE.md`). |

## 9. Database and security

| Item | State | Notes |
|---|---|---|
| Migrations `0001_init.sql` and `0002_oauth_presence_admin.sql`, with rollbacks | Done | |
| Row-level security on every table, role-based access, rate limits, retention, export, deletion | Done in tests | |
| Tested as guest, learner and administrator | Done in tests. Pending live | |
| No service-role key or secret in the code or the build | Done | `npm run check-secrets`. |
| Backups | Blocked | The free plan has none. The owner takes them (`docs/DEPLOYMENT.md`). |

## 10. Open-source files

| Item | State | Notes |
|---|---|---|
| `README.md`, `LICENSE` (MIT), `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `CHANGELOG.md`, `ROADMAP.md`, `CONTENT_LICENSE.md`, `THIRD_PARTY_NOTICES.md`, `.env.example`, `.gitignore`, issue and pull-request templates | Done | |
| Content licence (CC BY 4.0) | Blocked | Proposed. The owner must confirm they hold the rights and want this licence. |
| Repository created, link shown on the website | Done | `repoUrl` in `site/site.config.json`. |
| Contact addresses in `SECURITY.md` and `CODE_OF_CONDUCT.md` | Blocked | The owner's address goes in. |

## 11. Support page

| Item | State | Notes |
|---|---|---|
| "Help keep knowledge free." page in the workspace and on the website | Done | |
| Providers appear only when configured | Done | None is configured, so none is shown. |
| Support link | Done | "Support me" links to the author's support page, set in `site/site.config.json`. |

## 12. Interface

| Item | State |
|---|---|
| Public, workspace and admin navigation as specified | Done |
| Phone layout without horizontal scrolling | Done |
| Light and dark themes, keyboard use, visible focus | Done |

## 13. Public website

| Item | State | Notes |
|---|---|---|
| "Learn beyond words.", "Start Learning Free", "Explore N Words" with the real count | Done | |
| IELTS hub, nine band pages, roadmap, support, open source, vocabulary | Done | |
| Sitemap, structured data, canonical addresses | Done | They use `siteUrl` from `site/site.config.json`. |
| Site address, operator name | Done | `site/site.config.json`. |
| Contact email | Blocked | Not set in `site/site.config.json`; pages that need it say so. |

## 14. Privacy

| Item | State | Notes |
|---|---|---|
| Export and delete, in the workspace | Done for guests. Built, not verified live for accounts | |
| Usage statistics optional, with a switch | Done | |
| No email is ever sent | Done | |
| In-app reminders, optional browser notifications | Done | Browser notifications appear only while the app is open in a tab. |
| Privacy policy and terms | Blocked | Rewritten as drafts. They need a legal review before `legalReviewed` is set. No compliance is claimed. |

## 15. Cost

| Item | State |
|---|---|
| Runs on free plans; no framework migration | Done |
| Limits, monitoring and scaling path written down (`docs/DEPLOYMENT.md`) | Done |

## 16. Still to do, in order

1. **Owner:** create the Supabase project, the Google client and the Microsoft registration; apply both migrations; run the test script in `docs/OAUTH.md`. This turns every "Built, not verified live" row into "Done" or into a bug report.
2. **Owner:** contact email and content-licence confirmation. The site address, operator, repository and support link are set.
3. **Content:** the 8,000-entry goal is reached. What remains is review of the 1,238 families that have only passed the automatic checks (`ROADMAP.md`, item 3).
4. **People:** human editorial review, Bengali review, legal review.
