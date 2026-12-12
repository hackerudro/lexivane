---
title: "Open source"
metaTitle: "Open source: code, content and contributing"
description: "What is open in Lexivane: application code under the MIT licence and original educational content under CC BY 4.0. How to run it and how to contribute."
updated: 2026-12-06
---

Lexivane is an open-source project. The software and the original educational content are published so that anyone can read them, check them, run their own copy and help improve them.

{{repoStatus}}

## What is open

- Application code: the learning workspace, this website's generator, the database scripts and the checking tools are released under the MIT licence.
- Original educational content: the word families, definitions, example sentences, exercises and reading passages written for Lexivane are released under the Creative Commons Attribution 4.0 International licence (CC BY 4.0), where the project holds the rights to them.
- Third-party work keeps its own licence. The fonts are under the SIL Open Font License and the software libraries under their own open-source licences. They are listed in [Content attribution and licensing](/attribution/).

The name "Lexivane" and its logo identify this project. The licences above do not give a right to present another site as Lexivane.

## Run it yourself

You need Node.js 22 or later and a copy of the repository.

```
npm install
npm run dev
```

`npm run dev` starts the learning workspace on your own computer. It is a complete guest edition: lessons, practice, revision and progress all work, with everything stored in your browser.

```
npm run build
npm run serve
```

`npm run build` builds the workspace and this website into the `dist` folder, and `npm run serve` serves that folder locally. The result is static files, so it can be hosted on any static host.

Sign-in and sync are optional. They need a Supabase project of your own, and sign-in with Google or Microsoft needs those providers to be configured for it. Without that configuration the software runs as a guest-only edition and shows no sign-in. The `README` in the repository has the exact steps.

## How to contribute

Every kind of contribution is welcome, and most need no programming.

- Vocabulary corrections. Report a wrong meaning, example, pronunciation or level from any word in the [learning workspace](/app/), or follow the [content correction policy](/corrections/).
- New word families. Propose a base word together with its real related forms. A family is not padded with forms that merely look possible.
- Translations. Correct a Bengali meaning, or help start the meanings for another language.
- Bugs. Say what you did, what you expected and what happened, with your browser and device.
- Features. Describe the problem you want solved before the solution you have in mind.
- Code. Read `CONTRIBUTING` first; it explains the project layout, the checks a change must pass and how to propose it.
- Accessibility. Tell us about anything that is hard to use with a keyboard, a screen reader, magnification or reduced motion. See the [accessibility statement](/accessibility/).

If you are not sure where something belongs, write to {{contactEmail}}.

## Security reporting

Please do not describe a security problem in a public issue or discussion. Follow the instructions in `SECURITY` in the repository, or write privately to {{contactEmail}}, and allow time for a repair before you publish the details.

## Repository documents

These documents are kept in the root of the repository.

{{repoFiles}}
