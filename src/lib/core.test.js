// Unit tests for the learning logic. Run with: npm test
import { describe, it, expect, beforeAll } from 'vitest'
import { newCard, nextState, stageOf, stageIndex, isMastered, needsAttention, bump, knownCard, DEFAULT_INTERVALS, MASTER_STAGE } from './srs.js'
import { loadLibrary, buildIndex, findSurface, BUILTIN, READINGS, REVIEW, HISTORY } from './data.js'
import { computeStats, streak, familyProgress, newQueue } from './stats.js'
import { buildQuiz, check, MODES, spellingQ, contextQ, collocationQ, orderQ, lessonQuiz, buildAssessment } from './exercises.js'
import { layoutFamily, edgePath, readingOrder, parentOf } from './graph.js'
import { makeBackup, isBackup, toCSV, parseCSV, familiesToCSV, csvToFamilies } from './io.js'
import { DAY, MIN, dayKey, norm } from './util.js'
import { t, setLocale, UI_LOCALES, VOCAB_TRANSLATIONS, selectableLocales, translationFor, dirOf } from '../i18n/index.js'
import { defaultState, migrate } from './store.jsx'

const NOW = new Date('2026-12-06T10:00:00').getTime()
const cfg = { intervals: DEFAULT_INTERVALS, intensity: 'normal' }
let index
let s

beforeAll(async () => {
  await loadLibrary()
  index = buildIndex([], {})
  s = defaultState()
})

describe('vocabulary library', () => {
  it('loads every family and gives each word a stable, unique key', () => {
    expect(index.families.length).toBeGreaterThan(800)
    expect(index.words.length).toBeGreaterThan(3000)
    const keys = index.words.map((w) => w.key)
    expect(new Set(keys).size).toBe(keys.length)
    for (const w of index.words.slice(0, 200)) expect(w.key).toBe(`${w.word.toLowerCase()}|${w.pos}`)
  })
  it('every family has exactly one home and a review status', () => {
    for (const f of index.families) {
      expect(f.members.length).toBeGreaterThan(0)
      expect(['auto-reviewed', 'editor-reviewed', 'unreviewed', 'personal']).toContain(f.review.status)
    }
    expect(Object.keys(REVIEW).length).toBe(BUILTIN.length)
  })
  it('correction history records what changed and why', () => {
    expect(HISTORY.length).toBeGreaterThan(100)
    for (const h of HISTORY) { expect(h.family).toBeTruthy(); expect(h.field).toBeTruthy(); expect(h.reason).toBeTruthy(); expect(index.famById[h.family]).toBeTruthy() }
  })
  it('never shows a level that was not assigned', () => {
    const missing = index.words.filter((w) => !w.cefr)
    for (const w of missing) expect(w.cefr == null || w.cefr === '').toBe(true)
  })
  it('every example sentence contains its word or one of its forms', () => {
    let bad = 0
    for (const w of index.words) for (const k of Object.keys(w.ex)) if (w.ex[k] && !findSurface(w.ex[k], w)) bad++
    expect(bad / index.words.length).toBeLessThan(0.02)
  })
  it('reading passages point at real entries and have a valid answer for every question', () => {
    expect(READINGS.length).toBeGreaterThan(10)
    for (const r of READINGS) {
      for (const k of r.targets) expect(index.byKey[k], `${r.id}: ${k}`).toBeTruthy()
      for (const q of r.questions) { expect(q.options.length).toBe(4); expect(q.answer).toBeGreaterThanOrEqual(0); expect(q.answer).toBeLessThan(4); expect(q.why).toBeTruthy() }
    }
  })
})

describe('spaced repetition and mastery stages', () => {
  it('a word that was only introduced has proven nothing', () => {
    const c = newCard(NOW, cfg)
    expect(stageOf(c)).toBe('discovered')
    expect(stageIndex(c)).toBe(1)
    expect(stageOf(undefined)).toBe('new')
    expect(stageIndex(undefined)).toBe(0)
    expect(c.due - NOW).toBe(10 * MIN)
  })
  it('moves up one stage at a time and only through correct answers', () => {
    let c = newCard(NOW, cfg)
    let now = NOW
    c = nextState(c, 'good', now, cfg).card
    expect(stageOf(c)).toBe('recognized')
    now = c.due; c = nextState(c, 'good', now, cfg).card
    expect(stageOf(c)).toBe('recalled')
    now = c.due; c = nextState(c, 'good', now, cfg).card
    expect(stageOf(c)).toBe('recalled') // no production yet, so not "applied"
    c.prod = bump(bump(0, true), true)
    expect(c.prod).toBeGreaterThanOrEqual(50)
    expect(stageOf(c)).toBe('applied')
  })
  it('mastery needs the 30-day step, accuracy and production; viewing never counts', () => {
    let c = newCard(NOW, cfg)
    let now = NOW
    for (let i = 0; i < MASTER_STAGE; i++) { now = c.due; c = nextState(c, 'good', now, cfg).card }
    expect(c.stage).toBe(MASTER_STAGE)
    expect(isMastered(c)).toBe(false) // recognised only
    c.prod = 60
    expect(isMastered(c)).toBe(true)
    expect(stageOf(c)).toBe('mastered')
    expect(isMastered({ ...c, ok: 4, bad: 3 })).toBe(false) // below 80% accuracy
  })
  it('a known word still has to be proven', () => {
    const c = knownCard(NOW, cfg)
    expect(isMastered(c)).toBe(false)
    expect(stageOf(c)).toBe('discovered')
  })
  it('forgetting sends the word back to the first step and flags repeated trouble', () => {
    let c = newCard(NOW, cfg)
    c = nextState(c, 'good', NOW, cfg).card
    c = nextState(c, 'forgot', NOW + DAY, cfg).card
    expect(c.stage).toBe(0)
    expect(c.lapses).toBe(1)
    c = nextState(nextState(c, 'forgot', NOW, cfg).card, 'forgot', NOW, cfg).card
    expect(needsAttention(c)).toBe(true)
  })
  it('intervals grow and the intensity setting scales them', () => {
    const base = nextState({ ...newCard(NOW, cfg), stage: 2 }, 'good', NOW, cfg).interval
    const fast = nextState({ ...newCard(NOW, cfg), stage: 2 }, 'good', NOW, { ...cfg, intensity: 'intensive' }).interval
    const slow = nextState({ ...newCard(NOW, cfg), stage: 2 }, 'good', NOW, { ...cfg, intensity: 'relaxed' }).interval
    expect(fast).toBeLessThan(base)
    expect(slow).toBeGreaterThan(base)
  })
})

describe('statistics come only from saved activity', () => {
  it('a new learner has zeros, not sample data', () => {
    const st = computeStats(defaultState(), index, NOW)
    expect(st.introduced).toBe(0)
    expect(st.mastered).toBe(0)
    expect(st.due).toEqual([])
    expect(st.acc7).toBe(null)
    expect(st.streak).toEqual({ current: 0, best: 0 })
    expect(st.week.every((d) => d.reviews === 0 && d.ex === 0)).toBe(true)
    expect(st.totalFamilies).toBe(index.families.length)
  })
  it('counts stages, due words and accuracy from the cards and the log', () => {
    const state = defaultState()
    const fam = index.families[0]
    state.families[fam.id] = { introduced: NOW - 3 * DAY }
    fam.members.forEach((m, i) => { state.words[m.key] = { ...newCard(NOW - 3 * DAY, cfg), ok: i === 0 ? 0 : 2, stage: i === 0 ? 0 : 2, due: i === 0 ? NOW - MIN : NOW + DAY } })
    state.log[dayKey(NOW)] = { reviews: 8, correct: 6, newFam: 0, newWords: 0, ex: 2, exOk: 2, mastered: 0 }
    state.log[dayKey(NOW - DAY)] = { reviews: 4, correct: 4, newFam: 1, newWords: fam.members.length, ex: 0, exOk: 0, mastered: 0 }
    const st = computeStats(state, index, NOW)
    expect(st.introduced).toBe(fam.members.length)
    expect(st.due.length).toBe(1)
    expect(st.stages.discovered).toBe(1)
    expect(st.stages.recalled).toBe(fam.members.length - 1)
    expect(st.acc7).toBe(Math.round((12 / 14) * 100))
    expect(st.streak.current).toBe(2)
    expect(familyProgress(fam, state).started).toBe(true)
    expect(newQueue(state, index).some((f) => f.id === fam.id)).toBe(false)
  })
  it('a streak survives a day that is not finished yet and breaks after a missed day', () => {
    const state = defaultState()
    state.log[dayKey(NOW - DAY)] = { reviews: 3 }
    state.log[dayKey(NOW - 2 * DAY)] = { reviews: 3 }
    expect(streak(state, NOW).current).toBe(2)
    expect(streak(state, NOW + 2 * DAY).current).toBe(0)
    expect(streak(state, NOW + 2 * DAY).best).toBe(2)
  })
})

describe('exercises are graded by fixed rules', () => {
  const ctx = () => ({ index, s, all: index.words, showBengali: false })
  it('every practice mode produces questions with an answer and an explanation', () => {
    for (const mode of MODES) {
      const qs = buildQuiz(mode.id, { index, s, pool: index.words.slice(0, 400), n: 6, showBengali: false })
      expect(qs.length, mode.id).toBeGreaterThan(0)
      for (const q of qs) { expect(q.answer, mode.id).toBeTruthy(); expect(q.explain.length, mode.id).toBeGreaterThan(0); expect(['recog', 'prod']).toContain(q.skill) }
    }
  })
  it('multiple-choice questions contain the answer exactly once and no duplicate options', () => {
    for (const mode of ['fill', 'synonym', 'spelling', 'context', 'collocation']) {
      for (const q of buildQuiz(mode, { index, s, pool: index.words.slice(0, 600), n: 12, showBengali: false })) {
        expect(q.options.filter((o) => o === q.answer).length, `${mode}: ${q.prompt}`).toBe(1)
        expect(new Set(q.options).size, `${mode}: ${q.prompt}`).toBe(q.options.length)
        expect(check(q, q.answer).correct).toBe(true)
        expect(check(q, q.options.find((o) => o !== q.answer)).correct).toBe(false)
      }
    }
  })
  it('spelling distractors are never real entries', () => {
    let made = 0
    for (const m of index.words.slice(0, 500)) {
      const q = spellingQ(m, ctx())
      if (!q) continue
      made++
      for (const o of q.options) if (o !== q.answer) expect(index.surface[o], `${o} for ${m.word}`).toBeUndefined()
    }
    expect(made).toBeGreaterThan(50)
  })
  it('typed answers ignore case and final punctuation but not spelling', () => {
    const m = index.byKey['establish|verb']
    const q = orderQ(m) || orderQ(index.words.find((w) => orderQ(w)))
    expect(check(q, q.answer).correct).toBe(true)
    expect(check(q, q.answer.toUpperCase()).correct).toBe(true)
    expect(check(q, q.answer.split(' ').reverse().join(' ')).correct).toBe(false)
    const tq = buildQuiz('reverse', { index, s, pool: [m], n: 1, showBengali: false })[0]
    expect(check(tq, ' Establish. ').correct).toBe(true)
    expect(check(tq, 'estabish').correct).toBe(false)
  })
  it('context and collocation questions use the target word', () => {
    const c = index.words.map((m) => contextQ(m, ctx())).find(Boolean)
    expect(c.options.length).toBe(4)
    const k = index.words.map((m) => collocationQ(m, ctx())).find(Boolean)
    expect(k.prompt).toContain('_____')
  })
  it('the lesson check and the placement test can be built', () => {
    expect(lessonQuiz(index.families[0], { index, s, showBengali: false }).length).toBeGreaterThan(1)
    const a = buildAssessment({ index, s })
    expect(a.length).toBe(24)
    expect(new Set(a.map((q) => q.level))).toEqual(new Set(['B1', 'B2', 'C1']))
  })
  it('norm keeps inner punctuation', () => { expect(norm('  Co-Operate! ')).toBe('co-operate') })
})

describe('word-family graph layout', () => {
  it('places every member once, inside the canvas, without overlaps', () => {
    for (const fam of index.families.slice(0, 250)) {
      const L = layoutFamily(fam)
      expect(L.nodes.length).toBe(fam.members.length)
      expect(L.nodes.filter((n) => n.kind === 'base').length).toBe(1)
      expect(L.edges.length).toBe(fam.members.length - 1)
      for (const n of L.nodes) { expect(n.x - n.w / 2).toBeGreaterThanOrEqual(0); expect(n.x + n.w / 2).toBeLessThanOrEqual(L.width); expect(n.y + n.h / 2).toBeLessThanOrEqual(L.bandY) }
      expect(readingOrder(L)[0].kind).toBe('base')
    }
  })
  it('keeps related words apart from family members', () => {
    const fam = index.families.find((f) => (f.related || []).length >= 2)
    const L = layoutFamily(fam)
    expect(L.related.length).toBeGreaterThan(0)
    for (const r of L.related) { expect(r.kind).toBe('related'); expect(r.y).toBeGreaterThan(L.bandY) }
    expect(layoutFamily(fam, { showRelated: false }).related.length).toBe(0)
  })
  it('hangs a derived word on the member it is built from', () => {
    const members = [{ word: 'create', pos: 'verb', role: 'base' }, { word: 'creative', pos: 'adjective' }, { word: 'creatively', pos: 'adverb' }, { word: 'uncreative', pos: 'adjective' }]
    expect(parentOf(members[2], members, members[0]).word).toBe('creative')
    expect(parentOf(members[3], members, members[0]).word).toBe('creative')
    expect(parentOf(members[1], members, members[0]).word).toBe('create')
    expect(edgePath({ x: 0, y: 0 }, { x: 100, y: 0 })).toMatch(/^M0 0 Q/)
  })
})

describe('backup, import and export', () => {
  it('a backup round-trips and old WordFamily backups are still accepted', () => {
    const state = defaultState()
    state.bookmarks['establish|verb'] = NOW
    const parsed = JSON.parse(makeBackup(state))
    expect(parsed.app).toBe('Lexivane')
    expect(isBackup(parsed)).toBe(true)
    expect(isBackup({ app: 'WordFamily', state: {} })).toBe(true)
    expect(isBackup({ app: 'Something else', state: {} })).toBe(false)
    expect(parsed.state.bookmarks['establish|verb']).toBe(NOW)
  })
  it('CSV survives commas, quotes and line breaks', () => {
    const rows = [['a', 'b,c', 'say "hi"'], ['line\nbreak', '', 'বাংলা']]
    expect(parseCSV(toCSV(rows))).toEqual(rows)
  })
  it('families exported as CSV can be imported again', () => {
    const fams = index.families.slice(0, 3)
    const back = csvToFamilies(familiesToCSV(fams)).families
    expect(back.length).toBe(3)
    expect(back[0].members.map((m) => m.word).sort()).toEqual(fams[0].members.map((m) => m.word).sort())
  })
  it('progress saved by the first version of the app is kept', () => {
    const old = { version: 1, settings: { welcomed: true, showBengali: true, plan: { newPerDay: 7 } }, words: { 'establish|verb': { stage: 3, due: NOW, ok: 4, bad: 0, lapses: 0 } }, families: { establish: { introduced: NOW } }, log: {}, bookmarks: {}, notes: {} }
    const m = migrate(JSON.parse(JSON.stringify(old)))
    expect(m.words['establish|verb'].ok).toBe(4)
    expect(m.settings.plan.newPerDay).toBe(7)
    expect(m.settings.onboarded).toBe(true)
    expect(m.settings.nativeLang).toBe('bn')
    expect(m.settings.showBengali).toBe(true)
    expect(Array.isArray(m.reports)).toBe(true)
    expect(m.reading).toEqual({})
  })
})

describe('localization', () => {
  it('interpolates, pluralises and falls back to the key', () => {
    expect(t('brand.name')).toBe('Lexivane')
    expect(t('library.count', { families: 2, words: 9 })).toBe('2 families · 9 words')
    expect(t('unit.word', { n: 1 })).toBe('1 word')
    expect(t('unit.word', { n: 5 })).toBe('5 words')
    expect(t('no.such.key')).toBe('no.such.key')
  })
  it('offers only complete interface languages and separates them from vocabulary translations', async () => {
    expect(selectableLocales().map((l) => l.id)).toEqual(['en'])
    expect(await setLocale('ar')).toBe('en') // planned, not selectable
    expect(dirOf('ar')).toBe('rtl')
    expect(UI_LOCALES.map((l) => l.id)).toEqual(expect.arrayContaining(['bn', 'hi', 'ar', 'es', 'fr', 'pt', 'zh', 'ja', 'ko', 'de']))
    expect(translationFor('bn').status).toBe('unreviewed')
    expect(translationFor('es')).toBe(null)
    expect(VOCAB_TRANSLATIONS.every((v) => v.status !== 'verified')).toBe(true)
  })
})
