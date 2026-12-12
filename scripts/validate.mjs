// Validates every vocabulary file in src/data/families.
// Usage: node scripts/validate.mjs [file.json ...]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = path.join(root, 'src', 'data', 'families')
const args = process.argv.slice(2)
const files = args.length
  ? args.map((f) => path.resolve(f))
  : fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => path.join(dir, f))

const LISTS = ['essential', 'oxford3000', 'oxford5000', 'awl', 'ielts', 'business', 'healthcare', 'technology', 'science', 'leadership', 'everyday']
const TOPICS = ['education', 'environment', 'technology', 'healthcare', 'government', 'society', 'employment', 'economy', 'globalization', 'science', 'culture', 'transportation', 'crime', 'urbanization', 'psychology', 'literature', 'philosophy', 'research', 'politics']
const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']
const POS = ['noun', 'verb', 'adjective', 'adverb']
const ROLES = ['base', 'derived', 'negative']
const FREQ = ['high', 'medium', 'low']

let errors = 0
let warnings = 0
const err = (f, m) => { errors++; console.log(`ERROR  ${f}: ${m}`) }
const warn = (f, m) => { warnings++; console.log(`warn   ${f}: ${m}`) }
const str = (v) => typeof v === 'string' && v.trim().length > 0
const arr = (v) => Array.isArray(v)
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const ids = new Map()
const words = new Map()
let famCount = 0
let wordCount = 0

for (const file of files) {
  const name = path.basename(file)
  let data
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (e) {
    err(name, `invalid JSON — ${e.message}`)
    continue
  }
  if (!arr(data)) { err(name, 'top level must be an array of families'); continue }
  for (const fam of data) {
    famCount++
    const w = `${name} [${fam.id || fam.base || '?'}]`
    if (!str(fam.id) || !/^[a-z0-9-]+$/.test(fam.id)) err(w, 'id must be lowercase kebab-case')
    if (ids.has(fam.id)) err(w, `duplicate family id (also in ${ids.get(fam.id)})`)
    ids.set(fam.id, name)
    if (!str(fam.base)) err(w, 'base missing')
    if (!arr(fam.lists) || !fam.lists.length) err(w, 'lists missing')
    else fam.lists.forEach((l) => LISTS.includes(l) || err(w, `unknown list "${l}"`))
    if (!arr(fam.topics)) err(w, 'topics must be an array')
    else fam.topics.forEach((t) => TOPICS.includes(t) || err(w, `unknown topic "${t}"`))
    if (!LEVELS.includes(fam.level)) err(w, `bad level "${fam.level}"`)
    if (![1, 2, 3].includes(fam.priority)) err(w, 'priority must be 1, 2 or 3')
    if (!str(fam.relation)) err(w, 'relation missing')
    const u = fam.usage
    if (!u || !str(u.basic) || !str(u.improved) || !str(u.target) || !str(u.why) || !str(u.avoid)) err(w, 'usage needs basic, improved, target, why, avoid')
    else if (!u.improved.toLowerCase().includes(u.target.toLowerCase())) err(w, `usage.improved does not contain usage.target "${u.target}"`)
    for (const key of ['related', 'lookalikes']) {
      if (fam[key] !== undefined) {
        if (!arr(fam[key])) err(w, `${key} must be an array`)
        else fam[key].forEach((r) => (str(r.word) && str(r.note)) || err(w, `${key} items need word and note`))
      }
    }
    if (!arr(fam.members) || fam.members.length < 2) { err(w, 'needs at least 2 members'); continue }
    if (fam.members.filter((m) => m.role === 'base').length !== 1) err(w, 'needs exactly one member with role "base"')
    const seen = new Set()
    for (const m of fam.members) {
      wordCount++
      const mw = `${w} › ${m.word}`
      if (!str(m.word)) { err(mw, 'word missing'); continue }
      const key = `${m.word.toLowerCase()}|${m.pos}`
      if (seen.has(key)) err(mw, 'duplicate member in family')
      seen.add(key)
      if (words.has(key) && words.get(key) !== fam.id) warn(mw, `also appears in family "${words.get(key)}"`)
      words.set(key, fam.id)
      if (!POS.includes(m.pos)) err(mw, `bad pos "${m.pos}"`)
      if (!ROLES.includes(m.role)) err(mw, `bad role "${m.role}"`)
      for (const k of ['def', 'bn', 'ipa', 'say', 'grammar', 'mistakes', 'memory', 'formation']) if (!str(m[k])) err(mw, `${k} missing`)
      if (str(m.bn) && !/[ঀ-৿]/.test(m.bn)) err(mw, 'bn must be in Bengali script')
      if (str(m.ipa) && !/^\/.+\/$/.test(m.ipa.trim())) err(mw, 'ipa must be wrapped in slashes')
      if (m.cefr !== null && !LEVELS.includes(m.cefr)) err(mw, `bad cefr "${m.cefr}"`)
      if (!FREQ.includes(m.freq)) err(mw, `bad freq "${m.freq}"`)
      for (const k of ['syn', 'ant', 'col', 'affixes', 'forms']) if (!arr(m[k])) err(mw, `${k} must be an array`)
      if (arr(m.col) && m.col.length < 2) err(mw, 'needs at least 2 collocations')
      if (m.alt !== undefined && !arr(m.alt)) err(mw, 'alt must be an array')
      const surface = [m.word, ...(arr(m.forms) ? m.forms : []), ...(arr(m.alt) ? m.alt : [])]
      const re = new RegExp(`(^|[^A-Za-z])(${surface.map(esc).join('|')})([^A-Za-z]|$)`, 'i')
      if (!m.ex || typeof m.ex !== 'object') err(mw, 'ex missing')
      else for (const k of ['everyday', 'professional', 'speaking', 'writing']) {
        if (!str(m.ex[k])) err(mw, `ex.${k} missing`)
        else if (!re.test(m.ex[k])) err(mw, `ex.${k} does not contain the word or one of its forms: "${m.ex[k]}"`)
      }
    }
  }
}

console.log(`\n${files.length} file(s), ${famCount} families, ${wordCount} words — ${errors} error(s), ${warnings} warning(s)`)
process.exit(errors ? 1 : 0)
