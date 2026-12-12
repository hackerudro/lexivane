// Validates the exam language sets in src/data/functions.json.
// Usage: node scripts/validate-functions.mjs [--list] [file.json]
//   --list     also prints one line per set (id, skill, task, level, items, questions)
//   file.json  check this file instead of src/data/functions.json
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const list = args.includes('--list')
const custom = args.find((a) => !a.startsWith('--'))
const file = custom ? path.resolve(custom) : path.join(root, 'src', 'data', 'functions.json')
const name = path.basename(file)

const SKILLS = ['writing', 'speaking', 'listening', 'reading']
const MODULES = ['academic', 'general', null] // null = both test modules
const TASKS = ['task1', 'task2', 'part1', 'part2', 'part3', null]
const TASK_SKILL = { task1: 'writing', task2: 'writing', part1: 'speaking', part2: 'speaking', part3: 'speaking' }
const LEVELS = ['B1', 'B2', 'C1']
const REGISTERS = ['formal', 'neutral', 'informal']
const ITEMS_MIN = 8
const ITEMS_MAX = 16
const AVOID_MIN = 1
const AVOID_MAX = 6
const PRACTICE_MIN = 4
const PRACTICE_MAX = 8
const LONG_WORDS = 40
// Sets whose items are pairs (phrase = original wording, example = restated wording),
// so the example is not expected to contain the phrase.
const PAIR_SETS = ['paraphrase-signals']

let errors = 0
let warnings = 0
const err = (w, m) => { errors++; console.log(`ERROR  ${w}: ${m}`) }
const warn = (w, m) => { warnings++; console.log(`warn   ${w}: ${m}`) }
const str = (v) => typeof v === 'string' && v.trim().length > 0
const arr = (v) => Array.isArray(v)
const obj = (v) => !!v && typeof v === 'object' && !arr(v)
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const countWords = (s) => (s.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []).length
const finish = () => {
  console.log(`\n${errors} error(s), ${warnings} warning(s)`)
  process.exit(errors ? 1 : 0)
}

// ---------------------------------------------------------------------------
// "The example contains the phrase"
//
// A phrase is a teaching label, so it is not always one unbroken string. The rule:
//
// 1. Both strings are normalised first: lower case, curly quotes made straight,
//    "…" written as "...", and every run of white space reduced to one space.
// 2. " / " (a slash with a space on each side) separates ALTERNATIVES, as in
//    "fifteen / fifty". The example must contain at least one alternative; it may
//    contain several. A slash without spaces ("and/or", "3/4") is ordinary text.
//    Each alternative is matched whole, so write complete alternatives:
//    "lead to / leads to", not "lead / leads to".
// 3. Inside one alternative, "…" (or "...") marks a GAP that the learner fills, as in
//    "not as … as" or "the main cause of … is". Every part around the gaps must be in
//    the example, in the same order, each one starting after the end of the one
//    before. So "both … and" matches "Both parents and teachers" but not
//    "and both of them".
// 4. Words in round brackets are OPTIONAL: "I believe (that)" is tried with and
//    without "that".
// 5. A part matches only as whole words: no letter or digit may stand directly
//    before or after it, so "oh" is not found inside "John". Punctuation at the two
//    ends of a part is ignored ("however," matches "However;"), punctuation inside it
//    must be the same, and one space matches any white space.
//
// Limits to keep in mind: the check does not know about inflection ("lead to" is not
// found in "led to": list the form the example uses), and a very short alternative
// such as the letter "A" is easy to satisfy, so it proves little.
// ---------------------------------------------------------------------------
const norm = (s) => s.toLowerCase()
  .replace(/[‘’]/g, "'")
  .replace(/[“”]/g, '"')
  .replace(/…/g, '...')
  .replace(/\s+/g, ' ')
  .trim()

const expandOptional = (s) => {
  const m = s.match(/\(([^()]*)\)/)
  if (!m) return [s]
  const before = s.slice(0, m.index)
  const after = s.slice(m.index + m[0].length)
  return [...expandOptional(before + m[1] + after), ...expandOptional(before + after)]
}

const partsOf = (alternative) => alternative
  .split('...')
  .map((p) => p.replace(/^[\s,.;:!?]+|[\s,.;:!?]+$/g, '').replace(/\s+/g, ' '))
  .filter(Boolean)

const inOrder = (parts, text) => {
  let from = 0
  for (const part of parts) {
    const re = new RegExp(`(?<![a-z0-9])${esc(part).replace(/ /g, '\\s+')}(?![a-z0-9])`, 'g')
    re.lastIndex = from
    const m = re.exec(text)
    if (!m) return false
    from = m.index + m[0].length
  }
  return true
}

// Returns '' when the example contains the phrase, otherwise a short reason.
const phraseProblem = (phrase, example) => {
  const text = norm(example)
  const alternatives = norm(phrase).split(/(?:^|\s)\/(?:\s|$)/)
  let empty = false
  let found = false
  for (const alternative of alternatives) {
    const variants = expandOptional(alternative).map(partsOf)
    if (variants.every((parts) => parts.length === 0)) { empty = true; continue }
    if (variants.some((parts) => parts.length > 0 && inOrder(parts, text))) found = true
  }
  if (empty) return 'phrase has an empty alternative (check the " / " and "…" marks)'
  return found ? '' : 'example does not contain the phrase'
}

// Every string anywhere in a set must have content.
const findEmptyStrings = (value, where, out) => {
  if (typeof value === 'string') { if (!value.trim()) out.push(where) }
  else if (arr(value)) value.forEach((v, i) => findEmptyStrings(v, `${where}[${i}]`, out))
  else if (obj(value)) for (const [k, v] of Object.entries(value)) findEmptyStrings(v, where ? `${where}.${k}` : k, out)
  return out
}

let data
try {
  data = JSON.parse(fs.readFileSync(file, 'utf8'))
} catch (e) {
  err(name, `invalid JSON — ${e.message}`)
  finish()
}
if (!arr(data)) {
  err(name, 'top level must be an array of sets')
  finish()
}
if (!data.length) err(name, 'no sets found')

const ids = new Set()
const skillCount = Object.fromEntries(SKILLS.map((s) => [s, 0]))
const levelCount = Object.fromEntries(LEVELS.map((l) => [l, 0]))
const answerSpread = [0, 0, 0, 0]
let totalItems = 0
const rows = []

data.forEach((s, i) => {
  const w = `[${(s && s.id) || `#${i}`}]`
  if (!obj(s)) { err(w, 'set must be an object'); return }

  if (!str(s.id) || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(s.id)) err(w, 'id must be lowercase kebab-case')
  else if (ids.has(s.id)) err(w, 'duplicate id')
  ids.add(s.id)

  for (const where of findEmptyStrings(s, '', [])) err(w, `${where} is an empty string`)

  if (!str(s.title)) err(w, 'title missing')
  if (!str(s.intro)) err(w, 'intro missing')
  if (!SKILLS.includes(s.skill)) err(w, `skill "${s.skill}" is not allowed (use ${SKILLS.join(', ')})`)
  else skillCount[s.skill]++
  if (!MODULES.includes(s.module)) err(w, `module ${JSON.stringify(s.module)} is not allowed (use "academic", "general" or null)`)
  if (!TASKS.includes(s.task)) err(w, `task ${JSON.stringify(s.task)} is not allowed (use task1, task2, part1, part2, part3 or null)`)
  else if (s.task && SKILLS.includes(s.skill) && TASK_SKILL[s.task] !== s.skill) err(w, `task "${s.task}" belongs to ${TASK_SKILL[s.task]}, but skill is "${s.skill}"`)
  if (!LEVELS.includes(s.level)) err(w, `level "${s.level}" is not allowed (use B1, B2 or C1)`)
  else levelCount[s.level]++
  if (/\bband\s*\d/i.test(JSON.stringify(s))) err(w, 'mentions a band score — the sets must not promise results')

  // Items
  const items = arr(s.items) ? s.items : []
  if (items.length < ITEMS_MIN || items.length > ITEMS_MAX) err(w, `needs ${ITEMS_MIN}–${ITEMS_MAX} items, found ${items.length}`)
  totalItems += items.length
  const seen = new Map()
  items.forEach((item, n) => {
    const iw = `${w} item ${n + 1}${item && str(item.phrase) ? ` "${item.phrase}"` : ''}`
    if (!obj(item)) { err(iw, 'item must be an object'); return }
    for (const k of ['phrase', 'use', 'example']) if (!str(item[k])) err(iw, `${k} missing`)
    if (!REGISTERS.includes(item.register)) err(iw, `register "${item.register}" is not allowed (use ${REGISTERS.join(', ')})`)
    if (str(item.phrase)) {
      const key = norm(item.phrase)
      if (seen.has(key)) err(iw, `same phrase as item ${seen.get(key)}`)
      else seen.set(key, n + 1)
      if (str(item.example) && !PAIR_SETS.includes(s.id)) {
        const problem = phraseProblem(item.phrase, item.example)
        if (problem) err(iw, problem)
      }
    }
    for (const k of ['use', 'example']) {
      if (str(item[k]) && countWords(item[k]) > LONG_WORDS) warn(iw, `${k} has ${countWords(item[k])} words (over ${LONG_WORDS})`)
    }
  })

  // Common mistakes
  if (!arr(s.avoid) || !s.avoid.every(str)) err(w, 'avoid must be an array of non-empty strings')
  else if (s.avoid.length < AVOID_MIN || s.avoid.length > AVOID_MAX) err(w, `needs ${AVOID_MIN}–${AVOID_MAX} avoid notes, found ${s.avoid.length}`)

  // Practice
  const practice = arr(s.practice) ? s.practice : []
  if (practice.length < PRACTICE_MIN || practice.length > PRACTICE_MAX) err(w, `needs ${PRACTICE_MIN}–${PRACTICE_MAX} practice questions, found ${practice.length}`)
  const answers = []
  const questions = new Set()
  practice.forEach((q, n) => {
    const qw = `${w} q${n + 1}`
    if (!obj(q)) { err(qw, 'question must be an object'); return }
    if (!str(q.q)) err(qw, 'q (question text) missing')
    else {
      if (questions.has(norm(q.q))) err(qw, 'same question text as an earlier question')
      questions.add(norm(q.q))
      if (!q.q.includes('___') && !q.q.includes('?')) warn(qw, 'q has no gap (___) and is not a question')
    }
    if (!arr(q.options) || q.options.length !== 4 || !q.options.every(str)) err(qw, 'needs exactly 4 non-empty options')
    else if (new Set(q.options.map((o) => norm(o))).size !== 4) err(qw, 'options must all be different')
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer > 3) err(qw, `answer must be an index 0–3, found ${JSON.stringify(q.answer)}`)
    else { answers.push(q.answer); answerSpread[q.answer]++ }
    if (!str(q.why)) err(qw, 'why missing or empty')
    else if (countWords(q.why) > LONG_WORDS) warn(qw, `why has ${countWords(q.why)} words (over ${LONG_WORDS})`)
  })
  if (answers.length > 1 && new Set(answers).size === 1) err(w, `the correct answer is at position ${answers[0]} in every question — vary it`)

  rows.push(`${String(s.id).padEnd(22)} ${String(s.skill).padEnd(10)} ${String(s.task).padEnd(6)} ${String(s.level).padEnd(3)} ${String(items.length).padStart(2)} items  ${practice.length} questions`)
})

// Checks across the whole file.
for (const sk of SKILLS) if (data.length && skillCount[sk] === 0) err('skills', `no set for skill "${sk}"`)
const totalAnswers = answerSpread.reduce((a, b) => a + b, 0)
answerSpread.forEach((n, i) => {
  if (totalAnswers >= 20 && (n < totalAnswers * 0.15 || n > totalAnswers * 0.35)) {
    warn('answers', `correct answer is at position ${i} in ${n} of ${totalAnswers} questions — spread them more evenly`)
  }
})

if (list) rows.forEach((r) => console.log(r))
console.log(`${data.length} sets, ${totalItems} items, ${totalAnswers} practice questions`)
console.log(`skills: ${SKILLS.map((s) => `${s} ${skillCount[s]}`).join(', ')}`)
console.log(`levels: ${LEVELS.map((l) => `${l} ${levelCount[l]}`).join(', ')}`)
console.log(`answer positions 0–3: ${answerSpread.join(' / ')}`)
finish()
