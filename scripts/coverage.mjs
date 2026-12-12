// Counts what the vocabulary library really holds and where it is thin.
//
//   node scripts/coverage.mjs            print the report and write docs/COVERAGE.md
//   node scripts/coverage.mjs --check    write nothing; exit 1 if docs/COVERAGE.md is out of date
//   node scripts/coverage.mjs --json     print the figures as JSON, write nothing
//
// Every figure is computed from the files in src/data. Nothing here is typed by hand, and the
// output has no timestamp: the same data always gives the same report.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { LISTS, TOPICS, POS } from '../src/lib/data.js'
import { VOCAB_TRANSLATIONS } from '../src/i18n/index.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const DEFAULT_DATA_DIR = path.join(ROOT, 'src', 'data')
export const DEFAULT_OUT = path.join(ROOT, 'docs', 'COVERAGE.md')

export const GOAL = 8000 // entries the owner set as the size of the finished library (10,000 until 2026-12-12)
export const THIN = 20 // a category with fewer families than this is "thin"
export const BATCH_LIMIT = 150 // families per batch (docs/CONTENT-PIPELINE.md)
// Topic ids the owner asked for that the library did not have as topics before version 3.
export const REQUESTED_TOPICS = ['psychology', 'literature', 'philosophy', 'research', 'politics']
const LEVEL_ORDER = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']
const STATUS_ORDER = ['editor-reviewed', 'auto-reviewed', 'unreviewed']

const list = (v) => (Array.isArray(v) ? v : [])
const str = (v) => typeof v === 'string' && v.trim().length > 0
const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch (e) { return fallback } }
const n = (v) => Number(v).toLocaleString('en-US')
const pct = (part, whole) => (whole ? `${((part / whole) * 100).toFixed(1)}%` : 'n/a')
const round = (v, d = 2) => Number(v).toFixed(d)

export function computeCoverage(dataDir = DEFAULT_DATA_DIR) {
  const famDir = path.join(dataDir, 'families')
  const files = fs.readdirSync(famDir).filter((f) => f.endsWith('.json')).sort()
  const families = files.flatMap((f) => list(readJson(path.join(famDir, f), [])))
  const review = readJson(path.join(dataDir, 'meta', 'review.json'), {})
  const version = readJson(path.join(dataDir, 'meta', 'content-version.json'), { version: '0', date: '' })
  const bandsFile = readJson(path.join(dataDir, 'bands.json'), { note: '', bands: [] })

  const keys = new Set()
  const spellings = new Set()
  let members = 0
  const byLevel = Object.fromEntries(LEVEL_ORDER.map((l) => [l, { own: 0, inherited: 0, families: 0 }]))
  let noLevel = 0
  const byPos = Object.fromEntries(POS.map((p) => [p, 0]))
  const listIds = LISTS.map((l) => l.id).filter((id) => id !== 'personal')
  const byList = Object.fromEntries(listIds.map((id) => [id, { families: 0, entries: 0 }]))
  const topicIds = [...new Set([...TOPICS, ...REQUESTED_TOPICS])]
  const byTopic = Object.fromEntries(topicIds.map((id) => [id, { families: 0, entries: 0 }]))
  let noTopic = { families: 0, entries: 0 }
  const byStatus = {}
  const size = {}
  const translations = VOCAB_TRANSLATIONS.map((t) => ({ id: t.id, name: t.name, field: t.field, status: t.status, entries: 0, senses: 0, sensesTotal: 0 }))

  for (const fam of families) {
    const ms = list(fam.members)
    members += ms.length
    size[ms.length] = (size[ms.length] || 0) + 1
    if (byLevel[fam.level]) byLevel[fam.level].families++
    const status = (review[fam.id] && review[fam.id].status) || 'unreviewed'
    byStatus[status] = byStatus[status] || { families: 0, entries: 0 }
    byStatus[status].families++
    byStatus[status].entries += ms.length
    for (const id of new Set(list(fam.lists))) {
      byList[id] = byList[id] || { families: 0, entries: 0, unknown: true }
      byList[id].families++
      byList[id].entries += ms.length
    }
    const topics = new Set(list(fam.topics))
    if (!topics.size) { noTopic.families++; noTopic.entries += ms.length }
    for (const id of topics) {
      byTopic[id] = byTopic[id] || { families: 0, entries: 0, unknown: true }
      byTopic[id].families++
      byTopic[id].entries += ms.length
    }
    for (const m of ms) {
      keys.add(`${String(m.word).toLowerCase().trim()}|${m.pos}`)
      spellings.add(String(m.word).toLowerCase().trim())
      byPos[m.pos] = (byPos[m.pos] || 0) + 1
      // the level the app uses for an entry: its own estimate, or the family's when it has none
      const own = LEVEL_ORDER.includes(m.cefr)
      const level = own ? m.cefr : fam.level
      if (byLevel[level]) byLevel[level][own ? 'own' : 'inherited']++
      else noLevel++
      for (const t of translations) {
        if (str(m[t.field])) t.entries++
        for (const s of list(m.senses)) { t.sensesTotal++; if (s && str(s[t.field])) t.senses++ }
      }
    }
  }

  const entries = members
  const levelTotal = (l) => byLevel[l].own + byLevel[l].inherited
  const cumulative = {}
  let run = 0
  for (const l of LEVEL_ORDER) { run += levelTotal(l); cumulative[l] = run }

  const bands = list(bandsFile.bands).map((b) => {
    const ceiling = b.engine && b.engine.ceiling
    const available = cumulative[ceiling] ?? null
    return { id: b.id, slug: b.slug, target: b.target, ceiling, available, difference: available === null ? null : available - b.target }
  })

  // entries still needed at each level so that every pathway target is met, lowest level first
  const targetAt = {}
  for (const b of bands) if (b.ceiling && b.available !== null) targetAt[b.ceiling] = Math.max(targetAt[b.ceiling] || 0, b.target)
  const levelNeeds = []
  let added = 0
  for (const l of LEVEL_ORDER) {
    if (targetAt[l] === undefined) continue
    const need = Math.max(0, targetAt[l] - cumulative[l] - added)
    levelNeeds.push({ level: l, target: targetAt[l], have: cumulative[l], need })
    added += need
  }

  const categories = [
    ...listIds.map((id) => ({ kind: 'pathway list', id, name: (LISTS.find((l) => l.id === id) || {}).name || id, ...byList[id], requested: false })),
    ...topicIds.map((id) => ({ kind: 'topic', id, name: id, ...byTopic[id], requested: REQUESTED_TOPICS.includes(id) })),
  ]
  const empty = categories.filter((c) => c.families === 0)
  const thin = categories.filter((c) => c.families > 0 && c.families < THIN).sort((a, b) => a.families - b.families || a.id.localeCompare(b.id))
  // requested topics first (in the owner's order), then other empty categories, then thin ones from the thinnest
  const order = [
    ...REQUESTED_TOPICS.map((id) => empty.find((c) => c.kind === 'topic' && c.id === id) || thin.find((c) => c.kind === 'topic' && c.id === id)).filter(Boolean),
    ...empty.filter((c) => !c.requested),
    ...thin.filter((c) => !c.requested),
  ]

  // for information: the five smallest categories that are above the "thin" line
  const smallest = categories.filter((x) => x.families >= THIN).sort((a, b) => a.families - b.families || a.id.localeCompare(b.id)).slice(0, 5)

  const avg = families.length ? members / families.length : 0
  const gap = Math.max(0, GOAL - entries)
  const familiesNeeded = avg ? Math.ceil(gap / avg) : 0
  return {
    version, files: files.length, families: families.length, entries, uniqueKeys: keys.size, spellings: spellings.size,
    avg, size, byLevel, cumulative, noLevel, byPos, byList, byTopic, noTopic, byStatus, translations,
    bands, bandsNote: bandsFile.note || '', levelNeeds, categories, empty, thin, order, smallest,
    gap, familiesNeeded, batchesNeeded: Math.ceil(familiesNeeded / BATCH_LIMIT), listIds, topicIds,
  }
}

export function renderCoverage(c) {
  const md = []
  const table = (head, rows) => { md.push(`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`); for (const r of rows) md.push(`| ${r.join(' | ')} |`); md.push('') }
  const listName = (id) => (LISTS.find((l) => l.id === id) || {}).name || id

  md.push('# Vocabulary coverage', '')
  md.push('Generated by `npm run coverage` (`scripts/coverage.mjs`) from the files in `src/data/`. Do not edit this file by hand: change the data and run the command again.', '')
  md.push(`Content version ${c.version.version}${c.version.date ? `, dated ${c.version.date}` : ''}.`, '')

  md.push('## Totals', '')
  table(['Measure', 'Value'], [
    ['Word families', n(c.families)],
    ['Entries (one word as one part of speech)', n(c.entries)],
    ['Unique spellings', n(c.spellings)],
    ['Average members per family', round(c.avg)],
    ['Goal', `${n(GOAL)} entries`],
    ['Gap to the goal', c.gap ? `${n(c.gap)} entries (${pct(c.entries, GOAL)} of the goal reached)` : `None: the goal is reached, with ${n(c.entries - GOAL)} entries more than it asks for`],
    ['Data files', n(c.files)],
  ])
  md.push('How the totals are counted: a family is one object in `src/data/families/*.json`; an entry is one member of a family, identified by `word|part of speech`. The same spelling used as two parts of speech (for example "abuse" as a noun and as a verb) is two entries and one spelling.' + (c.uniqueKeys !== c.entries ? ` **${n(c.entries - c.uniqueKeys)} entries share a \`word|pos\` with another entry; run \`npm run validate\`.**` : ''), '')
  md.push('Families by number of members: ' + Object.keys(c.size).map(Number).sort((a, b) => a - b).map((k) => `${k} members: ${n(c.size[k])}`).join('; ') + '.', '')

  md.push('## Entries by level', '')
  md.push('Levels are Lexivane\'s editorial estimates, not official CEFR ratings. An entry is counted at its own level when it has one, and at its family\'s level when it has none (the app does the same).', '')
  const levels = LEVEL_ORDER.filter((l) => c.byLevel[l].own + c.byLevel[l].inherited + c.byLevel[l].families > 0 || ['A2', 'B1', 'B2', 'C1', 'C2'].includes(l))
  table(['Level', 'Entries', 'With their own level', 'Using the family level', 'Entries at or below this level', 'Families (by family level)'],
    levels.map((l) => [l, n(c.byLevel[l].own + c.byLevel[l].inherited), n(c.byLevel[l].own), n(c.byLevel[l].inherited), n(c.cumulative[l]), n(c.byLevel[l].families)]))
  if (c.noLevel) md.push(`${n(c.noLevel)} entries have no usable level.`, '')

  md.push('## Entries by part of speech', '')
  table(['Part of speech', 'Entries', 'Share'], Object.keys(c.byPos).map((p) => [p, n(c.byPos[p]), pct(c.byPos[p], c.entries)]))

  md.push('## By pathway list', '')
  md.push(`A family may be in several pathway lists. It is counted once in the totals above and once in each list it belongs to, so the rows below add up to more than ${n(c.families)} families.`, '')
  table(['List id', 'Shown as', 'Families', 'Entries', 'Share of all families'],
    Object.keys(c.byList).map((id) => [`\`${id}\``, listName(id) + (c.byList[id].unknown ? ' (not a known list)' : ''), n(c.byList[id].families), n(c.byList[id].entries), pct(c.byList[id].families, c.families)]))

  md.push('## By topic', '')
  md.push('A family may have several topics, or none. It is counted once in the totals and once in each topic it has.', '')
  table(['Topic id', 'Families', 'Entries', 'Share of all families'],
    Object.keys(c.byTopic).map((id) => [`\`${id}\`` + (c.byTopic[id].unknown ? ' (not a known topic)' : ''), n(c.byTopic[id].families), n(c.byTopic[id].entries), pct(c.byTopic[id].families, c.families)]))
  md.push(`Families with no topic: ${n(c.noTopic.families)} (${n(c.noTopic.entries)} entries).`, '')

  md.push('## Review status', '')
  md.push('`auto-reviewed` means an automated reviewer re-read the entry. It is not a human sign-off. Only `editor-reviewed` means a person checked it.', '')
  const statuses = [...STATUS_ORDER, ...Object.keys(c.byStatus).filter((s) => !STATUS_ORDER.includes(s)).sort()]
  table(['Status', 'Families', 'Entries'], statuses.map((s) => [`\`${s}\``, n((c.byStatus[s] || {}).families || 0), n((c.byStatus[s] || {}).entries || 0)]))

  md.push('## Translation coverage', '')
  table(['Language', 'Field', 'Status', 'Entries translated', 'Share', 'Extra senses translated'],
    c.translations.map((t) => [t.name, `\`${t.field}\``, t.status, `${n(t.entries)} of ${n(c.entries)}`, pct(t.entries, c.entries), t.sensesTotal ? `${n(t.senses)} of ${n(t.sensesTotal)}` : 'no extra senses in the library']))
  md.push('"Translated" means the field is filled in. It says nothing about whether the translation has been checked: see the status column.', '')

  md.push('## Band pathways against their planning targets', '')
  if (c.bandsNote) md.push(`> ${c.bandsNote}`, '')
  md.push('For each pathway, "available" is the number of entries at or below the pathway\'s highest level (`engine.ceiling` in `src/data/bands.json`), counted from the lowest level up.', '')
  table(['Pathway', 'Highest level', 'Planning target', 'Entries available', 'Difference', 'Share of target'],
    c.bands.map((b) => [b.id, b.ceiling || '-', n(b.target), b.available === null ? 'not measurable' : n(b.available), b.difference === null ? '-' : (b.difference >= 0 ? `+${n(b.difference)}` : `-${n(-b.difference)}`), b.available === null ? '-' : pct(b.available, b.target)]))

  md.push('## Gaps', '')
  md.push(`### Gap to ${n(GOAL)} entries`, '')
  if (c.gap) md.push(`${n(c.gap)} entries are missing. At the current average of ${round(c.avg)} members per family that is about ${n(c.familiesNeeded)} more families, or at least ${n(c.batchesNeeded)} batches of ${BATCH_LIMIT} families.`, '')
  else md.push(`No entries are missing: the library holds ${n(c.entries)} entries against a goal of ${n(GOAL)}. Reaching the count says nothing about review: see "Review status" above for how many entries a person has checked.`, '')

  md.push('### Topics the owner asked for', '')
  table(['Topic id', 'Families', 'Entries', 'State'], REQUESTED_TOPICS.map((id) => {
    const t = c.byTopic[id] || { families: 0, entries: 0 }
    return [`\`${id}\``, n(t.families), n(t.entries), t.families === 0 ? 'no coverage' : t.families < THIN ? 'thin' : 'covered']
  }))

  md.push(`### Categories with no coverage or thin coverage (fewer than ${THIN} families)`, '')
  const weak = [...c.empty, ...c.thin]
  if (!weak.length) md.push('None.', '')
  else table(['Category', 'Kind', 'Families', 'Entries'], weak.map((x) => [`\`${x.id}\``, x.kind, n(x.families), n(x.entries)]))

  md.push('### Levels', '')
  md.push('Entries still needed for every pathway target above to be met, lowest level first. Each row counts what is needed at or below that level in addition to the rows above it, so the last column adds up to the gap. A shortfall at a low level holds back every pathway above it.', '')
  table(['At or below', 'Highest target with this ceiling', 'Entries now', 'More entries to add at or below this level'], c.levelNeeds.map((l) => [l.level, n(l.target), n(l.have), n(l.need)]))

  md.push('## Suggested order for the next batches', '')
  md.push(`Derived from the gaps above: topics the owner asked for that have no families, then other empty categories, then thin categories from the thinnest. Each batch holds at most ${BATCH_LIMIT} families and goes through the whole process in \`docs/CONTENT-PIPELINE.md\` before the next one starts.`, '')
  if (!c.order.length) md.push('No category is empty or thin. Plan the next batches from the level table.', '')
  c.order.forEach((x, i) => md.push(`${i + 1}. ${x.kind === 'topic' ? 'Topic' : 'Pathway list'} \`${x.id}\`: ${n(x.families)} families now. First aim: at least ${THIN} families.`))
  if (c.order.length) md.push('')
  if (c.smallest.length) md.push(`After those, the smallest categories that are already covered: ${c.smallest.map((x) => `\`${x.id}\` (${x.kind}, ${n(x.families)} families)`).join(', ')}.`, '')
  const needs = c.levelNeeds.filter((l) => l.need > 0)
  const top = LEVEL_ORDER[LEVEL_ORDER.length - 1]
  if (needs.length) md.push(`Within each batch, choose levels by shortfall, lowest level first: ${needs.map((l) => `${n(l.need)} more entries ${l.level === top ? 'at any level' : `at ${l.level} or below`}`).join(', then ')}.`, '')
  md.push('This order is a planning aid. It is computed from counts only and knows nothing about which words are most useful to learners: an editor decides the word list for each batch.', '')
  return md.join('\n').replace(/\n+$/, '\n')
}

function main(argv) {
  const flags = new Set(argv)
  const c = computeCoverage()
  if (flags.has('--json')) {
    const { byLevel, byPos, byList, byTopic, byStatus, bands, levelNeeds, order, ...rest } = c
    console.log(JSON.stringify({ version: rest.version, families: rest.families, entries: rest.entries, spellings: rest.spellings, gap: rest.gap, byLevel, byPos, byList, byTopic, byStatus, translations: rest.translations, bands, levelNeeds, order: order.map((x) => x.id) }, null, 2))
    return 0
  }
  const text = renderCoverage(c)
  if (flags.has('--check')) {
    const stored = fs.existsSync(DEFAULT_OUT) ? fs.readFileSync(DEFAULT_OUT, 'utf8').replace(/\r\n/g, '\n') : ''
    if (stored === text) { console.log(`docs/COVERAGE.md is up to date: ${n(c.families)} families, ${n(c.entries)} entries.`); return 0 }
    console.error('docs/COVERAGE.md is out of date. Run: npm run coverage')
    return 1
  }
  fs.writeFileSync(DEFAULT_OUT, text)
  console.log(text)
  console.log(`Wrote ${path.relative(ROOT, DEFAULT_OUT).split(path.sep).join('/')}`)
  return 0
}

const sameFile = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b)
if (process.argv[1] && sameFile(import.meta.url, pathToFileURL(path.resolve(process.argv[1])).href)) {
  process.exit(main(process.argv.slice(2)))
}
