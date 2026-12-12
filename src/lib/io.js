// Import / export: JSON and CSV, plus full backups.
import { POS } from './data.js'
import { slug } from './util.js'

export const CSV_COLUMNS = [
  'family', 'word', 'pos', 'role', 'definition', 'bengali', 'ipa', 'pronunciation',
  'everyday', 'professional', 'speaking', 'writing',
  'synonyms', 'antonyms', 'collocations', 'grammar', 'mistakes', 'cefr', 'frequency',
  'memory', 'formation', 'forms', 'lists', 'topics', 'level',
]

const q = (v) => {
  const s = v === null || v === undefined ? '' : String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
export const toCSV = (rows) => rows.map((r) => r.map(q).join(',')).join('\r\n')

export function parseCSV(text) {
  const rows = []
  let row = []
  let cur = ''
  let inQ = false
  const t = String(text).replace(/^﻿/, '')
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]
    if (inQ) {
      if (ch === '"') {
        if (t[i + 1] === '"') { cur += '"'; i++ } else inQ = false
      } else cur += ch
    } else if (ch === '"') inQ = true
    else if (ch === ',') { row.push(cur); cur = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++
      row.push(cur); cur = ''
      if (row.some((c) => c.trim() !== '')) rows.push(row)
      row = []
    } else cur += ch
  }
  row.push(cur)
  if (row.some((c) => c.trim() !== '')) rows.push(row)
  return rows
}

const list = (a) => (a || []).join('; ')
const unlist = (s) => String(s || '').split(/[;|]/).map((x) => x.trim()).filter(Boolean)

export function familiesToCSV(families) {
  const rows = [CSV_COLUMNS]
  for (const f of families) {
    for (const m of f.members) {
      rows.push([
        f.base, m.word, m.pos, m.role, m.def, m.bn, m.ipa, m.say,
        m.ex.everyday, m.ex.professional, m.ex.speaking, m.ex.writing,
        list(m.syn), list(m.ant), list(m.col), m.grammar, m.mistakes, m.cefr || '', m.freq,
        m.memory, m.formation, list(m.forms), list(f.lists), list(f.topics), f.level,
      ])
    }
  }
  return toCSV(rows)
}

const HEAD_ALIAS = {
  base: 'family', 'word family': 'family', 'part of speech': 'pos', meaning: 'definition', def: 'definition',
  bn: 'bengali', bangla: 'bengali', 'bengali meaning': 'bengali', say: 'pronunciation', example: 'everyday',
  syn: 'synonyms', ant: 'antonyms', col: 'collocations', freq: 'frequency', 'memory trick': 'memory', categories: 'lists', category: 'lists',
}
const POS_ALIAS = { n: 'noun', v: 'verb', adj: 'adjective', adv: 'adverb' }

// CSV rows → family objects. Only "word" is required; rows that share a "family" value are grouped.
export function csvToFamilies(text) {
  const rows = parseCSV(text)
  if (rows.length < 2) throw new Error('The CSV file needs a header row and at least one word.')
  const head = rows[0].map((h) => { const k = h.trim().toLowerCase(); return HEAD_ALIAS[k] || k })
  if (!head.includes('word')) throw new Error('The CSV file needs a column called "word".')
  const fams = new Map()
  let skipped = 0
  for (const r of rows.slice(1)) {
    const g = (name) => { const i = head.indexOf(name); return i >= 0 ? String(r[i] || '').trim() : '' }
    const word = g('word')
    if (!word) { skipped++; continue }
    const base = g('family') || word
    const id = `my-${slug(base)}`
    if (!fams.has(id)) {
      fams.set(id, {
        id, base, members: [], relation: '',
        lists: unlist(g('lists')).length ? unlist(g('lists')) : ['personal'],
        topics: unlist(g('topics')), level: g('level') || g('cefr') || 'B2', priority: 2,
      })
    }
    const pos = (POS_ALIAS[g('pos').toLowerCase()] || g('pos').toLowerCase())
    fams.get(id).members.push({
      word, pos: POS.includes(pos) ? pos : 'noun',
      role: g('role') || (word.toLowerCase() === base.toLowerCase() ? 'base' : 'derived'),
      def: g('definition'), bn: g('bengali'), ipa: g('ipa'), say: g('pronunciation'),
      ex: { everyday: g('everyday'), professional: g('professional'), speaking: g('speaking'), writing: g('writing') },
      syn: unlist(g('synonyms')), ant: unlist(g('antonyms')), col: unlist(g('collocations')),
      grammar: g('grammar'), mistakes: g('mistakes'), cefr: g('cefr') || null, freq: g('frequency') || 'medium',
      memory: g('memory'), formation: g('formation'), forms: unlist(g('forms')), affixes: [],
    })
  }
  return { families: [...fams.values()], skipped }
}

// JSON import accepts: an array of families, { families: [...] }, or a full backup.
export function jsonToFamilies(text) {
  const data = JSON.parse(text)
  const arr = Array.isArray(data) ? data : data.families || data.custom
  if (!Array.isArray(arr)) throw new Error('This JSON file does not contain a list of word families.')
  const families = arr.filter((f) => f && Array.isArray(f.members) && f.members.length)
  return { families, skipped: arr.length - families.length }
}

export const isBackup = (data) => !!data && typeof data === 'object' && (data.app === 'Lexivane' || data.app === 'WordFamily') && !!data.state

export function makeBackup(state) {
  return JSON.stringify({ app: 'Lexivane', format: 1, exported: new Date().toISOString(), state }, null, 1)
}

// Returns true when the browser accepted the download. Some embedded viewers block
// downloads, so the caller also offers copy-to-clipboard.
export function download(filename, text, mime = 'application/json') {
  try {
    const blob = new Blob([mime.includes('csv') ? '﻿' + text : text], { type: `${mime};charset=utf-8` })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
    return true
  } catch (e) {
    return false
  }
}

export function readFile(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(new Error('The file could not be read.'))
    r.readAsText(file)
  })
}

export const CSV_TEMPLATE = toCSV([
  CSV_COLUMNS,
  ['resilient', 'resilient', 'adjective', 'base', 'Able to recover quickly after a difficult time.', 'সহনশীল', '/rɪˈzɪliənt/', 'rih-ZIL-ee-unt',
    'Children are often more resilient than adults think.', 'We need a resilient supply chain.', 'I think I am quite resilient because I recover quickly from failure.', 'Resilient economies recover faster after a crisis.',
    'tough; strong', 'fragile', 'resilient economy; remain resilient', 'Adjective. resilient to / against something.', 'Not "resilient from".', 'C1', 'medium',
    'Think of a rubber ball that bounces back.', 'resilience (noun) ↔ resilient (adjective)', '', 'personal', 'society', 'C1'],
  ['resilient', 'resilience', 'noun', 'derived', 'The ability to recover quickly after a difficult time.', 'সহনশীলতা', '/rɪˈzɪliəns/', 'rih-ZIL-ee-uns',
    'It takes resilience to learn a new language.', 'The team showed great resilience during the crisis.', 'Living abroad taught me resilience.', 'Communities need resilience to cope with natural disasters.',
    'toughness; strength', 'weakness', 'build resilience; show resilience', 'Uncountable noun.', 'Not "a resilience".', 'C1', 'medium',
    'resilient → resilience: t changes to ce.', 'resilient (adjective) → resilience (noun)', '', 'personal', 'society', 'C1'],
])
