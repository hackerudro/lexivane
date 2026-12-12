// Validates the Reading Lab passages in src/data/readings.json.
// Usage: node scripts/validate-readings.mjs [--list] [file.json]
//   --list     also prints one line per passage (id, topic, level, word count)
//   file.json  check this file instead of src/data/readings.json
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const famDir = path.join(root, 'src', 'data', 'families')
const args = process.argv.slice(2)
const list = args.includes('--list')
const custom = args.find((a) => !a.startsWith('--'))
const file = custom ? path.resolve(custom) : path.join(root, 'src', 'data', 'readings.json')

const TOPICS = ['education', 'environment', 'technology', 'healthcare', 'government', 'society', 'employment', 'economy', 'globalization', 'science', 'culture', 'transportation', 'crime', 'urbanization']
const LEVELS = ['B1', 'B2', 'C1']
const LEVEL_PLAN = { B1: 6, B2: 8, C1: 4 }
const KIND_PLAN = { comprehension: 2, vocabulary: 2, inference: 1 }
const PASSAGES = 18
const WORDS_MIN = 160
const WORDS_MAX = 260
const TARGETS_MIN = 8
const TARGETS_MAX = 12
const MAX_TARGET_USES = 2
const BANNED = ['IELTS', 'TOEFL', 'Cambridge']

let errors = 0
let warnings = 0
const err = (w, m) => { errors++; console.log(`ERROR  ${w}: ${m}`) }
const warn = (w, m) => { warnings++; console.log(`warn   ${w}: ${m}`) }
const str = (v) => typeof v === 'string' && v.trim().length > 0
const arr = (v) => Array.isArray(v)
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const countWords = (s) => (s.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []).length
const finish = () => {
  console.log(`\n${errors} error(s), ${warnings} warning(s)`)
  process.exit(errors ? 1 : 0)
}

// 1. Built-in vocabulary: key "word|pos" -> surface forms (word, forms, alt).
const vocab = new Map()
for (const f of fs.readdirSync(famDir).filter((n) => n.endsWith('.json'))) {
  let fams
  try {
    fams = JSON.parse(fs.readFileSync(path.join(famDir, f), 'utf8'))
  } catch (e) {
    err(f, `cannot read vocabulary file — ${e.message}`)
    continue
  }
  for (const fam of arr(fams) ? fams : []) {
    for (const m of arr(fam.members) ? fam.members : []) {
      if (!str(m.word) || !str(m.pos)) continue
      const surface = [m.word, ...(arr(m.forms) ? m.forms : []), ...(arr(m.alt) ? m.alt : [])].filter(str)
      vocab.set(`${m.word}|${m.pos}`, surface)
    }
  }
}
if (!vocab.size) err('families', 'no vocabulary entries found in src/data/families')

// 2. The readings file itself.
let data
try {
  data = JSON.parse(fs.readFileSync(file, 'utf8'))
} catch (e) {
  err('readings.json', `invalid JSON — ${e.message}`)
  finish()
}
if (!arr(data)) {
  err('readings.json', 'top level must be an array of passages')
  finish()
}
if (data.length !== PASSAGES) err('readings.json', `expected ${PASSAGES} passages, found ${data.length}`)

const ids = new Set()
const topicCount = Object.fromEntries(TOPICS.map((t) => [t, 0]))
const levelCount = Object.fromEntries(LEVELS.map((l) => [l, 0]))
const targetUse = new Map()
const answerSpread = [0, 0, 0, 0]
const rows = []

data.forEach((p, i) => {
  const w = `[${(p && p.id) || `#${i}`}]`
  if (!p || typeof p !== 'object' || arr(p)) { err(w, 'passage must be an object'); return }

  if (!str(p.id) || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.id)) err(w, 'id must be lowercase kebab-case')
  else if (ids.has(p.id)) err(w, 'duplicate id')
  ids.add(p.id)

  if (!str(p.title)) err(w, 'title missing')
  if (!TOPICS.includes(p.topic)) err(w, `topic "${p.topic}" is not allowed`)
  else topicCount[p.topic]++
  if (!LEVELS.includes(p.level)) err(w, `level "${p.level}" is not allowed (use B1, B2 or C1)`)
  else levelCount[p.level]++

  // Text
  let text = ''
  let words = 0
  if (!arr(p.text) || p.text.length < 2 || p.text.length > 4 || !p.text.every(str)) {
    err(w, 'text must be an array of 2 to 4 non-empty paragraphs')
  } else {
    text = p.text.join('\n')
    words = countWords(text)
    if (words < WORDS_MIN || words > WORDS_MAX) err(w, `text has ${words} words (allowed ${WORDS_MIN}–${WORDS_MAX})`)
    for (const b of BANNED) if (new RegExp(`\\b${b}\\b`, 'i').test(JSON.stringify(p))) err(w, `mentions exam brand "${b}"`)
  }
  rows.push(`${String(p.id).padEnd(26)} ${String(p.topic).padEnd(15)} ${String(p.level).padEnd(3)} ${words} words`)

  // Targets
  if (!arr(p.targets) || p.targets.length < TARGETS_MIN || p.targets.length > TARGETS_MAX) {
    err(w, `needs ${TARGETS_MIN}–${TARGETS_MAX} targets, found ${arr(p.targets) ? p.targets.length : 0}`)
  }
  const seen = new Set()
  for (const key of arr(p.targets) ? p.targets : []) {
    if (!str(key)) { err(w, 'target must be a "word|pos" string'); continue }
    if (seen.has(key)) { err(w, `target "${key}" listed twice`); continue }
    seen.add(key)
    targetUse.set(key, [...(targetUse.get(key) || []), p.id])
    const surface = vocab.get(key)
    if (!surface) { err(w, `target "${key}" does not exist in src/data/families`); continue }
    const found = surface.some((s) => new RegExp(`(?<![A-Za-z0-9])${esc(s)}(?![A-Za-z0-9])`, 'i').test(text))
    if (!found) err(w, `target "${key}" does not appear in the text as a whole word (looked for: ${surface.join(', ')})`)
  }

  // Questions
  if (!arr(p.questions) || p.questions.length !== 5) {
    err(w, `needs exactly 5 questions, found ${arr(p.questions) ? p.questions.length : 0}`)
  }
  const kinds = { comprehension: 0, vocabulary: 0, inference: 0 }
  ;(arr(p.questions) ? p.questions : []).forEach((q, n) => {
    const qw = `${w} q${n + 1}`
    if (!q || typeof q !== 'object') { err(qw, 'question must be an object'); return }
    if (!(q.kind in kinds)) err(qw, `kind "${q.kind}" is not allowed`)
    else kinds[q.kind]++
    if (!str(q.q)) err(qw, 'q (question text) missing')
    if (!arr(q.options) || q.options.length !== 4 || !q.options.every(str)) err(qw, 'needs exactly 4 non-empty options')
    else if (new Set(q.options.map((o) => o.trim().toLowerCase())).size !== 4) err(qw, 'options must all be different')
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer > 3) err(qw, `answer must be an index 0–3, found ${JSON.stringify(q.answer)}`)
    else answerSpread[q.answer]++
    if (!str(q.why)) err(qw, 'why missing or empty')
  })
  for (const [k, n] of Object.entries(KIND_PLAN)) {
    if (kinds[k] !== n) err(w, `needs ${n} ${k} question(s), found ${kinds[k]}`)
  }
})

// 3. Checks across the whole set.
for (const t of TOPICS) if (topicCount[t] === 0) err('topics', `no passage for topic "${t}"`)
if (data.length === PASSAGES) {
  for (const t of TOPICS) if (topicCount[t] > 2) err('topics', `topic "${t}" has ${topicCount[t]} passages (maximum 2)`)
  const doubles = TOPICS.filter((t) => topicCount[t] === 2).length
  if (doubles !== 4) err('topics', `exactly 4 topics should have a second passage, found ${doubles}`)
}
for (const [l, n] of Object.entries(LEVEL_PLAN)) {
  if (levelCount[l] !== n) err('levels', `expected ${n} passages at ${l}, found ${levelCount[l]}`)
}
for (const [key, used] of targetUse) {
  if (used.length > MAX_TARGET_USES) err('targets', `"${key}" is a target in ${used.length} passages (maximum ${MAX_TARGET_USES}): ${used.join(', ')}`)
}
const totalAnswers = answerSpread.reduce((a, b) => a + b, 0)
answerSpread.forEach((n, i) => {
  if (totalAnswers >= 20 && (n < totalAnswers * 0.15 || n > totalAnswers * 0.35)) {
    warn('answers', `correct answer is at position ${i} in ${n} of ${totalAnswers} questions — spread them more evenly`)
  }
})

if (list) rows.forEach((r) => console.log(r))
const reused = [...targetUse.values()].filter((u) => u.length > 1).length
console.log(`${data.length} passages, ${totalAnswers} questions, ${targetUse.size} different targets (${reused} used twice)`)
console.log(`levels: ${LEVELS.map((l) => `${l} ${levelCount[l]}`).join(', ')}`)
console.log(`answer positions 0–3: ${answerSpread.join(' / ')}`)
finish()
