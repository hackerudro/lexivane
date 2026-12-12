// Unit tests for the goal -> pathway -> plan -> roadmap rules. Run with: npm test
import { describe, it, expect, beforeAll } from 'vitest'
import { loadLibrary, buildIndex, BANDS, ROADMAP, FUNCTIONS, levelRank } from './data.js'
import { OBJECTIVES, BAND_VALUES, pathwayFor, curriculum, libraryFor, orderFamilies, planFromGoals, planSettings, mixFor, deadlineTime, wantsIelts } from './pathway.js'
import { buildRoadmap, measure } from './roadmap.js'
import { newQueue } from './stats.js'
import { buildQuiz, check, numbersQ, MODES } from './exercises.js'
import { defaultState, defaultGoals, migrate } from './store.jsx'
import { DAY, dayKey } from './util.js'

// every kind of question the quiz builder knows: the listed modes plus the two that only appear inside mixed practice
const isKind = (m) => m === 'meaning' || m === 'grammar' || MODES.some((x) => x.id === m)

const NOW = new Date('2026-12-06T10:00:00').getTime()
let index
const goalsFor = (over = {}) => ({ ...defaultGoals(NOW), objectives: ['ielts-academic'], proficiency: 'B1', ielts: { module: 'academic', band: 7, skills: {} }, ...over })

beforeAll(async () => {
  await loadLibrary()
  index = buildIndex([], {})
})

describe('band pathways', () => {
  it('has the nine bands from 5.0 to 9.0 with their planning targets, the top one equal to the 8,000-entry library goal', () => {
    expect(BANDS.bands.map((b) => Number(b.id))).toEqual(BAND_VALUES)
    expect(BANDS.bands.map((b) => b.target)).toEqual([1600, 2000, 2800, 3600, 4400, 5200, 6000, 7200, 8000])
    for (const b of BANDS.bands) {
      expect(b.represents.length).toBeGreaterThan(40)
      expect(b.skills.length && b.vocabulary.length && b.activities.length && b.focus.length).toBeTruthy()
      expect(levelRank(b.engine.start)).toBeLessThanOrEqual(levelRank(b.engine.ceiling))
      for (const m of b.engine.modes) expect(isKind(m)).toBe(true)
    }
  })
  it('says plainly that the targets are not IELTS requirements and guarantee nothing', () => {
    expect(BANDS.note).toMatch(/not IELTS requirements/)
    expect(BANDS.note).toMatch(/cannot guarantee/)
  })
  it('never reports more entries than the library really holds', () => {
    for (const b of BAND_VALUES) {
      const lib = libraryFor(index, b)
      expect(lib.entries).toBeLessThanOrEqual(index.words.length + 500) // members, counted per family
      expect(lib.families).toBeLessThanOrEqual(index.families.length)
    }
    expect(libraryFor(index, 9).families).toBe(index.families.filter((f) => !f.custom).length)
  })
})

describe('pathwayFor', () => {
  it('gives different content settings for different bands', () => {
    const low = pathwayFor(goalsFor({ ielts: { module: 'academic', band: 5 }, proficiency: 'A2' }))
    const high = pathwayFor(goalsFor({ ielts: { module: 'academic', band: 8 }, proficiency: 'B2' }))
    expect(low.kind).toBe('ielts')
    expect(levelRank(low.ceiling)).toBeLessThan(levelRank(high.ceiling))
    expect(low.production).toBeLessThan(high.production)
    expect(low.modes).not.toEqual(high.modes)
    expect(low.target).toBe(1600)
    expect(high.target).toBe(6000)
  })
  it('starts at the learner\'s own level, not at the band\'s', () => {
    expect(pathwayFor(goalsFor({ proficiency: 'A2' })).start).toBe('A2')
    expect(pathwayFor(goalsFor({ proficiency: 'B2' })).start).toBe('B2')
  })
  it('uses the IELTS band only when an IELTS objective was chosen', () => {
    const g = goalsFor({ objectives: ['business'] })
    expect(wantsIelts(g)).toBe(false)
    const p = pathwayFor(g)
    expect(p.kind).toBe('general')
    expect(p.band).toBe(null)
    expect(p.lists).toContain('business')
  })
  it('works for every objective and every proficiency answer, including none', () => {
    for (const o of OBJECTIVES) for (const prof of ['beginner', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'unsure']) {
      const p = pathwayFor({ objectives: [o.id], proficiency: prof, ielts: o.ielts ? { module: o.ielts, band: 6.5 } : null })
      expect(curriculum(index, p).length).toBeGreaterThan(0)
    }
    expect(pathwayFor(null).kind).toBe('general')
  })
})

describe('the order of new families never hides anything', () => {
  it('contains every family exactly once, pathway families first', () => {
    const p = pathwayFor(goalsFor({ ielts: { module: 'academic', band: 6 }, proficiency: 'B1' }))
    const out = orderFamilies(index.families, p)
    expect(out.length).toBe(index.families.length)
    expect(new Set(out.map((f) => f.id)).size).toBe(index.families.length)
    const inside = (f) => levelRank(f.level) >= levelRank(p.start) && levelRank(f.level) <= levelRank(p.ceiling)
    const firstOutside = out.findIndex((f) => !inside(f))
    expect(firstOutside).toBe(curriculum(index, p).length)
    expect(out.slice(firstOutside).some(inside)).toBe(false)
  })
  it('is what the daily queue uses once goals exist', () => {
    const s = defaultState()
    s.settings.goals = goalsFor({ ielts: { module: 'academic', band: 8.5 }, proficiency: 'C1' })
    const q = newQueue(s, index)
    expect(q.length).toBe(index.families.length)
    expect(q[0].level).toBe('C1')
    const general = defaultState()
    general.settings.plan.proficiency = 'A2'
    expect(newQueue(general, index)[0].level).toBe('A2')
  })
})

describe('planFromGoals', () => {
  it('divides the day between new families and revision', () => {
    const short = planFromGoals(goalsFor({ dailyMinutes: 10 }), index, { now: NOW })
    const long = planFromGoals(goalsFor({ dailyMinutes: 120 }), index, { now: NOW })
    expect(short.newPerDay).toBeGreaterThanOrEqual(1)
    expect(long.newPerDay).toBeGreaterThan(short.newPerDay)
    expect(long.newMinutes + long.reviewMinutes).toBe(120)
    expect(long.reviewMinutes).toBeGreaterThan(0)
  })
  it('flags a deadline that does not fit and offers a revised plan', () => {
    const plan = planFromGoals(goalsFor({ dailyMinutes: 10, deadline: { kind: 'days', days: 30, date: '' } }), index, { now: NOW })
    expect(plan.feasible).toBe(false)
    expect(plan.issues.length).toBeGreaterThan(0)
    expect(plan.options.map((o) => o.id)).toContain('date')
    const later = plan.options.find((o) => o.id === 'date')
    const fixed = planFromGoals(goalsFor({ dailyMinutes: 10, deadline: later.patch.deadline }), index, { now: NOW })
    expect(fixed.needPerDay).toBeLessThanOrEqual(fixed.capacity)
  })
  it('warns about a very large band step in a short time, and never promises a result', () => {
    const plan = planFromGoals(goalsFor({ proficiency: 'A2', priorIelts: 4.5, ielts: { module: 'academic', band: 8 }, dailyMinutes: 120, deadline: { kind: 'days', days: 30, date: '' } }), index, { now: NOW })
    expect(plan.feasible).toBe(false)
    expect(plan.issues.join(' ')).toMatch(/large step/)
    expect(plan.issues.join(' ')).not.toMatch(/guarantee|will reach|will get/i)
  })
  it('has no deadline pressure when none was chosen', () => {
    const plan = planFromGoals(goalsFor(), index, { now: NOW })
    expect(plan.deadline).toBe(null)
    expect(plan.needPerDay).toBe(null)
    expect(plan.finish).toBeGreaterThan(NOW)
  })
  it('says when the library is smaller than the planning target', () => {
    const plan = planFromGoals(goalsFor({ ielts: { module: 'academic', band: 9 }, proficiency: 'C1' }), index, { now: NOW })
    const lib = libraryFor(index, 9)
    if (lib.entries < lib.target) expect(plan.issues.join(' ')).toMatch(/library holds/)
  })
  it('turns into plan settings the rest of the app understands', () => {
    const ps = planSettings(goalsFor({ deadline: { kind: 'date', days: null, date: '2027-06-01' } }), index, { now: NOW })
    expect(ps.deadline).toBe('2027-06-01')
    expect(ps.newPerDay).toBeGreaterThanOrEqual(1)
    expect(ps.targetFamilies).toBeGreaterThan(0)
    expect(['A2', 'B1', 'B2', 'C1', 'C2']).toContain(ps.proficiency)
  })
  it('reads the three kinds of deadline', () => {
    expect(deadlineTime(goalsFor(), NOW)).toBe(null)
    expect(deadlineTime(goalsFor({ deadline: { kind: 'days', days: 90 } }), NOW)).toBeGreaterThan(NOW + 88 * DAY)
    expect(new Date(deadlineTime(goalsFor({ deadline: { kind: 'date', date: '2027-03-01' } }), NOW)).getMonth()).toBe(2)
  })
})

describe('mixed practice follows the pathway', () => {
  it('asks for more production on higher bands', () => {
    const prod = ['transform', 'reverse', 'completion', 'order', 'grammar']
    const share = (band, prof) => { const m = mixFor(pathwayFor(goalsFor({ ielts: { module: 'academic', band }, proficiency: prof }))); return m.filter((x) => prod.includes(x)).length / m.length }
    expect(share(8.5, 'C1')).toBeGreaterThan(share(5, 'A2'))
    const recipe = mixFor(pathwayFor(goalsFor()))
    expect(recipe.length).toBe(12)
    for (const m of recipe) expect(isKind(m)).toBe(true)
  })
  it('builds a quiz from a pathway recipe and tags each question with its kind', () => {
    const s = defaultState()
    const qs = buildQuiz('mixed', { index, s, pool: index.words.slice(0, 200), n: 12, recipe: mixFor(pathwayFor(goalsFor())) })
    expect(qs.length).toBeGreaterThan(6)
    for (const q of qs) expect(typeof q.mode).toBe('string')
  })
})

describe('numbers, dates and times', () => {
  it('accepts the spoken form typed as digits or as words', () => {
    for (let i = 0; i < 60; i++) {
      const q = numbersQ()
      expect(q.kind).toBe('type')
      expect(check(q, q.answer).correct).toBe(true)
      expect(check(q, 'zzz').correct).toBe(false)
    }
  })
  it('is offered as a test mode that needs no vocabulary', () => {
    const qs = buildQuiz('numbers', { index, s: defaultState(), pool: [], n: 8 })
    expect(qs.length).toBe(8)
    expect(qs.every((q) => q.mode === 'numbers')).toBe(true)
  })
})

describe('roadmap', () => {
  const fresh = () => { const s = defaultState(); s.created = NOW; s.settings.goals = goalsFor({ deadline: { kind: 'days', days: 90, date: '' } }); return s }
  it('has the six stages in order and every milestone can be measured', () => {
    expect(ROADMAP.stages.map((x) => x.id)).toEqual(['foundation', 'expansion', 'core', 'skills', 'application', 'exam'])
    const s = fresh()
    const road = buildRoadmap(s, index, NOW)
    for (const st of road.stages) for (const m of st.milestones) {
      expect(m.goal).toBeGreaterThan(0)
      expect(typeof m.detail).toBe('string')
      expect(m.done).toBe(false)
    }
    expect(ROADMAP.note).toMatch(/not official IELTS/)
  })
  it('starts empty: a new learner has done nothing', () => {
    const road = buildRoadmap(fresh(), index, NOW)
    expect(road.overall).toBe(0)
    expect(road.current).toBe(0)
    expect(road.next.length).toBeGreaterThan(0)
    expect(road.status).toBe('on-track')
  })
  it('spreads the stages over the chosen time without gaps', () => {
    const road = buildRoadmap(fresh(), index, NOW)
    expect(road.hasDeadline).toBe(true)
    for (let i = 1; i < road.stages.length; i++) expect(road.stages[i].from).toBe(road.stages[i - 1].to)
    expect(Math.abs(road.stages[5].to - road.end)).toBeLessThan(DAY)
    expect(Math.round((road.end - road.start) / DAY)).toBe(90)
  })
  it('moves only when the learner really did something', () => {
    const s = fresh()
    s.assessment = { date: NOW, level: 'B1' }
    for (let i = 0; i < 5; i++) s.log[dayKey(NOW - i * DAY)] = { reviews: 10, correct: 9, newFam: 2, newWords: 8, ex: 0, exOk: 0, mastered: 0 }
    s.practice.listening = { n: 20, ok: 18, last: NOW }
    s.practice.spelling = { n: 12, ok: 9, last: NOW }
    const road = buildRoadmap(s, index, NOW)
    const by = Object.fromEntries(road.stages[0].milestones.map((m) => [m.id, m]))
    expect(by.placement.done).toBe(true)
    expect(by['review-habit'].done).toBe(true)
    expect(by['sound-and-spelling'].done).toBe(true)
    expect(by['first-families'].done).toBe(false)
    expect(road.overall).toBeGreaterThan(0)
  })
  it('does not count practice that is below the accuracy a milestone asks for', () => {
    const s = fresh()
    s.practice.transform = { n: 60, ok: 20, last: NOW }
    const road = buildRoadmap(s, index, NOW)
    const m = road.stages[1].milestones.find((x) => x.id === 'transform')
    expect(m.done).toBe(false)
    expect(m.share).toBeLessThan(1)
  })
  it('reports being behind when time has passed and little is done', () => {
    const s = fresh()
    s.settings.goals.startedAt = NOW - 60 * DAY
    expect(buildRoadmap(s, index, NOW).status).toBe('behind')
  })
  it('ticks the readiness checklist only from the learner\'s own ticks', () => {
    const s = fresh()
    const spec = ROADMAP.stages[5].milestones.find((m) => m.id === 'checklist')
    const ctx = { s, index, pathway: pathwayFor(s.settings.goals), fams: [], now: NOW }
    expect(measure(spec, ctx).value).toBe(0)
    for (const it of spec.measure.items) s.roadmap.checks[it.id] = NOW
    expect(measure(spec, ctx).done).toBe(true)
  })
  it('counts language sets that exist for the learner\'s module', () => {
    expect(FUNCTIONS.length).toBeGreaterThan(10)
    const s = fresh()
    const spec = ROADMAP.stages[3].milestones.find((m) => m.id === 'writing-language')
    const ctx = { s, index, pathway: pathwayFor(s.settings.goals), fams: [], now: NOW }
    expect(measure(spec, ctx).goal).toBe(4)
    const writing = FUNCTIONS.filter((f) => f.skill === 'writing' && (!f.module || f.module === 'academic')).slice(0, 4)
    for (const f of writing) s.practice[`language:${f.id}`] = { n: 6, ok: 5, last: NOW }
    expect(measure(spec, ctx).done).toBe(true)
  })
  it('works without goals', () => {
    const road = buildRoadmap(defaultState(), index, NOW)
    expect(road.stages.length).toBe(6)
    expect(road.status).toBe('open')
  })
})

describe('goals in the saved state', () => {
  it('a new learner has no goals and has not been through the set-up', () => {
    const s = defaultState()
    expect(s.settings.goals).toBe(null)
    expect(s.settings.onboarded).toBe(false)
    expect(s.settings.reminders).toEqual({ inApp: true, browser: false, time: '19:00' })
    expect(typeof s.settings.privacy.analytics).toBe('boolean')
  })
  it('a learner from the first version keeps their plan as derived IELTS goals', () => {
    const s = migrate({ created: 1, settings: { welcomed: true, plan: { band: 7.5, proficiency: 'B2', dailyMinutes: 45 } }, families: { decide: { introduced: 5 } }, words: {} })
    expect(s.settings.onboarded).toBe(true)
    expect(s.settings.goals.derived).toBe(true)
    expect(s.settings.goals.objectives).toEqual(['ielts-academic'])
    expect(s.settings.goals.ielts.band).toBe(7.5)
    expect(s.settings.goals.dailyMinutes).toBe(45)
    expect(s.families.decide.introduced).toBe(5)
  })
  it('a brand-new visitor is not given goals they did not choose', () => {
    expect(migrate({ created: 1, settings: { nativeLang: '', onboarded: false } }).settings.goals).toBe(null)
  })
  it('saved goals survive loading, with missing parts filled in', () => {
    const s = migrate({ settings: { nativeLang: '', onboarded: true, goals: { objectives: ['business'], proficiency: 'B2', dailyMinutes: 20 } } })
    expect(s.settings.goals.objectives).toEqual(['business'])
    expect(s.settings.goals.deadline.kind).toBe('none')
    expect(s.practice).toEqual({})
    expect(s.roadmap.checks).toEqual({})
  })
})
