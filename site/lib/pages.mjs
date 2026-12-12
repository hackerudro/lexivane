// Static pages: home, Markdown content pages, pathways, word of the day, 404, offline.
import fs from 'node:fs'
import path from 'node:path'
import { marked } from 'marked'
import { SITE, NOT_SET, esc, extLink, cap, num, plural, slugify } from './core.mjs'
import { EX_KEYS, EX_LABEL, levelLine } from './data.mjs'
import { familySvg, familyGraph } from './graph.mjs'
import { ICON, NON_AFFILIATION, mark } from './layout.mjs'
import { projectTokens } from './project.mjs'

const NAME = 'Lexivane'
const HOME = { name: 'Home', href: '/' }
const DEMO_FAMILIES = ['create', 'analyze', 'decide', 'sustain', 'communicate']
const HERO_FAMILY = 'connect'
const HOME_FAQ = ['Is it really free?', 'Do I need an account?', 'Where is my progress stored?', 'Does Lexivane guarantee an IELTS band?', 'How many words are there?', 'How accurate is the content?']

// ----- Markdown content -----
function frontMatter(src) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(src)
  if (!m) return { meta: {}, body: src }
  const meta = {}
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z]+):\s*(.*)$/.exec(line)
    if (!kv) continue
    let v = kv[2].trim()
    if (/^".*"$/.test(v) || /^'.*'$/.test(v)) v = v.slice(1, -1)
    meta[kv[1]] = v === 'true' ? true : v === 'false' ? false : v
  }
  return { meta, body: src.slice(m[0].length) }
}

const stripTags = (html) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim()

export function loadContent({ cfg, data, warn }) {
  const dir = path.join(SITE, 'content')
  const project = projectTokens({ cfg, warn })
  const tokens = {
    operator: cfg.operator ? esc(cfg.operator) : `<mark class="unset">${NOT_SET.operator}</mark>`,
    contactEmail: cfg.contactEmail ? `<a href="mailto:${esc(cfg.contactEmail)}">${esc(cfg.contactEmail)}</a>` : `<mark class="unset">${NOT_SET.contactEmail}</mark>`,
    siteUrl: cfg.siteUrl ? `<a href="${esc(cfg.siteUrl)}/">${esc(cfg.siteUrl.replace(/^https?:\/\//, ''))}</a>` : `<mark class="unset">${NOT_SET.siteUrl}</mark>`,
    families: num(data.stats.families),
    words: num(data.stats.words),
    wordPages: num(data.stats.wordPages),
    bandCount: num(data.bands.length),
    topTarget: num(Math.max(0, ...data.bands.map((b) => b.target))),
    ...project.inline,
  }
  // tokens that stand alone in a paragraph and are replaced by a block of HTML
  const blocks = project.block
  const pages = new Map()
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort()) {
    const { meta, body } = frontMatter(fs.readFileSync(path.join(dir, file), 'utf8'))
    const id = file.replace(/\.md$/, '')
    if (!meta.title || !meta.description) warn(`site/content/${file} has no title or description in its front matter.`)
    const hasUpdatedLine = body.includes('{{updated}}')
    // placeholders pass through Markdown as inert markers and are filled in afterwards
    const marked1 = body.replace(/\{\{(\w+)\}\}/g, (all, key) => (key === 'updated' ? String(meta.updated || '') : key in tokens || key in blocks ? `@@${key}@@` : all))
    let html = marked.parse(marked1, { gfm: true })
    html = html.replace(/<p>@@(\w+)@@<\/p>/g, (all, key) => blocks[key] ?? all)
    html = html.replace(/@@(\w+)@@/g, (all, key) => tokens[key] ?? blocks[key] ?? all)
    const left = /\{\{\w+\}\}/.exec(html)
    if (left) warn(`site/content/${file}: unknown placeholder ${left[0]} was left as it is.`)
    // heading anchors and the "on this page" list
    const used = new Set()
    const toc = []
    html = html.replace(/<h([23])>([\s\S]*?)<\/h\1>/g, (all, level, inner) => {
      let hid = slugify(stripTags(inner)) || 'section'
      for (let i = 2; used.has(hid); i++) hid = `${slugify(stripTags(inner))}-${i}`
      used.add(hid)
      if (level === '2') toc.push({ id: hid, text: stripTags(inner) })
      return `<h${level} id="${hid}">${inner}</h${level}>`
    })
    html = html.replace(/<table>/g, '<div class="table-wrap"><table class="data">').replace(/<\/table>/g, '</table></div>')
    // questions for the FAQ structured data: every "### Question?" with the text that follows it
    const faq = []
    const re = /<h3 id="[^"]*">([\s\S]*?)<\/h3>([\s\S]*?)(?=<h[23]|$)/g
    for (let m; (m = re.exec(html)); ) if (/\?\s*$/.test(stripTags(m[1]))) faq.push({ q: stripTags(m[1]), html: m[2].trim(), text: stripTags(m[2]) })
    pages.set(id, { id, meta, html, toc, faq, hasUpdatedLine })
  }
  return pages
}

export function buildPages({ data, out, layout, cfg, content, warn, today }) {
  const { render, abs } = layout
  const { wordHref, findSurface, stats } = data
  const hl = (sentence, m) => {
    const hit = findSurface(sentence, m)
    return hit ? `${esc(sentence.slice(0, hit.start))}<b>${esc(hit.text)}</b>${esc(sentence.slice(hit.end))}` : esc(sentence)
  }
  const bn = (text, tag = 'span') => (text ? `<${tag} class="bn" lang="bn">${esc(text)}</${tag}>` : '')
  const bnToggle = `<label class="bn-toggle"><input type="checkbox" data-bn-toggle><span>Show Bengali meanings</span></label>`
  const pron = (m) => `<span class="ipa" title="Pronunciation (IPA)">${esc(m.ipa)}</span>${m.say ? `<span class="say" title="Respelling, stressed syllable in capitals">${esc(m.say)}</span>` : ''}`
  const more = (href, text) => `<a class="more" href="${href}">${esc(text)}${ICON.arrow}</a>`
  const multiHash = (m) => (data.pageBySlug.get(m.slug)?.entries.length > 1 ? `#${m.pos}` : '')
  const nodeHref = (n) => `/words/${slugify(n.word)}/${multiHash({ slug: slugify(n.word), pos: n.pos })}`

  // =====================================================================
  // Markdown pages
  // =====================================================================
  for (const page of content.values()) {
    const urlPath = `/${page.id}/`
    const draft = page.meta.legalDraft === true && !cfg.legalReviewed
    const isFaq = page.id === 'faq'
    // metaTitle: the browser-tab title when it should differ from the heading; crumb: the breadcrumb name
    const tabTitle = page.meta.metaTitle || page.meta.title
    const jsonld = []
    if (isFaq && page.faq.length) {
      jsonld.push({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: page.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.text } })) })
    }
    const body = `<article class="wrap doc">
${draft ? '<p class="draft-banner" role="note"><strong>Draft: not yet reviewed by a lawyer.</strong> This page describes how the software works today. It is not legal advice and is not final.</p>' : ''}
<header class="page-head"><div><h1>${esc(page.meta.title)}</h1>${page.hasUpdatedLine || !page.meta.updated ? '' : `<p class="entry-meta"><span class="level">Updated <time datetime="${esc(page.meta.updated)}">${esc(page.meta.updated)}</time></span></p>`}</div></header>
<div class="doc-grid">
<div class="prose">
${page.html}
</div>
${page.toc.length > 2 ? `<nav class="toc" aria-label="On this page"><h2>On this page</h2><ol>${page.toc.map((t) => `<li><a href="#${t.id}">${esc(t.text)}</a></li>`).join('')}</ol></nav>` : ''}
</div>
</article>`
    out.page('content', urlPath, render({
      path: urlPath,
      title: `${tabTitle}${/Lexivane/.test(tabTitle) ? '' : ` | ${NAME}`}`,
      description: page.meta.description || '',
      body, crumbs: [HOME, { name: page.meta.crumb || page.meta.title, href: urlPath }], jsonld, noindex: draft, ogType: 'article',
    }), { noindex: draft, lastmod: page.meta.updated })
  }

  // =====================================================================
  // Home
  // =====================================================================
  {
    const heroFam = data.famById.get(HERO_FAMILY) || data.families[0]
    const demo = DEMO_FAMILIES.map((id) => data.famById.get(id)).filter(Boolean)
    if (demo.length < DEMO_FAMILIES.length) warn(`Home demonstration: ${DEMO_FAMILIES.filter((id) => !data.famById.has(id)).join(', ')} not found in the library; showing ${demo.length} families.`)
    const stages = data.stages
    const how = content.get('how-it-works')
    const faqPage = content.get('faq')
    let faq = HOME_FAQ.map((q) => faqPage?.faq.find((f) => f.q === q)).filter(Boolean)
    if (faqPage && faq.length < 6) faq = [...faq, ...faqPage.faq.filter((f) => !faq.includes(f))].slice(0, 6)

    const heroGraph =
      familySvg(heroFam, { width: 600, height: 400, hrefOf: nodeHref, relatedHref: wordHref, className: 'fg-wide' }) +
      familySvg(heroFam, { width: 348, height: 440, hrefOf: nodeHref, relatedHref: wordHref, className: 'fg-narrow' })

    const demoHtml = demo.map((fam) => {
      const base = fam.baseMember
      const opts = { hrefOf: nodeHref, relatedHref: wordHref, selected: base.key }
      return `<div class="demo-panel" data-family="${esc(fam.id)}">
<div class="graph">${familyGraph(fam, { ...opts, width: 700, height: 440 })}</div>
<div class="demo-side">
<ol class="demo-list" aria-live="polite">${fam.members.map((m) => `<li data-key="${esc(m.key)}"${m === base ? ' class="is-on"' : ''}>
<h3><a href="${m.href}${multiHash(m)}">${esc(m.word)}</a><span class="pos">${esc(m.pos)}</span></h3>
<p class="entry-meta">${pron(m)}<span class="level">${esc(levelLine(m.cefr))}</span></p>
<p class="def-sm">${esc(m.def)}</p>
<p class="ex">${hl(m.ex.everyday || m.ex.professional || '', m)}</p>
</li>`).join('')}</ol>
<div class="demo-relation"><p class="side-label">How the family fits together</p><p>${esc(fam.relation || '')}</p></div>
<p class="demo-foot"><button type="button" class="link-btn js-only" data-demo-all aria-pressed="false">Show all ${num(fam.members.length)} words</button>${more(fam.href, `The ${fam.base} family`)}</p>
</div>
</div>`
    }).join('\n')

    // method: four steps, summarised from site/content/how-it-works.md
    const steps = [
      ['One word family at a time', 'Each lesson covers one family: a base word plus its real related forms. One piece of effort gives you several usable words.'],
      ['Learning in context', 'Every entry has example sentences from everyday, professional and academic settings, the collocations it appears with, and the mistakes to avoid.'],
      ['Active recall', 'Exercises ask you to retrieve the answer from memory. Your answers, not the time you spend looking at a page, count towards mastery.'],
      ['Spaced revision', 'Studied words come back for revision at growing intervals, from 10 minutes to 90 days. The intervals are adjustable.'],
    ]
    if (how) for (const [title] of steps) if (!how.toc.some((t) => t.text === title)) warn(`Home method step "${title}" is no longer a heading in how-it-works.md; check the home page summary.`)

    // interface previews, built from real entries
    const pv = data.famById.get('sustain') || demo[0]
    const pvWord = pv.members.find((m) => m.word === 'sustainable') || pv.members[1] || pv.baseMember
    const pvFam = data.famById.get('decide') || demo[0]
    const sample = [4, 3, 3, 2, 1, 0] // sample stage per row, for illustration only
    const meter = (n) => `<span class="meter" role="img" aria-label="Stage ${n} of 5">${[1, 2, 3, 4, 5].map((i) => `<i${i <= n ? ` class="on s${n}"` : ''}></i>`).join('')}</span>`
    const stageName = (n) => (n ? stages.STAGE_LABEL[stages.STAGES[n - 1]] : 'Not started')
    const roadStages = data.roadmap.stages || []

    const body = `<section class="hero">
<div class="wrap hero-grid">
<div class="hero-copy">
<p class="hero-kicker">A connected approach to English vocabulary mastery</p>
<h1>Learn beyond words.</h1>
<p class="hero-sub">Master English vocabulary by understanding how words connect, transform and work together. Build your personalized learning journey with word families, intelligent revision and real-world practice — completely free.</p>
<div class="actions"><a class="btn btn-primary btn-lg" href="/app/">Start Learning Free</a><a class="btn btn-secondary btn-lg" href="/vocabulary/" data-explore-count="${stats.words}">Explore ${num(stats.words)} Words</a></div>
<ul class="hero-facts"><li>Free and open source</li><li>No advertisements</li><li>No account needed</li></ul>
</div>
<figure class="graph-panel hero-graph">
<div class="graph">${heroGraph}</div>
<figcaption><span>The <i>${esc(heroFam.base)}</i> family: ${plural(heroFam.members.length, 'word')} from one base word.</span>${more(heroFam.href, 'Open the family')}</figcaption>
</figure>
</div>
</section>

<section class="section" aria-labelledby="h-demo">
<div class="wrap">
<div class="section-head"><h2 id="h-demo">Explore a family</h2><p>Choose a base word, then select any word in the graph to see what it means and how it is used.</p></div>
<div class="demo" data-demo>
<fieldset class="demo-switch"><legend>Word family</legend>${demo.map((fam, i) => `<label><input type="radio" name="demo-family" value="${esc(fam.id)}"${i === 0 ? ' checked' : ''}><span>${esc(fam.base)}</span></label>`).join('')}</fieldset>
${demoHtml}
</div>
</div>
</section>

<section class="section section-tight" aria-labelledby="h-stats">
<div class="wrap">
<h2 id="h-stats" class="sr">The library in numbers</h2>
<dl class="stat-row">
<div><dt>Word families</dt><dd>${num(stats.families)}</dd></div>
<div><dt>Words</dt><dd>${num(stats.words)}</dd></div>
<div><dt>Example sentences</dt><dd>${num(stats.examples)}</dd></div>
<div><dt>Collocations</dt><dd>${num(stats.collocations)}</dd></div>
</dl>
<p class="fine stat-note">Counted from the vocabulary database when this site was built. Content version ${esc(data.contentVersion.version)}.</p>
</div>
</section>

<section class="section" aria-labelledby="h-free">
<div class="wrap">
<div class="section-head"><h2 id="h-free">Free, open source, no advertisements</h2><p>What those words mean here, stated plainly.</p></div>
<dl class="plain-facts">
<div><dt>Free</dt><dd>Every lesson, exercise and pathway is free. There is no premium tier and nothing is locked. <a href="/support/">Voluntary support</a> never unlocks anything.</dd></div>
<div><dt>No account needed</dt><dd>You can use the whole workspace as a guest. Your progress stays in your own browser unless you choose to sign in, where this site offers sign-in.</dd></div>
<div><dt>Open source</dt><dd>${cfg.repoUrl ? `The source code is public in the ${extLink(cfg.repoUrl, 'repository')}.` : 'The application code is written to be published under the MIT licence. The public repository address has not been configured for this site yet.'} <a href="/open-source/">What is open</a></dd></div>
<div><dt>No advertisements</dt><dd>There is no advertising and there are no advertising trackers, on these pages or in the workspace. <a href="/privacy/">Privacy</a></dd></div>
</dl>
</div>
</section>

<section class="section" aria-labelledby="h-method">
<div class="wrap split">
<div class="split-head"><h2 id="h-method">The method</h2><p>Four ideas, applied to every word. Mastery is earned by correct answers over time, never by viewing a page.</p>${more('/how-it-works/', 'How it works in detail')}</div>
<ol class="steps">${steps.map(([t, d], i) => `<li><span class="step-n" aria-hidden="true">${String(i + 1).padStart(2, '0')}</span><div><h3>${t}</h3><p>${d}</p></div></li>`).join('')}</ol>
</div>
</section>

<section class="section" aria-labelledby="h-paths">
<div class="wrap split">
<div class="split-head"><h2 id="h-paths">Pathways</h2><p>${cap(numberWord(data.lists.length))} selections from the same library, for different goals. Each is our own selection, not an official word list.</p>${more('/pathways/', 'All pathways and exam topics')}</div>
<ul class="path-table">${data.lists.map((l) => `<li><a href="${l.href}"><span class="path-name">${esc(l.name)}</span><span class="path-note">${esc(l.note)}</span><span class="path-count">${num(l.families.length)}<small>families</small></span></a></li>`).join('')}</ul>
</div>
</section>

${data.bands.length && roadStages.length ? `<section class="section" aria-labelledby="h-ielts">
<div class="wrap split">
<div class="split-head"><h2 id="h-ielts">IELTS roadmap</h2><p>${cap(numberWord(data.bands.length))} band pathways and a study roadmap in ${numberWord(roadStages.length)} stages. It is our own planning guide, and it promises no score.</p>${more('/ielts/', 'See the IELTS roadmap')}</div>
<div class="teaser">
<ol class="stage-strip">${roadStages.map((s, i) => `<li><span class="step-n" aria-hidden="true">${String(i + 1).padStart(2, '0')}</span><a href="/ielts/roadmap/#${esc(s.id)}">${esc(s.title)}</a></li>`).join('')}</ol>
<div class="band-strip"><p class="side-label" id="h-band-strip">Band pathways</p><ul aria-labelledby="h-band-strip">${data.bands.map((b) => `<li><a href="${b.href}" aria-label="Band ${esc(b.label)} pathway">${esc(b.label)}</a></li>`).join('')}</ul></div>
<p class="fine">${NON_AFFILIATION}</p>
</div>
</div>
</section>

` : ''}<section class="section" aria-labelledby="h-preview">
<div class="wrap">
<div class="section-head"><h2 id="h-preview">Inside the workspace</h2><p>Three views from the learning workspace, rebuilt here from real entries in the library.</p></div>
<div class="previews">
<div class="preview-col">
<figure class="preview">
<div class="pv pv-card">
<div class="pv-bar"><span>Review</span><span>Definition to word</span></div>
<p class="pv-prompt">${esc(pvWord.def)}</p>
<div class="pv-answer"><p class="pv-word">${esc(pvWord.word)}<span class="pos">${esc(pvWord.pos)}</span></p><p class="entry-meta">${pron(pvWord)}</p><p class="ex">${hl(pvWord.ex.writing || pvWord.ex.everyday || '', pvWord)}</p></div>
<div class="pv-grades">${stages.GRADES.map((g) => `<span><kbd>${esc(g.key)}</kbd>${esc(g.label)}</span>`).join('')}</div>
</div>
<figcaption>Preview of a review card, built from the entry for <a href="${pvWord.href}">${esc(pvWord.word)}</a>. You recall the word, check it, and rate your own answer; the rating sets the next revision.</figcaption>
</figure>
<figure class="preview">
<div class="pv pv-rows">
<div class="pv-bar"><span>${esc(pvFam.base)} family</span><span>${plural(pvFam.members.length, 'word')}</span></div>
<ul>${pvFam.members.map((m, i) => `<li><span class="pv-w">${esc(m.word)}<span class="pos">${esc(m.pos)}</span></span>${meter(sample[i % sample.length])}<span class="pv-stage">${esc(stageName(sample[i % sample.length]))}</span></li>`).join('')}</ul>
</div>
<figcaption>Preview of a family in the workspace, using the real <a href="${pvFam.href}">${esc(pvFam.base)}</a> family. The stages shown are sample values, not anyone's progress.</figcaption>
</figure>
</div>
<figure class="preview">
<div class="pv pv-ladder">
<div class="pv-bar"><span>Mastery stages</span><span>1 to 5</span></div>
<ol>${stages.STAGES.map((s, i) => `<li><span class="stage-n s${i + 1}">${i + 1}</span><div><p class="stage-name">${esc(stages.STAGE_LABEL[s])}</p><p class="stage-note">${esc(stages.STAGE_NOTE[s])}</p></div></li>`).join('')}</ol>
</div>
<figcaption>The five mastery stages, as the workspace describes them. Recognising a word and producing it yourself are tracked separately.</figcaption>
</figure>
</div>
</div>
</section>

${faq.length ? `<section class="section" aria-labelledby="h-faq">
<div class="wrap split">
<div class="split-head"><h2 id="h-faq">Questions</h2><p>Short answers about cost, accounts, storage, exams and accuracy.</p>${more('/faq/', 'All questions and answers')}</div>
<div class="faq">${faq.map((f, i) => `<details${i === 0 ? ' open' : ''}><summary><h3>${esc(f.q)}</h3></summary><div class="faq-a">${f.html}</div></details>`).join('')}</div>
</div>
</section>` : ''}

<section class="section cta" aria-labelledby="h-cta">
<div class="wrap">
<div class="cta-panel">
${mark('cta-mark')}
<h2 id="h-cta">One word. An entire family. Endless possibilities.</h2>
<p>Start with a single family. It is free, no account is needed, and your progress stays in your own browser.</p>
<div class="actions"><a class="btn btn-primary btn-lg" href="/app/">Start Learning Free</a><a class="btn btn-secondary btn-lg" href="/how-it-works/">See how it works</a></div>
</div>
</div>
</section>`

    const description = 'Master English vocabulary by understanding how words connect, transform and work together: word families, intelligent revision and real-world practice. Free.'
    const website = { '@context': 'https://schema.org', '@type': 'WebSite', name: NAME, description: 'An English vocabulary platform built around word families.', inLanguage: 'en', ...(cfg.siteUrl ? { url: `${cfg.siteUrl}/` } : {}) }
    out.page('home', '/', render({ path: '/', title: `${NAME}: English vocabulary through word families`, description, body, jsonld: [website] }), { lastmod: data.contentVersion.date })
  }

  // =====================================================================
  // /pathways/
  // =====================================================================
  {
    const urlPath = '/pathways/'
    const body = `<div class="wrap index">
<header class="page-head"><div><p class="kicker">Library</p><h1>Pathways</h1><p class="lead">A pathway is a selection of word families for one goal. All ${num(data.lists.length)} draw on the same library of ${num(stats.families)} families, so a family can belong to several.</p></div><a class="btn btn-primary" href="/app/#pathways">Choose a pathway</a></header>
<p class="fine list-note">The pathway names describe our own selections. They are not any publisher's or exam board's official list, and the levels are editorial estimates.</p>
<ul class="rows path-rows">${data.lists.map((l) => `<li><div class="row-main"><a class="row-title" href="${l.href}">${esc(l.name)}</a><span class="row-text">${esc(l.note)}</span><span class="row-words">Starts with ${l.families.slice(0, 5).map((f) => `<a href="${f.href}">${esc(f.base)}</a>`).join(', ')}</span></div><span class="row-meta">${plural(l.families.length, 'family', 'families')}<br>${plural(l.words, 'word')}</span></li>`).join('')}</ul>
<section class="index-section" aria-labelledby="h-exam">
<h2 id="h-exam">Exam topics</h2>
<p class="lead-sm">Topic vocabulary, collocations and practice questions for ${num(data.topics.length)} themes that are common in speaking and writing tasks in exams such as IELTS.</p>
<p class="callout">${NON_AFFILIATION}</p>
<ul class="letter-grid topic-grid">${data.topics.map((t) => `<li><a href="${t.href}"><span class="letter">${esc(t.name)}</span><span class="count">${plural(t.families.length, 'family', 'families')}</span></a></li>`).join('')}</ul>
</section>
</div>`
    out.page('pathways', urlPath, render({
      path: urlPath, title: `Vocabulary pathways and exam topics | ${NAME}`,
      description: `${num(data.lists.length)} vocabulary pathways, from everyday essentials to academic and business English, and ${num(data.topics.length)} exam topics, each with real family and word counts.`,
      body, crumbs: [HOME, { name: 'Pathways', href: urlPath }],
      jsonld: [{ '@context': 'https://schema.org', '@type': 'ItemList', name: 'Vocabulary pathways', numberOfItems: data.lists.length, itemListElement: data.lists.map((l, i) => ({ '@type': 'ListItem', position: i + 1, name: l.name, url: abs(l.href) })) }],
    }), { lastmod: data.contentVersion.date })
  }

  // =====================================================================
  // /word-of-the-day/
  // =====================================================================
  let wotdJson = []
  if (data.wotd.length) {
    const urlPath = '/word-of-the-day/'
    const list = data.wotd
    const dayNumber = Math.floor(today.getTime() / 86400000)
    const index = dayNumber % list.length
    const m = list[index]
    const fam = data.famById.get(m.famId)
    const iso = today.toISOString().slice(0, 10)
    const longDate = today.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    wotdJson = list.map((x) => ({
      w: x.word, p: x.pos, i: x.ipa, s: x.say || '', l: x.cefr || '', d: x.def, b: x.bn || '', f: x.famId, u: x.slug,
      e: EX_KEYS.map((k) => { const hit = findSurface(x.ex[k], x); return [x.ex[k], hit ? hit.start : -1, hit ? hit.end : -1] }),
    }))
    const body = `<article class="wrap wotd" data-wotd data-index="${index}" data-count="${list.length}">
<header class="page-head"><div><p class="kicker"><time data-f="date" datetime="${iso}">${longDate}</time></p><h1>Word of the day</h1><p class="lead">One base word a day, with its meaning and four examples. Every visitor sees the same word on the same date.</p></div>${bnToggle}</header>
<div class="entry-grid">
<div class="entry-main">
<section class="wotd-card" aria-live="polite">
<h2 class="wotd-word"><a data-f="link" href="${m.href}"><span data-f="word">${esc(m.word)}</span></a><span class="h-pos" data-f="pos">${esc(m.pos)}</span></h2>
<p class="entry-meta"><span class="ipa" data-f="ipa" title="Pronunciation (IPA)">${esc(m.ipa)}</span><span class="say" data-f="say" title="Respelling, stressed syllable in capitals">${esc(m.say || '')}</span><span class="level" data-f="level">${esc(levelLine(m.cefr))}</span></p>
<p class="def" data-f="def">${esc(m.def)}</p>
<p class="bn" lang="bn" data-f="bn">${esc(m.bn || '')}</p>
<h3>Examples in context</h3>
<dl class="examples">${EX_KEYS.map((k, i) => `<div><dt>${EX_LABEL[k]}</dt><dd data-f="ex${i}">${hl(m.ex[k], m)}</dd></div>`).join('')}</dl>
</section>
</div>
<aside class="entry-side" aria-label="Go further">
<section class="side-block"><h2>Go further</h2><ul class="tag-list tag-list-col"><li><a data-f="link2" href="${m.href}">Full entry with collocations and grammar</a></li><li><a data-f="family" href="${fam.href}">The whole word family</a></li></ul><a class="btn btn-primary btn-block" data-f="practise" href="/app/#family-${esc(fam.id)}">Practise this word</a></section>
<section class="side-block"><h2>How the word is chosen</h2><p class="fine">The word comes from a fixed list of ${num(list.length)} base words that have all four example sentences. The day number (counted in UTC) picks the position in the list, so everyone sees the same word on the same day and the choice is not personalised.</p></section>
<section class="side-block side-status"><h2>Accuracy</h2><p class="fine">Entries are original text written for Lexivane and are not yet editor-reviewed. The full entry shows its review status. <a href="/contact/">Report a problem</a></p></section>
</aside>
</div>
</article>`
    out.page('word-of-the-day', urlPath, render({
      path: urlPath, title: `Word of the day | ${NAME}`,
      description: 'One English base word every day, with its pronunciation, a plain definition and four example sentences. The same word for every visitor on the same date.',
      body, crumbs: [HOME, { name: 'Word of the day', href: urlPath }],
    }), { lastmod: iso })
  } else {
    warn('No word-of-the-day candidates were found; /word-of-the-day/ was not built.')
  }

  // =====================================================================
  // 404 and offline
  // =====================================================================
  const simple = (h1, text, links) => `<div class="wrap simple">
<h1>${h1}</h1>
<p class="lead">${text}</p>
<ul class="rows">${links.map(([h, t, d]) => `<li><div class="row-main"><a class="row-title" href="${h}">${t}</a></div><span class="row-meta">${d}</span></li>`).join('')}</ul>
</div>`
  out.page('system', '/404.html', render({
    path: '/404.html', title: `Page not found | ${NAME}`, description: 'This address does not match any page on Lexivane. Use the links to find a word, a word family or the learning workspace.',
    body: simple('Page not found', 'This address does not match any page. The word may be spelled differently, or the page may have moved.', [['/vocabulary/', 'Explore vocabulary', 'Find a word by letter or by search'], ['/families/', 'Word families', 'All families from A to Z'], ['/', 'Home', 'Start again from the front page'], ['/app/', 'Learning workspace', 'Lessons, practice and revision']]),
    noindex: true, noCanonical: true,
  }), { noindex: true })
  out.page('system', '/offline/', render({
    path: '/offline/', title: `You are offline | ${NAME}`, description: 'This Lexivane page has not been saved on your device yet. The learning workspace and pages you have already opened still work without a connection.',
    body: simple('You are offline', 'This page has not been saved on this device yet. Pages you have already opened still work, and so does the learning workspace once it has been opened online.', [['/app/', 'Learning workspace', 'Opens without a connection'], ['/', 'Home', 'Saved when you first visited']]),
    noindex: true,
  }), { noindex: true })

  return { wotdJson }
}

function numberWord(n) {
  return ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'][n] || String(n)
}

