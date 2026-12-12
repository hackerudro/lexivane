// Vocabulary pages: words, families, comparisons, affixes, pathways, exam topics,
// the explorer and the family index.
import { esc, cap, clip, fitTitle, list, num, plural, slugify } from './core.mjs'
import { EX_KEYS, EX_LABEL, POS_ORDER, reviewLine, levelLine } from './data.mjs'
import { familyGraph } from './graph.mjs'
import { ICON, NON_AFFILIATION } from './layout.mjs'

const SITE = 'Lexivane'
const PER_PAGE = 60
// words on one /vocabulary/<letter>/ page; a longer letter is split into pages of even length
const LETTER_PAGE = 400
const LETTERS = 'abcdefghijklmnopqrstuvwxyz'.split('')

export function buildVocab({ data, out, layout }) {
  const { render, redirect, abs } = layout
  const { wordHref, findSurface } = data
  const HOME = { name: 'Home', href: '/' }
  const VOCAB = { name: 'Vocabulary', href: '/vocabulary/' }

  // ----- small shared pieces -----
  const wlink = (word, text = word) => {
    const href = wordHref(word)
    return href ? `<a href="${href}">${esc(text)}</a>` : esc(text)
  }
  const bn = (text, tag = 'span') => (text ? `<${tag} class="bn" lang="bn">${esc(text)}</${tag}>` : '')
  const bnToggle = `<label class="bn-toggle"><input type="checkbox" data-bn-toggle><span>Show Bengali meanings</span></label>`
  const hl = (sentence, m) => {
    const hit = findSurface(sentence, m)
    if (!hit) return esc(sentence)
    return `${esc(sentence.slice(0, hit.start))}<b>${esc(hit.text)}</b>${esc(sentence.slice(hit.end))}`
  }
  const status = (fam) => `<p class="status"><span class="status-dot" aria-hidden="true"></span>${esc(reviewLine(fam))}. <a href="/contact/">Report a problem</a></p>`
  const pron = (m) => `<span class="ipa" title="Pronunciation (IPA)">${esc(m.ipa)}</span>${m.say ? `<span class="say" title="Respelling, stressed syllable in capitals">${esc(m.say)}</span>` : ''}`
  const posTag = (pos) => `<span class="pos">${esc(pos)}</span>`
  const more = (href, text) => `<a class="more" href="${href}">${esc(text)}${ICON.arrow}</a>`
  const lettersNav = (base, counts, current, label) =>
    `<nav class="letters" aria-label="${label}"><ul>${LETTERS.map((l) => (counts[l] ? `<li><a href="${base}${l}/"${l === current ? ' aria-current="page"' : ''}>${l.toUpperCase()}</a></li>` : `<li><span aria-hidden="true">${l.toUpperCase()}</span></li>`)).join('')}</ul></nav>`
  const itemList = (name, urls) => ({ '@context': 'https://schema.org', '@type': 'ItemList', name, numberOfItems: urls.length, itemListElement: urls.map((u, i) => ({ '@type': 'ListItem', position: i + 1, url: abs(u) })) })
  const pager = (base, page, pages, label) => {
    if (pages < 2) return ''
    const href = (p) => (p === 1 ? base : `${base}${p}/`)
    const nums = Array.from({ length: pages }, (_, i) => i + 1).map((p) => (p === page ? `<li><span aria-current="page">${p}</span></li>` : `<li><a href="${href(p)}" aria-label="Page ${p}">${p}</a></li>`)).join('')
    return `<nav class="pager" aria-label="${esc(label)}">${page > 1 ? `<a class="pager-step" href="${href(page - 1)}" rel="prev">Previous</a>` : '<span class="pager-step" aria-disabled="true">Previous</span>'}<ol>${nums}</ol>${page < pages ? `<a class="pager-step" href="${href(page + 1)}" rel="next">Next</a>` : '<span class="pager-step" aria-disabled="true">Next</span>'}</nav>`
  }
  const posList = (entries) => list(POS_ORDER.filter((p) => entries.some((m) => m.pos === p)))
  const pathwayLinks = (fam) => fam.lists.map((id) => data.listById.get(id)).filter(Boolean).map((l) => `<li><a href="${l.href}">${esc(l.name)}</a></li>`).join('')
  const topicLinks = (fam) => fam.topics.map((id) => data.topicById.get(id)).filter(Boolean).map((t) => `<li><a href="${t.href}">${esc(t.name)}</a></li>`).join('')

  // =====================================================================
  // /words/<slug>/
  // =====================================================================
  function entrySection(m, fam, multi) {
    const H = multi ? 'h3' : 'h2'
    const affixLinks = m.affixes.map((label) => {
      const item = data.affixOf(label)
      return item ? `<a href="${item.href}">${esc(label)}</a>` : esc(label)
    })
    const root = data.rootByWord.get(m.word.toLowerCase())
    const syn = m.syn.length ? `<div class="pair"><dt>Synonyms</dt><dd>${m.syn.map((w) => wlink(w)).join(', ')}</dd></div>` : ''
    const ant = m.ant.length ? `<div class="pair"><dt>Antonyms</dt><dd>${m.ant.map((w) => wlink(w)).join(', ')}</dd></div>` : ''
    const examples = EX_KEYS.filter((k) => String(m.ex[k] || '').trim())
    return `<section class="entry-body"${multi ? ` id="${m.pos}" aria-labelledby="h-${m.pos}"` : ''}>
${multi ? `<header class="sense-head"><h2 id="h-${m.pos}">${esc(m.word)} <span class="h-pos">${esc(m.pos)}</span></h2><p class="entry-meta">${pron(m)}<span class="level">${esc(levelLine(m.cefr))}</span></p></header>` : ''}
<p class="def">${esc(m.def)}</p>
${bn(m.bn, 'p')}
${examples.length ? `<${H}>Examples in context</${H}>
<dl class="examples">${examples.map((k) => `<div><dt>${EX_LABEL[k]}</dt><dd>${hl(m.ex[k], m)}</dd></div>`).join('')}</dl>` : ''}
${m.col.length ? `<${H}>Collocations</${H}>
<ul class="chips">${m.col.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
${m.grammar ? `<${H}>Grammar pattern</${H}>
<p class="read">${esc(m.grammar)}</p>` : ''}
${m.mistakes ? `<${H}>Common mistakes</${H}>
<p class="read note-mistake">${esc(m.mistakes)}</p>` : ''}
${syn || ant ? `<${H}>Synonyms and antonyms</${H}>
<dl class="pairs">${syn}${ant}</dl>` : ''}
${m.formation || affixLinks.length || m.forms.length ? `<${H}>Word formation</${H}>
${m.formation ? `<p class="read">${esc(m.formation)}</p>` : ''}
<dl class="pairs">${affixLinks.length ? `<div class="pair"><dt>${affixLinks.length === 1 ? 'Affix' : 'Affixes'}</dt><dd>${affixLinks.join(', ')}</dd></div>` : ''}${root ? `<div class="pair"><dt>Root</dt><dd><a href="${root.href}">${esc(root.label)}</a> (${esc(root.meaning)})</dd></div>` : ''}${m.forms.length ? `<div class="pair"><dt>Forms</dt><dd>${m.forms.map(esc).join(', ')}</dd></div>` : ''}${m.alt.length ? `<div class="pair"><dt>Also spelled</dt><dd>${m.alt.map(esc).join(', ')}</dd></div>` : ''}</dl>` : ''}
</section>`
  }

  for (const page of data.wordPages) {
    const entries = [...page.entries].sort((a, b) => POS_ORDER.indexOf(a.pos) - POS_ORDER.indexOf(b.pos))
    const first = entries[0]
    const fam = data.famById.get(first.famId)
    const fams = [...new Set(entries.map((m) => m.famId))].map((id) => data.famById.get(id))
    const multi = entries.length > 1
    const word = page.word
    const path = page.href
    const poses = posList(entries)
    const title = fitTitle([`${cap(word)}: meaning, examples and word family | ${SITE}`, `${cap(word)}: meaning and examples | ${SITE}`, `${cap(word)}: meaning | ${SITE}`])
    const lead = `${cap(word)} (${poses}): ${first.def}`
    const tails = [` With examples, collocations and the ${fam.base} word family.`, ' With examples and collocations.', '']
    const description = lead.length > 158 ? clip(lead, 158) : lead + tails.find((t) => (lead + t).length <= 158)
    const compares = data.compareByWord.get(word.toLowerCase()) || []

    const side = fams.map((f) => `<section class="side-block">
<h2>Word family</h2>
<ul class="fam-list">${f.members.map((x) => `<li${x.slug === page.slug ? ' class="is-current"' : ''}><a href="${x.href}${multiHash(x)}"${x.slug === page.slug && !multi ? ' aria-current="page"' : ''}>${esc(x.word)}</a>${posTag(x.pos)}</li>`).join('')}</ul>
${more(f.href, `The ${f.base} family`)}
<a class="btn btn-primary btn-block" href="/app/#family-${esc(f.id)}">Practise this word</a>
</section>`).join('')

    const body = `<article class="wrap entry">
<header class="page-head entry-head">
<div>
<p class="kicker">Word${multi ? '' : ` <span aria-hidden="true">/</span> ${esc(first.pos)}`}</p>
<h1>${esc(word)}</h1>
${multi ? `<p class="entry-meta"><span class="level">Used as ${esc(poses)}</span></p>` : `<p class="entry-meta">${pron(first)}<span class="level">${esc(levelLine(first.cefr))}</span></p>`}
</div>
${bnToggle}
</header>
<div class="entry-grid">
<div class="entry-main">
${entries.map((m) => entrySection(m, data.famById.get(m.famId), multi)).join('\n')}
</div>
<aside class="entry-side" aria-label="About this entry">
${side}
${fam.lists.length || fam.topics.length ? `<section class="side-block"><h2>Found in</h2><ul class="tag-list">${pathwayLinks(fam)}${topicLinks(fam)}</ul></section>` : ''}
${compares.length ? `<section class="side-block"><h2>Often confused</h2><ul class="tag-list">${compares.map((g) => `<li><a href="${g.href}">${esc(g.name)}</a></li>`).join('')}</ul></section>` : ''}
<section class="side-block side-status"><h2>Review status</h2>${status(fam)}<p class="fine">Definitions and examples are original text written for Lexivane. <a href="/corrections/">How corrections work</a>.</p></section>
</aside>
</div>
</article>`

    const terms = entries.map((m) => ({
      '@type': 'DefinedTerm',
      '@id': `${abs(path)}#${m.pos}`,
      name: m.word,
      description: m.def,
      url: abs(path),
      inDefinedTermSet: { '@type': 'DefinedTermSet', '@id': `${abs(`/families/${m.famId}/`)}#set`, name: `The ${data.famById.get(m.famId).base} word family`, url: abs(`/families/${m.famId}/`) },
    }))
    const jsonld = [terms.length === 1 ? { '@context': 'https://schema.org', ...terms[0] } : { '@context': 'https://schema.org', '@graph': terms }]
    const crumbs = [HOME, VOCAB, ...(LETTERS.includes(page.letter) ? [{ name: page.letter.toUpperCase(), href: `${VOCAB.href}${page.letter}/` }] : []), { name: word, href: path }]
    out.page('words', path, render({ path, title, description, body, crumbs, jsonld, ogType: 'article' }), { lastmod: data.contentVersion.date })
  }
  function multiHash(x) {
    const p = data.pageBySlug.get(x.slug)
    return p && p.entries.length > 1 ? `#${x.pos}` : ''
  }

  // =====================================================================
  // /families/<id>/
  // =====================================================================
  for (const fam of data.families) {
    const path = fam.href
    const base = fam.baseMember
    const others = fam.members.filter((m) => m !== base).map((m) => m.word)
    const uniqueOthers = [...new Set(others)]
    const title = fitTitle([
      `${cap(fam.base)} word family: ${uniqueOthers.slice(0, 3).join(', ')} | ${SITE}`,
      `${cap(fam.base)} word family: ${uniqueOthers.slice(0, 2).join(', ')} | ${SITE}`,
      `${cap(fam.base)} word family: ${uniqueOthers.slice(0, 1).join(', ')} | ${SITE}`,
      `${cap(fam.base)} word family | ${SITE}`,
    ].filter((t) => !/: \|/.test(t)))
    const description = clip(`The ${fam.base} word family: ${fam.relation || fam.members.map((m) => m.word).join(', ')}`, 158)
    const graph = familyGraph(fam, { width: 740, hrefOf: (n) => `/words/${slugify(n.word)}/${multiHash({ slug: slugify(n.word), pos: n.pos })}`, relatedHref: wordHref })
    const u = fam.usage
    const usage = u && u.basic && u.improved ? (() => {
      const at = u.target ? u.improved.toLowerCase().indexOf(String(u.target).toLowerCase()) : -1
      const improved = at >= 0 ? `${esc(u.improved.slice(0, at))}<b>${esc(u.improved.slice(at, at + u.target.length))}</b>${esc(u.improved.slice(at + u.target.length))}` : esc(u.improved)
      return `<section class="fam-section" aria-labelledby="h-usage">
<h2 id="h-usage">From a basic sentence to a precise one</h2>
<div class="usage">
<dl class="usage-pair"><div><dt>Basic</dt><dd>${esc(u.basic)}</dd></div><div class="is-improved"><dt>Improved</dt><dd>${improved}</dd></div></dl>
<dl class="pairs usage-notes">${u.why ? `<div class="pair"><dt>Why it is better</dt><dd>${esc(u.why)}</dd></div>` : ''}${u.avoid ? `<div class="pair"><dt>When to avoid it</dt><dd>${esc(u.avoid)}</dd></div>` : ''}</dl>
</div>
</section>`
    })() : ''

    const body = `<article class="wrap family">
<header class="page-head">
<div>
<p class="kicker">Word family</p>
<h1>${esc(fam.base)}</h1>
<p class="entry-meta"><span class="level">${esc(levelLine(fam.level))}</span><span class="level">${plural(fam.members.length, 'word')}</span></p>
</div>
${bnToggle}
</header>
<div class="entry-grid">
<div class="entry-main">
${fam.relation ? `<p class="lead read">${esc(fam.relation)}</p>` : ''}
<figure class="graph-panel">
<div class="graph">${graph}</div>
<figcaption><span class="legend"><i class="lg-solid" aria-hidden="true"></i>Same family</span>${fam.related.length ? '<span class="legend"><i class="lg-dash" aria-hidden="true"></i>Related by meaning, not family</span>' : ''}<span class="legend-note">Every word in the graph is listed below.</span></figcaption>
</figure>
<section class="fam-section" aria-labelledby="h-members">
<h2 id="h-members">The ${plural(fam.members.length, 'member')} of this family</h2>
<ol class="members">${fam.members.map((m) => `<li>
<div class="member-head"><a class="member-word" href="${m.href}${multiHash(m)}">${esc(m.word)}</a>${posTag(m.pos)}${m.role === 'base' ? '<span class="role">base word</span>' : m.role === 'negative' ? '<span class="role">negative form</span>' : ''}<span class="member-pron">${pron(m)}</span></div>
<p class="def-sm">${esc(m.def)}</p>${bn(m.bn, 'p')}
${m.ex.everyday || m.ex.professional ? `<p class="ex">${hl(m.ex.everyday || m.ex.professional, m)}</p>` : ''}
</li>`).join('')}</ol>
</section>
${usage}
${fam.related.length ? `<section class="fam-section" aria-labelledby="h-related"><h2 id="h-related">Related by meaning, not family</h2><p class="fine">These words are close in meaning but are not built from <i>${esc(fam.base)}</i>.</p><dl class="notes">${fam.related.map((r) => `<div><dt>${wlink(r.word)}</dt><dd>${esc(r.note)}</dd></div>`).join('')}</dl></section>` : ''}
${fam.lookalikes.length ? `<section class="fam-section" aria-labelledby="h-look"><h2 id="h-look">Looks similar, different word</h2><dl class="notes">${fam.lookalikes.map((r) => `<div><dt>${wlink(r.word)}</dt><dd>${esc(r.note)}</dd></div>`).join('')}</dl></section>` : ''}
</div>
<aside class="entry-side" aria-label="About this family">
<section class="side-block"><h2>Study this family</h2><p class="fine">Lessons, practice and spaced revision for all ${num(fam.members.length)} words, in the learning workspace.</p><a class="btn btn-primary btn-block" href="/app/#family-${esc(fam.id)}">Practise this family</a></section>
${fam.root ? `<section class="side-block"><h2>Root</h2><dl class="root"><div><dt>Form</dt><dd><i>${esc(fam.root.form)}</i></dd></div><div><dt>Origin</dt><dd>${esc(fam.root.origin)}</dd></div><div><dt>Meaning</dt><dd>${esc(fam.root.meaning)}</dd></div></dl></section>` : ''}
${fam.lists.length || fam.topics.length ? `<section class="side-block"><h2>Found in</h2><ul class="tag-list">${pathwayLinks(fam)}${topicLinks(fam)}</ul></section>` : ''}
<section class="side-block side-status"><h2>Review status</h2>${status(fam)}<p class="fine">Definitions and examples are original text written for Lexivane. <a href="/corrections/">How corrections work</a>.</p></section>
</aside>
</div>
</article>`

    const jsonld = [{
      '@context': 'https://schema.org',
      '@type': 'DefinedTermSet',
      '@id': `${abs(path)}#set`,
      name: `The ${fam.base} word family`,
      description: fam.relation || undefined,
      url: abs(path),
      hasDefinedTerm: fam.members.map((m) => ({ '@type': 'DefinedTerm', name: m.word, description: m.def, url: abs(m.href) })),
    }]
    const letter = fam.id[0]
    const crumbs = [HOME, { name: 'Word families', href: '/families/' }, ...(LETTERS.includes(letter) ? [{ name: letter.toUpperCase(), href: `/families/a-z/${letter}/` }] : []), { name: fam.base, href: path }]
    out.page('families', path, render({ path, title, description, body, crumbs, jsonld, ogType: 'article' }), { lastmod: data.contentVersion.date })
  }

  // ----- /families/ index and letter pages -----
  {
    const byLetter = {}
    for (const f of data.families) (byLetter[f.id[0]] ||= []).push(f)
    const counts = Object.fromEntries(Object.entries(byLetter).map(([l, a]) => [l, a.length]))
    const base = '/families/a-z/'
    const path = '/families/'
    const body = `<div class="wrap index">
<header class="page-head"><div><p class="kicker">Library</p><h1>Word families</h1><p class="lead">${num(data.stats.families)} families, ${num(data.stats.words)} words. A family is a base word together with the real forms that grow from it.</p></div></header>
${lettersNav(base, counts, null, 'Families by first letter')}
${LETTERS.filter((l) => byLetter[l]).map((l) => `<section class="az-group" aria-labelledby="az-${l}"><h2 id="az-${l}"><a href="${base}${l}/">${l.toUpperCase()}</a><span class="count">${num(byLetter[l].length)}</span></h2><ul class="az-list">${byLetter[l].map((f) => `<li><a href="${f.href}">${esc(f.base)}</a></li>`).join('')}</ul></section>`).join('\n')}
</div>`
    out.page('families-index', path, render({
      path, title: `Word families A to Z | ${SITE}`,
      description: `Browse all ${num(data.stats.families)} English word families in the ${SITE} library, from ${data.families[0].base} to ${data.families[data.families.length - 1].base}, grouped by first letter.`,
      body, crumbs: [HOME, { name: 'Word families', href: path }],
      jsonld: [itemList('Word families by letter', LETTERS.filter((l) => byLetter[l]).map((l) => `${base}${l}/`))],
    }), { lastmod: data.contentVersion.date })

    for (const l of LETTERS.filter((x) => byLetter[x])) {
      const fams = byLetter[l]
      const p = `${base}${l}/`
      const b = `<div class="wrap index">
<header class="page-head"><div><p class="kicker">Word families</p><h1>Families starting with ${l.toUpperCase()}</h1><p class="lead">${plural(fams.length, 'family', 'families')}, ${plural(fams.reduce((n, f) => n + f.members.length, 0), 'word')}.</p></div></header>
${lettersNav(base, counts, l, 'Families by first letter')}
<ul class="rows fam-rows">${fams.map((f) => `<li><div class="row-main"><a class="row-title" href="${f.href}">${esc(f.base)}</a><span class="row-words">${f.members.filter((m) => m !== f.baseMember).map((m) => `<a href="${m.href}${multiHash(m)}">${esc(m.word)}</a>`).join(', ')}</span></div><span class="row-meta">${esc(levelLine(f.level))}</span></li>`).join('')}</ul>
</div>`
      out.page('families-index', p, render({
        path: p, title: `Word families starting with ${l.toUpperCase()} | ${SITE}`,
        description: clip(`${plural(fams.length, 'English word family', 'English word families')} starting with ${l.toUpperCase()}${fams.length > 1 ? `, from ${fams[0].base} to ${fams[fams.length - 1].base}` : `: ${fams[0].base}`}, each with its members and an estimated level.`, 158),
        body: b, crumbs: [HOME, { name: 'Word families', href: path }, { name: l.toUpperCase(), href: p }],
        jsonld: [itemList(`Word families starting with ${l.toUpperCase()}`, fams.map((f) => f.href))],
      }), { lastmod: data.contentVersion.date })
    }
  }

  // =====================================================================
  // /compare/
  // =====================================================================
  const KIND = { confusable: 'Easily confused', nuance: 'Shades of meaning' }
  for (const g of data.confused) {
    const path = g.href
    const names = g.words.map((w) => w.word)
    const title = fitTitle([`${cap(names.join(' vs '))}: what is the difference? | ${SITE}`, `${cap(names.join(' vs '))}: the difference | ${SITE}`, `${cap(names.join(' vs '))} | ${SITE}`])
    const description = clip(`${cap(list(names, 'or'))}? ${g.difference}`, 158)
    const body = `<article class="wrap compare">
<header class="page-head"><div><p class="kicker">${esc(KIND[g.kind] || 'Comparison')}</p><h1>${names.map(esc).join(' <span class="vs">vs</span> ')}</h1></div>${bnToggle}</header>
<div class="entry-grid">
<div class="entry-main">
<ul class="cmp-words cmp-${Math.min(g.words.length, 4)}">${g.words.map((w) => `<li><div class="member-head">${wordHref(w.word) ? `<a class="member-word" href="${wordHref(w.word)}">${esc(w.word)}</a>` : `<span class="member-word">${esc(w.word)}</span>`}${posTag(w.pos)}</div><p class="def-sm">${esc(w.meaning)}</p>${bn(w.bn, 'p')}<p class="ex">${hl(w.example, { word: w.word, forms: [], alt: [] })}</p></li>`).join('')}</ul>
<section class="fam-section"><h2>The difference</h2><p class="read">${esc(g.difference)}</p>${g.tip ? `<p class="tip"><span class="tip-label">Quick test</span>${esc(g.tip)}</p>` : ''}</section>
${g.practice && g.practice.length ? `<section class="fam-section"><h2>Check yourself</h2><p class="fine">Choose the word for each gap, then open the answer.</p><ol class="practice">${g.practice.map((p) => `<li><p class="read">${esc(p.sentence)}</p><details><summary>Show the answer</summary><p><b>${esc(p.answer)}</b>. ${esc(p.why)}</p></details></li>`).join('')}</ol></section>` : ''}
</div>
<aside class="entry-side" aria-label="Related pages">
${g.words.some((w) => wordHref(w.word)) ? `<section class="side-block"><h2>Full entries</h2><ul class="fam-list fam-list-mixed">${g.words.filter((w) => wordHref(w.word)).map((w) => `<li>${wlink(w.word)}${posTag(w.pos)}</li>`).join('')}</ul><p class="fine">Each entry has examples, collocations and the word family.</p></section>` : ''}
<section class="side-block"><h2>More comparisons</h2><ul class="tag-list">${nearby(data.confused, g, 5).map((x) => `<li><a href="${x.href}">${esc(x.name)}</a></li>`).join('')}</ul>${more('/compare/', 'All comparisons')}</section>
<section class="side-block side-status"><h2>Review status</h2><p class="status"><span class="status-dot" aria-hidden="true"></span>Not yet editor-reviewed. <a href="/contact/">Report a problem</a></p></section>
</aside>
</div>
</article>`
    out.page('compare', path, render({ path, title, description, body, crumbs: [HOME, { name: 'Confusing words', href: '/compare/' }, { name: g.name, href: path }], ogType: 'article' }), { lastmod: data.contentVersion.date })
  }
  {
    const path = '/compare/'
    const body = `<div class="wrap index">
<header class="page-head"><div><p class="kicker">Library</p><h1>Confusing words</h1><p class="lead">${num(data.confused.length)} sets of words that learners mix up, or that differ only in shade of meaning. Each page explains the difference and ends with a short check.</p></div></header>
<ul class="rows">${data.confused.map((g) => `<li><div class="row-main"><a class="row-title" href="${g.href}">${esc(g.name)}</a><span class="row-text">${esc(clip(g.difference, 150))}</span></div><span class="row-meta">${esc(KIND[g.kind] || '')}</span></li>`).join('')}</ul>
</div>`
    out.page('compare-index', path, render({
      path, title: `Confusing English words compared | ${SITE}`,
      description: clip(`${num(data.confused.length)} comparisons of English words that are easy to confuse, such as ${data.confused.slice(1, 3).map((g) => g.name).join(' and ')}, each with examples and a short check.`, 158),
      body, crumbs: [HOME, { name: 'Confusing words', href: path }], jsonld: [itemList('Confusing words', data.confused.map((g) => g.href))],
    }), { lastmod: data.contentVersion.date })
  }

  // =====================================================================
  // /prefixes/, /suffixes/, /roots/
  // =====================================================================
  for (const group of data.affixKinds) {
    const indexPath = `/${group.kind}/`
    const lower = group.one.toLowerCase()
    for (const item of group.items) {
      const path = item.href
      const title = fitTitle([`${group.one} ${item.label}: meaning, examples and spelling notes | ${SITE}`, `${group.one} ${item.label}: meaning and examples | ${SITE}`, `${group.one} ${item.label} | ${SITE}`])
      const description = clip(`The ${lower} ${item.label} means "${item.meaning}". ${item.explain}`, 158)
      const hasFrom = (item.examples || []).some((e) => e.from)
      const idx = group.items.indexOf(item)
      const prev = group.items[idx - 1]
      const next = group.items[idx + 1]
      const words = [...new Map(item.words.map((m) => [m.key, m])).values()].sort((a, b) => a.word.localeCompare(b.word, 'en'))
      const body = `<article class="wrap affix">
<header class="page-head"><div><p class="kicker">${group.one}</p><h1>${esc(item.label)}</h1><p class="entry-meta"><span class="level">Meaning: ${esc(item.meaning)}</span>${item.makes ? `<span class="level">Makes: ${esc(item.makes)}</span>` : ''}${item.origin ? `<span class="level">Origin: ${esc(item.origin)}</span>` : ''}</p></div></header>
<div class="entry-grid">
<div class="entry-main">
<p class="lead read">${esc(item.explain)}</p>
${(item.examples || []).length ? `<section class="fam-section"><h2>Examples</h2><div class="table-wrap"><table class="data"><thead><tr><th scope="col">Word</th>${hasFrom ? '<th scope="col">Built from</th>' : ''}<th scope="col">Meaning</th></tr></thead><tbody>${item.examples.map((e) => `<tr><th scope="row">${wlink(e.word)}</th>${hasFrom ? `<td>${e.from ? wlink(e.from) : ''}</td>` : ''}<td>${esc(e.meaning)}</td></tr>`).join('')}</tbody></table></div></section>` : ''}
${item.notes ? `<section class="fam-section"><h2>Spelling and usage notes</h2><p class="read">${esc(item.notes)}</p></section>` : ''}
${(item.traps || []).length ? `<section class="fam-section"><h2>Looks like it, but is not</h2><dl class="notes">${item.traps.map((t) => `<div><dt>${wlink(t.word)}</dt><dd>${esc(t.note)}</dd></div>`).join('')}</dl></section>` : ''}
${words.length ? `<section class="fam-section"><h2>${plural(words.length, 'word')} in the library with this ${lower}</h2><p class="fine">Listed from the affix labels on each entry. Open a word for its meaning, examples and family.</p><ul class="az-list">${words.map((m) => `<li><a href="${m.href}${multiHash(m)}">${esc(m.word)}</a></li>`).join('')}</ul></section>` : ''}
</div>
<aside class="entry-side" aria-label="Related pages">
<section class="side-block"><h2>${group.many}</h2><ul class="tag-list">${group.items.map((x) => `<li><a href="${x.href}"${x === item ? ' aria-current="page"' : ''}>${esc(x.id)}</a></li>`).join('')}</ul></section>
<section class="side-block"><h2>Practise word building</h2><p class="fine">The workspace has exercises for building words from prefixes, suffixes and roots.</p><a class="btn btn-secondary btn-block" href="/app/#builder">Open the word builder</a></section>
<section class="side-block side-status"><h2>Review status</h2><p class="status"><span class="status-dot" aria-hidden="true"></span>Not yet editor-reviewed. <a href="/contact/">Report a problem</a></p></section>
</aside>
</div>
<nav class="prev-next" aria-label="${group.many}">${prev ? `<a href="${prev.href}" rel="prev"><span>Previous</span>${esc(prev.label)}</a>` : '<span></span>'}${next ? `<a href="${next.href}" rel="next"><span>Next</span>${esc(next.label)}</a>` : '<span></span>'}</nav>
</article>`
      out.page(group.kind, path, render({ path, title, description, body, crumbs: [HOME, { name: group.many, href: indexPath }, { name: item.label, href: path }], ogType: 'article' }), { lastmod: data.contentVersion.date })
    }
    const intro = {
      prefixes: 'A prefix is added to the front of a word and changes its meaning.',
      suffixes: 'A suffix is added to the end of a word and usually changes its part of speech.',
      roots: 'A root is the core that several words share. Knowing it helps you guess the meaning of new words.',
    }[group.kind]
    const body = `<div class="wrap index">
<header class="page-head"><div><p class="kicker">Word building</p><h1>${group.many}</h1><p class="lead">${intro} ${num(group.items.length)} ${group.many.toLowerCase()} are explained here, each with examples and spelling notes.</p></div></header>
<ul class="rows">${group.items.map((x) => `<li><div class="row-main"><a class="row-title" href="${x.href}">${esc(x.label)}</a><span class="row-text">${esc(x.meaning)}${x.makes ? `. Makes: ${esc(x.makes)}` : ''}${x.origin ? `. Origin: ${esc(x.origin)}` : ''}</span></div><span class="row-meta">${x.words.length ? plural(x.words.length, 'library word') : plural((x.examples || []).length, 'example')}</span></li>`).join('')}</ul>
<p class="index-links">Also: ${data.affixKinds.filter((g) => g !== group).map((g) => `<a href="/${g.kind}/">${g.many}</a>`).join(' and ')}.</p>
</div>`
    out.page(`${group.kind}-index`, indexPath, render({
      path: indexPath, title: `English ${group.many.toLowerCase()}: meanings and examples | ${SITE}`,
      description: clip(`${num(group.items.length)} common English ${group.many.toLowerCase()} with meanings, examples and spelling notes: ${group.items.slice(0, 8).map((x) => x.id).join(', ')} and more.`, 158),
      body, crumbs: [HOME, { name: group.many, href: indexPath }], jsonld: [itemList(`English ${group.many.toLowerCase()}`, group.items.map((x) => x.href))],
    }), { lastmod: data.contentVersion.date })
  }

  // =====================================================================
  // /topics/<listId>/ (paginated) and /topics/ielts/<topic>/
  // =====================================================================
  const PATHWAYS = { name: 'Pathways', href: '/pathways/' }
  for (const l of data.lists) {
    const pages = Math.max(1, Math.ceil(l.families.length / PER_PAGE))
    for (let page = 1; page <= pages; page++) {
      const path = page === 1 ? l.href : `${l.href}${page}/`
      const slice = l.families.slice((page - 1) * PER_PAGE, page * PER_PAGE)
      const from = (page - 1) * PER_PAGE + 1
      const isExam = l.id === 'ielts'
      const body = `<div class="wrap index">
<header class="page-head"><div><p class="kicker">Pathway</p><h1>${esc(l.name)}</h1><p class="lead">${esc(l.note)}</p><p class="entry-meta"><span class="level">${plural(l.families.length, 'family', 'families')}</span><span class="level">${plural(l.words, 'word')}</span>${pages > 1 ? `<span class="level">Page ${page} of ${pages}</span>` : ''}</p></div><a class="btn btn-primary" href="/app/#pathways">Study this pathway</a></header>
${isExam ? `<p class="callout">${NON_AFFILIATION}</p>${page === 1 ? `<section class="topic-links" aria-labelledby="h-topics"><h2 id="h-topics">Browse by topic</h2><ul class="tag-list tag-list-lg">${data.topics.map((t) => `<li><a href="${t.href}">${esc(t.name)}</a></li>`).join('')}</ul></section>` : ''}` : ''}
<p class="fine list-note">Families ${num(from)} to ${num(from + slice.length - 1)} of ${num(l.families.length)}. Families marked to learn first come first; after that the order is alphabetical. The selection and the levels are our own editorial estimates.</p>
<ol class="rows fam-rows" start="${from}">${slice.map((f) => `<li><div class="row-main"><a class="row-title" href="${f.href}">${esc(f.base)}</a><span class="row-text">${esc(clip(f.baseMember.def, 110))}</span><span class="row-words">${f.members.filter((m) => m !== f.baseMember).map((m) => `<a href="${m.href}${multiHash(m)}">${esc(m.word)}</a>`).join(', ')}</span></div><span class="row-meta">${esc(levelLine(f.level))}</span></li>`).join('')}</ol>
${pager(l.href, page, pages, `${l.name} pages`)}
</div>`
      out.page('topics', path, render({
        path,
        title: fitTitle([`${l.name}: word families${page > 1 ? `, page ${page}` : ''} | ${SITE}`, `${l.name}${page > 1 ? `, page ${page}` : ''} | ${SITE}`]),
        description: page > 1
          ? clip(`${l.name}, page ${page} of ${pages}: families ${num(from)} to ${num(from + slice.length - 1)} of ${num(l.families.length)}, including ${slice.slice(0, 4).map((f) => f.base).join(', ')}. With definitions and levels.`, 158)
          : clip(`${l.note} ${plural(l.families.length, 'word family', 'word families')} and ${plural(l.words, 'word')} with definitions, examples and levels.`, 158),
        body, crumbs: [HOME, PATHWAYS, ...(page > 1 ? [{ name: l.name, href: l.href }, { name: `Page ${page}`, href: path }] : [{ name: l.name, href: path }])],
        jsonld: [itemList(`${l.name}: word families`, slice.map((f) => f.href))],
      }), { lastmod: data.contentVersion.date })
    }
  }

  const examList = data.listById.get('ielts')
  for (const t of data.topics) {
    const path = t.href
    const vocab = (words) => (words && words.length ? `<p class="q-vocab"><span>Useful words</span>${words.map((w) => wlink(w)).join(', ')}</p>` : '')
    const sp = t.speaking || {}
    const wr = t.writing || {}
    const title = fitTitle([`${t.name} vocabulary: exam topic words and questions | ${SITE}`, `${t.name} vocabulary for exam topics | ${SITE}`, `${t.name}: exam topic vocabulary | ${SITE}`])
    const description = clip(`${t.name} vocabulary for speaking and writing tasks in exams such as IELTS: topic words, collocations, practice questions and ${plural(t.families.length, 'word family', 'word families')}.`, 158)
    const body = `<article class="wrap topic">
<header class="page-head"><div><p class="kicker">Exam topic</p><h1>${esc(t.name)}</h1><p class="entry-meta"><span class="level">${plural(t.families.length, 'word family', 'word families')}</span><span class="level">${plural((t.topicWords || []).length, 'topic word')}</span><span class="level">${plural((t.collocations || []).length, 'collocation')}</span></p></div>${bnToggle}</header>
<div class="entry-grid">
<div class="entry-main">
${t.intro ? `<p class="lead read">${esc(t.intro)}</p>` : ''}
<p class="callout">${NON_AFFILIATION} The practice questions on this page were written for ${SITE} in the style of the exam. They are not official test questions.</p>
${(t.topicWords || []).length ? `<section class="fam-section"><h2>Topic vocabulary</h2><div class="table-wrap"><table class="data"><thead><tr><th scope="col">Word</th><th scope="col">Meaning</th></tr></thead><tbody>${t.topicWords.map((w) => `<tr><th scope="row">${wlink(w.word)} ${posTag(w.pos)}</th><td>${esc(w.meaning)}${bn(w.bn)}</td></tr>`).join('')}</tbody></table></div></section>` : ''}
${(t.collocations || []).length ? `<section class="fam-section"><h2>Collocations</h2><dl class="notes">${t.collocations.map((c) => `<div><dt>${esc(c.phrase)}</dt><dd>${esc(c.example)}</dd></div>`).join('')}</dl></section>` : ''}
${(sp.part1 || sp.part2 || sp.part3) ? `<section class="fam-section"><h2>Practice speaking questions</h2>
${(sp.part1 || []).length ? `<h3>Part 1 style: short questions about you</h3><ol class="questions">${sp.part1.map((q) => `<li><p class="read">${esc(q.q)}</p>${vocab(q.vocab)}</li>`).join('')}</ol>` : ''}
${(sp.part2 || []).length ? `<h3>Part 2 style: speak for one to two minutes</h3><ol class="questions">${sp.part2.map((q) => `<li><p class="read">${esc(q.card)}</p>${(q.points || []).length ? `<p class="fine">You should say:</p><ul class="points">${q.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}${vocab(q.vocab)}</li>`).join('')}</ol>` : ''}
${(sp.part3 || []).length ? `<h3>Part 3 style: discussion</h3><ol class="questions">${sp.part3.map((q) => `<li><p class="read">${esc(q.q)}</p>${vocab(q.vocab)}</li>`).join('')}</ol>` : ''}
</section>` : ''}
${(wr.task1 || wr.task2) ? `<section class="fam-section"><h2>Practice writing tasks</h2>
${(wr.task1 || []).length ? `<h3>Task 1 style: describe the data</h3><ol class="questions">${wr.task1.map((q) => `<li><p class="q-type">${esc(cap(q.type))}</p><p class="read">${esc(q.prompt)}</p>${q.data && q.data.rows ? `<div class="table-wrap"><table class="data data-num"><caption>Data for this task${q.data.unit ? ` (${esc(q.data.unit)})` : ''}. The figures are invented for practice.</caption><thead><tr>${q.data.headers.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${q.data.rows.map((r) => `<tr>${r.map((c, i) => (i === 0 ? `<th scope="row">${esc(c)}</th>` : `<td>${esc(c)}</td>`)).join('')}</tr>`).join('')}</tbody></table></div>` : ''}${vocab(q.vocab)}</li>`).join('')}</ol>` : ''}
${(wr.task2 || []).length ? `<h3>Task 2 style: essay questions</h3><ol class="questions">${wr.task2.map((q) => `<li><p class="q-type">${esc(cap(q.type))}</p><p class="read">${esc(q.prompt)}</p>${(q.ideas || []).length ? `<p class="fine">Ideas you could develop:</p><ul class="points">${q.ideas.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}${vocab(q.vocab)}</li>`).join('')}</ol>` : ''}
</section>` : ''}
<section class="fam-section"><h2>${plural(t.families.length, 'word family', 'word families')} for this topic</h2><p class="fine">Each link opens the family with its graph, members and examples.</p><ul class="az-list">${t.families.map((f) => `<li><a href="${f.href}">${esc(f.base)}</a></li>`).join('')}</ul></section>
</div>
<aside class="entry-side" aria-label="Related pages">
<section class="side-block"><h2>Practise this topic</h2><p class="fine">Speaking and writing practice for this topic is in the learning workspace.</p><a class="btn btn-primary btn-block" href="/app/#ielts">Open exam practice</a></section>
${t.readings.length ? `<section class="side-block"><h2>Reading practice</h2><ul class="read-list">${t.readings.map((r) => `<li>${esc(r.title)}<span>${esc(levelLine(r.level))}</span></li>`).join('')}</ul>${more('/app/#reading', 'Open reading practice')}</section>` : ''}
<section class="side-block"><h2>All exam topics</h2><ul class="tag-list">${data.topics.map((x) => `<li><a href="${x.href}"${x === t ? ' aria-current="page"' : ''}>${esc(x.name)}</a></li>`).join('')}</ul></section>
${data.listById.has(t.id) ? `<section class="side-block"><h2>Pathway</h2><ul class="tag-list"><li><a href="${data.listById.get(t.id).href}">${esc(data.listById.get(t.id).name)}</a></li></ul></section>` : ''}
<section class="side-block side-status"><h2>Review status</h2><p class="status"><span class="status-dot" aria-hidden="true"></span>Not yet editor-reviewed. <a href="/contact/">Report a problem</a></p></section>
</aside>
</div>
</article>`
    out.page('exam-topics', path, render({
      path, title, description, body, ogType: 'article',
      crumbs: [HOME, PATHWAYS, ...(examList ? [{ name: examList.name, href: examList.href }] : []), { name: t.name, href: path }],
      jsonld: [itemList(`${t.name}: word families`, t.families.map((f) => f.href))],
    }), { lastmod: data.contentVersion.date })
  }

  // =====================================================================
  // /vocabulary/ and /vocabulary/<letter>/ (the explorer; long letters are paginated), with small redirect pages
  // left at the old /explorer/ addresses
  // =====================================================================
  {
    const byLetter = {}
    for (const p of data.wordPages) if (LETTERS.includes(p.letter)) (byLetter[p.letter] ||= []).push(p)
    const counts = Object.fromEntries(Object.entries(byLetter).map(([l, a]) => [l, a.length]))
    const base = VOCAB.href
    const OLD = '/explorer/'
    const filter = `<form class="filter js-only" role="search" data-explorer action="${base}">
<label for="x-q">Find a word</label>
<div class="filter-field">${ICON.search}<input id="x-q" type="search" name="q" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Type a word, for example sustain" aria-describedby="x-status" aria-controls="x-results"></div>
<p id="x-status" class="fine" role="status" aria-live="polite">Searches all ${num(data.stats.words)} entries in your browser.</p>
<ul id="x-results" class="rows" hidden></ul>
</form>`
    const hub = [
      ['/families/', 'Word families', `${num(data.stats.families)} families, each with its graph`],
      ['/compare/', 'Confusing words', `${num(data.confused.length)} comparisons`],
      ['/prefixes/', 'Prefixes', `${num(data.affixKinds[0].items.length)} explained`],
      ['/suffixes/', 'Suffixes', `${num(data.affixKinds[1].items.length)} explained`],
      ['/roots/', 'Roots', `${num(data.affixKinds[2].items.length)} explained`],
      ['/pathways/', 'Pathways', `${num(data.lists.length)} pathways and ${num(data.topics.length)} exam topics`],
      ['/ielts/', 'IELTS roadmap', `${num(data.bands.length)} band pathways and a study roadmap`],
    ]
    const body = `<div class="wrap index explorer">
<header class="page-head"><div><p class="kicker">Library</p><h1>Explore vocabulary</h1><p class="lead">${num(data.stats.words)} entries on ${num(data.stats.wordPages)} word pages, each with a definition, pronunciation, examples in four contexts, collocations and its word family.</p></div></header>
${filter}
<section aria-labelledby="h-az"><h2 id="h-az">Browse by first letter</h2>
<ul class="letter-grid">${LETTERS.filter((l) => byLetter[l]).map((l) => `<li><a href="${base}${l}/"><span class="letter">${l.toUpperCase()}</span><span class="count">${plural(byLetter[l].length, 'word')}</span><span class="sample">${esc(byLetter[l][0].word)} to ${esc(byLetter[l][byLetter[l].length - 1].word)}</span></a></li>`).join('')}</ul></section>
<section aria-labelledby="h-hub"><h2 id="h-hub">Other ways in</h2>
<ul class="rows">${hub.map(([h, t, d]) => `<li><div class="row-main"><a class="row-title" href="${h}">${t}</a></div><span class="row-meta">${d}</span></li>`).join('')}</ul></section>
</div>`
    out.page('vocabulary', base, render({
      path: base, title: `Explore vocabulary: English words A to Z | ${SITE}`,
      description: `Browse ${num(data.stats.wordPages)} English words by letter or search them. Each word has a definition, pronunciation, four example sentences and its word family.`,
      body, crumbs: [HOME, VOCAB], jsonld: [itemList('Words by first letter', LETTERS.filter((l) => byLetter[l]).map((l) => `${base}${l}/`))],
    }), { lastmod: data.contentVersion.date })
    out.page('redirects', OLD, redirect({ to: base, name: 'The word explorer' }), { noindex: true })

    for (const l of LETTERS.filter((x) => byLetter[x])) {
      const all = byLetter[l]
      const L = l.toUpperCase()
      const first = `${base}${l}/`
      // A letter with many words is split into pages (/vocabulary/c/, /vocabulary/c/2/ ...) of
      // even length, so that no page outgrows the size limit as the library grows.
      const count = Math.max(1, Math.ceil(all.length / LETTER_PAGE))
      const size = Math.ceil(all.length / count)
      out.page('redirects', `${OLD}${l}/`, redirect({ to: first, name: `Words starting with ${L}` }), { noindex: true })
      for (let page = 1; page <= count; page++) {
        const pages = all.slice((page - 1) * size, page * size)
        const path = page === 1 ? first : `${first}${page}/`
        const from = (page - 1) * size + 1
        const range = `${pages[0].word} to ${pages[pages.length - 1].word}`
        const body = `<div class="wrap index explorer">
<header class="page-head"><div><p class="kicker">Vocabulary</p><h1>Words starting with ${L}</h1><p class="lead">${plural(all.length, 'word')}, each with its part of speech and a short definition.</p>${count > 1 ? `<p class="entry-meta"><span class="level">Page ${page} of ${count}</span></p>` : ''}</div></header>
${lettersNav(base, counts, l, 'Words by first letter')}
${filter}
${count > 1 ? `<p class="fine list-note">Words ${num(from)} to ${num(from + pages.length - 1)} of ${num(all.length)}, in alphabetical order: ${esc(range)}.</p>` : ''}
<ul class="rows word-rows">${pages.map((p) => {
          const es = [...p.entries].sort((a, b) => POS_ORDER.indexOf(a.pos) - POS_ORDER.indexOf(b.pos))
          return `<li><div class="row-main"><a class="row-title" href="${p.href}">${esc(p.word)}</a><span class="row-pos">${es.map((m) => esc(m.pos)).join(', ')}</span><span class="row-text">${esc(clip(es[0].def, 96))}</span></div></li>`
        }).join('')}</ul>
${pager(first, page, count, `Pages of words starting with ${L}`)}
</div>`
        out.page('vocabulary', path, render({
          path,
          title: page > 1
            ? fitTitle([`English words starting with ${L}, page ${page}: meanings | ${SITE}`, `Words starting with ${L}, page ${page} | ${SITE}`])
            : `English words starting with ${L}: meanings | ${SITE}`,
          description: page > 1
            ? clip(`English words starting with ${L}, page ${page} of ${count}: ${plural(pages.length, 'word')} from ${pages[0].word} to ${pages[pages.length - 1].word}, each with its part of speech and a short definition.`, 158)
            : clip(`${plural(all.length, 'English word')} starting with ${L}, from ${all[0].word} to ${all[all.length - 1].word}, each with its part of speech and a short definition.`, 158),
          body, crumbs: [HOME, VOCAB, ...(page > 1 ? [{ name: L, href: first }, { name: `Page ${page}`, href: path }] : [{ name: L, href: path }])],
          jsonld: [itemList(`Words starting with ${L}${page > 1 ? `, page ${page}` : ''}`, pages.map((p) => p.href))],
        }), { lastmod: data.contentVersion.date })
      }
    }
  }

}

// a few neighbours of one item in a list, wrapping round, for "more like this" links
function nearby(items, item, n) {
  const i = items.indexOf(item)
  const out = []
  for (let k = 1; out.length < Math.min(n, items.length - 1); k++) out.push(items[(i + k) % items.length])
  return out
}
