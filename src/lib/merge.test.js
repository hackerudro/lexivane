import { describe, it, expect } from 'vitest'
import { mergeStates, summarize, storedSize, MAX_MISTAKES, MAX_REPORTS } from './merge.js'

const DAY = 86400000
const T0 = new Date(2026, 10, 1, 9, 0, 0).getTime() // 1 Nov 2026, local time
const card = (over = {}) => ({ stage: 1, due: T0 + DAY, ease: 2.5, reps: 1, lapses: 0, ok: 1, bad: 0, introduced: T0, last: T0, recog: 0, prod: 0, ...over })
const state = (over = {}) => ({
  version: 1, created: T0, settings: { theme: 'system', plan: { newPerDay: 5 } },
  words: {}, families: {}, log: {}, mistakes: [], bookmarks: {}, notes: {}, overrides: {}, custom: [], drafts: {},
  assessment: null, reports: [], reading: {}, practice: {}, roadmap: { checks: {} }, lastActive: 0, updated: T0, ...over,
})
const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

describe('mergeStates', () => {
  it('returns a new state and leaves both inputs untouched', () => {
    const local = state({ words: { 'a|noun': card() } })
    const remote = state({ words: { 'b|verb': card() } })
    const before = JSON.stringify([local, remote])
    const out = mergeStates(local, remote, T0 + 5)
    expect(JSON.stringify([local, remote])).toBe(before)
    expect(out).not.toBe(local)
    expect(out).not.toBe(remote)
    out.words['a|noun'].ok = 99
    expect(local.words['a|noun'].ok).toBe(1)
    expect(out.updated).toBe(T0 + 5)
  })

  it('sets updated to now by default', () => {
    const t = Date.now()
    const out = mergeStates(state(), state())
    expect(out.updated).toBeGreaterThanOrEqual(t)
  })

  it('keeps the word card with the later last review', () => {
    const local = state({ words: { 'a|noun': card({ last: T0 + 10, stage: 2 }), 'only-local|noun': card() } })
    const remote = state({ words: { 'a|noun': card({ last: T0 + 20, stage: 4 }), 'only-remote|noun': card() } })
    const out = mergeStates(local, remote)
    expect(out.words['a|noun'].stage).toBe(4)
    expect(Object.keys(out.words).sort()).toEqual(['a|noun', 'only-local|noun', 'only-remote|noun'])
    expect(mergeStates(remote, local).words['a|noun'].stage).toBe(4)
  })

  it('breaks a tie on last with the larger number of answers', () => {
    const local = state({ words: { 'a|noun': card({ ok: 2, bad: 1, stage: 1 }) } })
    const remote = state({ words: { 'a|noun': card({ ok: 5, bad: 2, stage: 3 }) } })
    expect(mergeStates(local, remote).words['a|noun'].stage).toBe(3)
    expect(mergeStates(remote, local).words['a|noun'].stage).toBe(3)
  })

  it('unions families and keeps the earliest introduction', () => {
    const local = state({ families: { establish: { introduced: T0 + 500, known: false }, local: { introduced: T0, known: true } } })
    const remote = state({ families: { establish: { introduced: T0 + 100, known: false }, remote: { introduced: T0 + 1, known: false } } })
    const out = mergeStates(local, remote)
    expect(Object.keys(out.families).sort()).toEqual(['establish', 'local', 'remote'])
    expect(out.families.establish.introduced).toBe(T0 + 100)
    expect(out.families.local.known).toBe(true)
  })

  it('takes the field-wise maximum of each day in the log', () => {
    const local = state({ log: { '2026-11-01': { reviews: 10, correct: 4, newFam: 1 }, '2026-11-02': { reviews: 3 } } })
    const remote = state({ log: { '2026-11-01': { reviews: 6, correct: 6, ex: 2 }, '2026-11-03': { reviews: 1 } } })
    const out = mergeStates(local, remote)
    expect(out.log['2026-11-01']).toEqual({ reviews: 10, correct: 6, newFam: 1, ex: 2 })
    expect(out.log['2026-11-02']).toEqual({ reviews: 3 })
    expect(out.log['2026-11-03']).toEqual({ reviews: 1 })
  })

  it('unions bookmarks', () => {
    const out = mergeStates(state({ bookmarks: { 'a|noun': T0 + 9, 'b|noun': T0 } }), state({ bookmarks: { 'a|noun': T0 + 2, 'c|noun': T0 } }))
    expect(Object.keys(out.bookmarks).sort()).toEqual(['a|noun', 'b|noun', 'c|noun'])
    expect(out.bookmarks['a|noun']).toBe(T0 + 2)
  })

  it('keeps the longer note and the union of sentences', () => {
    const local = state({ notes: { 'a|noun': { note: 'short', memory: 'a long memory trick', sentences: ['One.', 'Two.'] }, 'l|noun': { note: 'x', memory: '', sentences: [] } } })
    const remote = state({ notes: { 'a|noun': { note: 'a much longer note', memory: 'tiny', sentences: ['Two.', 'Three.'] } } })
    const out = mergeStates(local, remote)
    expect(out.notes['a|noun'].note).toBe('a much longer note')
    expect(out.notes['a|noun'].memory).toBe('a long memory trick')
    expect(out.notes['a|noun'].sentences).toEqual(['One.', 'Two.', 'Three.'])
    expect(out.notes['l|noun'].note).toBe('x')
  })

  it('unions mistakes by time and keeps the newest 400', () => {
    const mk = (from, n) => Array.from({ length: n }, (_, i) => ({ t: from + i, keys: ['a|noun'], prompt: `q${from + i}` }))
    const local = state({ mistakes: mk(1000, 300) }) // 1000..1299
    const remote = state({ mistakes: mk(1200, 300) }) // 1200..1499, 100 shared
    const out = mergeStates(local, remote)
    expect(out.mistakes.length).toBe(MAX_MISTAKES)
    expect(out.mistakes[0].t).toBe(1499)
    expect(out.mistakes[MAX_MISTAKES - 1].t).toBe(1100)
    expect(new Set(out.mistakes.map((m) => m.t)).size).toBe(MAX_MISTAKES)
  })

  it('unions custom families by id and prefers the side that changed later', () => {
    const fam = (id, def) => ({ id, base: id, members: [{ word: id, pos: 'noun', def }] })
    const local = state({ updated: T0 + 100, custom: [fam('my-one', 'local one'), fam('my-two', 'local two')] })
    const remote = state({ updated: T0 + 50, custom: [fam('my-two', 'remote two'), fam('my-three', 'remote three')] })
    const out = mergeStates(local, remote)
    expect(out.custom.map((f) => f.id).sort()).toEqual(['my-one', 'my-three', 'my-two'])
    expect(out.custom.find((f) => f.id === 'my-two').members[0].def).toBe('local two')
    const back = mergeStates(remote, local)
    expect(back.custom.find((f) => f.id === 'my-two').members[0].def).toBe('local two')
  })

  it('uses an item-level updated time for custom families and overrides when both have one', () => {
    const local = state({ updated: T0 + 100, custom: [{ id: 'my-x', updated: 5, members: [{ word: 'x', def: 'old' }] }], overrides: { 'a|noun': { def: 'old', updated: 5 }, 'b|noun': { def: 'local b' } } })
    const remote = state({ updated: T0 + 50, custom: [{ id: 'my-x', updated: 9, members: [{ word: 'x', def: 'new' }] }], overrides: { 'a|noun': { def: 'new', updated: 9 }, 'b|noun': { def: 'remote b' }, 'c|noun': { def: 'remote c' } } })
    const out = mergeStates(local, remote)
    expect(out.custom[0].members[0].def).toBe('new')
    expect(out.overrides['a|noun'].def).toBe('new')
    expect(out.overrides['b|noun'].def).toBe('local b') // no item time: the later state wins
    expect(out.overrides['c|noun'].def).toBe('remote c')
  })

  it('unions reports by id, keeps sent, newest first, at most 200', () => {
    const local = state({ reports: [{ id: 'r1', t: 10, message: 'm1', sent: false }, { id: 'r2', t: 30, message: 'm2', sent: false }] })
    const remote = state({ reports: [{ id: 'r1', t: 10, message: 'm1', sent: true }, { id: 'r3', t: 20, message: 'm3', sent: false }] })
    const out = mergeStates(local, remote)
    expect(out.reports.map((r) => r.id)).toEqual(['r2', 'r3', 'r1'])
    expect(out.reports.find((r) => r.id === 'r1').sent).toBe(true)
    const many = state({ reports: Array.from({ length: 150 }, (_, i) => ({ id: `a${i}`, t: i })) })
    const more = state({ reports: Array.from({ length: 150 }, (_, i) => ({ id: `b${i}`, t: 1000 + i })) })
    expect(mergeStates(many, more).reports.length).toBe(MAX_REPORTS)
  })

  it('keeps the later reading result and the later draft', () => {
    const local = state({ reading: { p1: { t: 5, score: 3, total: 5 }, p2: { t: 1, score: 1, total: 5 } }, drafts: { d1: { text: 'old', t: 1 } } })
    const remote = state({ reading: { p1: { t: 9, score: 5, total: 5 }, p3: { t: 2, score: 2, total: 5 } }, drafts: { d1: { text: 'new', t: 2 }, d2: { text: 'other', t: 1 } } })
    const out = mergeStates(local, remote)
    expect(out.reading.p1.score).toBe(5)
    expect(Object.keys(out.reading).sort()).toEqual(['p1', 'p2', 'p3'])
    expect(out.drafts.d1.text).toBe('new')
    expect(out.drafts.d2.text).toBe('other')
  })

  it('takes settings from the side with the later updated time', () => {
    const local = state({ updated: T0 + 10, settings: { theme: 'dark', plan: { newPerDay: 3 } } })
    const remote = state({ updated: T0 + 20, settings: { theme: 'light', plan: { newPerDay: 8 } } })
    expect(mergeStates(local, remote).settings).toEqual({ theme: 'light', plan: { newPerDay: 8 } })
    expect(mergeStates(remote, local).settings).toEqual({ theme: 'light', plan: { newPerDay: 8 } })
    local.updated = T0 + 30
    expect(mergeStates(local, remote).settings.theme).toBe('dark')
  })

  it('keeps the newer assessment and the earliest creation time', () => {
    const local = state({ created: T0 + 5, assessment: { date: 10, level: 'B1' } })
    const remote = state({ created: T0 - 5, assessment: { date: 20, level: 'C1' } })
    const out = mergeStates(local, remote)
    expect(out.assessment.level).toBe('C1')
    expect(out.created).toBe(T0 - 5)
    expect(mergeStates(local, state()).assessment.level).toBe('B1')
  })

  it('is idempotent: merging a state with itself changes nothing but updated', () => {
    const s = state({
      words: { 'a|noun': card() }, families: { a: { introduced: T0, known: false } }, log: { '2026-11-01': { reviews: 2, correct: 1 } },
      mistakes: [{ t: 5, keys: ['a|noun'] }], bookmarks: { 'a|noun': T0 }, notes: { 'a|noun': { note: 'n', memory: '', sentences: ['S.'] } },
      custom: [{ id: 'my-a', members: [{ word: 'a' }] }], reports: [{ id: 'r1', t: 1, sent: false }], reading: { p: { t: 1 } },
    })
    const out = mergeStates(s, s, 123)
    expect({ ...out, updated: s.updated }).toEqual(s)
  })

  it('survives empty, missing and malformed input', () => {
    expect(() => mergeStates(null, undefined)).not.toThrow()
    const out = mergeStates(null, { words: 'nonsense', mistakes: {}, families: [], notes: null, custom: 'x' })
    expect(out.words).toEqual({})
    expect(out.mistakes).toEqual([])
    expect(out.families).toEqual({})
    expect(out.custom).toEqual([])
    const kept = mergeStates(state({ words: { 'a|noun': card() } }), 'garbage')
    expect(Object.keys(kept.words)).toEqual(['a|noun'])
  })

  it('carries fields it does not know about, preferring the newer side', () => {
    const local = state({ updated: T0 + 1, future: { a: 1 }, onlyLocal: true })
    const remote = state({ updated: T0 + 2, future: { a: 2 } })
    const out = mergeStates(local, remote)
    expect(out.future).toEqual({ a: 2 })
    expect(out.onlyLocal).toBe(true)
  })

  it('does not bring back progress from before a reset made on the other side', () => {
    const resetAt = T0 + 10 * DAY
    const stale = state({
      updated: resetAt + 3 * DAY, // this copy kept studying without knowing about the reset
      words: { 'old|noun': card({ introduced: T0, last: resetAt + 2 * DAY }) },
      families: { old: { introduced: T0, known: false } },
      log: { [dayKey(T0)]: { reviews: 9 }, [dayKey(resetAt)]: { reviews: 7 }, [dayKey(resetAt + 2 * DAY)]: { reviews: 4 } },
      mistakes: [{ t: T0 + 1 }, { t: resetAt + DAY }],
      assessment: { date: T0, level: 'B1' },
      bookmarks: { 'old|noun': T0 },
    })
    const fresh = state({
      updated: resetAt + DAY,
      settings: { theme: 'dark', progressResetAt: resetAt },
      words: { 'new|noun': card({ introduced: resetAt + DAY, last: resetAt + DAY }) },
      families: { new: { introduced: resetAt + DAY, known: false } },
      log: { [dayKey(resetAt)]: { reviews: 1 } },
    })
    for (const out of [mergeStates(stale, fresh), mergeStates(fresh, stale)]) {
      expect(Object.keys(out.words)).toEqual(['new|noun'])
      expect(Object.keys(out.families)).toEqual(['new'])
      expect(out.log[dayKey(T0)]).toBeUndefined()
      expect(out.log[dayKey(resetAt)]).toEqual({ reviews: 1 })
      expect(out.log[dayKey(resetAt + 2 * DAY)]).toEqual({ reviews: 4 })
      expect(out.mistakes.map((m) => m.t)).toEqual([resetAt + DAY])
      expect(out.assessment).toBe(null)
      expect(out.bookmarks['old|noun']).toBe(T0) // a reset keeps bookmarks, notes and own words
      expect(out.settings.progressResetAt).toBe(resetAt) // the marker survives whichever settings win
    }
  })

  it('merges normally between two copies that both applied the same reset', () => {
    const resetAt = T0 + 10 * DAY
    const a = state({ settings: { progressResetAt: resetAt }, words: { 'a|noun': card({ introduced: resetAt + 1, last: resetAt + 1 }) }, log: { [dayKey(resetAt)]: { reviews: 2, correct: 2 } } })
    const b = state({ settings: { progressResetAt: resetAt }, words: { 'b|noun': card({ introduced: resetAt + 2, last: resetAt + 2 }) }, log: { [dayKey(resetAt)]: { reviews: 5, correct: 1 } } })
    const out = mergeStates(a, b)
    expect(Object.keys(out.words).sort()).toEqual(['a|noun', 'b|noun'])
    expect(out.log[dayKey(resetAt)]).toEqual({ reviews: 5, correct: 2 })
  })
})

describe('summarize', () => {
  it('counts families, words and the last activity', () => {
    const s = state({
      words: { 'a|noun': card({ last: T0 + 50 }), 'b|noun': card({ last: T0 + 900, masteredAt: T0 + 900 }) },
      families: { a: { introduced: T0 }, b: { introduced: T0 + 10 } },
      log: { '2026-11-01': { reviews: 2 } }, bookmarks: { 'a|noun': 1 }, notes: { 'a|noun': { note: 'x' } }, custom: [{ id: 'my-a' }],
    })
    const c = summarize(s)
    expect(c).toMatchObject({ families: 2, words: 2, mastered: 1, activeDays: 1, bookmarks: 1, notes: 1, custom: 1, lastActive: T0 + 900, hasProgress: true, hasData: true })
  })

  it('reports an untouched state as empty', () => {
    expect(summarize(state())).toMatchObject({ families: 0, words: 0, lastActive: 0, hasProgress: false, hasData: false })
    expect(summarize(null)).toMatchObject({ families: 0, words: 0, hasProgress: false, hasData: false })
    expect(summarize(state({ notes: { 'a|noun': { note: 'x' } } }))).toMatchObject({ hasProgress: false, hasData: true })
  })

  it('falls back to the log for the last activity date', () => {
    const c = summarize(state({ log: { '2026-11-01': { reviews: 1 }, '2026-11-04': { reviews: 1 } } }))
    expect(dayKey(c.lastActive)).toBe('2026-11-04')
  })
})

describe('storedSize', () => {
  it('counts UTF-8 bytes plus one space per separator outside strings', () => {
    expect(storedSize('{"a":1,"b":[1,2]}')).toBe(17 + 4)
    expect(storedSize({ a: 'x:y,z' })).toBe('{"a":"x:y,z"}'.length + 1)
    expect(storedSize({ a: 'he said "a,b"' })).toBe(JSON.stringify({ a: 'he said "a,b"' }).length + 1)
    expect(storedSize({ bn: 'প্রতিষ্ঠা' })).toBe(new TextEncoder().encode(JSON.stringify({ bn: 'প্রতিষ্ঠা' })).length + 1)
    expect(storedSize({ e: '😀' })).toBe(new TextEncoder().encode('{"e":"😀"}').length + 1)
  })
})

describe('goals, practice and roadmap ticks', () => {
  it('never asks the set-up questions again when a fresh browser signs in', () => {
    const goals = { objectives: ['ielts-academic'], proficiency: 'B1', dailyMinutes: 30 }
    const account = state({ updated: T0, settings: { onboarded: true, onboardedAt: T0, goals, plan: { newPerDay: 4 } } })
    // the fresh browser is "newer" because the visitor changed the theme before signing in
    const fresh = state({ updated: T0 + DAY, settings: { theme: 'dark', onboarded: false, onboardedAt: 0, goals: null, plan: { newPerDay: 5 } } })
    const out = mergeStates(fresh, account, T0 + 2 * DAY)
    expect(out.settings.onboarded).toBe(true)
    expect(out.settings.goals).toEqual(goals)
    expect(out.settings.onboardedAt).toBe(T0)
    expect(out.settings.theme).toBe('dark')
  })
  it('keeps the newer goals when both copies have them', () => {
    const a = state({ updated: T0 + DAY, settings: { onboarded: true, goals: { dailyMinutes: 60 } } })
    const b = state({ updated: T0, settings: { onboarded: true, goals: { dailyMinutes: 15 } } })
    expect(mergeStates(a, b).settings.goals.dailyMinutes).toBe(60)
  })
  it('keeps the larger practice count of each kind and every ticked item', () => {
    const a = state({ updated: T0 + DAY, practice: { timed: { n: 2, ok: 2, last: 5 }, numbers: { n: 10, ok: 7, last: 9 } }, roadmap: { checks: { format: 1 } } })
    const b = state({ practice: { timed: { n: 3, ok: 3, last: 4 }, 'language:linking': { n: 6, ok: 5, last: 2 } }, roadmap: { checks: { task1: 2 } } })
    const out = mergeStates(a, b)
    expect(out.practice.timed).toEqual({ n: 3, ok: 3, last: 5 })
    expect(out.practice.numbers.n).toBe(10)
    expect(out.practice['language:linking'].n).toBe(6)
    expect(Object.keys(out.roadmap.checks).sort()).toEqual(['format', 'task1'])
  })
  it('a progress reset on one device clears practice counts from the other', () => {
    const a = state({ updated: T0 + 2 * DAY, settings: { progressResetAt: T0 + DAY }, practice: {} })
    const b = state({ updated: T0, practice: { timed: { n: 3, ok: 3, last: 4 } } })
    expect(mergeStates(a, b).practice).toEqual({})
  })
})
