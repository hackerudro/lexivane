// Applies reviewed corrections from docs/audit/patches/*.json to the vocabulary files.
//
//   node scripts/apply-patches.mjs            apply, then write history, review status and the report
//   node scripts/apply-patches.mjs --check    report what would change, write nothing
//
// A patch is applied only when its "old" text matches the stored value, so a correction can
// never overwrite something it was not written against. Running the script twice is safe:
// a patch whose "new" text is already stored is counted as applied.
import fs from 'node:fs'
import path from 'node:path'

const CHECK = process.argv.includes('--check')
const DATE = process.argv.find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a)) || new Date().toISOString().slice(0, 10)
const FAM_DIR = 'src/data/families'
const PATCH_DIR = 'docs/audit/patches'
const META = 'src/data/meta'

const files = fs.readdirSync(FAM_DIR).filter((f) => f.endsWith('.json')).sort()
const store = new Map()
const byId = new Map()
for (const f of files) {
  const list = JSON.parse(fs.readFileSync(path.join(FAM_DIR, f), 'utf8'))
  store.set(f, list)
  for (const fam of list) byId.set(fam.id, { file: f, fam })
}

const norm = (v) => String(v ?? '').replace(/\s+/g, ' ').trim()
const LIST_FIELDS = new Set(['forms', 'alt', 'syn', 'ant', 'col', 'affixes'])
const TEXT_FIELDS = new Set(['def', 'bn', 'ipa', 'say', 'grammar', 'mistakes', 'memory', 'formation'])
const splitList = (v) => norm(v).split(/\s*;\s*/).map((x) => x.trim()).filter(Boolean)

// Returns { get, set } for the field a patch points at, or a string describing why it cannot.
function locate(fam, p) {
  const field = p.field
  if (p.word) {
    const m = fam.members.find((x) => x.word === p.word && (!p.pos || x.pos === p.pos))
    if (!m) return `no member ${p.word}|${p.pos || '?'}`
    if (field === 'member') return { member: m }
    if (LIST_FIELDS.has(field)) return { get: () => (m[field] || []).join('; '), set: (v) => { m[field] = splitList(v) } }
    if (field === 'ipa') {
      // review sheets show "ipa  say: respelling" on one line; accept either half
      return {
        get: () => (norm(p.old).includes('say:') ? `${m.ipa || ''}  say: ${m.say || ''}` : m.ipa || ''),
        set: (v) => { const [a, b] = String(v).split(/\s+say:\s*/); m.ipa = a.trim(); if (b !== undefined) m.say = b.trim() },
      }
    }
    if (TEXT_FIELDS.has(field)) return { get: () => m[field] || '', set: (v) => { m[field] = v } }
    if (field.startsWith('ex.')) {
      const k = field.slice(3)
      return { get: () => (m.ex && m.ex[k]) || '', set: (v) => { m.ex = m.ex || {}; m.ex[k] = v } }
    }
    return `unknown member field ${field}`
  }
  if (field === 'relation') return { get: () => fam.relation || '', set: (v) => { fam.relation = v } }
  if (field === 'root') {
    return {
      get: () => (fam.root ? `${fam.root.form} (${fam.root.origin || '?'}): ${fam.root.meaning}` : ''),
      set: (v) => { const m = /^(.*?) \((.*?)\): (.*)$/.exec(v); if (!m) throw new Error('root must look like "form (origin): meaning"'); fam.root = { form: m[1], origin: m[2], meaning: m[3] } },
    }
  }
  if (field.startsWith('root.')) { const k = field.slice(5); return { get: () => (fam.root && fam.root[k]) || '', set: (v) => { fam.root = fam.root || {}; fam.root[k] = v } } }
  if (field.startsWith('usage.')) { const k = field.slice(6); return { get: () => (fam.usage && fam.usage[k]) || '', set: (v) => { fam.usage = fam.usage || {}; fam.usage[k] = v } } }
  for (const [prefix, key] of [['related:', 'related'], ['lookalike:', 'lookalikes']]) {
    if (field.startsWith(prefix)) {
      const w = field.slice(prefix.length)
      const r = (fam[key] || []).find((x) => x.word === w)
      if (!r) return `no ${key} entry "${w}"`
      // sheets print "word — note"; accept a patch written against either the note or the whole line
      const whole = norm(p.old).startsWith(`${w} — `)
      return { get: () => (whole ? `${r.word} — ${r.note}` : r.note || ''), set: (v) => { r.note = whole ? String(v).replace(new RegExp(`^${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} — `), '') : v } }
    }
  }
  return `unknown family field ${field}`
}

const patchFiles = fs.readdirSync(PATCH_DIR).filter((f) => f.endsWith('.json')).sort()
const applied = []
const skipped = []
const flags = []
const reviewed = new Map()
const touched = new Set()

for (const pf of patchFiles) {
  const doc = JSON.parse(fs.readFileSync(path.join(PATCH_DIR, pf), 'utf8'))
  const source = pf.replace(/\.json$/, '')
  const reviewer = doc.reviewer || (source.startsWith('editor') ? 'editor' : 'ai')
  for (const id of doc.reviewed || []) if (byId.has(id)) reviewed.set(id, { source, reviewer })
  for (const fl of doc.flags || []) flags.push({ ...fl, source })
  for (const p of doc.patches || []) {
    const hit = byId.get(p.family)
    const where = `${p.family}${p.word ? ` > ${p.word}|${p.pos || ''}` : ''} : ${p.field}`
    if (!hit) { skipped.push({ source, where, why: 'unknown family' }); continue }
    const loc = locate(hit.fam, p)
    if (typeof loc === 'string') { skipped.push({ source, where, why: loc }); continue }
    if (p.field === 'member') {
      // removing a member is never automatic; it is listed for an editor to decide
      skipped.push({ source, where, why: `member removal proposed, needs an editor: ${p.reason || ''}` })
      continue
    }
    const cur = loc.get()
    const entry = { date: DATE, source, reviewer, family: p.family, word: p.word || null, pos: p.pos || null, field: p.field, category: p.category || 'other', reason: p.reason || '', old: norm(p.old), new: norm(p.new) }
    if (norm(cur) === norm(p.new)) { applied.push(entry); continue }
    if (norm(cur) !== norm(p.old)) { skipped.push({ source, where, why: 'stored text differs from the patch\'s "old" text', stored: norm(cur).slice(0, 160) }); continue }
    try { loc.set(p.new) } catch (e) { skipped.push({ source, where, why: e.message }); continue }
    touched.add(hit.file)
    applied.push(entry)
  }
}

const byCat = {}
for (const a of applied) byCat[a.category] = (byCat[a.category] || 0) + 1
const flagCat = {}
for (const f of flags) flagCat[f.category || 'other'] = (flagCat[f.category || 'other'] || 0) + 1

console.log(`${patchFiles.length} patch files · ${applied.length} corrections applied · ${skipped.length} skipped · ${flags.length} open flags · ${reviewed.size} of ${byId.size} families reviewed`)
for (const s of skipped) console.log(`  skipped [${s.source}] ${s.where}: ${s.why}${s.stored ? `\n      stored: ${s.stored}` : ''}`)
if (CHECK) process.exit(0)

for (const f of touched) fs.writeFileSync(path.join(FAM_DIR, f), JSON.stringify(store.get(f), null, 1) + '\n')

// correction history: one record per applied change, newest first
applied.forEach((a, i) => { a.id = `c${String(i + 1).padStart(4, '0')}` })
fs.mkdirSync(META, { recursive: true })
fs.writeFileSync(path.join(META, 'history.json'), JSON.stringify([...applied].reverse(), null, 1) + '\n')

// review status per family. "auto-reviewed" means a second automated pass read the whole entry;
// it is NOT a human editorial sign-off. Only an editor patch file sets "editor-reviewed".
const review = {}
for (const [id, r] of [...reviewed].sort((a, b) => a[0].localeCompare(b[0]))) {
  const n = applied.filter((a) => a.family === id).length
  const open = flags.filter((f) => f.family === id).length
  review[id] = { status: r.reviewer === 'editor' ? 'editor-reviewed' : 'auto-reviewed', date: DATE, corrections: n, ...(open ? { open } : {}) }
}
// Families that no patch file has reviewed keep the record they already have (an imported
// batch is recorded as "unreviewed", with its source). Rebuilding must never drop them.
let previous = {}
try { previous = JSON.parse(fs.readFileSync(path.join(META, 'review.json'), 'utf8')) } catch (e) { /* first run */ }
for (const id of byId.keys()) {
  if (review[id]) continue
  const old = previous[id]
  review[id] = old && old.status === 'unreviewed' ? old : { status: 'unreviewed', date: DATE, corrections: 0 }
}
const reviewSorted = Object.fromEntries(Object.entries(review).sort((x, y) => x[0].localeCompare(y[0])))
fs.writeFileSync(path.join(META, 'review.json'), JSON.stringify(reviewSorted, null, 1) + '\n')

const md = []
md.push('# Vocabulary audit report', '')
md.push(`Date: ${DATE}`, '')
md.push('Every built-in word family was read in full by an automated reviewer (working from the written guide `docs/audit/REVIEW-GUIDE.md`) and checked for spelling, definitions, pronunciation, part of speech, inflected forms, family membership, derivation and etymology claims, examples, collocations, grammar notes and Bengali glosses. This is a second machine pass over machine-drafted content. **It is not a human editorial review**, and entries are labelled accordingly in the app ("Checked by an automated review, not yet by a human editor").', '')
md.push('## Totals', '')
md.push(`- Families reviewed: ${reviewed.size} of ${byId.size}`)
md.push(`- Corrections applied: ${applied.length}`)
md.push(`- Proposed changes not applied automatically: ${skipped.length}`)
md.push(`- Open questions left for a human editor: ${flags.length}`, '')
md.push('### Corrections by category', '', '| Category | Count |', '|---|---|')
for (const [k, v] of Object.entries(byCat).sort((a, b) => b[1] - a[1])) md.push(`| ${k} | ${v} |`)
md.push('', '### Open questions by category', '', '| Category | Count |', '|---|---|')
for (const [k, v] of Object.entries(flagCat).sort((a, b) => b[1] - a[1])) md.push(`| ${k} | ${v} |`)
md.push('', '## Not applied automatically', '')
if (!skipped.length) md.push('None.')
for (const s of skipped) md.push(`- \`${s.where}\` (${s.source}): ${s.why}`)
md.push('', '## Open questions for a human editor', '', 'These were noticed by the reviewer but not changed, because the right fix is a judgement call.', '')
const famOrder = [...new Set(flags.map((f) => f.family))].sort()
for (const id of famOrder) {
  md.push(`### ${id}`, '')
  for (const f of flags.filter((x) => x.family === id)) md.push(`- **${f.word ? `${f.word}${f.pos ? ` (${f.pos})` : ''}, ` : ''}${f.field || 'entry'}** [${f.category || 'other'}]: ${norm(f.issue)}`)
  md.push('')
}
md.push('## Corrections applied', '', 'The full list with before and after text is in `src/data/meta/history.json`.', '')
for (const a of applied) md.push(`- \`${a.family}${a.word ? ` > ${a.word}` : ''} : ${a.field}\` [${a.category}]: ${a.reason}`)
fs.writeFileSync('docs/audit/REPORT.md', md.join('\n') + '\n')
fs.writeFileSync('docs/audit/flags.json', JSON.stringify(flags, null, 1) + '\n')
console.log(`wrote ${touched.size} family files, ${META}/history.json, ${META}/review.json, docs/audit/REPORT.md`)
