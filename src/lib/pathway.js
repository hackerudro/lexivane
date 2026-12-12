// Turns a learner's goals into a study pathway. Everything here is a fixed, readable
// rule: no model, no paid service. The same goals always give the same plan.
//
// A pathway never locks anything. It only decides what is offered first, how hard the
// practice is and how the day is divided between new words and reviews.
import { BANDS, LISTS, levelRank } from './data.js'
import { DAY, startOfDay, clamp } from './util.js'

export const OBJECTIVES = [
  { id: 'ielts-academic', name: 'IELTS Academic', note: 'For university study or professional registration.', ielts: 'academic', lists: ['ielts', 'awl'] },
  { id: 'ielts-general', name: 'IELTS General Training', note: 'For work, training or migration.', ielts: 'general', lists: ['ielts', 'everyday'] },
  { id: 'toefl', name: 'TOEFL preparation', note: 'Academic vocabulary for reading, listening and writing tasks.', lists: ['awl', 'science'] },
  { id: 'everyday', name: 'Improve everyday English', note: 'The words of daily life.', lists: ['essential', 'everyday'] },
  { id: 'speaking', name: 'Improve speaking fluency', note: 'Words you can say without stopping to think.', lists: ['everyday', 'essential'] },
  { id: 'professional', name: 'Professional communication', note: 'Meetings, email and reports.', lists: ['business', 'leadership'] },
  { id: 'academic-writing', name: 'Academic and research writing', note: 'Precise, formal vocabulary.', lists: ['awl', 'science'] },
  { id: 'business', name: 'Business English', note: 'Management, finance and negotiation.', lists: ['business', 'leadership'] },
  { id: 'vocabulary', name: 'Expand vocabulary', note: 'A wider range of words for any purpose.', lists: ['oxford3000', 'oxford5000'] },
  { id: 'study-abroad', name: 'Prepare for international education', note: 'Study and campus life in English.', lists: ['awl', 'ielts'] },
  { id: 'interviews', name: 'Prepare for job interviews', note: 'Describe your experience clearly.', lists: ['business', 'leadership'] },
  { id: 'general', name: 'General English mastery', note: 'Balanced progress across everything.', lists: ['essential', 'oxford3000'] },
]
export const OBJECTIVE = Object.fromEntries(OBJECTIVES.map((o) => [o.id, o]))

export const PROFICIENCY = [
  { id: 'beginner', name: 'Complete beginner', note: 'I know only a few words.' },
  { id: 'A1', name: 'Beginner', code: 'A1', note: 'I understand very simple phrases.' },
  { id: 'A2', name: 'Elementary', code: 'A2', note: 'I understand simple sentences about everyday things.' },
  { id: 'B1', name: 'Intermediate', code: 'B1', note: 'I manage most everyday situations but search for words.' },
  { id: 'B2', name: 'Upper intermediate', code: 'B2', note: 'I discuss most topics; my vocabulary is not precise yet.' },
  { id: 'C1', name: 'Advanced', code: 'C1', note: 'I work or study in English and want more range.' },
  { id: 'C2', name: 'Proficient', code: 'C2', note: 'I use English almost like my first language.' },
  { id: 'unsure', name: 'I am not sure', note: 'Start in the middle, or take the placement test.' },
]
export const MINUTE_OPTIONS = [10, 15, 30, 45, 60, 90, 120]
export const DEADLINE_OPTIONS = [30, 60, 90, 180, 365]
export const BAND_VALUES = [5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9]

const LEVELS = ['A2', 'B1', 'B2', 'C1'] // the library's families run from A2 to C1
const MIN_PER_FAMILY = 4
const nearestLevel = (id) => (LEVELS.includes(id) ? id : id === 'unsure' ? 'B1' : id === 'C2' ? 'C1' : 'A2')
export const bandLabel = (b) => (Number.isFinite(Number(b)) ? Number(b).toFixed(1) : '')
export const bandOf = (band, bands = BANDS) => (bands.bands || []).find((x) => Number(x.id) === Number(band)) || null
export const wantsIelts = (goals) => !!goals && (goals.objectives || []).some((id) => OBJECTIVE[id] && OBJECTIVE[id].ielts)

// A general (non-exam) profile for each starting level, in the same shape as a band's engine settings.
const GENERAL = {
  A2: { ceiling: 'B1', production: 0.25, modes: ['meaning', 'listening', 'spelling', 'fill', 'completion'], reading: ['B1'], example: 'everyday', newShare: 0.5 },
  B1: { ceiling: 'B2', production: 0.4, modes: ['fill', 'transform', 'context', 'synonym', 'collocation', 'order'], reading: ['B1', 'B2'], example: 'professional', newShare: 0.5 },
  B2: { ceiling: 'C1', production: 0.5, modes: ['transform', 'synonym', 'improve', 'reverse', 'collocation', 'context'], reading: ['B2', 'C1'], example: 'professional', newShare: 0.45 },
  C1: { ceiling: 'C2', production: 0.6, modes: ['synonym', 'improve', 'reverse', 'transform', 'confused', 'collocation'], reading: ['C1'], example: 'writing', newShare: 0.4 },
  C2: { ceiling: 'C2', production: 0.7, modes: ['reverse', 'improve', 'synonym', 'transform', 'confused', 'collocation'], reading: ['C1'], example: 'writing', newShare: 0.35 },
}

// The pathway a set of goals leads to.
// -> { kind, band, label, start, ceiling, lists, production, modes, reading, example, newShare, target, focus, notes[] }
export function pathwayFor(goals, bands = BANDS) {
  const g = goals || {}
  const own = nearestLevel(g.proficiency || 'B1')
  const notes = []
  if (g.proficiency === 'beginner' || g.proficiency === 'A1') notes.push('The library starts at elementary level (A2), so your first families are the simplest ones it has.')
  if (g.proficiency === 'C2') notes.push('The most advanced families in the library are at C1 today, so your pathway starts there and concentrates on precise, productive use.')
  const objLists = [...new Set((g.objectives || []).flatMap((id) => (OBJECTIVE[id] ? OBJECTIVE[id].lists : [])))]
  const b = g.ielts && wantsIelts(g) ? bandOf(g.ielts.band, bands) : null
  if (b) {
    const e = b.engine
    // start where the learner is, not where the band begins: nobody should be given words far above or below them
    let start = own
    if (levelRank(start) > levelRank(e.ceiling)) start = e.start
    const ceiling = levelRank(e.ceiling) < levelRank(start) ? start : e.ceiling
    return {
      kind: 'ielts', band: Number(b.id), module: g.ielts.module || 'academic', label: `IELTS ${g.ielts.module === 'general' ? 'General Training' : 'Academic'} · target band ${b.id}`,
      start, ceiling, lists: [...new Set([...e.lists, ...objLists])], production: e.production, modes: e.modes, reading: e.reading, example: e.example, newShare: e.newShare,
      target: b.target, focus: b.focus, profile: b, notes,
    }
  }
  const base = GENERAL[g.proficiency === 'C2' ? 'C2' : own]
  const first = (g.objectives || []).map((id) => OBJECTIVE[id]).find(Boolean)
  return {
    kind: 'general', band: null, module: null, label: first ? first.name : 'General English',
    start: own, ceiling: base.ceiling, lists: objLists.length ? objLists : ['essential', 'oxford3000'], production: base.production, modes: base.modes, reading: base.reading, example: base.example, newShare: base.newShare,
    target: null, focus: [], profile: null, notes,
  }
}

const inRange = (f, p) => { const r = levelRank(f.level); return r >= levelRank(p.start) && r <= levelRank(p.ceiling) }

// The families a pathway covers: every family from the learner's starting level up to the pathway's ceiling.
export const curriculum = (index, p) => index.families.filter((f) => inRange(f, p))
// What the library holds today for a band, counted from the lowest level up to the band's ceiling.
export function libraryFor(index, band, bands = BANDS) {
  const b = bandOf(band, bands)
  if (!b) return { families: 0, entries: 0, target: 0 }
  const top = levelRank(b.engine.ceiling)
  const fams = index.families.filter((f) => !f.custom && levelRank(f.level) <= top)
  // Entries are counted by their own level; one without a level counts at its family's level.
  // The public band pages count the same way, so the two numbers always agree.
  const known = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']
  let entries = 0
  for (const f of index.families) if (!f.custom) for (const m of f.members) { const l = known.includes(m.cefr) ? m.cefr : f.level; if (known.includes(l) && levelRank(l) <= top) entries++ }
  return { families: fams.length, entries, target: b.target }
}

// Order in which new families are offered. Nothing is ever hidden: families outside the
// pathway come after it (harder ones first, then easier ones).
export function orderFamilies(families, p, chosenLists = []) {
  const start = levelRank(p.start)
  const top = levelRank(p.ceiling)
  const chosen = new Set(chosenLists)
  const own = new Set(p.lists)
  return families
    .map((f) => {
      const r = levelRank(f.level)
      return {
        f,
        zone: r >= start && r <= top ? 0 : r > top ? 1 : 2,
        list: f.lists.some((l) => chosen.has(l)) ? 0 : f.lists.some((l) => own.has(l)) ? 1 : 2,
        level: r >= start ? r - start : 10 + (start - r),
      }
    })
    .sort((x, y) => x.zone - y.zone || x.list - y.list || x.level - y.level || x.f.priority - y.f.priority || (x.f.id < y.f.id ? -1 : 1))
    .map((x) => x.f)
}

export const deadlineTime = (goals, now = Date.now()) => {
  const d = goals && goals.deadline
  if (!d || d.kind === 'none') return null
  if (d.kind === 'date' && d.date) { const t = new Date(d.date + 'T00:00:00').getTime(); return Number.isFinite(t) ? t : null }
  if (d.kind === 'days' && d.days) return startOfDay(goals.startedAt || now) + d.days * DAY
  return null
}
export const toDateInput = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

// A rough guide only, used to warn about very large jumps. Levels and band scores measure
// different things and are not exact equivalents.
const ROUGH_BAND = { beginner: 2.5, A1: 3, A2: 3.5, B1: 4.5, B2: 6, C1: 7.5, C2: 8.5, unsure: 5 }

// The daily plan and the honest check of whether the goals fit the time.
// -> { pathway, newPerDay, reviewMinutes, newMinutes, families, entries, remaining, days, deadline, finish,
//      needPerDay, feasible, issues[], options[], weeks }
export function planFromGoals(goals, index, { started = 0, now = Date.now(), bands = BANDS } = {}) {
  const g = goals || {}
  const p = pathwayFor(g, bands)
  const minutes = clamp(Number(g.dailyMinutes) || 30, 5, 240)
  const fams = curriculum(index, p)
  const entries = fams.reduce((n, f) => n + f.members.length, 0)
  const remaining = Math.max(0, fams.length - started)
  const capacity = Math.max(1, Math.round((minutes * p.newShare) / MIN_PER_FAMILY))
  const dl = deadlineTime(g, now)
  const days = dl ? Math.max(1, Math.ceil((dl - startOfDay(now)) / DAY)) : null
  // the last sixth of the time is kept for revision and timed practice, not for new families
  const learnDays = days ? Math.max(1, Math.floor(days * (5 / 6))) : null
  const needPerDay = learnDays ? Math.ceil(remaining / learnDays) : null
  const issues = []
  const options = []
  let newPerDay = capacity
  let feasible = true
  if (needPerDay !== null) {
    if (needPerDay > capacity) {
      feasible = false
      const needMinutes = Math.ceil((needPerDay * MIN_PER_FAMILY) / p.newShare / 5) * 5
      const fitDays = Math.ceil((remaining / capacity) * (6 / 5))
      const fitFamilies = capacity * learnDays
      issues.push(`Your pathway has ${remaining} word families left to start. In ${days} days that means ${needPerDay} new families a day, but ${minutes} minutes a day has room for about ${capacity} once reviews are counted.`)
      if (needMinutes <= 240) options.push({ id: 'minutes', label: `Study about ${needMinutes} minutes a day`, patch: { dailyMinutes: needMinutes } })
      options.push({ id: 'date', label: `Keep ${minutes} minutes a day and finish in about ${fitDays} days`, patch: { deadline: { kind: 'date', days: null, date: toDateInput(startOfDay(now) + fitDays * DAY) } } })
      options.push({ id: 'priority', label: `Keep both, and cover the ${fitFamilies} most useful families first`, patch: {}, keep: true })
    } else {
      // no need to rush: spread the families over the learning days, but never below one a day
      newPerDay = Math.max(1, Math.min(capacity, needPerDay))
    }
  }
  if (p.kind === 'ielts') {
    const current = Number.isFinite(Number(g.priorIelts)) && g.priorIelts !== null ? Number(g.priorIelts) : ROUGH_BAND[g.proficiency || 'B1']
    const gap = p.band - current
    if (gap >= 1.5 && days !== null && days < gap * 90) {
      feasible = false
      issues.push(`Band ${bandLabel(p.band)} is a large step from ${g.priorIelts ? `your last result (${bandLabel(g.priorIelts)})` : `the level you chose (levels and bands are not exact equivalents, so this is a rough judgement)`}. Most learners need many months of regular study across all four skills to move that far, and ${days} days is short. You can keep the target, but a later date or a nearer first target is more realistic.`)
      if (p.band - 1 >= 5) options.push({ id: 'band', label: `Aim for band ${bandLabel(Math.max(5, Math.ceil((current + 1) * 2) / 2))} first`, patch: { ielts: { ...g.ielts, band: Math.max(5, Math.min(9, Math.ceil((current + 1) * 2) / 2)) } } })
    }
    const lib = libraryFor(index, p.band, bands)
    if (lib.entries < lib.target) issues.push(`This pathway's planning target is ${lib.target.toLocaleString('en')} entries. The library holds ${lib.entries.toLocaleString('en')} at this level today, so you will study everything available and the pathway grows as the library does.`)
  }
  const pace = feasible || needPerDay === null ? newPerDay : capacity
  const finish = remaining ? startOfDay(now) + Math.ceil(remaining / pace) * DAY : now
  return {
    pathway: p, minutes, newPerDay: pace, capacity,
    newMinutes: Math.min(minutes, pace * MIN_PER_FAMILY), reviewMinutes: Math.max(0, minutes - pace * MIN_PER_FAMILY),
    families: fams.length, entries, remaining, days, deadline: dl, finish, needPerDay, feasible, issues, options,
    weeks: Math.max(1, Math.ceil(((dl || finish) - startOfDay(now)) / (7 * DAY))),
  }
}

// What the settings need to hold for the rest of the app (the daily plan in stats.js reads settings.plan).
export function planSettings(goals, index, opts) {
  const plan = planFromGoals(goals, index, opts)
  const p = plan.pathway
  return {
    proficiency: p.start,
    dailyMinutes: plan.minutes,
    newPerDay: plan.newPerDay,
    preset: 'custom',
    targetFamilies: Math.max(1, plan.families),
    deadline: plan.deadline ? toDateInput(plan.deadline) : '',
    band: p.band || undefined,
  }
}

export const listName = (id) => (LISTS.find((l) => l.id === id) || {}).name || id

// The exercise mix for mixed practice on a pathway: the pathway's own types first, then
// production types up to the pathway's production share.
export function mixFor(p) {
  const prod = ['transform', 'reverse', 'completion', 'order', 'grammar']
  const base = [...p.modes.filter((m) => m !== 'confused' && m !== 'improve' && m !== 'recall'), 'meaning']
  const out = []
  const total = 12
  const wantProd = Math.round(total * p.production)
  let i = 0
  while (out.filter((m) => prod.includes(m)).length < wantProd && i < 40) { out.push(prod[i % prod.length]); i++ }
  i = 0
  while (out.length < total && i < 40) { const m = base[i % base.length]; if (!prod.includes(m) || out.filter((x) => x === m).length < 2) out.push(m); i++ }
  return out
}
