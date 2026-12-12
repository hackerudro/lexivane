// Tests for the coverage report: the figures come from the data and nothing else.
import { describe, it, expect, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { computeCoverage, renderCoverage, GOAL, THIN, REQUESTED_TOPICS } from './coverage.mjs'

const temps = []
afterAll(() => { for (const d of temps) fs.rmSync(d, { recursive: true, force: true }) })

const m = (word, pos, cefr, extra = {}) => ({ word, pos, cefr, bn: 'শব্দ', ...extra })
function tinyLibrary() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lexivane-coverage-test-'))
  temps.push(dir)
  fs.mkdirSync(path.join(dir, 'families'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'meta'), { recursive: true })
  const families = [
    { id: 'one', level: 'B1', lists: ['essential', 'ielts'], topics: ['education', 'psychology'], members: [m('one', 'noun', 'A2'), m('one', 'verb', null), m('oneness', 'noun', 'C1', { bn: '' })] },
    { id: 'two', level: 'C1', lists: ['awl'], topics: [], members: [m('two', 'adjective', 'B2'), m('twofold', 'adverb', null)] },
  ]
  fs.writeFileSync(path.join(dir, 'families', 'a-1.json'), JSON.stringify([families[0]]))
  fs.writeFileSync(path.join(dir, 'families', 'a-2.json'), JSON.stringify([families[1]]))
  fs.writeFileSync(path.join(dir, 'meta', 'review.json'), JSON.stringify({ one: { status: 'auto-reviewed' } }))
  fs.writeFileSync(path.join(dir, 'meta', 'content-version.json'), JSON.stringify({ version: '2027.01.0', date: '2027-01-15' }))
  fs.writeFileSync(path.join(dir, 'bands.json'), JSON.stringify({ note: 'A planning note.', bands: [
    { id: '5.0', slug: 'band-5', target: 4, engine: { ceiling: 'B1' } },
    { id: '7.0', slug: 'band-7', target: 6, engine: { ceiling: 'C1' } },
  ] }))
  return dir
}

describe('coverage', () => {
  it('counts families, entries, spellings, levels, lists and topics from the data', () => {
    const c = computeCoverage(tinyLibrary())
    expect(c.families).toBe(2)
    expect(c.entries).toBe(5)
    expect(c.spellings).toBe(4) // "one" is a noun and a verb: two entries, one spelling
    expect(c.avg).toBe(2.5)
    expect(c.gap).toBe(GOAL - 5)
    // an entry without its own level is counted at its family's level
    expect(c.byLevel.A2).toMatchObject({ own: 1, inherited: 0 })
    expect(c.byLevel.B1).toMatchObject({ own: 0, inherited: 1, families: 1 })
    expect(c.byLevel.C1).toMatchObject({ own: 1, inherited: 1, families: 1 })
    expect(c.cumulative).toMatchObject({ A2: 1, B1: 2, B2: 3, C1: 5, C2: 5 })
    expect(c.byPos).toMatchObject({ noun: 2, verb: 1, adjective: 1, adverb: 1 })
    // a family in two lists is counted once in the total and once in each list
    expect(c.byList.essential).toMatchObject({ families: 1, entries: 3 })
    expect(c.byList.ielts).toMatchObject({ families: 1, entries: 3 })
    expect(c.byList.awl).toMatchObject({ families: 1, entries: 2 })
    expect(c.byTopic.education).toMatchObject({ families: 1, entries: 3 })
    expect(c.noTopic).toEqual({ families: 1, entries: 2 })
    // a family with no review record is unreviewed
    expect(c.byStatus['auto-reviewed']).toEqual({ families: 1, entries: 3 })
    expect(c.byStatus.unreviewed).toEqual({ families: 1, entries: 2 })
    expect(c.translations[0]).toMatchObject({ field: 'bn', entries: 4 })
  })

  it('compares each band pathway with its target and derives the level gaps', () => {
    const c = computeCoverage(tinyLibrary())
    expect(c.bands).toEqual([
      { id: '5.0', slug: 'band-5', target: 4, ceiling: 'B1', available: 2, difference: -2 },
      { id: '7.0', slug: 'band-7', target: 6, ceiling: 'C1', available: 5, difference: -1 },
    ])
    // 2 more at or below B1 also count toward the C1 target, which is then already met
    expect(c.levelNeeds).toEqual([{ level: 'B1', target: 4, have: 2, need: 2 }, { level: 'C1', target: 6, have: 5, need: 0 }])
  })

  it('lists the requested topics first, then thin categories, and is deterministic', () => {
    const dir = tinyLibrary()
    const c = computeCoverage(dir)
    // psychology has one family here (thin); the other four have none. All five come first, in the owner's order.
    expect(c.order.slice(0, REQUESTED_TOPICS.length).map((x) => x.id)).toEqual(REQUESTED_TOPICS)
    expect(c.byTopic.psychology.families).toBe(1)
    expect(c.thin.every((x) => x.families > 0 && x.families < THIN)).toBe(true)
    const text = renderCoverage(c)
    expect(renderCoverage(computeCoverage(dir))).toBe(text)
    expect(text).toContain('Content version 2027.01.0, dated 2027-01-15.')
    expect(text).toContain('| Word families | 2 |')
    expect(text).toContain('> A planning note.')
    expect(text).toContain('counted once in the totals above and once in each list')
    expect(text).not.toMatch(/\d{2}:\d{2}:\d{2}/) // no clock time anywhere
  })
})
