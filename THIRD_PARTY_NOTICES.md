# Third-party notices

Lexivane uses the open-source software and fonts listed here. Each remains the work of its own authors and is used under its own licence. Lexivane's own licences are in `LICENSE` (code) and `CONTENT_LICENSE.md` (content).

How this list was made: for every package named in `package.json`, the `license` field of `node_modules/<package>/package.json` and the licence file inside the package were read, on 2026-12-06, at the versions installed from `package-lock.json`. Nothing here is taken from memory. The licence texts themselves are not copied into this file: the last column says where each one is after `npm install`. If you change a dependency, read its licence again and update this file.

## Runtime dependencies

These are bundled into the app or the website that visitors download.

### Software

| Package | Version installed | Licence | Copyright line in the package | Licence text |
|---|---|---|---|---|
| `react` | 18.3.1 | MIT | Copyright (c) Facebook, Inc. and its affiliates. | `node_modules/react/LICENSE` |
| `react-dom` | 18.3.1 | MIT | Copyright (c) Facebook, Inc. and its affiliates. | `node_modules/react-dom/LICENSE` |
| `@supabase/supabase-js` | 2.120.0 | MIT | Copyright (c) 2020 Supabase | `node_modules/@supabase/supabase-js/LICENSE` |

`@supabase/supabase-js` is loaded only in a hosted build that has accounts switched on. The single-file edition does not contain it (`docs/ACCOUNTS.md`).

These packages are installed because the three above depend on them. The bundler includes the parts that are used:

| Package | Version installed | Licence | Copyright line in the package | Licence text |
|---|---|---|---|---|
| `scheduler` | 0.23.2 | MIT | Copyright (c) Facebook, Inc. and its affiliates. | `node_modules/scheduler/LICENSE` |
| `loose-envify` | 1.4.0 | MIT | Copyright (c) 2015 Andres Suarez | `node_modules/loose-envify/LICENSE` |
| `js-tokens` | 4.0.0 | MIT | Copyright (c) 2014, 2015, 2016, 2017, 2018 Simon Lydell | `node_modules/js-tokens/LICENSE` |
| `@supabase/auth-js` | 2.120.0 | MIT | Copyright (c) 2020 Supabase | `node_modules/@supabase/auth-js/LICENSE` |
| `@supabase/functions-js` | 2.120.0 | MIT | Copyright (c) 2020 Supabase | `node_modules/@supabase/functions-js/LICENSE` |
| `@supabase/postgrest-js` | 2.120.0 | MIT | Copyright (c) 2020 Supabase | `node_modules/@supabase/postgrest-js/LICENSE` |
| `@supabase/realtime-js` | 2.120.0 | MIT | Copyright (c) 2020 Supabase | `node_modules/@supabase/realtime-js/LICENSE` |
| `@supabase/storage-js` | 2.120.0 | MIT | Copyright (c) 2020 Supabase | `node_modules/@supabase/storage-js/LICENSE` |
| `@supabase/phoenix` | 0.4.5 | MIT | Copyright (c) 2014 Chris McCord | `node_modules/@supabase/phoenix/LICENSE.md` |
| `iceberg-js` | 0.8.1 | MIT | Copyright (c) 2025 Supabase | `node_modules/iceberg-js/LICENSE` |
| `tslib` | 2.8.1 | 0BSD | Copyright (c) Microsoft Corporation. | `node_modules/tslib/LICENSE.txt` |

### Fonts

The five `@fontsource-variable/*` packages distribute font files. In each package, `package.json` gives the licence as `OFL-1.1`, `metadata.json` repeats it with an attribution line, and the `LICENSE` file holds the full text of the SIL Open Font License, Version 1.1 under a copyright line. The table records what those files say. The build copies the `.woff2` files it uses into `dist/fonts/`, so the fonts are redistributed with the site.

| Package | Version installed | Font | Licence | Copyright line in the package's `LICENSE` | Licence text |
|---|---|---|---|---|---|
| `@fontsource-variable/geist` | 5.3.0 | Geist | OFL-1.1 | Copyright 2024 The Geist Project Authors (https://github.com/vercel/geist-font) | `node_modules/@fontsource-variable/geist/LICENSE` |
| `@fontsource-variable/geist-mono` | 5.3.0 | Geist Mono | OFL-1.1 | Copyright 2024 The Geist Project Authors (https://github.com/vercel/geist-font.git) | `node_modules/@fontsource-variable/geist-mono/LICENSE` |
| `@fontsource-variable/noto-sans-bengali` | 5.3.0 | Noto Sans Bengali | OFL-1.1 | Copyright 2025 The Noto Project Authors (https://github.com/notofonts/bengali) | `node_modules/@fontsource-variable/noto-sans-bengali/LICENSE` |
| `@fontsource-variable/source-serif-4` | 5.3.1 | Source Serif 4 | OFL-1.1 | The file gives only "Google Inc." on this line, with no year and no project name. See the note below. | `node_modules/@fontsource-variable/source-serif-4/LICENSE` |
| `@fontsource-variable/space-grotesk` | 5.3.0 | Space Grotesk | OFL-1.1 | Copyright 2020 The Space Grotesk Project Authors (https://github.com/floriankarsten/space-grotesk) | `node_modules/@fontsource-variable/space-grotesk/LICENSE` |

Notes on the fonts, from the same files:

- The Geist and Geist Mono `LICENSE` files repeat their copyright line for the italic font file (`Geist-Italic[wght].ttf`, `GeistMono-Italic[wght].ttf`).
- No Reserved Font Name is declared in the copyright header of any of the five `LICENSE` files.
- In every package the `author` field of `package.json` is "Google Inc." and `metadata.json` gives the source as `https://github.com/google/fonts`. That describes where the packager took the files from. It is not a statement of who holds the copyright in the font.
- **Source Serif 4: not verified.** The package names "Google Inc." where the other four name the font's own project authors. That line looks like the packager's source field rather than the font's copyright notice. Before publishing, check the copyright notice at the font's own source and record it here. Do not assume this file is right.
- The Fontsource packaging itself (the CSS and metadata around the fonts) comes from `https://github.com/fontsource/font-files`, the repository named in each `package.json`. The packages carry no separate licence file for it.

**Action for whoever owns the website build.** The SIL Open Font License asks that the copyright notice and the licence be included with every copy of the font. The build copies the font files to `dist/fonts/` without their `LICENSE` files. Copy each font's `LICENSE` beside the fonts (for example `dist/fonts/LICENSE-geist.txt`) so the notices travel with the files. The same point is listed for review on the site's attribution page (`site/content/attribution.md`).

## Build and test dependencies

These run on a developer's computer or in continuous integration. They are not shipped to visitors, except that a bundler leaves small pieces of helper code in its output.

| Package | Version installed | Licence | Copyright line in the package | Licence text |
|---|---|---|---|---|
| `vite` | 5.4.11 | MIT | Copyright (c) 2019-present, VoidZero Inc. and Vite contributors | `node_modules/vite/LICENSE.md` (also holds the licences of the dependencies bundled inside Vite) |
| `@vitejs/plugin-react` | 4.3.4 | MIT | Copyright (c) 2019-present, Yuxi (Evan) You and Vite contributors | `node_modules/@vitejs/plugin-react/LICENSE` |
| `vite-plugin-singlefile` | 2.0.3 | MIT | Copyright (c) 2021-present, Richard S. Tallent, II | `node_modules/vite-plugin-singlefile/LICENSE` |
| `vitest` | 2.1.9 | MIT | Copyright (c) 2021-Present Vitest Team | `node_modules/vitest/LICENSE.md` (also holds the licences of the dependencies bundled inside Vitest) |
| `marked` | 18.4.0 | MIT | Copyright (c) 2018+, MarkedJS; Copyright (c) 2011-2018, Christopher Jeffrey | `node_modules/marked/LICENSE` (its "Markdown" section also carries a BSD-style notice: Copyright © 2004, John Gruber) |
| `@electric-sql/pglite` | 0.6.1 | Apache-2.0 in `package.json`. The package's `README.md` says it is dual-licensed under the Apache License 2.0 and the PostgreSQL License, at the user's choice. | none in the licence file; `package.json` names the author as Electric DB Limited | `node_modules/@electric-sql/pglite/LICENSE` (Apache 2.0 text only; the PostgreSQL License text is not in the installed package) |

`marked` turns the Markdown in `site/content/` into HTML when the website is built: its output is in the site, the library itself is not. `@electric-sql/pglite` runs the database tests in an in-process Postgres and is not shipped.

## The rest of the installed tree

`npm install` also brings in the packages that the tools above depend on. On 2026-12-06 the lock file named 162 packages, of which 115 were installed on the machine where this list was made (the other 47 are optional builds for other operating systems). The `license` fields of those 115 read: MIT 98, ISC 6, OFL-1.1 5, Apache-2.0 3, BSD-3-Clause 1, CC-BY-4.0 1 (`caniuse-lite`, browser-support data used by the build tools), 0BSD 1. Only the `license` field was read for the packages not listed in the tables above. To list them all yourself:

```
npm ls --all
```

and read `node_modules/<package>/package.json` for each one.

## Services

Lexivane can be connected to Supabase, and sign-in can use Google and Microsoft accounts. Those are services with their own terms, chosen and configured by whoever runs a copy of Lexivane. No code from them is in this repository apart from the `@supabase/supabase-js` library listed above.
