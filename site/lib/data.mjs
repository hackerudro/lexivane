// Loads the vocabulary database from src/data and builds the indexes the pages need.
// Nothing here writes to src/; the files are only read.
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import { fromRoot, readJson, slugify, hash } from './core.mjs'

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Copies used only if src/lib/data.js cannot be imported in Node (the build says so).
const FALLBACK_LISTS = [
  { id: 'essential', name: 'Everyday essentials', note: 'Words you need in almost every conversation.' },
  { id: 'oxford3000', name: 'Core vocabulary', note: 'High-frequency words for general English. Our own selection.' },
  { id: 'oxford5000', name: 'Extended core vocabulary', note: 'Upper-intermediate and advanced general vocabulary. Our own selection.' },
  { id: 'awl', name: 'Academic vocabulary', note: 'Word families that are common in academic reading and writing. Our own selection.' },
  { id: 'ielts', name: 'Exam topics', note: 'Useful for speaking and writing tasks in exams such as IELTS. Not an official list.' },
  { id: 'business', name: 'Business English', note: 'Meetings, reports, email and negotiation.' },
  { id: 'healthcare', name: 'Healthcare', note: 'Health, medicine and patient care.' },
  { id: 'technology', name: 'Technology', note: 'Digital life, software and innovation.' },
  { id: 'science', name: 'Scientific research', note: 'Research methods, evidence and results.' },
  { id: 'leadership', name: 'Leadership and management', note: 'Leading people and running projects.' },
  { id: 'everyday', name: 'Advanced everyday English', note: 'Precise words for daily life.' },
  { id: 'personal', name: 'My vocabulary', note: 'Words you added or imported yourself.' },
]
const FALLBACK_TOPICS = ['education', 'environment', 'technology', 'healthcare', 'government', 'society', 'employment', 'economy', 'globalization', 'science', 'culture', 'transportation', 'crime', 'urbanization']
const FALLBACK_ALIAS = { 'im-': 'in-', 'il-': 'in-', 'ir-': 'in-', 'em-': 'en-', '-sion': '-tion', '-ation': '-tion', '-ition': '-tion', '-ization': '-tion', '-ion': '-tion', '-ence': '-ance', '-ible': '-able', '-ical': '-ic', '-or': '-er', '-ise': '-ize', '-ily': '-ly', '-ally': '-ly' }
function fallbackAffixMatches(item, label) {
  const l = String(label).toLowerCase().trim()
  const variants = String(item.affix || item.id).toLowerCase().split('/').map((s) => s.trim())
  variants.push(String(item.id).toLowerCase())
  return variants.includes(l) || variants.includes(FALLBACK_ALIAS[l])
}
function fallbackFindSurface(sentence, m) {
  if (!sentence) return null
  const surfaces = [m.word, ...(m.forms || []), ...(m.alt || [])].sort((a, b) => b.length - a.length)
  const hit = new RegExp(`(^|[^A-Za-z])(${surfaces.map(escRe).join('|')})(?![A-Za-z])`, 'i').exec(sentence)
  if (!hit) return null
  const start = hit.index + hit[1].length
  return { text: hit[2], start, end: start + hit[2].length }
}

const STAGE_FALLBACK = {
  STAGES: ['discovered', 'recognized', 'recalled', 'applied', 'mastered'],
  STAGE_LABEL: { discovered: 'Discovered', recognized: 'Recognized', recalled: 'Recalled', applied: 'Applied', mastered: 'Mastered' },
  STAGE_NOTE: {
    discovered: 'Introduced in a lesson. Nothing proven yet.',
    recognized: 'You have answered correctly at least once.',
    recalled: 'You remembered it again after a day or more.',
    applied: 'You have produced it from memory and kept it for a week.',
    mastered: 'Held for 30 days with at least 80% accuracy, including production.',
  },
  GRADES: [{ id: 'forgot', label: 'Forgot', key: '1' }, { id: 'hard', label: 'Difficult', key: '2' }, { id: 'good', label: 'Good', key: '3' }, { id: 'easy', label: 'Easy', key: '4' }],
}

export const EX_LABEL = { everyday: 'Everyday', professional: 'Professional', speaking: 'Speaking', writing: 'Academic writing' }
export const EX_KEYS = ['everyday', 'professional', 'speaking', 'writing']
export const POS_ORDER = ['noun', 'verb', 'adjective', 'adverb']
export const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']

export async function loadData(warn) {
  // ----- constants shared with the app -----
  let LISTS = FALLBACK_LISTS
  let TOPICS = FALLBACK_TOPICS
  let affixMatches = fallbackAffixMatches
  let findSurface = fallbackFindSurface
  try {
    const mod = await import(pathToFileURL(fromRoot('src/lib/data.js')).href)
    if (!Array.isArray(mod.LISTS) || !Array.isArray(mod.TOPICS)) throw new Error('LISTS / TOPICS are not exported')
    LISTS = mod.LISTS
    TOPICS = mod.TOPICS
    if (typeof mod.affixMatches === 'function') affixMatches = mod.affixMatches
    if (typeof mod.findSurface === 'function') findSurface = mod.findSurface
  } catch (err) {
    warn(`src/lib/data.js could not be imported in Node (${err.message}). Using the copies of LISTS and TOPICS kept in site/lib/data.mjs.`)
  }
  let stages = STAGE_FALLBACK
  try {
    const mod = await import(pathToFileURL(fromRoot('src/lib/srs.js')).href)
    if (mod.STAGES && mod.STAGE_LABEL && mod.STAGE_NOTE && mod.GRADES) stages = { STAGES: mod.STAGES, STAGE_LABEL: mod.STAGE_LABEL, STAGE_NOTE: mod.STAGE_NOTE, GRADES: mod.GRADES }
  } catch (err) {
    warn(`src/lib/srs.js could not be imported (${err.message}). Using the stage names kept in site/lib/data.mjs.`)
  }

  // ----- families and words -----
  const famDir = fromRoot('src/data/families')
  const raw = []
  for (const file of fs.readdirSync(famDir).filter((f) => f.endsWith('.json')).sort()) {
    const arr = JSON.parse(fs.readFileSync(`${famDir}/${file}`, 'utf8'))
    if (Array.isArray(arr)) raw.push(...arr)
  }
  const review = readJson('src/data/meta/review.json')
  const contentVersion = readJson('src/data/meta/content-version.json')
  const history = readJson('src/data/meta/history.json')

  const families = []
  const famById = new Map()
  const pageBySlug = new Map()
  const slugOwner = new Map() // slug -> lower-cased spelling, to catch two spellings on one address
  let skippedNoDef = 0
  let skippedFamilies = 0
  for (const f of raw) {
    if (!f || !f.id || famById.has(f.id) || !Array.isArray(f.members)) { skippedFamilies++; continue }
    const seen = new Set()
    const members = []
    for (const m of f.members) {
      if (!m || !m.word) continue
      // entries without a definition get no page and are left out of every list
      if (!String(m.def || '').trim()) { skippedNoDef++; continue }
      const key = `${String(m.word).toLowerCase().trim()}|${m.pos}`
      if (seen.has(key)) continue
      seen.add(key)
      members.push({ ...m, ex: m.ex || {}, syn: m.syn || [], ant: m.ant || [], col: m.col || [], affixes: m.affixes || [], forms: m.forms || [], alt: m.alt || [], key, famId: f.id, slug: slugify(m.word) })
    }
    if (!members.length) { skippedFamilies++; continue }
    const base = members.find((m) => m.role === 'base') || members[0]
    const fam = { ...f, lists: f.lists || [], topics: f.topics || [], related: f.related || [], lookalikes: f.lookalikes || [], members, baseMember: base, href: `/families/${f.id}/`, review: review[f.id] || null }
    families.push(fam)
    famById.set(fam.id, fam)
    for (const m of members) {
      if (!m.slug) continue
      const lower = m.word.toLowerCase()
      if (slugOwner.has(m.slug) && slugOwner.get(m.slug) !== lower) {
        warn(`"${m.word}" and "${slugOwner.get(m.slug)}" share the address /words/${m.slug}/; "${m.word}" (${fam.id}) is shown on the same page.`)
      }
      slugOwner.set(m.slug, slugOwner.get(m.slug) || lower)
      m.href = `/words/${m.slug}/`
      if (!pageBySlug.has(m.slug)) pageBySlug.set(m.slug, { slug: m.slug, word: m.word, href: m.href, entries: [] })
      pageBySlug.get(m.slug).entries.push(m)
    }
  }
  families.sort((a, b) => a.id.localeCompare(b.id, 'en'))
  const wordPages = [...pageBySlug.values()].sort((a, b) => a.word.localeCompare(b.word, 'en', { sensitivity: 'base' }))
  for (const p of wordPages) p.letter = /^[a-z]/.test(p.slug) ? p.slug[0] : '0'

  // spelling -> page address (exact spelling first, then accepted spelling variants)
  const hrefByWord = new Map()
  for (const p of wordPages) hrefByWord.set(p.word.toLowerCase(), p.href)
  for (const p of wordPages) for (const m of p.entries) for (const a of m.alt) if (!hrefByWord.has(a.toLowerCase())) hrefByWord.set(a.toLowerCase(), p.href)
  const wordHref = (w) => hrefByWord.get(String(w || '').toLowerCase().trim()) || null

  // ----- affixes -----
  const affixes = readJson('src/data/affixes.json')
  const affixKinds = [
    { kind: 'prefixes', one: 'Prefix', many: 'Prefixes', items: affixes.prefixes || [] },
    { kind: 'suffixes', one: 'Suffix', many: 'Suffixes', items: affixes.suffixes || [] },
    { kind: 'roots', one: 'Root', many: 'Roots', items: affixes.roots || [] },
  ]
  const allMembers = families.flatMap((f) => f.members)
  for (const group of affixKinds) {
    for (const item of group.items) {
      item.kind = group.kind
      item.slug = slugify(String(item.id).replace(/-/g, ''))
      item.href = `/${group.kind}/${item.slug}/`
      item.label = item.affix || item.id
      // library words that carry this affix, according to the affix labels on the entries
      item.words = group.kind === 'roots' ? [] : allMembers.filter((m) => m.affixes.some((l) => affixMatches(item, l)))
    }
  }
  const labelled = [...affixKinds[0].items, ...affixKinds[1].items]
  const affixOf = (label) => labelled.find((item) => affixMatches(item, label)) || null
  const rootByWord = new Map()
  for (const item of affixKinds[2].items) for (const ex of item.examples || []) if (!rootByWord.has(ex.word.toLowerCase())) rootByWord.set(ex.word.toLowerCase(), item)

  // ----- comparisons -----
  const confused = readJson('src/data/confused.json').filter((g) => g && Array.isArray(g.words) && g.words.length >= 2)
  const compareByWord = new Map()
  for (const g of confused) {
    g.slug = g.words.map((w) => slugify(w.word)).join('-vs-')
    g.href = `/compare/${g.slug}/`
    g.name = g.words.map((w) => w.word).join(' vs ')
    for (const w of g.words) {
      const k = w.word.toLowerCase()
      if (!compareByWord.has(k)) compareByWord.set(k, [])
      compareByWord.get(k).push(g)
    }
  }

  // ----- pathways and exam topics -----
  // Three list ids date from the first version of the app and are kept because saved
  // study plans refer to them. They are our own selections, so their public addresses
  // must not carry a publisher's name.
  const PUBLIC_SLUG = { oxford3000: 'core', oxford5000: 'extended-core', awl: 'academic' }
  const byPriority = (a, b) => (a.priority || 9) - (b.priority || 9) || a.id.localeCompare(b.id, 'en')
  // A pathway or topic without any family gets no page and appears in no list.
  const emptyLists = []
  const lists = LISTS.filter((l) => l.id !== 'personal').map((l) => {
    const fams = families.filter((f) => f.lists.includes(l.id)).sort(byPriority)
    return { ...l, href: `/topics/${PUBLIC_SLUG[l.id] || l.id}/`, families: fams, words: fams.reduce((n, f) => n + f.members.length, 0) }
  }).filter((l) => l.families.length || (emptyLists.push(`pathway "${l.id}"`), false))
  const ielts = readJson('src/data/ielts.json')
  const readings = readJson('src/data/readings.json')
  const topics = (ielts.topics || []).filter((t) => TOPICS.includes(t.id)).map((t) => ({
    ...t,
    href: `/topics/ielts/${t.id}/`,
    families: families.filter((f) => f.topics.includes(t.id)).sort(byPriority),
    readings: readings.filter((r) => r.topic === t.id),
  })).filter((t) => t.families.length || (emptyLists.push(`exam topic "${t.id}"`), false))
  if (emptyLists.length) warn(`No page was built for ${emptyLists.join(', ')}: no family in the library is tagged with it.`)
  const listById = new Map(lists.map((l) => [l.id, l]))
  const topicById = new Map(topics.map((t) => [t.id, t]))

  // ----- statistics (computed, never typed in) -----
  const stats = {
    families: families.length,
    words: allMembers.length,
    wordPages: wordPages.length,
    examples: allMembers.reduce((n, m) => n + EX_KEYS.filter((k) => String(m.ex[k] || '').trim()).length, 0),
    collocations: allMembers.reduce((n, m) => n + m.col.length, 0),
  }

  // ----- word of the day: base words with all four examples, in a fixed shuffled order -----
  const wotd = families
    .filter((f) => (f.priority || 9) === 1 && f.baseMember.role === 'base' && EX_KEYS.every((k) => String(f.baseMember.ex[k] || '').trim()) && f.baseMember.ipa && f.baseMember.slug)
    .map((f) => f.baseMember)
    .sort((a, b) => hash(a.key).localeCompare(hash(b.key)) || a.key.localeCompare(b.key))
    .slice(0, 366)

  // ----- band pathways and the study roadmap (src/data/bands.json, src/data/roadmap.json) -----
  // "In the library today" is counted, never typed in: the entries whose level lies between
  // the lowest level and the pathway's ceiling. An entry without a level of its own is
  // counted at its family's level.
  const levelOf = (m) => (LEVELS.includes(m.cefr) ? m.cefr : LEVELS.includes(famById.get(m.famId).level) ? famById.get(m.famId).level : null)
  const levelCounts = Object.fromEntries(LEVELS.map((l) => [l, 0]))
  let ownLevel = 0
  let noLevel = 0
  for (const m of allMembers) {
    const l = levelOf(m)
    if (l) levelCounts[l]++
    else noLevel++
    if (LEVELS.includes(m.cefr)) ownLevel++
  }
  const bandsFile = readJson('src/data/bands.json')
  const usedSample = new Set()
  const bands = (bandsFile.bands || []).filter((b) => b && b.id && b.slug).map((b) => {
    const e = b.engine || {}
    const lo = LEVELS.indexOf(e.start)
    const hi = LEVELS.indexOf(e.ceiling)
    const ok = lo >= 0 && hi >= lo
    if (!ok) warn(`bands.json: band ${b.id} has no usable engine.start / engine.ceiling, so its "in the library today" number is left out.`)
    const upTo = ok ? LEVELS.slice(0, hi + 1) : []
    const working = ok ? LEVELS.slice(lo, hi + 1) : []
    const sum = (ls) => ls.reduce((n, l) => n + levelCounts[l], 0)
    const bandLists = (e.lists || []).map((id) => listById.get(id)).filter(Boolean)
    // a real sample of families at the pathway's working levels: its own pathways first,
    // "learn first" families first, and families not yet shown on a lower band's page first
    const perLevel = working.filter((l) => families.some((f) => f.level === l))
    const quota = perLevel.length ? Math.ceil(12 / perLevel.length) : 0
    const sample = perLevel.map((level) => {
      const inLists = (f) => (f.lists.some((id) => (e.lists || []).includes(id)) ? 0 : 1)
      const picked = families.filter((f) => f.level === level)
        .map((f) => ({ f, k: [usedSample.has(f.id) ? 1 : 0, inLists(f), f.priority || 9, hash(`${b.slug}:${f.id}`)] }))
        .sort((x, y) => x.k[0] - y.k[0] || x.k[1] - y.k[1] || x.k[2] - y.k[2] || x.k[3].localeCompare(y.k[3]))
        .slice(0, quota).map((x) => x.f)
      for (const f of picked) usedSample.add(f.id)
      return { level, families: picked.sort((x, y) => x.id.localeCompare(y.id, 'en')) }
    })
    return {
      ...b, label: String(b.id), href: `/ielts/${b.slug}/`, target: Number(b.target) || 0,
      start: ok ? e.start : null, ceiling: ok ? e.ceiling : null, upTo, working,
      library: ok ? sum(upTo) : null, workingCount: ok ? sum(working) : null,
      byLevel: upTo.map((l) => ({ level: l, n: levelCounts[l], working: working.includes(l) })),
      lists: bandLists, sample,
      readings: readings.filter((r) => (e.reading || []).includes(r.level)).length, readingLevels: e.reading || [],
    }
  })
  const roadmap = readJson('src/data/roadmap.json')

  return {
    bands, bandsNote: String(bandsFile.note || ''), roadmap, levelCounts, levelStats: { ownLevel, noLevel, fromFamily: allMembers.length - ownLevel - noLevel },
    LISTS, TOPICS, stages, findSurface,
    families, famById, wordPages, pageBySlug, wordHref, allMembers,
    affixKinds, affixOf, rootByWord,
    confused, compareByWord,
    lists, listById, topics, topicById, readings,
    review, contentVersion, history, stats, wotd,
    skippedNoDef, skippedFamilies,
  }
}

// "Not yet editor-reviewed" unless src/data/meta/review.json says otherwise for the family.
export function reviewLine(fam) {
  const r = fam.review
  const status = String((r && (r.status || r.state)) || '').toLowerCase()
  const date = r && (r.date || r.reviewed || r.at) ? ` ${String(r.date || r.reviewed || r.at).slice(0, 10)}` : ''
  if (/^(machine|ai|auto)/.test(status)) return `Machine-reviewed${date}`
  if (/^(editor|human|reviewed|approved)/.test(status)) return `Editor-reviewed${date}`
  return 'Not yet editor-reviewed'
}

export const levelLine = (level) => (level ? `Level ${level} (editorial estimate)` : 'Level not set')
