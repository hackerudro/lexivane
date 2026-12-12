// Folds corrections that editors published in the admin workspace back into the
// built-in vocabulary files, so the next release ships them and the overlay is no
// longer needed for those entries.
//
//   node scripts/pull-patches.mjs                 read published patches from Supabase
//   node scripts/pull-patches.mjs --from rows.json   read them from a JSON export instead
//   node scripts/pull-patches.mjs --check         show what would be written, write nothing
//
// It needs only the public project URL and anon key (VITE_SUPABASE_URL and
// VITE_SUPABASE_ANON_KEY, from the environment or .env.local / .env): published
// patches are readable by everyone. It writes docs/audit/patches/editor-<date>.json.
// Nothing changes in the vocabulary until you run `npm run apply-patches`.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const CHECK = args.includes('--check')
const fromFile = args.includes('--from') ? args[args.indexOf('--from') + 1] : null
const DATE = new Date().toISOString().slice(0, 10)

function env(name) {
  if (process.env[name]) return process.env[name].trim()
  for (const f of ['.env.local', '.env']) {
    try {
      const m = new RegExp(`^${name}\\s*=\\s*(.*)$`, 'm').exec(fs.readFileSync(path.join(root, f), 'utf8'))
      if (m) return m[1].trim().replace(/^["']|["']$/g, '')
    } catch (e) { /* file not present */ }
  }
  return ''
}

async function fetchRows() {
  if (fromFile) {
    const data = JSON.parse(fs.readFileSync(path.resolve(fromFile), 'utf8'))
    return (Array.isArray(data) ? data : data.rows || []).filter((r) => !r.status || r.status === 'published')
  }
  const url = env('VITE_SUPABASE_URL')
  const key = env('VITE_SUPABASE_ANON_KEY')
  if (!url || !key) {
    console.error('VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are not set. Set them in .env.local, or pass --from <file.json>.')
    process.exit(2)
  }
  const rows = []
  const PAGE = 1000
  for (let from = 0; ; from += PAGE) {
    const res = await fetch(`${url.replace(/\/$/, '')}/rest/v1/content_patches?select=id,family_id,word_key,kind,locale,patch,note,published_at&status=eq.published&order=published_at.asc,id.asc`, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, Range: `${from}-${from + PAGE - 1}`, 'Range-Unit': 'items' },
    })
    if (!res.ok) { console.error(`The server answered ${res.status}: ${(await res.text()).slice(0, 300)}`); process.exit(1) }
    const page = await res.json()
    rows.push(...page)
    if (page.length < PAGE) break
  }
  return rows
}

// the vocabulary as stored, to record the text each correction replaces
const famDir = path.join(root, 'src', 'data', 'families')
const byId = new Map()
for (const f of fs.readdirSync(famDir).filter((x) => x.endsWith('.json'))) {
  for (const fam of JSON.parse(fs.readFileSync(path.join(famDir, f), 'utf8'))) byId.set(fam.id, fam)
}

const LIST = new Set(['forms', 'alt', 'syn', 'ant', 'col', 'affixes'])
const TEXT = new Set(['def', 'bn', 'ipa', 'say', 'grammar', 'mistakes', 'memory', 'formation'])
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v)
const join = (v) => (Array.isArray(v) ? v.join('; ') : String(v ?? ''))

const rows = await fetchRows()
const patches = []
const manual = []
for (const r of [...rows].sort((a, b) => String(a.published_at || '').localeCompare(String(b.published_at || '')) || (a.id || 0) - (b.id || 0))) {
  const label = `#${r.id} ${r.family_id}${r.word_key ? ` > ${r.word_key}` : ''}`
  if (r.kind !== 'edit' && r.kind !== 'translation') { manual.push(`${label}: kind "${r.kind}" is applied by hand`); continue }
  const fam = byId.get(r.family_id)
  if (!fam) { manual.push(`${label}: family is not in the built-in files`); continue }
  const fields = isObj(r.patch) && isObj(r.patch.fields) ? r.patch.fields : null
  if (!fields) { manual.push(`${label}: no fields`); continue }
  const reason = `${r.note || 'Published correction'} (admin patch ${r.id})`
  const push = (extra, field, oldV, newV) => {
    // a later correction to the same field replaces the earlier one
    const i = patches.findIndex((p) => p.family === r.family_id && p.word === extra.word && p.pos === extra.pos && p.field === field)
    const item = { family: r.family_id, ...extra, field, old: i >= 0 ? patches[i].old : oldV, new: newV, category: r.kind === 'translation' ? 'translation' : 'editor', reason }
    if (i >= 0) patches[i] = item
    else patches.push(item)
  }
  if (r.word_key) {
    const [word, pos] = r.word_key.split('|')
    const m = (fam.members || []).find((x) => String(x.word).toLowerCase() === word && (x.pos || 'noun') === pos)
    if (!m) { manual.push(`${label}: word is not in the family`); continue }
    const extra = { word: m.word, pos: m.pos }
    for (const [k, v] of Object.entries(fields)) {
      if (LIST.has(k)) push(extra, k, join(m[k] || []), join(v))
      else if (TEXT.has(k)) push(extra, k, m[k] || '', String(v ?? ''))
      else if (k === 'ex' && isObj(v)) for (const [ek, ev] of Object.entries(v)) push(extra, `ex.${ek}`, (m.ex && m.ex[ek]) || '', String(ev ?? ''))
      else manual.push(`${label}: field "${k}" is applied by hand`)
    }
  } else {
    const extra = { word: undefined, pos: undefined }
    for (const [k, v] of Object.entries(fields)) {
      if (k === 'relation') push(extra, k, fam.relation || '', String(v ?? ''))
      else if ((k === 'usage' || k === 'root') && isObj(v)) for (const [uk, uv] of Object.entries(v)) push(extra, `${k}.${uk}`, (fam[k] && fam[k][uk]) || '', String(uv ?? ''))
      else manual.push(`${label}: field "${k}" is applied by hand`)
    }
  }
}
const changed = patches.filter((p) => p.old !== p.new)
console.log(`${rows.length} published patch${rows.length === 1 ? '' : 'es'} read: ${changed.length} field correction${changed.length === 1 ? '' : 's'} to apply, ${patches.length - changed.length} already in the files, ${manual.length} to handle by hand.`)
for (const line of manual) console.log(`  by hand  ${line}`)

if (!changed.length) process.exit(0)
const out = path.join(root, 'docs', 'audit', 'patches', `editor-${DATE}.json`)
const doc = {
  batch: `editor-${DATE}`,
  reviewer: 'editor',
  note: `Corrections published in the admin workspace, pulled on ${DATE}. Families are not marked as fully reviewed by this file: a correction to one field is not a review of the whole family.`,
  reviewed: [],
  patches: changed,
}
if (CHECK) { for (const p of changed) console.log(`  ${p.family}${p.word ? ` > ${p.word}|${p.pos}` : ''} : ${p.field}\n    - ${p.old}\n    + ${p.new}`) }
else { fs.writeFileSync(out, JSON.stringify(doc, null, 2) + '\n'); console.log(`Wrote ${path.relative(root, out)}. Now run: npm run apply-patches`) }
