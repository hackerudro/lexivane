<p align="center">
  <a href="https://lexivane.app">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="public/brand/logo-dark.svg">
      <img src="public/brand/logo.svg" alt="Lexivane" width="340">
    </picture>
  </a>
</p>

<h3 align="center">Learn beyond words.</h3>

<p align="center">
  A free, offline English vocabulary trainer built around word families.<br>
  8,021 entries in 2,071 word families, with practice for IELTS and everyday English.
</p>

<p align="center">
  <a href="https://github.com/hackerudro/lexivane/releases/latest/download/Lexivane.zip"><b>Download Lexivane</b></a>
  &nbsp;·&nbsp;
  <a href="https://lexivane.app">Website</a>
  &nbsp;·&nbsp;
  <a href="#how-to-use-it">How to use it</a>
  &nbsp;·&nbsp;
  <a href="#languages">Languages</a>
  &nbsp;·&nbsp;
  <a href="https://hackerudro.github.io/support/">Support me</a>
</p>

<p align="center">
  <img alt="Free forever" src="https://img.shields.io/badge/price-free%20forever-5267EF">
  <img alt="Works offline" src="https://img.shields.io/badge/works-offline-5267EF">
  <img alt="No account needed" src="https://img.shields.io/badge/account-not%20needed-5267EF">
  <img alt="MIT licence" src="https://img.shields.io/badge/code-MIT-101725">
</p>

<img src="docs/screenshots/family-map.png" alt="A word family in Lexivane: the base word analyze with analysis, analyst, analytical and analytically drawn as a map" width="100%">

## What Lexivane is

Most word lists teach one word at a time. Lexivane teaches a **word family**: one base word and every common form built from it, such as *analyze, analysis, analyst, analytical, analytically*. You see how the forms differ, practise each one, and review it just before you would forget it.

- **Free forever.** No price, no advertisements, no locked content.
- **Works offline.** It is one file that opens in your browser. Nothing is installed.
- **No account.** Your progress stays in your own browser, on your own device.
- **Built for IELTS and for real use.** Study plans for target bands 5.0 to 9.0, exam phrases, reading passages, speaking and writing practice.
- **Made for many languages.** Lexivane explains words in the learner's own language. Bengali meanings are included today, and [more languages are planned](#languages).

## Download and install

1. **[Download Lexivane.zip](https://github.com/hackerudro/lexivane/releases/latest/download/Lexivane.zip)** (about 5 MB).
2. **Unzip it** anywhere you like, for example on your Desktop.
3. **Double-click `Lexivane.html`.** It opens in your browser and is ready to use.

That is the whole installation. It runs on Windows, macOS and Linux in Chrome, Edge, Firefox or Safari, with no internet connection.

> **Keep your progress safe.** Progress is saved in the browser you use, on that device. Always open Lexivane in the same browser, keep the file in the same place, and make a backup file now and then from **Settings**. To move to another computer, make a backup there and restore it on the new one.

## How to use it

### 1. Start

Open the file and choose **Start learning**. A few short questions about your goal, level and daily time build your study plan. You can skip them and change every answer later.

<img src="docs/screenshots/setup-goals.png" alt="The set-up screen asks what you are learning English for" width="100%">

### 2. Learn one word family a day

**Home** shows what to do next. A lesson takes about four minutes: the base word, each form, how the forms differ, examples, and a short check at the end.

<img src="docs/screenshots/home.png" alt="The home screen with the first lesson and suggested word families" width="100%">

<img src="docs/screenshots/lesson.png" alt="A lesson showing the family of the word analyze" width="100%">

### 3. Review at the right time

Words you have studied come back in **Review** just before you would forget them. Words you get wrong return sooner; words you know well wait longer.

### 4. Practise in six ways

**Practice** lists six kinds of exercise: sentences, word parts, reading, speaking, exam phrases and tests. Pick any one. Nothing has to be done in order.

<img src="docs/screenshots/practice.png" alt="The practice page with six ways to practise" width="100%">

### 5. Browse the whole library

**Library** holds every word family and every word, with filters for level, topic and part of speech. Nothing is locked by your study plan.

<img src="docs/screenshots/all-words.png" alt="The list of all words with filters" width="100%">

### 6. Follow your roadmap

**Roadmap** shows six stages from your first families to confident use, measured from your own answers.

<img src="docs/screenshots/roadmap.png" alt="The six-stage roadmap" width="100%">

<p align="center">
  <img src="docs/screenshots/phone-home.png" alt="Lexivane on a phone: home" width="270">
  &nbsp;&nbsp;
  <img src="docs/screenshots/phone-family.png" alt="Lexivane on a phone: a word family" width="270">
</p>

## Languages

Lexivane teaches English, and it is built to explain each word in your own language. A language is one extra field on every entry, so a fluent speaker can add one without changing the app.

| Language | | Status |
|---|---|---|
| English | English | App language |
| বাংলা | Bengali | Meanings included |
| हिन्दी | Hindi | Planned |
| العربية | Arabic | Planned |
| Español | Spanish | Planned |
| Français | French | Planned |
| Português | Portuguese | Planned |
| 中文 | Chinese | Planned |
| 日本語 | Japanese | Planned |
| 한국어 | Korean | Planned |
| Deutsch | German | Planned |

"Planned" means not available yet. A language is added only when a fluent speaker has written and checked it. The Bengali meanings are not yet verified by a human translator.

**Do you speak one of these, or another language?** See [Improving translations](CONTRIBUTING.md#improving-translations) and open an issue to start.

## Good to know

- **Review status.** Every entry is original text written for Lexivane. The entries have been checked by automated tools, and no entry has been reviewed by a human editor yet. Each entry shows its review status, and you can report a mistake from any word.
- **Levels are estimates.** The level shown on a word is Lexivane's own editorial estimate, not an official CEFR rating.
- **No promises about scores.** Lexivane gives no IELTS band scores, and learning vocabulary alone cannot guarantee any result.
- **Independent.** Lexivane is not affiliated with or endorsed by IELTS, Cambridge, Oxford or any exam board or publisher.
- **Pronunciation audio** uses the voices installed on your device.

## For developers

```
npm install
npm run dev            # the app with live reload
npm run build:single   # writes Lexivane.html, the file published in each release
npm run check          # validation, tests and a full build
```

Lexivane is plain React and Vite, with the vocabulary as JSON files in `src/data/families/`. See **[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)** for the commands, the project layout and how learning is measured, **[CONTRIBUTING.md](CONTRIBUTING.md)** for how to report a mistake or add vocabulary, and **[CHANGELOG.md](CHANGELOG.md)** for what changed.

## Licence

- **Code:** MIT ([LICENSE](LICENSE)).
- **Educational content** (vocabulary entries, reading passages, language sets): offered under CC BY 4.0, described in [CONTENT_LICENSE.md](CONTENT_LICENSE.md).
- **Third-party material** (fonts, libraries): [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- The name "Lexivane" and the logo are not covered by either licence.

## Author

Lexivane is built and maintained by **Golam Morshed**.

[Website](https://lexivane.app) · [Support me](https://hackerudro.github.io/support/)

**Follow me:** [LinkedIn](https://www.linkedin.com/in/mordoc/) · [X (Twitter)](https://x.com/pr0phet_s) · [Facebook](https://www.facebook.com/MJOLNlR/) · [GitHub](https://github.com/hackerudro)

If Lexivane helps you, a star on this repository helps other learners find it.
