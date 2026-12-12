// Checks a candidate batch of word families and, when it passes, adds it to the library.
//
//   node scripts/import-batch.mjs <file.json> --check             report only, write nothing
//   node scripts/import-batch.mjs <file.json> --name <prefix>     import what passes
//   node scripts/import-batch.mjs --restamp [--check]             give every family without a review
//                                                                 record an "unreviewed" one
//
// Options:
//   --name <prefix>     file prefix for the new family files (src/data/families/<prefix>-N.json) and the
//                       name of the report. Lower-case letters, digits and hyphens. Default: the batch
//                       file's name.
//   --check             write nothing: no family files, no review status, no ledger, no report file.
//   --strict            import nothing unless every family in the batch passes.
//   --allow <word|pos>  accept one member that the inflection check would refuse (for a plural or a
//                       participle that is a word in its own right, such as "customs"). Repeatable.
//                       Every use is recorded in the report.
//   --source <label>    provenance label to record. Default: import:<date>-<name>.
//   --date YYYY-MM-DD   date to record. Default: today.
//   --data <dir>        data directory (default src/data). --reports <dir>: report directory
//                       (default docs/audit/imports). Used by the tests.
//
// A batch is a JSON array of families in the docs/SCHEMA.md format, at most 150 of them.
// A family is accepted only when it has no error from any of these checks:
//   schema       scripts/validate.mjs itself, run on the candidate (the same rules as `npm run validate`)
//   audit        auditFamilies from src/lib/audit.js, against the existing library
//   duplicate    family id already used; word|pos already a member of another family
//   family       word-family relationships (base word, derived members, inflections)
//   placeholder  unfinished text ("TODO", "lorem", a definition that is only the word, …)
// Rejected families never enter the library. Accepted families are written to new files of five,
// existing files are never overwritten, and each accepted family is recorded as "unreviewed".
//
// "Accepted" means machine-validated. It does not mean a person has read the entry.
//
// Exit code: 0 every family accepted, 1 at least one rejected, 2 the batch could not be read.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { auditFamilies } from '../src/lib/audit.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const VALIDATOR = path.join(ROOT, 'scripts', 'validate.mjs')
export const DEFAULT_DATA_DIR = path.join(ROOT, 'src', 'data')
export const DEFAULT_REPORTS_DIR = path.join(ROOT, 'docs', 'audit', 'imports')
export const BATCH_LIMIT = 150
export const FILE_SIZE = 5
export const MAX_MEMBERS = 8

const str = (v) => typeof v === 'string' && v.trim().length > 0
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const list = (v) => (Array.isArray(v) ? v : [])
const lower = (v) => String(v ?? '').toLowerCase().trim()
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const keyOf = (m) => `${lower(m.word)}|${m.pos}`
const famLabel = (f) => (isObj(f) && (str(f.id) ? f.id : str(f.base) ? f.base : '')) || '?'
const json = (v) => JSON.stringify(v, null, 1) + '\n'
// true when `text` contains `word` as a whole word (letters on neither side)
const mentions = (text, word) => str(text) && str(word) && new RegExp(`(^|[^A-Za-z])${esc(word.trim())}(?![A-Za-z])`, 'i').test(text)

// ---------------------------------------------------------------------------------------------
// The library as it is stored
// ---------------------------------------------------------------------------------------------

export function loadLibrary(dataDir = DEFAULT_DATA_DIR) {
  const famDir = path.join(dataDir, 'families')
  const files = fs.existsSync(famDir) ? fs.readdirSync(famDir).filter((f) => f.endsWith('.json')).sort() : []
  const families = []
  const famById = {}
  const byKey = {}
  for (const f of files) {
    const data = JSON.parse(fs.readFileSync(path.join(famDir, f), 'utf8'))
    for (const fam of list(data)) {
      if (!isObj(fam)) continue
      families.push(fam)
      if (str(fam.id) && !famById[fam.id]) famById[fam.id] = fam
      for (const m of list(fam.members)) {
        if (!isObj(m) || !str(m.word)) continue
        const key = keyOf(m)
        if (!byKey[key]) byKey[key] = { ...m, key, famId: fam.id }
      }
    }
  }
  // the shape findDuplicates() in src/lib/audit.js expects from buildIndex()
  return { famDir, files, families, famById, byKey }
}

// ---------------------------------------------------------------------------------------------
// Shape: what must be true before the other checks can even run
// ---------------------------------------------------------------------------------------------

const STRING_LISTS = ['syn', 'ant', 'col', 'affixes', 'forms', 'alt']

export function checkShape(fam) {
  const errors = []
  if (!isObj(fam)) return ['The item is not a family object.']
  if (fam.id !== undefined && typeof fam.id !== 'string') errors.push('"id" must be a string.')
  for (const k of ['lists', 'topics']) {
    if (fam[k] !== undefined && (!Array.isArray(fam[k]) || fam[k].some((x) => typeof x !== 'string'))) errors.push(`"${k}" must be a list of strings.`)
  }
  for (const k of ['related', 'lookalikes']) {
    if (fam[k] !== undefined && (!Array.isArray(fam[k]) || fam[k].some((x) => !isObj(x)))) errors.push(`"${k}" must be a list of { word, note } objects.`)
  }
  if (fam.usage !== undefined && !isObj(fam.usage)) errors.push('"usage" must be an object.')
  if (fam.root !== undefined && !isObj(fam.root)) errors.push('"root" must be an object.')
  if (!Array.isArray(fam.members)) { errors.push('"members" must be a list.'); return errors }
  fam.members.forEach((m, i) => {
    const who = `Member ${i + 1}${isObj(m) && str(m.word) ? ` (${m.word})` : ''}`
    if (!isObj(m)) { errors.push(`${who} is not an object.`); return }
    if (m.word !== undefined && typeof m.word !== 'string') errors.push(`${who}: "word" must be a string.`)
    if (m.ex !== undefined && !isObj(m.ex)) errors.push(`${who}: "ex" must be an object with four sentences.`)
    for (const k of STRING_LISTS) {
      if (m[k] === undefined) continue
      if (!Array.isArray(m[k])) continue // the schema check reports a missing list
      if (m[k].some((x) => !str(x))) errors.push(`${who}: every item of "${k}" must be a non-empty string.`)
    }
    if (m.senses !== undefined) {
      if (!Array.isArray(m.senses) || m.senses.some((s) => !isObj(s))) errors.push(`${who}: "senses" must be a list of objects.`)
      else {
        const seen = new Set()
        m.senses.forEach((s, n) => {
          const want = new RegExp(`^${esc(`${lower(m.word)}|${m.pos}`)}#([2-9]|[1-9][0-9]+)$`)
          if (!str(s.id) || !want.test(s.id)) errors.push(`${who}: sense ${n + 1} needs an id of the form "${lower(m.word)}|${m.pos}#2".`)
          else if (seen.has(s.id)) errors.push(`${who}: the sense id "${s.id}" is used twice.`)
          seen.add(s.id)
          if (!str(s.def)) errors.push(`${who}: sense ${n + 1} has no definition.`)
        })
      }
    }
  })
  return errors
}

// ---------------------------------------------------------------------------------------------
// Schema: scripts/validate.mjs, run as it is on the candidate families
// ---------------------------------------------------------------------------------------------

// Runs the real validator on each family in its own temporary file, so its messages can be
// attributed to a family without copying its rules. Returns Map(index -> string[] of errors).
export function runValidator(families) {
  const out = new Map(families.map((_, i) => [i, []]))
  if (!families.length) return out
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lexivane-import-'))
  try {
    const names = families.map((fam, i) => {
      const name = `${String(i).padStart(6, '0')}.json`
      fs.writeFileSync(path.join(tmp, name), JSON.stringify([fam]))
      return name
    })
    const run = spawnSync(process.execPath, [VALIDATOR, ...names], { cwd: tmp, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    const text = String(run.stdout || '')
    if (run.error || ![0, 1].includes(run.status) || !/\d+ file\(s\), \d+ families, \d+ words/.test(text)) {
      throw new Error(`scripts/validate.mjs did not finish (exit ${run.status}): ${String(run.stderr || (run.error && run.error.message) || '').trim().slice(0, 400)}`)
    }
    for (const line of text.split(/\r?\n/)) {
      const hit = /^ERROR\s+(\d{6})\.json(.*)$/.exec(line)
      if (!hit) continue
      const i = Number(hit[1])
      const fam = families[i]
      let rest = hit[2]
      const label = ` [${fam.id || fam.base || '?'}]`
      if (rest.startsWith(label)) rest = rest.slice(label.length)
      rest = rest.replace(/^ › /, '').replace(/^: /, '')
      // duplicates inside the batch are reported by this script, with family ids instead of temporary file names
      if (/duplicate family id \(also in \d{6}\.json\)/.test(rest)) continue
      out.get(i).push(rest)
    }
    return out
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

// ---------------------------------------------------------------------------------------------
// Word-family relationships
// ---------------------------------------------------------------------------------------------

const doubled = (w) => (/[^aeiou][aeiou][^aeiouwxy]$/.test(w) ? w + w[w.length - 1] : null)

// The regular inflections of a word as one part of speech: Map(form -> kind). Plural for a noun;
// third person, past form and -ing form for a verb. Comparatives are not generated ("later",
// "lesser" and "latest" are words in their own right); a comparative is still caught when the
// other member lists it in its own "forms".
export function regularInflections(word, pos) {
  const w = lower(word)
  const out = new Map()
  const add = (form, kind) => { if (form && form !== w && !out.has(form)) out.set(form, kind) }
  if (!/^[a-z-]+$/.test(w) || w.length < 2) return out
  const consY = /[^aeiou]y$/.test(w)
  const sForms = () => {
    const forms = [w + 's']
    if (/(s|x|z|ch|sh|o)$/.test(w)) forms.push(w + 'es')
    if (consY) forms.push(w.slice(0, -1) + 'ies')
    return forms
  }
  if (pos === 'noun') {
    for (const f of sForms()) add(f, 'plural')
    if (/fe$/.test(w)) add(w.slice(0, -2) + 'ves', 'plural')
    else if (/f$/.test(w)) add(w.slice(0, -1) + 'ves', 'plural')
  }
  if (pos === 'verb') {
    for (const f of sForms()) add(f, 'third person')
    const d = doubled(w)
    if (/e$/.test(w)) { add(w + 'd', 'past form'); if (!/(ee|ye|oe)$/.test(w)) add(w.slice(0, -1) + 'ing', '-ing form'); if (/ie$/.test(w)) add(w.slice(0, -2) + 'ying', '-ing form') }
    add(w + 'ed', 'past form')
    add(w + 'ing', '-ing form')
    if (consY) add(w.slice(0, -1) + 'ied', 'past form')
    if (d) { add(d + 'ed', 'past form'); add(d + 'ing', '-ing form') }
  }
  return out
}

// Is member `b` only an inflected form of member `a`?
// Returns null, or { level: 'error' | 'note', kind, message }.
export function inflectionOf(a, b) {
  if (!isObj(a) || !isObj(b) || !str(a.word) || !str(b.word)) return null
  const aw = lower(a.word)
  const bw = lower(b.word)
  if (aw === bw) return null
  let kind = regularInflections(aw, a.pos).get(bw) || null
  if (!kind && list(a.forms).some((f) => lower(f) === bw)) kind = 'listed form'
  if (!kind) return null
  const of = `"${a.word}" (${a.pos})`
  if (b.pos === a.pos) {
    const what = kind === 'listed form' ? `is listed in the "forms" of ${of}` : `is the ${kind} of ${of}`
    return { level: 'error', kind, message: `"${b.word}" (${b.pos}) ${what}. An inflected form belongs in "forms", not in "members".` }
  }
  if (a.pos === 'verb' && (b.pos === 'adjective' || b.pos === 'noun') && ['past form', '-ing form', 'listed form'].includes(kind)) {
    return { level: 'note', kind, message: `"${b.word}" (${b.pos}) has the shape of a form of the verb "${a.word}". It may be a member only if it is a common ${b.pos} in its own right (docs/SCHEMA.md, rule 2). An editor should confirm.` }
  }
  return null
}

export function checkRelationships(fam, { allow = new Set() } = {}) {
  const errors = []
  const notes = []
  const members = list(fam.members).filter((m) => isObj(m) && str(m.word))
  if (members.length > MAX_MEMBERS) errors.push(`The family has ${members.length} members; the schema allows 2 to ${MAX_MEMBERS}.`)

  // one base, and it is the family's base word, first in the list
  const bases = members.filter((m) => m.role === 'base')
  if (bases.length === 1) {
    if (str(fam.base) && lower(bases[0].word) !== lower(fam.base)) errors.push(`The member with the role "base" is "${bases[0].word}", but the family's base word is "${fam.base}".`)
    if (members[0] !== bases[0]) errors.push(`The base word "${bases[0].word}" must be the first member.`)
  }

  // every member is a different word
  const byKey = new Map()
  const bySpelling = new Map()
  for (const m of members) {
    const k = keyOf(m)
    byKey.set(k, (byKey.get(k) || 0) + 1)
    const sp = lower(m.word)
    if (!bySpelling.has(sp)) bySpelling.set(sp, new Set())
    bySpelling.get(sp).add(m.pos)
  }
  for (const [k, n] of byKey) if (n > 1) errors.push(`"${k.replace('|', '" (')}) is a member ${n} times. Every member must be a different word.`)
  for (const [sp, poses] of bySpelling) {
    if (poses.size > 1) notes.push(`"${sp}" is a member as ${[...poses].join(' and ')}. That is allowed only when both uses are common and behave differently (docs/EDITORIAL-RULES.md). An editor should confirm.`)
  }

  // a derived or negative member is tied to the family in words: its own formation note, or the
  // family's relation, names it
  for (const m of members) {
    if (m.role === 'base') continue
    const names = [m.word, ...list(m.forms), ...list(m.alt)].filter(str)
    if (!names.some((w) => mentions(m.formation, w) || mentions(fam.relation, w))) {
      errors.push(`Neither the formation note of "${m.word}" nor the family's "relation" mentions "${m.word}". Say how it is formed from the family, or explain it in the relation.`)
    }
  }

  // no member that is only an inflection of another member
  for (const b of members) {
    const found = []
    for (const a of members) {
      if (a === b) continue
      const r = inflectionOf(a, b)
      if (r) found.push(r)
    }
    const err = found.find((r) => r.level === 'error')
    if (err) {
      if (allow.has(keyOf(b))) notes.push(`Accepted by --allow ${keyOf(b)}: ${err.message}`)
      else errors.push(err.message)
    } else if (found.length) notes.push(found[0].message)
  }
  return { errors, notes }
}

// ---------------------------------------------------------------------------------------------
// Placeholder and unfinished text
// ---------------------------------------------------------------------------------------------

// Marks of unfinished text. The first group is refused anywhere in an entry. The second group is
// refused only when it is the whole value of a sentence or note field: "null", "none" and
// "undefined" are real words and may be synonyms or collocations.
const NOUN = '(definition|meaning|translation|sentence|example|text|note)s?'
export const PLACEHOLDER_PATTERNS = [
  [/\bTODO\b/, '"TODO"'],
  [/\bTBD\b/, '"TBD"'],
  [/\bFIXME\b/, '"FIXME"'],
  [/\bXXX+\b/, '"XXX"'],
  [/\blorem\b/i, '"lorem"'],
  [/example sentence here/i, '"example sentence here"'],
  [new RegExp(`\\b(insert|add|write|put) (the |a |an |your )?${NOUN} here\\b`, 'i'), 'an "insert … here" placeholder'],
  [/\bplaceholder (text|sentence|definition|example|translation)\b/i, '"placeholder text"'],
  [/\{\{[^}]*\}\}/, 'a {{template}} marker'],
]
export const WHOLE_VALUE_PLACEHOLDERS = [
  [/^\W*(n\/a|na|none|null|undefined|tbc|placeholder)\W*$/i, 'an empty-value marker'],
  [/^[\s?.…_-]+$/, 'only punctuation'],
  [new RegExp(`^\\W*(the |a |an |your )?${NOUN} (goes |go )?here\\W*$`, 'i'), 'a "… here" placeholder'],
]
// fields that hold a sentence, a note or a gloss (not a single word, and not a list item)
const TEXT_FIELDS = new Set(['relation', 'basic', 'improved', 'why', 'avoid', 'origin', 'meaning', 'note', 'def', 'bn', 'ipa', 'say', 'grammar', 'mistakes', 'memory', 'formation', 'everyday', 'professional', 'speaking', 'writing', 'ex'])
const lettersOnly = (v) => lower(v).replace(/[^a-z]/g, '')

export function checkPlaceholders(fam) {
  const errors = []
  const seen = new Set()
  const walk = (value, where, key = '') => {
    if (typeof value === 'string') {
      const patterns = TEXT_FIELDS.has(key) ? [...PLACEHOLDER_PATTERNS, ...WHOLE_VALUE_PLACEHOLDERS] : PLACEHOLDER_PATTERNS
      for (const [re, label] of patterns) {
        if (re.test(value)) {
          const msg = `${where} contains ${label}: "${value.slice(0, 80)}"`
          if (!seen.has(msg)) { seen.add(msg); errors.push(msg) }
          break
        }
      }
    } else if (Array.isArray(value)) value.forEach((v, i) => walk(v, `${where}[${i + 1}]`, isObj(v) ? key : ''))
    else if (isObj(value)) for (const [k, v] of Object.entries(value)) walk(v, where ? `${where}.${k}` : k, k)
  }
  const { members, ...rest } = isObj(fam) ? fam : {}
  walk(rest, '')
  for (const m of list(members)) {
    if (!isObj(m)) continue
    const who = str(m.word) ? m.word : '?'
    const { word, pos, ...fields } = m
    walk(fields, who)
    if (!str(m.word)) continue
    const w = lettersOnly(m.word)
    if (str(m.def) && w && lettersOnly(m.def) === w) errors.push(`${who}.def is only the word itself.`)
    const ex = isObj(m.ex) ? m.ex : {}
    const sentences = []
    for (const k of ['everyday', 'professional', 'speaking', 'writing']) {
      if (!str(ex[k])) continue
      if (w && lettersOnly(ex[k]) === w) errors.push(`${who}.ex.${k} is only the word itself, not a sentence.`)
      sentences.push([k, lower(ex[k]).replace(/\s+/g, ' ')])
    }
    for (let i = 0; i < sentences.length; i++) {
      for (let j = i + 1; j < sentences.length; j++) {
        if (sentences[i][1] === sentences[j][1]) errors.push(`${who}.ex.${sentences[i][0]} and ${who}.ex.${sentences[j][0]} are the same sentence. The four examples must be different.`)
      }
    }
  }
  return errors
}

// ---------------------------------------------------------------------------------------------
// Checking a batch
// ---------------------------------------------------------------------------------------------

// Audit codes (src/lib/audit.js) for faults that scripts/validate.mjs also reports.
const SHARED_RULES = new Set([
  'family-id', 'base-missing', 'level-missing', 'lists-missing', 'list-unknown', 'topic-unknown', 'priority-invalid',
  'relation-missing', 'usage-incomplete', 'usage-target', 'related-invalid', 'members-missing', 'base-role', 'word-missing',
  'duplicate-member', 'pos-invalid', 'role-invalid', 'def-missing', 'pronunciation-missing', 'ipa-format', 'example-missing',
  'example-without-word', 'collocations-few', 'grammar-missing', 'mistakes-missing', 'memory-missing', 'formation-missing',
  'cefr-invalid', 'freq-invalid',
])

// Returns [{ index, id, family, members, accepted, errors: [{ check, message }], notes: [{ check, message }] }].
export function checkBatch(batch, library, { allow = new Set() } = {}) {
  const results = batch.map((fam, index) => ({
    index, id: famLabel(fam), family: fam,
    members: isObj(fam) && Array.isArray(fam.members) ? fam.members.length : 0,
    errors: [], notes: [], accepted: false,
  }))
  const err = (r, check, message) => r.errors.push({ check, message })
  const note = (r, check, message) => r.notes.push({ check, message })

  // 1. shape
  const sound = []
  for (const r of results) {
    const shape = checkShape(r.family)
    for (const m of shape) err(r, 'schema', m)
    if (!shape.length) sound.push(r)
  }

  // 2. the validator itself
  const validator = runValidator(sound.map((r) => r.family))
  sound.forEach((r, i) => { for (const m of validator.get(i)) err(r, 'schema', m) })

  // 3. the audit, against the existing library
  const index = { famById: library.famById, byKey: library.byKey, families: library.families }
  for (const r of sound) {
    const audit = auditFamilies([r.family], { index })
    // Both checkers have a rule for most structural faults. When the validator has already
    // refused the family, the audit's wording of the same faults is left out of the report;
    // when the validator found nothing, every audit error is kept, so neither can hide the other.
    const refused = r.errors.length > 0
    for (const e of audit.errors) {
      if (refused && SHARED_RULES.has(e.code)) continue
      err(r, e.code.startsWith('duplicate-') ? 'duplicate' : 'audit', `${e.word ? `${e.word}: ` : ''}${e.message}`)
    }
    for (const w of audit.warnings) {
      const message = `${w.word ? `${w.word}: ` : ''}${w.message}`
      // the same word and part of speech in another family is a warning for an editor at work,
      // but a reason to refuse an import: one word|pos has exactly one home
      if (w.code === 'duplicate-word') err(r, 'duplicate', message)
      else note(r, w.code.startsWith('duplicate-') ? 'duplicate' : 'audit', message)
    }
  }

  // 4. relationships and 5. unfinished text
  for (const r of sound) {
    const rel = checkRelationships(r.family, { allow })
    for (const m of rel.errors) err(r, 'family', m)
    for (const m of rel.notes) note(r, 'family', m)
    for (const m of checkPlaceholders(r.family)) err(r, 'placeholder', m)
  }

  // 6. duplicates inside the batch. An id used twice is ambiguous, so every copy is refused.
  const idCount = new Map()
  for (const r of sound) if (str(r.family.id)) idCount.set(r.family.id, (idCount.get(r.family.id) || 0) + 1)
  for (const r of sound) {
    const n = idCount.get(r.family.id) || 0
    if (n > 1) err(r, 'duplicate', `The family id "${r.family.id}" is used ${n} times in this batch.`)
  }
  // A word|pos claimed by two families of the batch stays with the first family that is otherwise clean.
  const claimed = new Map()
  for (const r of sound) {
    const clean = r.errors.length === 0
    for (const m of list(r.family.members)) {
      if (!isObj(m) || !str(m.word)) continue
      const key = keyOf(m)
      const first = claimed.get(key)
      if (first !== undefined && first !== r.index) err(r, 'duplicate', `"${m.word}" (${m.pos}) is also a member of the family "${results[first].id}" in this batch.`)
    }
    if (clean && r.errors.length === 0) {
      for (const m of list(r.family.members)) if (isObj(m) && str(m.word) && !claimed.has(keyOf(m))) claimed.set(keyOf(m), r.index)
    }
  }

  for (const r of results) r.accepted = r.errors.length === 0
  return results
}

// ---------------------------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------------------------

export function renderReport({ name, date, source, batchFile, check, strict, results, written, libraryBefore }) {
  const accepted = results.filter((r) => r.accepted)
  const rejected = results.filter((r) => !r.accepted)
  const entries = (rs) => rs.reduce((n, r) => n + r.members, 0)
  const imported = !check && !(strict && rejected.length)
  const md = []
  md.push(`# Import report: ${name}`, '')
  md.push(`- Date: ${date}`)
  md.push(`- Batch file: \`${batchFile}\``)
  md.push(`- Provenance label: \`${source}\``)
  md.push(`- Mode: ${check ? 'check only, nothing written' : strict && rejected.length ? 'strict: nothing imported because at least one family was rejected' : 'import'}`)
  md.push(`- Library before: ${libraryBefore.families} families, ${libraryBefore.entries} entries`)
  if (imported) md.push(`- Library after: ${libraryBefore.families + accepted.length} families, ${libraryBefore.entries + entries(accepted)} entries`)
  md.push('')
  md.push('| | Families | Entries |', '|---|---|---|')
  md.push(`| In the batch | ${results.length} | ${entries(results)} |`)
  md.push(`| ${imported ? 'Accepted and imported' : 'Would be accepted'} | ${accepted.length} | ${entries(accepted)} |`)
  md.push(`| Rejected | ${rejected.length} | ${entries(rejected)} |`, '')
  md.push('Accepted means machine-validated: the schema check, the content audit, the duplicate search, the word-family checks and the search for unfinished text all passed. It does not mean a person has read the entry. Accepted families are recorded as `unreviewed`.', '')

  md.push('## Accepted', '')
  if (!accepted.length) md.push('None.', '')
  else {
    md.push('| Family | Members | File | Notes for the reviewer |', '|---|---|---|---|')
    for (const r of accepted) md.push(`| ${r.id} | ${r.members} | ${written && written.fileOf[r.id] ? `\`${written.fileOf[r.id]}\`` : '-'} | ${r.notes.length} |`)
    md.push('')
  }
  const withNotes = accepted.filter((r) => r.notes.length)
  if (withNotes.length) {
    md.push('### Notes on accepted families', '', 'These did not block the import. An editor should look at each one during review.', '')
    for (const r of withNotes) {
      md.push(`**${r.id}**`, '')
      for (const n of r.notes) md.push(`- [${n.check}] ${n.message}`)
      md.push('')
    }
  }

  md.push('## Rejected', '')
  if (!rejected.length) md.push('None.', '')
  else {
    md.push('Rejected families were not added to the library. Fix the reasons and submit them again.', '')
    for (const r of rejected) {
      md.push(`### ${r.id} (item ${r.index + 1} of the batch)`, '')
      for (const e of r.errors) md.push(`- [${e.check}] ${e.message}`)
      md.push('')
    }
  }

  if (imported && written) {
    md.push('## Files written', '')
    for (const f of written.files) md.push(`- \`${f}\``)
    md.push('', '## Next steps', '', '1. `npm run validate` and `npm run audit`', '2. Editorial review of the new families (`docs/CONTENT-PIPELINE.md`)', '3. `npm run coverage`', '4. `npm run build`', '')
  }
  return md.join('\n').replace(/\n+$/, '\n')
}

// ---------------------------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------------------------

const today = () => new Date().toISOString().slice(0, 10)
const slug = (v) => lower(v).replace(/\.json$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

function nextFileNumber(famDir, prefix) {
  let max = 0
  const re = new RegExp(`^${esc(prefix)}-(\\d+)\\.json$`)
  for (const f of fs.existsSync(famDir) ? fs.readdirSync(famDir) : []) {
    const hit = re.exec(f)
    if (hit) max = Math.max(max, Number(hit[1]))
  }
  return max + 1
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch (e) { return fallback }
}

function sortKeys(obj) {
  return Object.fromEntries(Object.entries(obj).sort((a, b) => a[0].localeCompare(b[0])))
}

// Checks a batch and, unless `check` is set, writes what passed.
// Returns { ok, name, date, source, results, accepted, rejected, report, written }.
export function importBatch({
  batch, batchFile = '(in memory)', name, check = false, strict = false, allow = [], source = '',
  date = today(), dataDir = DEFAULT_DATA_DIR, reportsDir = DEFAULT_REPORTS_DIR,
} = {}) {
  if (!Array.isArray(batch)) throw new Error('A batch must be a JSON array of families.')
  if (!batch.length) throw new Error('The batch is empty.')
  if (batch.length > BATCH_LIMIT) throw new Error(`The batch has ${batch.length} families. The limit is ${BATCH_LIMIT} per batch: split it, so each batch can be reviewed.`)
  if (!NAME_RE.test(String(name || ''))) throw new Error(`"${name || ''}" is not a usable name. Use lower-case letters, digits and hyphens (for example --name ag).`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`"${date}" is not a date in the form YYYY-MM-DD.`)
  const label = str(source) ? source.trim() : `import:${date}-${name}`

  const library = loadLibrary(dataDir)
  const libraryBefore = { families: library.families.length, entries: library.families.reduce((n, f) => n + list(f.members).length, 0) }
  const results = checkBatch(batch, library, { allow: new Set(list(allow).map(lower)) })
  const accepted = results.filter((r) => r.accepted)
  const rejected = results.filter((r) => !r.accepted)
  const base = { ok: rejected.length === 0, name, date, source: label, results, accepted, rejected, libraryBefore }

  const willWrite = !check && accepted.length > 0 && !(strict && rejected.length)
  let written = null
  if (willWrite) {
    fs.mkdirSync(library.famDir, { recursive: true })
    written = { files: [], fileOf: {}, review: null, ledger: null, report: null }
    let n = nextFileNumber(library.famDir, name)
    for (let i = 0; i < accepted.length; i += FILE_SIZE) {
      const chunk = accepted.slice(i, i + FILE_SIZE)
      const file = `${name}-${n++}.json`
      // "wx" fails if the file exists: an import can never overwrite stored vocabulary
      fs.writeFileSync(path.join(library.famDir, file), json(chunk.map((r) => r.family)), { flag: 'wx' })
      written.files.push(file)
      for (const r of chunk) written.fileOf[r.id] = file
    }
    // provenance and review status (docs/SCHEMA.md, "Review status, provenance and correction history")
    const metaDir = path.join(dataDir, 'meta')
    fs.mkdirSync(metaDir, { recursive: true })
    const reviewFile = path.join(metaDir, 'review.json')
    const review = readJson(reviewFile, {})
    for (const r of accepted) review[r.id] = { status: 'unreviewed', date, corrections: 0, source: label }
    fs.writeFileSync(reviewFile, json(sortKeys(review)))
    written.review = reviewFile

    fs.mkdirSync(reportsDir, { recursive: true })
    const ledgerFile = path.join(reportsDir, 'ledger.json')
    const ledger = readJson(ledgerFile, {})
    for (const r of accepted) ledger[r.id] = { source: label, date, file: written.fileOf[r.id] }
    fs.writeFileSync(ledgerFile, json(sortKeys(ledger)))
    written.ledger = ledgerFile
  }

  const report = renderReport({ name, date, source: label, batchFile, check, strict, results, written, libraryBefore })
  if (!check) {
    fs.mkdirSync(reportsDir, { recursive: true })
    let reportFile = path.join(reportsDir, `${date}-${name}.md`)
    for (let k = 2; fs.existsSync(reportFile); k++) reportFile = path.join(reportsDir, `${date}-${name}-${k}.md`)
    fs.writeFileSync(reportFile, report, { flag: 'wx' })
    if (written) written.report = reportFile
    else written = { files: [], fileOf: {}, review: null, ledger: null, report: reportFile }
  }
  return { ...base, report, written }
}

// scripts/apply-patches.mjs rebuilds review.json from the patch files alone, which drops the
// record of families that no patch file lists as reviewed. This puts an "unreviewed" record
// back for every family in the library that has none, using the import ledger for its source.
export function restamp({ check = false, date = today(), dataDir = DEFAULT_DATA_DIR, reportsDir = DEFAULT_REPORTS_DIR } = {}) {
  const library = loadLibrary(dataDir)
  const reviewFile = path.join(dataDir, 'meta', 'review.json')
  const review = readJson(reviewFile, {})
  const ledger = readJson(path.join(reportsDir, 'ledger.json'), {})
  const added = []
  for (const fam of library.families) {
    if (!str(fam.id) || review[fam.id]) continue
    const from = ledger[fam.id]
    review[fam.id] = { status: 'unreviewed', date: (from && from.date) || date, corrections: 0, ...(from && from.source ? { source: from.source } : {}) }
    added.push(fam.id)
  }
  if (!check && added.length) fs.writeFileSync(reviewFile, json(sortKeys(review)))
  return { added, families: library.families.length }
}

// ---------------------------------------------------------------------------------------------
// Command line
// ---------------------------------------------------------------------------------------------

function parseArgs(argv) {
  const opts = { allow: [], files: [] }
  const takesValue = { '--name': 'name', '--source': 'source', '--date': 'date', '--data': 'dataDir', '--reports': 'reportsDir' }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--check') opts.check = true
    else if (a === '--strict') opts.strict = true
    else if (a === '--restamp') opts.restamp = true
    else if (a === '--help' || a === '-h') opts.help = true
    else if (a === '--allow') opts.allow.push(argv[++i] || '')
    else if (takesValue[a]) opts[takesValue[a]] = argv[++i]
    else if (a.startsWith('--')) throw new Error(`Unknown option ${a}`)
    else opts.files.push(a)
  }
  return opts
}

const USAGE = 'usage: node scripts/import-batch.mjs <file.json> [--check] [--name <prefix>] [--strict] [--allow <word|pos>] [--source <label>] [--date YYYY-MM-DD]\n       node scripts/import-batch.mjs --restamp [--check]'

function main(argv) {
  let opts
  try { opts = parseArgs(argv) } catch (e) { console.error(e.message); console.error(USAGE); return 2 }
  if (opts.help) { console.log(USAGE); return 0 }
  const dirs = {
    ...(opts.dataDir ? { dataDir: path.resolve(opts.dataDir) } : {}),
    ...(opts.reportsDir ? { reportsDir: path.resolve(opts.reportsDir) } : {}),
  }
  if (opts.restamp) {
    const r = restamp({ check: !!opts.check, ...(opts.date ? { date: opts.date } : {}), ...dirs })
    console.log(`${r.families} families in the library; ${r.added.length} had no review record${r.added.length ? (opts.check ? ' (nothing written)' : ' and are now recorded as unreviewed') : ''}.`)
    for (const id of r.added) console.log(`  ${id}`)
    return 0
  }
  if (opts.files.length !== 1) { console.error(USAGE); return 2 }
  const batchFile = path.resolve(opts.files[0])
  let batch
  try { batch = JSON.parse(fs.readFileSync(batchFile, 'utf8')) } catch (e) { console.error(`Cannot read ${batchFile}: ${e.message}`); return 2 }
  let result
  try {
    result = importBatch({
      batch, batchFile: path.basename(batchFile), name: opts.name || slug(path.basename(batchFile)),
      check: !!opts.check, strict: !!opts.strict, allow: opts.allow, source: opts.source || '',
      ...(opts.date ? { date: opts.date } : {}), ...dirs,
    })
  } catch (e) { console.error(e.message); return 2 }

  const count = (rs) => `${rs.length} ${rs.length === 1 ? 'family' : 'families'} (${rs.reduce((n, r) => n + r.members, 0)} entries)`
  if (opts.check) console.log(result.report)
  else {
    for (const r of result.rejected) {
      console.log(`REJECTED ${r.id}`)
      for (const e of r.errors) console.log(`    [${e.check}] ${e.message}`)
    }
  }
  console.log(`\nBatch: ${count(result.results)}. Accepted: ${count(result.accepted)}. Rejected: ${count(result.rejected)}.`)
  if (opts.check) console.log('Check only: nothing was written.')
  else {
    const w = result.written
    if (w && w.files.length) console.log(`Wrote ${w.files.length} file(s) to ${path.relative(ROOT, path.join(dirs.dataDir || DEFAULT_DATA_DIR, 'families')) || '.'}: ${w.files.join(', ')}`)
    else console.log('No family was imported.')
    if (w && w.report) console.log(`Report: ${path.relative(ROOT, w.report)}`)
    if (w && w.files.length) console.log('Next: npm run validate, npm run audit, editorial review, npm run coverage (docs/CONTENT-PIPELINE.md).')
  }
  return result.ok ? 0 : 1
}

const sameFile = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b)
if (process.argv[1] && sameFile(import.meta.url, pathToFileURL(path.resolve(process.argv[1])).href)) {
  process.exit(main(process.argv.slice(2)))
}
