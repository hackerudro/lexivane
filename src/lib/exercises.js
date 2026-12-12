// Question generators. Every question carries its own explanation, not just an answer.
import { shuffle, sample, pick, norm, cap, articleFor, escRe } from './util.js'
import { findSurface, surfaces, allExamples, CONFUSED, CONVERTER, AFFIXES } from './data.js'
import { isDue, needsAttention } from './srs.js'

let seq = 0
const qid = () => `q${++seq}`
const BLANK = '_____'

const POS_WHY = {
  noun: 'The gap needs a noun (a thing, person or idea). Nouns come after a/an/the, after an adjective, or after a preposition.',
  verb: 'The gap needs a verb (an action). Verbs come after the subject, after "to", or after a modal such as can, should or must.',
  adjective: 'The gap needs an adjective: a word that describes a noun, or comes after "be", "seem" or "become".',
  adverb: 'The gap needs an adverb: a word that says how something is done, or makes an adjective or verb stronger.',
}

const accepts = (m, surface) => {
  const out = new Set([norm(surface || m.word)])
  if (!surface || norm(surface) === norm(m.word)) (m.alt || []).forEach((a) => out.add(norm(a)))
  return [...out]
}

function cloze(m, preferKinds) {
  const ex = allExamples(m)
  const ordered = preferKinds ? [...ex.filter((e) => preferKinds.includes(e.kind)), ...ex.filter((e) => !preferKinds.includes(e.kind))] : shuffle(ex)
  for (const e of ordered) {
    const hit = findSurface(e.text, m)
    if (hit) return { sentence: e.text.slice(0, hit.start) + BLANK + e.text.slice(hit.end), surface: hit.text, full: e.text }
  }
  return null
}

const describe = (m) => `${m.word} (${m.pos}): ${m.def}`

// ---------- word-based questions ----------
export function meaningQ(m, ctx) {
  if (!m.def) return null
  const cand = ctx.all.filter((w) => w.famId !== m.famId && w.def && w.def !== m.def)
  const same = cand.filter((w) => w.pos === m.pos)
  const others = sample(same.length >= 3 ? same : cand, 3)
  if (others.length < 3) return null
  const ex = allExamples(m)[0]
  return {
    id: qid(), type: 'Meaning', kind: 'mc', skill: 'recog', keys: [m.key],
    title: 'Choose the correct meaning',
    prompt: m.word, sub: m.pos, speak: m.word, showSpeak: true,
    options: shuffle([m.def, ...others.map((o) => o.def)]), answer: m.def,
    explain: [describe(m), ex ? `Example: ${ex.text}` : null, m.memory ? `Memory trick: ${m.memory}` : null].filter(Boolean),
  }
}

function blankQ(m, ctx, familyOnly) {
  const c = cloze(m)
  if (!c) return null
  const fam = ctx.index.famById[m.famId]
  const used = new Set([c.surface.toLowerCase(), m.word.toLowerCase()])
  // One option per spelling: a family may hold the same word twice (stress noun / stress verb).
  const fresh = (x) => { const w = x.word.toLowerCase(); if (used.has(w)) return false; used.add(w); return true }
  let distract = shuffle(fam.members).filter(fresh).slice(0, 3)
  if (familyOnly && distract.length < 2) return null
  if (!familyOnly && distract.length < 3) {
    const extra = shuffle(ctx.all.filter((w) => w.famId !== m.famId && w.pos === m.pos)).filter(fresh).slice(0, 3 - distract.length)
    distract = [...distract, ...extra].slice(0, 3)
  }
  if (distract.length < 2) return null
  const answer = c.surface.toLowerCase()
  const lines = [
    POS_WHY[m.pos],
    `"${answer}" ${answer !== m.word.toLowerCase() ? `is a form of "${m.word}", ` : 'is '}${articleFor(m.pos)} ${m.pos}. It means: ${m.def}`,
    ...distract.map((d) =>
      d.famId === m.famId
        ? d.pos === m.pos
          ? `"${d.word}" is also ${articleFor(d.pos)} ${d.pos}, but its meaning is different: ${d.def}`
          : `"${d.word}" is ${articleFor(d.pos)} ${d.pos}, so it cannot fill this position.`
        : `"${d.word}" is ${articleFor(d.pos)} ${d.pos} too, but it means: ${d.def} That does not fit the context.`,
    ),
  ]
  return {
    id: qid(), type: familyOnly ? 'Grammar' : 'Fill in the blank', kind: 'mc', skill: 'recog', keys: [m.key],
    title: familyOnly ? 'Choose the correct word form' : 'Choose the word that completes the sentence',
    prompt: c.sentence, sentence: true,
    options: shuffle([answer, ...distract.map((d) => d.word.toLowerCase())]), answer,
    explain: lines, full: c.full,
  }
}
export const fillBlankQ = (m, ctx) => blankQ(m, ctx, false)
export const wordFormQ = (m, ctx) => blankQ(m, ctx, true)

export function transformQ(m, ctx) {
  const fam = ctx.index.famById[m.famId]
  const c = cloze(m)
  if (!c || c.surface.toLowerCase() === fam.base.toLowerCase()) return null
  return {
    id: qid(), type: 'Word transformation', kind: 'type', skill: 'prod', keys: [m.key],
    title: 'Change the word in capitals so that it fits the sentence',
    prompt: `${c.sentence} (${fam.base.toUpperCase()})`, sentence: true,
    answer: c.surface.toLowerCase(), accept: accepts(m, c.surface),
    explain: [
      POS_WHY[m.pos],
      `${fam.base} → ${m.word}${m.formation ? `. ${m.formation}` : ''}`,
      norm(c.surface) !== norm(m.word) ? `Here the form "${c.surface}" is needed because of the grammar of the sentence.` : null,
      `${cap(m.word)} means: ${m.def}`,
    ].filter(Boolean),
    full: c.full,
  }
}

export function reverseQ(m, ctx) {
  if (!m.def) return null
  return {
    id: qid(), type: 'Reverse recall', kind: 'type', skill: 'prod', keys: [m.key],
    title: 'Which word has this meaning? Type it.',
    prompt: `“${m.def}”`, sub: `${m.pos}${ctx.showBengali && m.bn ? ` · ${m.bn}` : ''}`, bnSub: !!(ctx.showBengali && m.bn),
    hint: `${m.word[0].toUpperCase()}${' _'.repeat(Math.max(0, m.word.length - 1))} (${m.word.length} letters)`,
    answer: m.word, accept: accepts(m),
    explain: [describe(m), m.say ? `Pronunciation: ${m.say} ${m.ipa || ''}` : null, allExamples(m)[0] ? `Example: ${allExamples(m)[0].text}` : null, m.memory ? `Memory trick: ${m.memory}` : null].filter(Boolean),
  }
}

export function listeningQ(m) {
  return {
    id: qid(), type: 'Listening', kind: 'type', skill: 'prod', keys: [m.key],
    title: 'Listen and type the word you hear',
    prompt: '', speak: m.word, listen: true, fallback: m.say || m.ipa || '',
    hint: `${m.pos} · ${m.word.length} letters`,
    answer: m.word, accept: accepts(m),
    explain: [`${m.word} ${m.ipa || ''}${m.say ? ` — say it: ${m.say}` : ''}`, m.def ? `Meaning: ${m.def}` : null, m.mistakes ? `Watch out: ${m.mistakes}` : null].filter(Boolean),
  }
}

// ----- numbers, dates, times, prices and spelt names, as they are said aloud -----
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
const ORD = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth', twenty: 'twentieth', thirty: 'thirtieth' }
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export function numberWords(n) {
  if (n < 20) return ONES[n]
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '')
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` and ${numberWords(n % 100)}` : ''}`
  const rest = n % 1000
  return `${numberWords(Math.floor(n / 1000))} thousand${rest ? (rest < 100 ? ` and ${numberWords(rest)}` : ` ${numberWords(rest)}`) : ''}`
}
export function ordinalWords(n) {
  const w = numberWords(n)
  const i = Math.max(w.lastIndexOf('-'), w.lastIndexOf(' ')) + 1
  const last = w.slice(i)
  return w.slice(0, i) + (ORD[last] || (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`))
}
const ordSuffix = (d) => (d % 10 === 1 && d !== 11 ? 'st' : d % 10 === 2 && d !== 12 ? 'nd' : d % 10 === 3 && d !== 13 ? 'rd' : 'th')
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1))
const NUMBER_KINDS = {
  number() {
    const n = pick([rnd(101, 999), rnd(1001, 9999), rnd(10, 99) * 1000 + rnd(0, 9) * 100])
    return { speak: numberWords(n), answer: n.toLocaleString('en'), accept: [String(n), n.toLocaleString('en')], hint: 'A number, in figures', why: `${numberWords(n)} = ${n.toLocaleString('en')}. In British English "and" comes after "hundred".` }
  },
  year() {
    const y = rnd(1905, 2029)
    const a = Math.floor(y / 100)
    const b = y % 100
    const said = y >= 2000 && y < 2010 ? `two thousand${b ? ` and ${ONES[b]}` : ''}` : `${numberWords(a)} ${b === 0 ? 'hundred' : b < 10 ? `oh ${ONES[b]}` : numberWords(b)}`
    return { speak: said, answer: String(y), accept: [String(y)], hint: 'A year, in figures', why: `Years are usually said in two halves: ${said} = ${y}.` }
  },
  date() {
    const d = rnd(1, 28)
    const m = rnd(0, 11)
    const said = `the ${ordinalWords(d)} of ${MONTHS[m]}`
    const mon = MONTHS[m].toLowerCase()
    const sh = mon.slice(0, 3)
    const accept = [`${d} ${mon}`, `${d}${ordSuffix(d)} ${mon}`, `${mon} ${d}`, `${mon} ${d}${ordSuffix(d)}`, `${d} ${sh}`, `${sh} ${d}`, `${d}/${m + 1}`, `${d}/${String(m + 1).padStart(2, '0')}`, `${String(d).padStart(2, '0')}/${String(m + 1).padStart(2, '0')}`]
    return { speak: said, answer: `${d} ${MONTHS[m]}`, accept, hint: 'A date: day and month', why: `${said} = ${d} ${MONTHS[m]}. Dates use ordinal numbers: first, second, third, twenty-first.` }
  },
  time() {
    const h = rnd(1, 12)
    const [mm, said] = pick([[15, `a quarter past ${ONES[h]}`], [30, `half past ${ONES[h]}`], [45, `a quarter to ${ONES[h === 12 ? 1 : h + 1]}`], [10, `ten past ${ONES[h]}`], [50, `ten to ${ONES[h === 12 ? 1 : h + 1]}`], [20, `${ONES[h]} twenty`], [5, `five past ${ONES[h]}`]])
    const m2 = String(mm).padStart(2, '0')
    return { speak: said, answer: `${h}:${m2}`, accept: [`${h}:${m2}`, `${h}.${m2}`, `${h}${m2}`, `${String(h).padStart(2, '0')}:${m2}`, `${h} ${m2}`], hint: 'A time, in figures, for example 7:15', why: `${said} = ${h}:${m2}. "Past" counts minutes after the hour; "to" counts minutes before the next hour.` }
  },
  price() {
    const p = rnd(1, 99)
    const c = pick([20, 25, 40, 50, 75, 80, 95, 99])
    const said = `${numberWords(p)} pounds ${numberWords(c)}`
    return { speak: said, answer: `£${p}.${c}`, accept: [`£${p}.${c}`, `${p}.${c}`, `${p},${c}`, `${p} ${c}`], hint: 'A price in pounds, for example 3.50', why: `${said} = £${p}.${c}. The word "pence" is often left out.` }
  },
  phone() {
    const digits = [0, 7, ...Array.from({ length: 7 }, () => rnd(0, 9))]
    const at = rnd(2, 6)
    digits[at + 1] = digits[at] // one doubled digit, as in real numbers
    const words = []
    for (let i = 0; i < digits.length; i++) {
      if (digits[i] === digits[i + 1] && digits[i] !== digits[i - 1]) { words.push(`double ${digits[i] === 0 ? 'oh' : ONES[digits[i]]}`); i++ } else words.push(digits[i] === 0 ? 'oh' : ONES[digits[i]])
    }
    const num = digits.join('')
    return { speak: words.join(', '), answer: num, accept: [num, `${num.slice(0, 4)} ${num.slice(4)}`], strip: true, hint: `A telephone number of ${num.length} digits`, why: `${words.join(' ')} = ${num}. Zero is usually said as "oh", and two digits the same are said as "double".` }
  },
  name() {
    const n = pick(['Brannigan', 'Whitlock', 'Emmerson', 'Hadleigh', 'Pettifer', 'Ainsworth', 'Maddox', 'Sorrell', 'Kessler', 'Farrow', 'Iveson', 'Marlowe', 'Oakley', 'Tennyson', 'Jarrett'])
    const letters = []
    for (let i = 0; i < n.length; i++) {
      if (n[i].toLowerCase() === (n[i + 1] || '').toLowerCase()) { letters.push(`double ${n[i].toUpperCase()}`); i++ } else letters.push(n[i].toUpperCase())
    }
    return { speak: letters.join(', '), answer: n, accept: [n.toLowerCase()], hint: `A surname of ${n.length} letters, spelt out`, why: `${letters.join(' ')} spells ${n}. Listen for letters that sound alike: A, E and I; M and N; B, D, P and T.` }
  },
}
export function numbersQ() {
  const kind = pick(Object.keys(NUMBER_KINDS))
  const it = NUMBER_KINDS[kind]()
  const accept = [...new Set(it.accept.flatMap((a) => [norm(a), norm(a).replace(/[£,]/g, '')]).concat(it.strip ? it.accept.map((a) => a.replace(/\D/g, '')) : []))]
  return {
    id: qid(), type: 'Numbers and dates', kind: 'type', skill: 'prod', keys: [],
    title: 'Listen and type what you hear, in figures or letters',
    prompt: '', speak: it.speak, listen: true, fallback: it.speak, hint: it.hint,
    answer: it.answer, accept, digits: !!it.strip,
    explain: [it.why],
  }
}

export function synonymQ(m, ctx) {
  const syns = (m.syn || []).filter((x) => !ctx.index.surface[x.toLowerCase()] || ctx.index.byKey[ctx.index.surface[x.toLowerCase()]].famId !== m.famId)
  if (!syns.length) return null
  const correct = pick(syns)
  const banned = new Set([...m.syn, m.word, ...(m.ant || [])].map((x) => x.toLowerCase()))
  const trap = (m.ant || []).length ? pick(m.ant) : null
  const pool = ctx.all.filter((w) => w.famId !== m.famId && w.pos === m.pos && !banned.has(w.word.toLowerCase()))
  const others = sample(pool, trap ? 2 : 3).map((w) => w.word)
  if (others.length < 2) return null
  const fam = ctx.index.famById[m.famId]
  const rel = (fam.related || []).find((r) => r.word.toLowerCase() === correct.toLowerCase())
  return {
    id: qid(), type: 'Synonym', kind: 'mc', skill: 'recog', keys: [m.key],
    title: 'Which word is closest in meaning?',
    prompt: m.word, sub: m.pos,
    options: shuffle([correct, ...(trap ? [trap] : []), ...others]), answer: correct,
    explain: [
      describe(m),
      `"${correct}" has a similar meaning.${rel ? ` ${rel.note}` : ''}`,
      trap ? `"${trap}" is the opposite of "${m.word}".` : null,
      m.col.length ? `Similar words are not always interchangeable. "${cap(m.word)}" is natural in: ${m.col.slice(0, 3).join(', ')}.` : null,
    ].filter(Boolean),
  }
}

// ---------- spelling, context, collocation and word-order questions ----------
// Plausible wrong spellings, made by rule. Anything that is a real entry is thrown away.
function misspell(word) {
  const w = word.toLowerCase()
  const out = new Set()
  const add = (x) => { if (x && x !== w && x.length > 2) out.add(x) }
  add(w.replace(/([b-df-hj-np-tv-z])\1/, '$1')) // drop a doubled consonant
  const single = /([aeiou])([lmnprst])([aeiou])/.exec(w)
  if (single) add(w.replace(single[0], single[1] + single[2] + single[2] + single[3])) // double a single one
  add(w.replace(/ie/, 'ei')); add(w.replace(/ei/, 'ie'))
  add(w.replace(/ant$/, 'ent')); add(w.replace(/ent$/, 'ant'))
  add(w.replace(/ance$/, 'ence')); add(w.replace(/ence$/, 'ance'))
  add(w.replace(/able$/, 'ible')); add(w.replace(/ible$/, 'able'))
  add(w.replace(/tion$/, 'sion')); add(w.replace(/sion$/, 'tion'))
  add(w.replace(/ous$/, 'us')); add(w.replace(/ful$/, 'full'))
  add(w.replace(/ally$/, 'aly')); add(w.replace(/([^l])ly$/, '$1ley'))
  add(w.replace(/ment$/, 'mant')); add(w.replace(/ary$/, 'ery')); add(w.replace(/ery$/, 'ary'))
  const mid = Math.max(1, Math.floor(w.length / 2))
  if (/[aeiou]/.test(w[mid]) && w.length > 5) add(w.slice(0, mid) + ({ a: 'e', e: 'a', i: 'e', o: 'a', u: 'o' })[w[mid]] + w.slice(mid + 1))
  if (w.length > 6) add(w.slice(0, mid) + w[mid + 1] + w[mid] + w.slice(mid + 2)) // swap two letters
  return [...out]
}

export function spellingQ(m, ctx) {
  if (!m.def || m.word.includes(' ') || m.word.length < 5) return null
  const alts = new Set((m.alt || []).map((a) => a.toLowerCase()))
  const wrong = misspell(m.word).filter((x) => !ctx.index.surface[x] && !alts.has(x))
  if (wrong.length < 3) return null
  return {
    id: qid(), type: 'Spelling', kind: 'mc', skill: 'recog', keys: [m.key],
    title: 'Choose the correct spelling',
    prompt: `“${m.def}”`, sub: m.pos, sentence: true, speak: m.word, showSpeak: true,
    options: shuffle([m.word.toLowerCase(), ...sample(wrong, 3)]), answer: m.word.toLowerCase(),
    explain: [describe(m), m.formation ? `How it is built: ${m.formation}` : null, m.alt && m.alt.length ? `Also correct: ${m.alt.join(', ')}.` : null, m.memory ? `Memory trick: ${m.memory}` : null].filter(Boolean),
  }
}

// One word, four sentences with a gap: which sentence is the word made for?
export function contextQ(m, ctx) {
  const own = cloze(m)
  if (!own || norm(own.surface) !== norm(m.word)) return null
  const others = []
  for (const w of shuffle(ctx.all.filter((x) => x.famId !== m.famId && x.pos === m.pos))) {
    if (others.length >= 3) break
    const c = cloze(w)
    if (c && norm(c.surface) === norm(w.word) && !others.some((o) => o.c.sentence === c.sentence)) others.push({ w, c })
  }
  if (others.length < 3) return null
  return {
    id: qid(), type: 'Context', kind: 'mc', skill: 'recog', keys: [m.key],
    title: `In which sentence does “${m.word}” fit best?`,
    prompt: m.word, sub: m.pos,
    options: shuffle([own.sentence, ...others.map((o) => o.c.sentence)]), answer: own.sentence,
    explain: [describe(m), `Complete sentence: ${own.full}`, ...others.map((o) => `“${o.c.sentence.replace(BLANK, `[${o.c.surface}]`)}” needs “${o.w.word}”: ${o.w.def}`)],
  }
}

export function collocationQ(m, ctx) {
  const re = new RegExp(`(^|[^A-Za-z])${escRe(m.word)}(?![A-Za-z])`, 'i')
  const usable = (m.col || []).filter((c) => re.test(c) && c.trim().toLowerCase() !== m.word.toLowerCase())
  if (usable.length < 2) return null
  const shown = sample(usable, Math.min(3, usable.length))
  const banned = new Set([m.word, ...(m.syn || [])].map((x) => x.toLowerCase()))
  const others = sample(ctx.all.filter((w) => w.famId !== m.famId && w.pos === m.pos && !banned.has(w.word.toLowerCase()) && !w.word.includes(' ')), 3)
  if (others.length < 3) return null
  return {
    id: qid(), type: 'Collocation', kind: 'mc', skill: 'recog', keys: [m.key],
    title: 'Which word completes all of these word partnerships?',
    prompt: shown.map((c) => c.replace(re, (all, pre) => `${pre}${BLANK}`)).join('   ·   '), sentence: true,
    options: shuffle([m.word.toLowerCase(), ...others.map((o) => o.word.toLowerCase())]), answer: m.word.toLowerCase(),
    explain: [`Natural partnerships: ${shown.join(', ')}.`, describe(m), 'Collocations are learned as whole phrases. A word with a similar meaning often cannot replace the usual partner.'],
  }
}

// Sentence construction with a real check: rebuild a model sentence from its words.
export function orderQ(m) {
  const ex = shuffle(allExamples(m)).map((e) => e.text).find((t) => { const n = t.trim().split(/\s+/).length; return n >= 5 && n <= 10 && !/["“”():;]/.test(t) && findSurface(t, m) })
  if (!ex) return null
  const words = ex.trim().replace(/[.!?]+$/, '').split(/\s+/)
  let mixed = shuffle(words)
  if (mixed.join(' ') === words.join(' ')) mixed = [...words].reverse()
  const clean = (t) => norm(t).replace(/,/g, '')
  return {
    id: qid(), type: 'Sentence construction', kind: 'type', skill: 'prod', keys: [m.key],
    title: `Build a sentence with “${m.word}” from these words`,
    prompt: mixed.map((w) => w.replace(/,$/, '')).join('  /  '), sentence: true,
    answer: ex, accept: [...new Set([norm(ex), clean(ex)])], wide: true,
    explain: [describe(m), m.grammar ? `Grammar: ${m.grammar}` : null, 'Only the model word order is accepted. If your sentence was different, compare the two: English sometimes allows more than one order, for example with time phrases.'].filter(Boolean),
  }
}

// ---------- family-based questions ----------
export function completionQ(fam) {
  const base = fam.members.find((m) => m.role === 'base') || fam.members[0]
  const rest = fam.members.filter((m) => m !== base && m.word.toLowerCase() !== base.word.toLowerCase())
  const slots = []
  for (const pos of ['noun', 'verb', 'adjective', 'adverb']) {
    const group = rest.filter((m) => m.pos === pos && m.role !== 'negative')
    if (group.length) slots.push({ label: pos === base.pos ? `Another ${pos}` : cap(pos), accept: group.flatMap((m) => accepts(m)), show: group.map((m) => m.word).join(' / '), keys: group.map((m) => m.key) })
  }
  const neg = rest.filter((m) => m.role === 'negative')
  if (neg.length) slots.push({ label: 'Negative form', accept: neg.flatMap((m) => accepts(m)), show: neg.map((m) => m.word).join(' / '), keys: neg.map((m) => m.key) })
  if (!slots.length) return null
  const use = slots.slice(0, 4)
  return {
    id: qid(), type: 'Family completion', kind: 'slots', skill: 'prod', keys: use.flatMap((s) => s.keys),
    title: 'Complete the word family',
    prompt: `${cap(base.pos)}: ${base.word}`, given: { label: cap(base.pos), word: base.word },
    slots: use, answer: use.map((s) => `${s.label}: ${s.show}`).join(' · '),
    explain: [fam.relation, ...fam.members.map(describe)].filter(Boolean),
  }
}

export function recallQ(fam) {
  const base = fam.members.find((m) => m.role === 'base') || fam.members[0]
  const targets = fam.members.filter((m) => m !== base && m.word.toLowerCase() !== base.word.toLowerCase()).map((m) => ({ word: m.word, pos: m.pos, accept: accepts(m), key: m.key }))
  if (!targets.length) return null
  return {
    id: qid(), type: 'Family recall', kind: 'multi', skill: 'prod', keys: targets.map((t) => t.key),
    title: 'Write every related form you can remember',
    prompt: base.word, sub: `${base.pos} · this family has ${targets.length} more member${targets.length === 1 ? '' : 's'}`,
    targets, answer: targets.map((t) => t.word).join(', '),
    explain: [fam.relation, ...fam.members.map(describe)].filter(Boolean),
  }
}

export function improveQ(fam) {
  const u = fam.usage
  if (!u || !u.basic || !u.improved) return null
  const forms = fam.members.flatMap((m) => surfaces(m))
  return {
    id: qid(), type: 'Sentence improvement', kind: 'rewrite', skill: 'prod', keys: [],
    title: `Rewrite the sentence with a more precise word from the “${fam.base}” family`,
    prompt: u.basic, sentence: true,
    re: new RegExp(`(^|[^A-Za-z])(${forms.map(escRe).join('|')})(?![A-Za-z])`, 'i'),
    answer: u.improved,
    explain: [u.why, u.avoid ? `When not to use it: ${u.avoid}` : null].filter(Boolean),
    selfCheck: true,
  }
}

export function converterQ(entry) {
  if (!entry.basicExample || !(entry.alternatives || []).length) return null
  const stems = entry.alternatives.flatMap((a) => a.word.toLowerCase().replace(/\(.*?\)/g, '').split('/')).map((x) => x.trim().replace(/(e|y)$/, '')).filter((x) => x.length > 2)
  return {
    id: qid(), type: 'Sentence improvement', kind: 'rewrite', skill: 'prod', keys: [],
    title: `Rewrite the sentence. Replace “${entry.basic}” with a more precise word.`,
    prompt: entry.basicExample, sentence: true,
    re: new RegExp(`(${stems.map(escRe).join('|')})`, 'i'),
    answer: entry.alternatives[0].example,
    explain: [...entry.alternatives.map((a) => `${a.word}: ${a.when} Example: ${a.example}`), entry.keepSimple ? `Keep it simple when: ${entry.keepSimple}` : null].filter(Boolean),
    selfCheck: true,
  }
}

export function confusedQ(group, item) {
  return {
    id: qid(), type: 'Commonly confused', kind: 'mc', skill: 'recog', keys: [],
    title: 'Choose the word that fits best',
    prompt: item.sentence.replace(/_{2,}/, BLANK), sentence: true,
    options: shuffle(group.words.map((w) => w.word)), answer: item.answer,
    explain: [item.why, group.difference, group.tip ? `Tip: ${group.tip}` : null].filter(Boolean),
  }
}

export function affixQ(item, kind) {
  const ex = pick(item.examples || [])
  if (!ex) return null
  const pool = [...AFFIXES.prefixes, ...AFFIXES.suffixes, ...AFFIXES.roots].filter((a) => a.id !== item.id).flatMap((a) => a.examples || [])
  const others = sample(pool.filter((p) => p.word !== ex.word), 3).map((p) => p.word)
  if (others.length < 3) return null
  return {
    id: qid(), type: 'Word building', kind: 'mc', skill: 'recog', keys: [],
    title: 'Which word has this meaning?',
    prompt: `“${ex.meaning}”`,
    options: shuffle([ex.word, ...others]), answer: ex.word,
    explain: [`${item.affix} (${kind}) means: ${item.meaning}.`, ex.from ? `${ex.from} → ${ex.word}` : null, item.notes].filter(Boolean),
  }
}

// ---------- building a quiz ----------
export const MODES = [
  { id: 'completion', name: 'Family Completion', desc: 'You see one member of a family. Supply the other forms.', family: true },
  { id: 'fill', name: 'Sentence Completion', desc: 'Pick the word that fits the sentence in grammar and meaning.' },
  { id: 'transform', name: 'Word Transformation', desc: 'Change the base word so it fits the sentence. A classic exam task.' },
  { id: 'improve', name: 'Sentence Improvement', desc: 'Rewrite a basic sentence with stronger, more precise vocabulary.', family: true },
  { id: 'synonym', name: 'Synonym Comparison', desc: 'Find the closest meaning and learn where the words differ.' },
  { id: 'reverse', name: 'Reverse Recall', desc: 'Read a definition. Type the word from memory.' },
  { id: 'listening', name: 'Listening Practice', desc: 'Hear the word. Type what you hear.' },
  { id: 'numbers', name: 'Numbers, Dates and Times', desc: 'Hear a number, date, time, price or spelt name. Type it.', fixed: true },
  { id: 'spelling', name: 'Spelling', desc: 'Read the meaning. Choose the correctly spelled word.' },
  { id: 'context', name: 'Context Selection', desc: 'One word, four sentences. Decide where the word belongs.' },
  { id: 'collocation', name: 'Collocation Matching', desc: 'Find the word that completes a set of natural word partnerships.' },
  { id: 'order', name: 'Sentence Construction', desc: 'Rebuild a model sentence from its words. Checked word for word.' },
  { id: 'recall', name: 'Family Recall', desc: 'See a base word. Write every related form you remember.', family: true },
  { id: 'confused', name: 'Commonly Confused Words', desc: 'Choose between words that learners often mix up.', fixed: true },
  { id: 'mixed', name: 'Mixed Practice', desc: 'Meaning, spelling, transformation, collocation, context and recall together.' },
]

const WORD_GEN = { meaning: meaningQ, fill: fillBlankQ, grammar: wordFormQ, transform: transformQ, reverse: reverseQ, listening: listeningQ, synonym: synonymQ, spelling: spellingQ, context: contextQ, collocation: collocationQ, order: orderQ }
const FAM_GEN = { completion: completionQ, recall: recallQ, improve: improveQ }

export function getPool(scope, { index, s }, now = Date.now()) {
  const studied = index.words.filter((w) => s.words[w.key])
  if (scope === 'all') return index.words
  if (scope === 'studied') return studied
  if (scope === 'due') return studied.filter((w) => isDue(s.words[w.key], now))
  if (scope === 'difficult') return studied.filter((w) => needsAttention(s.words[w.key]) || s.words[w.key].lapses > 0)
  if (scope === 'bookmarks') return index.words.filter((w) => s.bookmarks[w.key])
  if (scope === 'mistakes') { const keys = new Set(s.mistakes.flatMap((m) => m.keys || [])); return index.words.filter((w) => keys.has(w.key)) }
  if (scope.startsWith('list:')) { const id = scope.slice(5); return index.words.filter((w) => index.famById[w.famId].lists.includes(id)) }
  if (scope.startsWith('family:')) { const f = index.famById[scope.slice(7)]; return f ? f.members : [] }
  return index.words
}

// Every question carries the id of the exercise type that made it (q.mode), so the app can
// tell how much of each kind of practice a learner has done.
export function buildQuiz(mode, opts) {
  const list = assemble(mode, opts)
  for (const q of list) if (!q.mode) q.mode = mode
  return list
}

function assemble(mode, { index, s, pool, n = 10, showBengali = true, recipe: custom = null }) {
  const ctx = { index, s, all: index.words, showBengali }
  const out = []
  const words = shuffle(pool)
  const fams = shuffle([...new Set(pool.map((w) => w.famId))].map((id) => index.famById[id]).filter(Boolean))

  const fromWords = (gen, limit) => {
    for (const m of words) {
      if (out.length >= limit) break
      const q = gen(m, ctx)
      if (q) out.push(q)
    }
  }
  const fromFams = (gen, limit) => {
    for (const f of fams) {
      if (out.length >= limit) break
      const q = gen(f)
      if (q) out.push(q)
    }
  }

  if (mode === 'numbers') return Array.from({ length: n }, () => numbersQ())
  if (mode === 'confused') {
    const items = shuffle(CONFUSED.flatMap((g) => (g.practice || []).filter((p) => g.words.some((w) => w.word === p.answer)).map((p) => [g, p])))
    return items.slice(0, n).map(([g, p]) => confusedQ(g, p))
  }
  if (mode === 'improve') {
    fromFams(improveQ, Math.ceil(n * 0.6))
    for (const e of shuffle(CONVERTER)) {
      if (out.length >= n) break
      const q = converterQ(e)
      if (q) out.push(q)
    }
    fromFams(improveQ, n)
    return shuffle(dedupe(out)).slice(0, n)
  }
  if (FAM_GEN[mode]) { fromFams(FAM_GEN[mode], n); return out }
  if (WORD_GEN[mode]) { fromWords(WORD_GEN[mode], n); return out }

  // mixed examination
  // a pathway can supply its own mix (see mixFor in pathway.js)
  const recipe = custom && custom.length ? custom : ['meaning', 'fill', 'transform', 'spelling', 'collocation', 'reverse', 'listening', 'context', 'synonym', 'completion', 'order', 'grammar', 'confused']
  let wi = 0
  let fi = 0
  const confusedItems = shuffle(CONFUSED.flatMap((g) => (g.practice || []).filter((p) => g.words.some((w) => w.word === p.answer)).map((p) => [g, p])))
  let guard = 0
  while (out.length < n && guard++ < n * 30) {
    const kind = recipe[(out.length + guard) % recipe.length]
    let q = null
    if (kind === 'confused') { const it = confusedItems.pop(); if (it) q = confusedQ(it[0], it[1]) }
    else if (FAM_GEN[kind]) { if (fams.length) q = FAM_GEN[kind](fams[fi++ % fams.length]) }
    else if (words.length) q = WORD_GEN[kind](words[wi++ % words.length], ctx)
    if (q && !out.some((o) => o.prompt === q.prompt && o.type === q.type)) { q.mode = kind; out.push(q) }
  }
  return out
}

const dedupe = (qs) => qs.filter((q, i) => qs.findIndex((o) => o.prompt === q.prompt) === i)

// A short lesson check for one family.
export function lessonQuiz(fam, { index, s, showBengali }) {
  const ctx = { index, s, all: index.words, showBengali }
  const qs = []
  const c = completionQ(fam)
  if (c) qs.push(c)
  const members = shuffle(fam.members)
  const m1 = meaningQ(members[0], ctx)
  if (m1) qs.push(m1)
  for (const m of members) { const q = wordFormQ(m, ctx) || fillBlankQ(m, ctx); if (q) { qs.push(q); break } }
  for (const m of members.slice().reverse()) { const q = transformQ(m, ctx); if (q) { qs.push(q); break } }
  return qs
}

// Placement test: 8 questions at each of three levels.
export function buildAssessment({ index, s }) {
  const ctx = { index, s, all: index.words, showBengali: false }
  const out = []
  for (const level of ['B1', 'B2', 'C1']) {
    let words = shuffle(index.words.filter((w) => (w.cefr || index.famById[w.famId].level) === level))
    if (level === 'B1') words = [...words, ...shuffle(index.words.filter((w) => w.cefr === 'A2'))]
    if (level === 'C1') words = [...words, ...shuffle(index.words.filter((w) => w.cefr === 'C2'))]
    const plan = [['Meaning recognition', meaningQ, 2], ['Word formation', transformQ, 2], ['Sentence completion', fillBlankQ, 1], ['Synonyms', synonymQ, 1], ['Grammatical usage', wordFormQ, 1], ['Active recall', reverseQ, 1]]
    const used = new Set()
    for (const [area, gen, count] of plan) {
      let made = 0
      for (const m of words) {
        if (made >= count) break
        if (used.has(m.key)) continue
        const q = gen(m, ctx)
        if (q) { used.add(m.key); out.push({ ...q, level, area }); made++ }
      }
    }
  }
  return out
}

// ---------- checking answers ----------
export function check(q, value) {
  if (q.kind === 'mc') return { correct: value === q.answer, given: value }
  if (q.kind === 'type') return { correct: q.accept.includes(norm(value)) || (!!q.digits && q.accept.includes(String(value).replace(/\D/g, ''))), given: value }
  if (q.kind === 'slots') {
    const res = q.slots.map((sl, i) => sl.accept.includes(norm(value[i] || '')))
    return { correct: res.every(Boolean), slots: res, given: (value || []).join(', ') }
  }
  if (q.kind === 'multi') {
    const typed = String(value || '').split(/[,\n;]+/).map(norm).filter(Boolean)
    const found = q.targets.map((t) => t.accept.some((a) => typed.includes(a)))
    const extra = typed.filter((w) => !q.targets.some((t) => t.accept.includes(w)) && w !== norm(q.prompt))
    const hit = found.filter(Boolean).length
    return { correct: hit === q.targets.length || (q.targets.length >= 3 && hit >= q.targets.length - 1), found, extra, hit, given: typed.join(', ') }
  }
  if (q.kind === 'rewrite') {
    const text = String(value || '').trim()
    return { correct: q.re.test(text) && text.split(/\s+/).length >= 3, given: text }
  }
  return { correct: false, given: '' }
}
