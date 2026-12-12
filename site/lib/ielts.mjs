// The IELTS section: /ielts/ (overview), /ielts/band-…/ (nine band pathways) and
// /ielts/roadmap/ (the six stages). Everything comes from src/data/bands.json,
// src/data/roadmap.json and the library itself; no number is typed in here.
import { esc, clip, num, plural } from './core.mjs'
import { levelLine } from './data.mjs'
import { ICON, NON_AFFILIATION } from './layout.mjs'

const SITE = 'Lexivane'
const HOME = { name: 'Home', href: '/' }
const HUB = { name: 'IELTS roadmap', href: '/ielts/' }
const ROADMAP = { name: 'Six stages', href: '/ielts/roadmap/' }
const SKILL = { listening: 'Listening', reading: 'Reading', writing: 'Writing', speaking: 'Speaking' }
const OWN_SUMMARY = 'The band descriptions here are Lexivane\'s own broad summaries, not the official IELTS band descriptors. The entry counts are our own planning targets, and no score is promised.'

const pct = (x) => `${Math.round(x * 100)}%`
const two = (n) => String(n).padStart(2, '0')
const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1)
const more = (href, text) => `<a class="more" href="${href}">${esc(text)}${ICON.arrow}</a>`
const levelRange = (b) => (b.start === b.ceiling ? `Level ${b.start}` : `Levels ${b.start} to ${b.ceiling}`)

// A quiet horizontal measure: the outlined track is the planning target, the filled part
// is what the library holds today. Both numbers are always written out next to it.
function measure(have, target, scale) {
  const w = (n) => `${Math.max(0, Math.min(100, (n / scale) * 100)).toFixed(2)}%`
  return `<span class="measure" aria-hidden="true" style="--t:${w(target)};--n:${w(have)}"><i class="measure-t"></i><i class="measure-n"></i></span>`
}

export function buildIelts({ data, out, layout }) {
  const { render, abs } = layout
  const { bands, roadmap, stats } = data
  const stages = roadmap.stages || []
  const version = data.contentVersion
  const maxTarget = Math.max(1, ...bands.map((b) => Math.max(b.target, b.library || 0)))
  const multiHash = (m) => (data.pageBySlug.get(m.slug)?.entries.length > 1 ? `#${m.pos}` : '')
  const milestoneCount = stages.reduce((n, s) => n + (s.milestones || []).length, 0)
  const countNote = `"In the library today" is the number of entries whose level lies between the lowest level and the pathway's highest level. It was counted from the vocabulary database when this site was built (content version ${esc(version.version)}).${data.levelStats.fromFamily ? ` ${plural(data.levelStats.fromFamily, 'entry has', 'entries have')} no level of ${data.levelStats.fromFamily === 1 ? 'its' : 'their'} own and ${data.levelStats.fromFamily === 1 ? 'is' : 'are'} counted at the level of the word family.` : ''} Levels are editorial estimates.`
  const shortfall = (b) => (b.library == null ? '' : b.library < b.target
    ? `The library does not yet cover this pathway's full target: ${num(b.library)} of the ${num(b.target)} planned entries exist today, so ${num(b.target - b.library)} are still to be written.`
    : `The library holds ${num(b.library)} entries for this pathway, which meets its planning target of ${num(b.target)}.`)

  // =====================================================================
  // /ielts/
  // =====================================================================
  {
    const path = HUB.href
    const offers = [
      ['#h-bands', 'Band pathways', `${num(bands.length)} pathways, from band ${bands[0]?.label} to band ${bands[bands.length - 1]?.label}. Each says what to study, how, and how much of it the library holds today.`],
      [ROADMAP.href, 'A six-stage study roadmap', `${num(stages.length)} stages and ${num(milestoneCount)} milestones, from finding your level to the last week before the test.`],
      ['#h-topics', 'Exam topics', `Topic vocabulary, collocations and practice questions for ${num(data.topics.length)} themes that are common in speaking and writing tasks.`],
      ['/app/', 'Practice in the workspace', 'Lessons, exercises, spaced revision, reading passages and speaking and writing practice. Free, with no account needed.'],
    ]
    const body = `<div class="wrap index ielts">
<header class="page-head"><div><p class="kicker">Exam preparation</p><h1>IELTS vocabulary roadmap</h1><p class="lead">A planning guide for building the vocabulary that IELTS preparation needs: ${num(bands.length)} band pathways, a study roadmap in ${num(stages.length)} stages, and topic vocabulary. It is Lexivane's own guide, written in plain English.</p></div><a class="btn btn-primary" href="/app/">Start learning</a></header>
<p class="callout">${NON_AFFILIATION} ${OWN_SUMMARY}</p>

<section aria-labelledby="h-offers">
<h2 id="h-offers">What this section offers</h2>
<ul class="rows offer-rows">${offers.map(([h, t, d]) => `<li><div class="row-main"><a class="row-title" href="${h}">${t}</a><span class="row-text">${d}</span></div></li>`).join('')}</ul>
</section>

<section aria-labelledby="h-bands">
<h2 id="h-bands">The ${num(bands.length)} band pathways compared</h2>
<p class="lead-sm">Each pathway has a planning target: the number of entries we intend it to cover. The bar shows that target and how much of it the library holds today. All bars share one scale; the full width is ${num(maxTarget)} entries.</p>
<p class="measure-key"><span><i class="key-n" aria-hidden="true"></i>In the library today</span><span><i class="key-t" aria-hidden="true"></i>Planning target</span></p>
<ol class="band-list">${bands.map((b) => `<li>
<h3 class="band-id"><a href="${b.href}"><span class="band-word">Band</span> <span class="band-num">${esc(b.label)}</span></a></h3>
<div class="band-what"><p>${esc(b.represents)}</p><p class="band-meta">${b.start ? `<span>${levelRange(b)}</span>` : ''}<span>${esc(String(b.intensity || '').split(':')[0])}</span></p></div>
<div class="band-measure">${b.library == null ? '' : measure(b.library, b.target, maxTarget)}<dl><div><dt>In the library today</dt><dd>${b.library == null ? 'Not counted' : num(b.library)}</dd></div><div><dt>Planning target</dt><dd>${num(b.target)}</dd></div></dl></div>
</li>`).join('')}</ol>
<p class="fine band-note">${esc(data.bandsNote)}</p>
<p class="fine band-note">${countNote}</p>
</section>

<section aria-labelledby="h-stages">
<h2 id="h-stages">The study roadmap in ${num(stages.length)} stages</h2>
<p class="lead-sm">The stages run in order. In the learning workspace your own roadmap measures each milestone from your real activity and reschedules itself when you change your exam date.</p>
<ol class="stage-rows">${stages.map((s, i) => `<li><span class="step-n" aria-hidden="true">${two(i + 1)}</span><a class="row-title" href="${ROADMAP.href}#${esc(s.id)}">${esc(s.title)}</a><span class="row-text">${esc(s.summary)}</span><span class="row-meta">${plural((s.milestones || []).length, 'milestone')}</span></li>`).join('')}</ol>
<p class="section-more">${more(ROADMAP.href, 'All stages and milestones')}</p>
</section>

<section aria-labelledby="h-topics">
<h2 id="h-topics">Exam topics</h2>
<p class="lead-sm">${num(data.topics.length)} themes that often come up in speaking and writing tasks. Each topic page has its vocabulary, collocations, practice questions written for ${SITE}, and the word families tagged with it.</p>
<ul class="topic-cols">${data.topics.map((t) => `<li><a href="${t.href}">${esc(t.name)}</a><span>${plural(t.families.length, 'family', 'families')}</span></li>`).join('')}</ul>
</section>

<section aria-labelledby="h-honest">
<h2 id="h-honest">What this guide is, and is not</h2>
<div class="plain-two">
<p>It is a way to organise vocabulary study around a target band: which words to learn first, which skills to practise, and how to tell whether the work is being done. Higher pathways ask for more words and for more production from memory.</p>
<p>It is not an official IELTS product, a test, or a prediction. Vocabulary is one part of the exam. Learning it helps, but vocabulary alone cannot guarantee any band, and nothing in ${SITE} is an official score. See the <a href="/disclaimer/">educational disclaimer</a>.</p>
</div>
</section>
</div>`
    out.page('ielts', path, render({
      path, title: `IELTS vocabulary roadmap and band pathways | ${SITE}`,
      description: clip(`A planning guide for IELTS vocabulary: ${num(bands.length)} band pathways from ${bands[0]?.label} to ${bands[bands.length - 1]?.label}, a ${num(stages.length)}-stage study roadmap and ${num(data.topics.length)} exam topics. Our own guide, not official.`, 158),
      body, crumbs: [HOME, HUB],
      jsonld: [{ '@context': 'https://schema.org', '@type': 'ItemList', name: 'Band pathways', numberOfItems: bands.length, itemListElement: bands.map((b, i) => ({ '@type': 'ListItem', position: i + 1, name: `Band ${b.label} vocabulary pathway`, url: abs(b.href) })) }],
    }), { lastmod: version.date })
  }

  // =====================================================================
  // /ielts/band-…/
  // =====================================================================
  bands.forEach((b, idx) => {
    const path = b.href
    const prev = bands[idx - 1]
    const next = bands[idx + 1]
    const scale = Math.max(b.target, b.library || 0, 1)
    const sampleCount = b.sample.reduce((n, g) => n + g.families.length, 0)
    const famRow = (f) => `<li><div class="row-main"><a class="row-title" href="${f.href}">${esc(f.base)}</a><span class="row-text">${esc(clip(f.baseMember.def, 110))}</span><span class="row-words">${f.members.filter((m) => m !== f.baseMember).map((m) => `<a href="${m.href}${multiHash(m)}">${esc(m.word)}</a>`).join(', ')}</span></div><span class="row-meta">${plural(f.members.length, 'word')}</span></li>`
    const body = `<article class="wrap band">
<header class="page-head"><div><p class="kicker">Band pathway</p><h1>Band ${esc(b.label)} vocabulary pathway</h1><p class="entry-meta"><span class="level">Planning target ${num(b.target)} entries</span>${b.start ? `<span class="level">${levelRange(b)} (editorial estimates)</span>` : ''}</p></div><a class="btn btn-primary" href="/app/">Start this pathway</a></header>
<nav class="letters band-scale" aria-label="Band pathways"><ul>${bands.map((x) => `<li><a href="${x.href}"${x === b ? ' aria-current="page"' : ''}>${esc(x.label)}</a></li>`).join('')}</ul></nav>
<div class="entry-grid">
<div class="entry-main">
<p class="lead read">${esc(b.represents)}</p>
<p class="callout">${NON_AFFILIATION} ${OWN_SUMMARY}</p>

<section class="fam-section" aria-labelledby="h-target">
<h2 id="h-target">Planning target and the library today</h2>
${b.library == null ? `<p class="read">The planning target for this pathway is ${num(b.target)} entries. The number of entries in the library could not be counted for it.</p>` : `<div class="target-panel">
${measure(b.library, b.target, scale)}
<dl class="target-nums"><div><dt><i class="key-n" aria-hidden="true"></i>In the library today</dt><dd>${num(b.library)}<small>entries up to level ${b.ceiling}</small></dd></div><div><dt><i class="key-t" aria-hidden="true"></i>Planning target</dt><dd>${num(b.target)}<small>entries</small></dd></div><div><dt>Share of the target</dt><dd>${pct(Math.min(1, b.library / b.target))}<small>${b.library < b.target ? 'written so far' : 'target met'}</small></dd></div></dl>
</div>
<p class="read">${shortfall(b)} Everything that exists is free to study now, and the pathway grows as the library grows.</p>
<div class="table-wrap"><table class="data data-levels"><caption>Entries in the library by level, up to this pathway's highest level</caption><thead><tr><th scope="col">Level</th><th scope="col">Entries</th><th scope="col">In this pathway</th></tr></thead><tbody>${b.byLevel.map((r) => `<tr><th scope="row">${r.level}</th><td class="num">${num(r.n)}</td><td>${r.working ? 'Working level of this pathway' : 'Lower level, included in the count'}</td></tr>`).join('')}</tbody><tfoot><tr><th scope="row">Total</th><td class="num">${num(b.library)}</td><td>${num(b.workingCount)} at the working ${b.working.length === 1 ? 'level' : 'levels'}</td></tr></tfoot></table></div>`}
<p class="fine">${esc(data.bandsNote)}</p>
<p class="fine">${countNote}</p>
</section>

<section class="fam-section" aria-labelledby="h-skills">
<h2 id="h-skills">Vocabulary skills to develop</h2>
<ol class="num-list">${(b.skills || []).map((s, i) => `<li><span class="step-n" aria-hidden="true">${two(i + 1)}</span><span>${esc(s)}</span></li>`).join('')}</ol>
</section>

<section class="fam-section" aria-labelledby="h-kinds">
<h2 id="h-kinds">Kinds of vocabulary studied</h2>
<ul class="tick-list">${(b.vocabulary || []).map((s) => `<li>${esc(s)}</li>`).join('')}</ul>
${b.lists.length ? `<p class="fine after-list">Related selections in the library: ${b.lists.map((l) => `<a href="${l.href}">${esc(l.name)}</a>`).join(', ')}.</p>` : ''}
</section>

<section class="fam-section" aria-labelledby="h-intensity">
<h2 id="h-intensity">Suggested intensity</h2>
<p class="read">${esc(b.intensity)}</p>
<p class="fine after-list">This is a suggestion. You set your own daily minutes in the workspace, and the daily plan adapts to what you actually do.</p>
</section>

<section class="fam-section" aria-labelledby="h-activities">
<h2 id="h-activities">Recommended activities</h2>
<ul class="tick-list tick-list-2">${(b.activities || []).map((s) => `<li>${esc(s)}</li>`).join('')}</ul>
</section>

<section class="fam-section" aria-labelledby="h-focus">
<h2 id="h-focus">Focus list</h2>
<ul class="chips">${(b.focus || []).map((s) => `<li>${esc(s)}</li>`).join('')}</ul>
</section>

${sampleCount ? `<section class="fam-section" aria-labelledby="h-sample">
<h2 id="h-sample">Word families at this level</h2>
<p class="fine">A sample of ${num(sampleCount)} real families from the library at this pathway's working ${b.working.length === 1 ? 'level' : 'levels'}. Each link opens the family with its graph, members and examples.</p>
${b.sample.map((g) => `<h3>${esc(levelLine(g.level))}</h3>
<ul class="rows fam-rows">${g.families.map(famRow).join('')}</ul>`).join('\n')}
</section>` : ''}
</div>
<aside class="entry-side" aria-label="About this pathway">
<section class="side-block"><h2>Study this pathway</h2><p class="fine">Choose band ${esc(b.label)} as your target when the workspace asks about your goals. Every feature is free and works without an account.</p><a class="btn btn-primary btn-block" href="/app/">Start this pathway</a></section>
<section class="side-block"><h2>Study roadmap</h2><p class="fine">The same ${num(stages.length)} stages apply to every band. Your target band decides which words they are filled with.</p>${more(ROADMAP.href, 'The six stages')}</section>
${b.readings ? `<section class="side-block"><h2>Reading practice</h2><p class="fine">${plural(b.readings, 'reading passage')} in the library at ${b.readingLevels.length === 1 ? 'level' : 'levels'} ${b.readingLevels.map(esc).join(' and ')}.</p>${more('/app/#reading', 'Open reading practice')}</section>` : ''}
<section class="side-block"><h2>Exam topics</h2><ul class="tag-list">${data.topics.slice(0, 6).map((t) => `<li><a href="${t.href}">${esc(t.name)}</a></li>`).join('')}</ul>${more(`${HUB.href}#h-topics`, `All ${num(data.topics.length)} topics`)}</section>
<section class="side-block side-status"><h2>Not an official guide</h2><p class="fine">Lexivane wrote this pathway as a planning aid. It is not produced or endorsed by the organisations that own IELTS. <a href="/disclaimer/">Educational disclaimer</a></p></section>
</aside>
</div>
<nav class="prev-next" aria-label="Band pathways, previous and next">${prev ? `<a href="${prev.href}" rel="prev"><span>Previous pathway</span>Band ${esc(prev.label)}</a>` : '<span></span>'}${next ? `<a href="${next.href}" rel="next"><span>Next pathway</span>Band ${esc(next.label)}</a>` : '<span></span>'}</nav>
</article>`
    const focusBit = (b.focus || []).slice(0, 3).map(lower).join(', ')
    out.page('bands', path, render({
      path, title: `Band ${b.label} vocabulary pathway: skills and focus | ${SITE}`,
      description: clip(`Band ${b.label} vocabulary pathway: ${focusBit}. Planning target ${num(b.target)} entries${b.library == null ? '' : `, ${num(b.library)} in the library today`}. Our own guide, not official.`, 158),
      body, crumbs: [HOME, HUB, { name: `Band ${b.label}`, href: path }], ogType: 'article',
      jsonld: sampleCount ? [{ '@context': 'https://schema.org', '@type': 'ItemList', name: `Band ${b.label}: sample word families`, numberOfItems: sampleCount, itemListElement: b.sample.flatMap((g) => g.families).map((f, i) => ({ '@type': 'ListItem', position: i + 1, url: abs(f.href) })) }] : [],
    }), { lastmod: version.date })
  })

  // =====================================================================
  // /ielts/roadmap/
  // =====================================================================
  {
    const path = ROADMAP.href
    const stageLabel = (n) => data.stages.STAGE_LABEL[data.stages.STAGES[n - 1]] || `stage ${n}`
    // one plain sentence per milestone, written from its "measure" in roadmap.json
    const measuredBy = (ms) => {
      const m = ms.measure || {}
      const acc = m.accuracy ? `, with at least ${pct(m.accuracy)} correct` : ''
      const least = m.min ? ` (and at least ${num(m.min)})` : ''
      switch (m.type) {
        case 'assessment': return 'the placement test result, or the level you confirm yourself'
        case 'families': return `the word families you have started: ${pct(m.share)} of your pathway${least}`
        case 'days': return `your activity log: reviews on ${num(m.n)} different days`
        case 'practice': return m.unit === 'tests' ? `the timed tests you complete: ${num(m.n)}` : `your answers in these exercises: ${num(m.n)} answers${acc}`
        case 'stage': return `mastery stages: ${pct(m.share)} of ${m.of === 'studied' ? 'the words you have studied' : 'the words in your pathway'} at ${stageLabel(m.stage)} or higher${least}`
        case 'topics': return `the exam topics in which you have started a word family: ${num(m.n)}`
        case 'reading': return `the reading passages you finish: ${num(m.n)}`
        case 'language': return `the ${esc(m.skill || '')} language sets you study: ${num(m.n)}`.replace(/\s+/g, ' ')
        case 'drafts': return `the practice answers you write and save: ${num(m.n)}`
        case 'attention': return `the number of words marked as needing attention: fewer than ${num(m.max)}`
        case 'accuracy': return `your recall accuracy: ${pct(m.accuracy)} or more over ${num(m.days)} days, with at least ${num(m.answers)} answers`
        case 'checks': return 'the items you tick yourself'
        default: return ''
      }
    }
    const skillCounts = Object.keys(SKILL).map((k) => [k, stages.reduce((n, s) => n + (s.milestones || []).filter((m) => m.skill === k).length, 0)]).filter(([, n]) => n)
    const hasWeights = stages.every((s) => Number(s.weight) > 0)
    const body = `<article class="wrap roadmap-page">
<header class="page-head"><div><p class="kicker">IELTS roadmap</p><h1>Six stages, from first words to exam day</h1><p class="lead">The roadmap puts vocabulary study in order: ${num(stages.length)} stages and ${num(milestoneCount)} milestones. This page shows the plan itself. Your personal version lives in the learning workspace.</p></div><a class="btn btn-primary" href="/app/#roadmap">Open my roadmap</a></header>
<div class="entry-grid">
<div class="entry-main">
<p class="callout">${esc(roadmap.note || '')} ${NON_AFFILIATION}</p>
<section class="fam-section fam-first" aria-labelledby="h-personal">
<h2 id="h-personal">How your personal roadmap works</h2>
<p class="read">In the workspace, a milestone is never ticked just because you opened a page. Each one is measured from your real activity: the families you have started, the answers you have given, the passages you have finished. Under every milestone below you can see what it is measured by.</p>
<p class="read">If you give an exam date, the workspace spreads the stages over the time you have, and it reschedules them when you change the date. Without a date, the stages simply follow one another at your own pace.</p>
</section>
${hasWeights ? `<figure class="share">
<div class="share-bar" aria-hidden="true">${stages.map((s, i) => `<span style="flex-grow:${Math.round(s.weight * 1000)}"><b>${two(i + 1)}</b><i>${pct(s.weight)}</i></span>`).join('')}</div>
<figcaption>How the schedule is shared between the stages: ${stages.map((s, i) => `${two(i + 1)} ${esc(s.title)} ${pct(s.weight)}`).join(', ')}.</figcaption>
</figure>` : ''}
<ol class="roadmap">${stages.map((s, i) => `<li id="${esc(s.id)}" class="stage">
<div class="stage-head"><span class="stage-no" aria-hidden="true">${two(i + 1)}</span><h2>${esc(s.title)}</h2><p class="stage-meta">${hasWeights ? `<span>${pct(s.weight)} of the schedule</span>` : ''}<span>${plural((s.milestones || []).length, 'milestone')}</span></p></div>
<p class="stage-sum">${esc(s.summary)}</p>
<ol class="milestones">${(s.milestones || []).map((ms) => {
      const by = measuredBy(ms)
      const items = ms.measure && Array.isArray(ms.measure.items) ? ms.measure.items : []
      return `<li><div class="ms-head"><h3>${esc(ms.title)}</h3>${SKILL[ms.skill] ? `<span class="skill-tag">${SKILL[ms.skill]}</span>` : ''}</div><p>${esc(ms.text)}</p>${items.length ? `<ul class="points">${items.map((it) => `<li>${esc(it.text)}</li>`).join('')}</ul>` : ''}${by ? `<p class="ms-by"><span>Measured by</span>${by}</p>` : ''}</li>`
    }).join('')}</ol>
<p class="stage-open">${more(`/app/#roadmap-${esc(s.id)}`, 'Open this stage in the workspace')}</p>
</li>`).join('')}</ol>
</div>
<aside class="entry-side" aria-label="About the roadmap">
<section class="side-block"><h2>Stages</h2><ol class="side-steps">${stages.map((s, i) => `<li><span aria-hidden="true">${two(i + 1)}</span><a href="#${esc(s.id)}">${esc(s.title)}</a></li>`).join('')}</ol></section>
<section class="side-block"><h2>Your own roadmap</h2><p class="fine">Free, with no account needed. As a guest your roadmap is kept in your browser.</p><a class="btn btn-primary btn-block" href="/app/#roadmap">Open my roadmap</a></section>
${skillCounts.length ? `<section class="side-block"><h2>Milestones by skill</h2><dl class="skill-counts">${skillCounts.map(([k, n]) => `<div><dt><span class="skill-tag">${SKILL[k]}</span></dt><dd>${num(n)}</dd></div>`).join('')}</dl><p class="fine">The other ${num(milestoneCount - skillCounts.reduce((n, [, c]) => n + c, 0))} milestones are about vocabulary itself and carry no skill label.</p></section>` : ''}
<section class="side-block"><h2>Band pathways</h2><ul class="tag-list">${bands.map((b) => `<li><a href="${b.href}">${esc(b.label)}</a></li>`).join('')}</ul>${more(HUB.href, 'Compare the pathways')}</section>
<section class="side-block side-status"><h2>What Lexivane does not do</h2><p class="fine">It does not grade writing or speaking, and it gives no official score. Finishing the roadmap does not guarantee any band.</p></section>
</aside>
</div>
</article>`
    out.page('ielts', path, render({
      path, title: `IELTS study roadmap: six stages and milestones | ${SITE}`,
      description: clip(`A vocabulary study roadmap in ${num(stages.length)} stages and ${num(milestoneCount)} milestones, from ${lower(stages[0]?.title || 'the first stage')} to ${lower(stages[stages.length - 1]?.title || 'the last')}. Measured from real activity; our own plan, not official.`, 158),
      body, crumbs: [HOME, HUB, ROADMAP], ogType: 'article',
      jsonld: [{ '@context': 'https://schema.org', '@type': 'ItemList', name: 'Study roadmap stages', numberOfItems: stages.length, itemListOrder: 'https://schema.org/ItemListOrderAscending', itemListElement: stages.map((s, i) => ({ '@type': 'ListItem', position: i + 1, name: s.title, url: `${abs(path)}#${s.id}` })) }],
    }), { lastmod: version.date })
  }

  return { stats }
}
