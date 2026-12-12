// Content checks for word families: the built-in library, and files an editor imports.
// Pure: no React, no `window`, no DOM. It also runs under Node (scripts import it), so
// every import below must stay loadable there.
//
// A finding is { family, word, code, message }:
//   family  the family id (or its base word when the id itself is missing)
//   word    the member the finding is about, '' for a finding about the whole family
//   code    a stable identifier, listed in CODES with a short title
// Errors are things that must be fixed before an entry can be published.
// Warnings are things an editor should look at but may accept.
//
// A missing translation is a warning, not an error: a family can be written first and
// translated later, and the Translations screen tracks that work.
import { findSurface, LISTS, TOPICS, POS } from './data.js'

export const AUDIT_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']
export const AUDIT_ROLES = ['base', 'derived', 'negative']
export const AUDIT_FREQ = ['high', 'medium', 'low']
export const EXAMPLE_KINDS = ['everyday', 'professional', 'speaking', 'writing']
const LIST_IDS = LISTS.map((l) => l.id).filter((id) => id !== 'personal')
const DEFAULT_TRANSLATIONS = [{ id: 'bn', field: 'bn', name: 'Bengali', script: /[ঀ-৿]/ }]

export const CODES = {
  'family-id': 'Family id missing or not a lower-case slug',
  'duplicate-family-id': 'Family id used more than once',
  'base-missing': 'Base word missing',
  'level-missing': 'Family level missing or not a known level',
  'lists-missing': 'No pathway list',
  'list-unknown': 'Unknown pathway list',
  'topic-unknown': 'Unknown topic',
  'priority-invalid': 'Priority is not 1, 2 or 3',
  'relation-missing': 'Relation explanation missing',
  'usage-incomplete': 'Usage pair incomplete',
  'usage-target': 'Improved sentence does not contain the target word',
  'related-invalid': 'Related word without a word or a note',
  'members-missing': 'Fewer than two members',
  'base-role': 'Not exactly one base member',
  'word-missing': 'Member without a word',
  'duplicate-member': 'Same word and part of speech twice in one family',
  'duplicate-word': 'Same word and part of speech in another family',
  'duplicate-spelling': 'Same spelling in another family',
  'pos-invalid': 'Unknown part of speech',
  'role-invalid': 'Unknown role',
  'def-missing': 'Definition missing',
  'pronunciation-missing': 'IPA or pronunciation guide missing',
  'ipa-format': 'IPA not written between slashes',
  'example-missing': 'Example sentence missing',
  'example-without-word': 'Example does not contain the word or one of its forms',
  'collocations-few': 'Fewer than two collocations',
  'grammar-missing': 'Grammar note missing',
  'mistakes-missing': 'Common-mistake note missing',
  'memory-missing': 'Memory aid missing',
  'formation-missing': 'Word-formation note missing',
  'cefr-invalid': 'Word level is not a known level',
  'cefr-missing': 'Word has no level of its own',
  'freq-invalid': 'Unknown frequency label',
  'translation-missing': 'Translation missing',
  'translation-script': 'Translation is not in the expected script',
}

const str = (v) => typeof v === 'string' && v.trim().length > 0
const list = (v) => (Array.isArray(v) ? v : [])
const lower = (v) => String(v || '').toLowerCase().trim()
const keyOf = (m) => `${lower(m && m.word)}|${(m && m.pos) || 'noun'}`
const famName = (f) => (f && (f.id || f.base)) || '?'

// Checks that concern one family on its own.
export function auditFamily(fam, { translations = DEFAULT_TRANSLATIONS } = {}) {
  const errors = []
  const warnings = []
  const f = fam && typeof fam === 'object' ? fam : {}
  const id = famName(f)
  const err = (code, message, word = '') => errors.push({ family: id, word, code, message })
  const warn = (code, message, word = '') => warnings.push({ family: id, word, code, message })

  if (!str(f.id) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(f.id)) err('family-id', `The family id "${f.id || ''}" must be lower-case letters, digits and hyphens.`)
  if (!str(f.base)) err('base-missing', 'The family has no base word.')
  if (!AUDIT_LEVELS.includes(f.level)) err('level-missing', f.level ? `"${f.level}" is not a level (${AUDIT_LEVELS.join(', ')}).` : 'The family has no level.')
  const lists = list(f.lists)
  if (!lists.length) err('lists-missing', 'The family is in no pathway list.')
  for (const l of lists) if (!LIST_IDS.includes(l)) err('list-unknown', `"${l}" is not a pathway list.`)
  if (f.topics !== undefined && !Array.isArray(f.topics)) err('topic-unknown', 'Topics must be a list.')
  for (const t of list(f.topics)) if (!TOPICS.includes(t)) err('topic-unknown', `"${t}" is not a topic.`)
  if (f.priority !== undefined && ![1, 2, 3].includes(f.priority)) err('priority-invalid', 'Priority must be 1, 2 or 3.')
  if (!str(f.relation)) err('relation-missing', 'The explanation of how the members relate is missing.')

  const u = f.usage
  if (!u || typeof u !== 'object' || !['basic', 'improved', 'target', 'why', 'avoid'].every((k) => str(u[k]))) {
    err('usage-incomplete', 'The usage pair needs a basic sentence, an improved sentence, the target word, why, and when to avoid it.')
  } else if (!lower(u.improved).includes(lower(u.target))) {
    err('usage-target', `The improved sentence does not contain the target "${u.target}".`)
  }
  for (const field of ['related', 'lookalikes']) {
    if (f[field] === undefined) continue
    if (!Array.isArray(f[field])) { err('related-invalid', `"${field}" must be a list.`); continue }
    f[field].forEach((r, i) => { if (!r || !str(r.word) || !str(r.note)) err('related-invalid', `Item ${i + 1} of "${field}" needs a word and a note.`) })
  }

  const members = list(f.members).filter((m) => m && typeof m === 'object')
  if (members.length < 2) err('members-missing', `A family needs at least two members; this one has ${members.length}.`)
  if (members.length && members.filter((m) => m.role === 'base').length !== 1) err('base-role', 'Exactly one member must have the role "base".')

  const seen = new Set()
  for (const m of members) {
    if (!str(m.word)) { err('word-missing', 'A member has no word.'); continue }
    const w = m.word.trim()
    const key = keyOf(m)
    if (seen.has(key)) err('duplicate-member', `"${w}" (${m.pos}) appears twice in this family.`, w)
    seen.add(key)
    if (!POS.includes(m.pos)) err('pos-invalid', `"${m.pos || ''}" is not a part of speech (${POS.join(', ')}).`, w)
    if (m.role !== undefined && !AUDIT_ROLES.includes(m.role)) err('role-invalid', `"${m.role}" is not a role (${AUDIT_ROLES.join(', ')}).`, w)
    if (!str(m.def)) err('def-missing', 'The definition is missing.', w)
    if (!str(m.ipa) || !str(m.say)) err('pronunciation-missing', `Missing ${[!str(m.ipa) ? 'IPA' : '', !str(m.say) ? 'pronunciation guide' : ''].filter(Boolean).join(' and ')}.`, w)
    if (str(m.ipa) && !/^\/.+\/$/.test(m.ipa.trim())) err('ipa-format', `The IPA "${m.ipa}" must be written between slashes.`, w)
    if (!str(m.grammar)) err('grammar-missing', 'The grammar note is missing.', w)
    if (!str(m.mistakes)) err('mistakes-missing', 'The common-mistake note is missing.', w)
    if (!str(m.memory)) err('memory-missing', 'The memory aid is missing.', w)
    if (!str(m.formation)) err('formation-missing', 'The word-formation note is missing.', w)
    if (m.cefr !== null && m.cefr !== undefined && m.cefr !== '' && !AUDIT_LEVELS.includes(m.cefr)) err('cefr-invalid', `"${m.cefr}" is not a level.`, w)
    else if (!m.cefr) warn('cefr-missing', 'This word has no level of its own; the family level is used.', w)
    if (m.freq !== undefined && !AUDIT_FREQ.includes(m.freq)) err('freq-invalid', `"${m.freq}" is not a frequency label (${AUDIT_FREQ.join(', ')}).`, w)
    if (list(m.col).length < 2) err('collocations-few', `Needs at least two collocations; has ${list(m.col).length}.`, w)

    const ex = m.ex && typeof m.ex === 'object' ? m.ex : {}
    const surface = { word: w, forms: list(m.forms).filter(str), alt: list(m.alt).filter(str) }
    for (const kind of EXAMPLE_KINDS) {
      if (!str(ex[kind])) err('example-missing', `The ${kind} example is missing.`, w)
      else if (!findSurface(ex[kind], surface)) err('example-without-word', `The ${kind} example does not contain "${w}" or one of its forms: "${ex[kind]}"`, w)
    }

    for (const tr of list(translations)) {
      const value = m[tr.field]
      if (!str(value)) warn('translation-missing', `No ${tr.name} translation.`, w)
      else if (tr.script && !tr.script.test(value)) warn('translation-script', `The ${tr.name} translation "${value}" is not written in ${tr.name} script.`, w)
    }
  }
  return { errors, warnings }
}

// Duplicates inside `families`, and against an existing library when `index` is given
// (an index from buildIndex(): { famById, byKey, families }).
// Each item also says how serious it is: severity 'error' or 'warning'.
//   duplicate-family-id   the id is used twice in the batch, or already exists     error
//   duplicate-word        the same word|pos is a member of another family          warning
//   duplicate-spelling    the same spelling, as another part of speech, elsewhere  warning
export function findDuplicates(families, index = null) {
  const out = []
  const fams = list(families).filter((f) => f && typeof f === 'object')
  const push = (severity, f, word, code, message) => out.push({ family: famName(f), word, code, message, severity })

  // what the existing library already has
  const libFam = (index && index.famById) || {}
  const libKey = (index && index.byKey) || {}
  const libSpelling = new Map() // spelling -> [{ famId, pos }]
  if (index && Array.isArray(index.families)) {
    for (const lf of index.families) {
      for (const m of list(lf.members)) {
        const sp = lower(m.word)
        if (!sp) continue
        if (!libSpelling.has(sp)) libSpelling.set(sp, [])
        libSpelling.get(sp).push({ famId: lf.id, pos: m.pos })
      }
    }
  }

  const idSeen = new Map() // id -> count so far in the batch
  const keySeen = new Map() // word|pos -> first family in the batch
  const spellSeen = new Map() // spelling -> [{ famId, pos }]
  for (const f of fams) {
    const id = f.id
    if (str(id)) {
      if (idSeen.has(id)) push('error', f, '', 'duplicate-family-id', `The family id "${id}" is used more than once in this set.`)
      idSeen.set(id, (idSeen.get(id) || 0) + 1)
      if (libFam[id]) push('error', f, '', 'duplicate-family-id', `A family with the id "${id}" already exists in the library.`)
    }
    for (const m of list(f.members)) {
      if (!m || !str(m.word)) continue
      const w = m.word.trim()
      const sp = lower(w)
      const key = keyOf(m)

      const first = keySeen.get(key)
      if (first !== undefined && first !== id) push('warning', f, w, 'duplicate-word', `"${w}" (${m.pos}) is also a member of the family "${first}" in this set.`)
      else if (first === undefined) keySeen.set(key, id)
      const inLib = libKey[key]
      if (inLib && inLib.famId !== id) push('warning', f, w, 'duplicate-word', `"${w}" (${m.pos}) is already in the library, in the family "${inLib.famId}".`)

      const others = (spellSeen.get(sp) || []).filter((o) => o.famId !== id && o.pos !== m.pos)
      if (others.length) push('warning', f, w, 'duplicate-spelling', `"${w}" is also spelled the same in the family "${others[0].famId}" of this set, as ${others[0].pos}.`)
      if (!spellSeen.has(sp)) spellSeen.set(sp, [])
      spellSeen.get(sp).push({ famId: id, pos: m.pos })
      const libOthers = (libSpelling.get(sp) || []).filter((o) => o.famId !== id && o.pos !== m.pos)
      if (libOthers.length) push('warning', f, w, 'duplicate-spelling', `"${w}" is already in the library as ${libOthers[0].pos}, in the family "${libOthers[0].famId}".`)
    }
  }
  return out
}

// Audit a set of families.
//   index         compare against an existing library as well (for imports). Leave it out
//                 when the set IS the library.
//   duplicates    false skips the duplicate search (use it when auditing in chunks, then
//                 call findDuplicates once over everything)
//   translations  [{ id, field, name, script? }]: the vocabulary translations to expect
export function auditFamilies(families, { index = null, duplicates = true, translations = DEFAULT_TRANSLATIONS } = {}) {
  const errors = []
  const warnings = []
  for (const fam of list(families)) {
    const r = auditFamily(fam, { translations })
    errors.push(...r.errors)
    warnings.push(...r.warnings)
  }
  if (duplicates) {
    for (const { severity, ...item } of findDuplicates(families, index)) (severity === 'error' ? errors : warnings).push(item)
  }
  return { errors, warnings }
}

// Count findings per code: [{ code, title, count }], most frequent first.
export function countByCode(items) {
  const n = {}
  for (const it of list(items)) n[it.code] = (n[it.code] || 0) + 1
  return Object.entries(n).map(([code, count]) => ({ code, title: CODES[code] || code, count })).sort((a, b) => b.count - a.count || a.code.localeCompare(b.code))
}
