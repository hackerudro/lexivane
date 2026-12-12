// Vocabulary database: built-in JSON files + the learner's own entries.
// Everything is indexed once and looked up by a stable key: "word|pos".
import { escRe } from './util.js'

// The content arrives through loadLibrary(); these bindings are filled in when it resolves.
export let BUILTIN = []
export let AFFIXES = { prefixes: [], suffixes: [], roots: [] }
export let CONFUSED = []
export let CONVERTER = []
export let IELTS = { topics: [] }
export let READINGS = []
export let BANDS = { note: '', bands: [] }
export let ROADMAP = { note: '', stages: [] }
export let FUNCTIONS = []
export let REVIEW = {}
export let HISTORY = []
export let CONTENT_VERSION = { version: '0', date: '' }
let loading = null
export function loadLibrary() {
  return (loading ||= import('./library.js').then((m) => {
    ;({ BUILTIN, AFFIXES, CONFUSED, CONVERTER, IELTS, READINGS, BANDS, ROADMAP, FUNCTIONS, REVIEW, HISTORY, CONTENT_VERSION } = m)
    return m
  }))
}

// Pathways. The ids are stable (saved plans refer to them); the names describe our own
// selection and are not any publisher's or exam board's official list.
export const LISTS = [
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
export const LIST_NAME = Object.fromEntries(LISTS.map((l) => [l.id, l.name]))

export const TOPICS = [
  'education', 'environment', 'technology', 'healthcare', 'government', 'society', 'employment',
  'economy', 'globalization', 'science', 'culture', 'transportation', 'crime', 'urbanization',
  // added for the library's growth; a topic appears in the interface only once it has families
  'psychology', 'literature', 'philosophy', 'research', 'politics',
]
export const LEVELS = ['A2', 'B1', 'B2', 'C1', 'C2']
export const POS = ['noun', 'verb', 'adjective', 'adverb']
export const levelRank = (l) => Math.max(0, ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].indexOf(l))

export const wordKey = (word, pos) => `${String(word).toLowerCase().trim()}|${pos || 'noun'}`

// Fill in anything a custom / imported entry may be missing, so the UI never crashes.
export function normalizeMember(m) {
  return {
    role: 'derived',
    def: '', bn: '', ipa: '', say: '', grammar: '', mistakes: '', memory: '', formation: '',
    cefr: null, freq: 'medium',
    ...m,
    word: String(m.word || '').trim(),
    pos: POS.includes(m.pos) ? m.pos : 'noun',
    ex: { everyday: '', professional: '', speaking: '', writing: '', ...(m.ex || {}) },
    syn: m.syn || [], ant: m.ant || [], col: m.col || [], affixes: m.affixes || [], forms: m.forms || [], alt: m.alt || [],
    // extra meanings of the same word: [{ id, def, bn, ex }]. The first meaning is the entry itself.
    senses: Array.isArray(m.senses) ? m.senses : [],
  }
}

export function normalizeFamily(f) {
  const members = (f.members || []).filter((m) => m && m.word).map(normalizeMember)
  if (members.length && !members.some((m) => m.role === 'base')) members[0].role = 'base'
  return {
    lists: ['personal'], topics: [], level: 'B2', priority: 2, relation: '',
    ...f,
    id: f.id,
    base: f.base || (members[0] && members[0].word) || f.id,
    members,
  }
}

// Fields a published correction may never change: they are part of an entry's identity.
const LOCKED = new Set(['word', 'pos', 'key', 'famId', 'id', 'members', 'role'])
const safe = (o) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => !LOCKED.has(k)))
const NO_PATCHES = { words: {}, families: {} }

// Order of precedence for one word: built-in text, then corrections published by the
// editors after this build was made (`published`), then the learner's own edits.
export function buildIndex(custom = [], overrides = {}, published = NO_PATCHES) {
  const pubWords = (published && published.words) || {}
  const pubFams = (published && published.families) || {}
  const families = []
  const famById = {}
  const byKey = {}
  const words = []
  const surface = {}
  const add = (raw, isCustom) => {
    const famPatch = !isCustom && raw && raw.id && pubFams[raw.id] ? safe(pubFams[raw.id]) : null
    const fam = normalizeFamily(famPatch ? { ...raw, ...famPatch } : raw)
    if (!fam.id || famById[fam.id] || !fam.members.length) return
    if (famPatch) fam.patched = true
    fam.custom = isCustom
    // editorial status: built-in entries are unreviewed until an editor signs them off
    fam.review = isCustom ? { status: 'personal' } : (REVIEW[fam.id] || { status: 'unreviewed' })
    fam.members = fam.members.map((m) => {
      const key = wordKey(m.word, m.pos)
      const p = !isCustom && pubWords[key] ? safe(pubWords[key]) : null
      const base = p ? { ...m, ...p, ex: { ...m.ex, ...(p.ex || {}) } } : m
      const o = overrides[key]
      const merged = o ? { ...base, ...o, ex: { ...base.ex, ...(o.ex || {}) } } : base
      return { ...merged, key, famId: fam.id, edited: !!o, patched: !!p }
    })
    fam.keys = fam.members.map((m) => m.key)
    families.push(fam)
    famById[fam.id] = fam
    for (const m of fam.members) {
      if (byKey[m.key]) continue // the same word in two lists is counted once
      byKey[m.key] = m
      words.push(m)
      for (const s of [m.word, ...m.forms, ...m.alt]) {
        const k = s.toLowerCase()
        if (!surface[k]) surface[k] = m.key
      }
    }
  }
  BUILTIN.forEach((f) => add(f, false))
  custom.forEach((f) => add(f, true))
  return { families, famById, byKey, words, surface }
}

// Every written form of a word (base, inflections, spelling variants), longest first.
export const surfaces = (m) => [m.word, ...(m.forms || []), ...(m.alt || [])].sort((a, b) => b.length - a.length)

// Find where a word (or one of its forms) appears in a sentence.
export function findSurface(sentence, m) {
  if (!sentence) return null
  const re = new RegExp(`(^|[^A-Za-z])(${surfaces(m).map(escRe).join('|')})(?![A-Za-z])`, 'i')
  const hit = re.exec(sentence)
  if (!hit) return null
  const start = hit.index + hit[1].length
  return { text: hit[2], start, end: start + hit[2].length }
}

export const allExamples = (m) =>
  ['everyday', 'professional', 'speaking', 'writing'].map((k) => ({ kind: k, text: m.ex[k] })).filter((e) => e.text)

// Affix explorer: map the affix labels on words to the affix lessons.
const ALIAS = {
  'im-': 'in-', 'il-': 'in-', 'ir-': 'in-', 'em-': 'en-',
  '-sion': '-tion', '-ation': '-tion', '-ition': '-tion', '-ization': '-tion', '-ion': '-tion',
  '-ence': '-ance', '-ible': '-able', '-ical': '-ic', '-or': '-er', '-ise': '-ize', '-ily': '-ly', '-ally': '-ly',
}
export function affixMatches(item, label) {
  const l = String(label).toLowerCase().trim()
  const variants = String(item.affix || item.id).toLowerCase().split('/').map((s) => s.trim())
  variants.push(String(item.id).toLowerCase())
  return variants.includes(l) || variants.includes(ALIAS[l])
}
