// Tests for the batch importer. Every test works on a temporary copy of the data directory:
// nothing here may write into src/data.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { importBatch, restamp, loadLibrary, regularInflections, inflectionOf, checkRelationships, checkPlaceholders, checkShape, BATCH_LIMIT } from './import-batch.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const REAL_DATA = path.join(ROOT, 'src', 'data')
const SCRIPT = path.join(ROOT, 'scripts', 'import-batch.mjs')
const TIMEOUT = 60000
const DATE = '2027-01-15'
const temps = []

// A fresh copy of the vocabulary and its review records, with an empty report folder beside it.
function freshData() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lexivane-import-test-'))
  temps.push(dir)
  fs.cpSync(path.join(REAL_DATA, 'families'), path.join(dir, 'data', 'families'), { recursive: true })
  fs.cpSync(path.join(REAL_DATA, 'meta'), path.join(dir, 'data', 'meta'), { recursive: true })
  return { dataDir: path.join(dir, 'data'), reportsDir: path.join(dir, 'reports'), dir }
}

// Fixture words are made up on purpose, so they can never collide with a real entry as the library grows.
function member(word, pos, role, base, forms = []) {
  return {
    word, pos, role,
    def: `A made-up meaning used only by the importer tests (${pos}).`,
    bn: 'পরীক্ষার শব্দ',
    ipa: '/ˈtɛst/',
    say: 'TEST',
    ex: {
      everyday: `My neighbor said ${word} twice this morning.`,
      professional: `The report used ${word} in its first paragraph.`,
      speaking: `I often say ${word} when I talk to my friends.`,
      writing: `It is sometimes argued that ${word} deserves more attention.`,
    },
    syn: [], ant: [],
    col: [`${word} again`, `say ${word}`, `plain ${word}`],
    grammar: 'A fixture entry with no real grammar.',
    mistakes: 'A fixture entry with no real mistake.',
    cefr: 'B2', freq: 'low',
    memory: 'A fixture entry with no real memory aid.',
    formation: role === 'base' ? 'The base word of this fixture family.' : `${base} + an ending → ${word}`,
    affixes: [], forms,
  }
}
function family(stem) {
  const base = `${stem}ify`
  return {
    id: base, base, lists: ['everyday'], topics: ['education'], level: 'B2', priority: 3,
    relation: `${base} is the action. ${stem}ification is the process. ${stem}ifiable describes what can be changed this way.`,
    usage: {
      basic: 'We changed it a little.',
      improved: `We decided to ${base} it.`,
      target: base,
      why: 'The fixture sentence uses the target word.',
      avoid: 'Do not use fixture words outside the tests.',
    },
    members: [
      member(base, 'verb', 'base', base, [`${stem}ifies`, `${stem}ified`, `${stem}ifying`]),
      member(`${stem}ification`, 'noun', 'derived', base, [`${stem}ifications`]),
      member(`${stem}ifiable`, 'adjective', 'derived', base),
    ],
  }
}
const clone = (v) => JSON.parse(JSON.stringify(v))
const reasons = (r) => r.errors.map((e) => `[${e.check}] ${e.message}`).join('\n')
const snapshot = (dir) => {
  const out = []
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else out.push(`${path.relative(dir, p)}:${fs.statSync(p).size}`) } }
  if (fs.existsSync(dir)) walk(dir)
  return out.sort().join('\n')
}

let realBefore
beforeAll(() => { realBefore = snapshot(REAL_DATA) })
afterAll(() => {
  for (const d of temps) fs.rmSync(d, { recursive: true, force: true })
  // the real library must be exactly as it was
  expect(snapshot(REAL_DATA)).toBe(realBefore)
})

describe('import-batch: a clean batch', () => {
  it('accepts every family, writes files of five, stamps provenance and writes a report', () => {
    const t = freshData()
    const before = loadLibrary(t.dataDir)
    const batch = ['zorb', 'quix', 'blam', 'trell', 'vork', 'pliss'].map(family)
    const r = importBatch({ batch, name: 'zz', date: DATE, batchFile: 'fixture.json', ...t })
    expect(r.rejected.map(reasons).join('\n')).toBe('')
    expect(r.ok).toBe(true)
    expect(r.accepted.length).toBe(6)
    expect(r.written.files).toEqual(['zz-1.json', 'zz-2.json'])
    expect(JSON.parse(fs.readFileSync(path.join(t.dataDir, 'families', 'zz-1.json'), 'utf8')).length).toBe(5)
    expect(JSON.parse(fs.readFileSync(path.join(t.dataDir, 'families', 'zz-2.json'), 'utf8')).map((f) => f.id)).toEqual(['plissify'])

    const after = loadLibrary(t.dataDir)
    expect(after.families.length).toBe(before.families.length + 6)
    expect(after.famById.zorbify.members.length).toBe(3)

    // provenance: new entries are "unreviewed", with their source, and nothing else changed
    const review = JSON.parse(fs.readFileSync(path.join(t.dataDir, 'meta', 'review.json'), 'utf8'))
    expect(review.zorbify).toEqual({ status: 'unreviewed', date: DATE, corrections: 0, source: `import:${DATE}-zz` })
    expect(Object.keys(review).length).toBe(after.families.length)
    const oldReview = JSON.parse(fs.readFileSync(path.join(REAL_DATA, 'meta', 'review.json'), 'utf8'))
    for (const id of Object.keys(oldReview)) expect(review[id]).toEqual(oldReview[id])
    const ledger = JSON.parse(fs.readFileSync(path.join(t.reportsDir, 'ledger.json'), 'utf8'))
    expect(ledger.plissify).toEqual({ source: `import:${DATE}-zz`, date: DATE, file: 'zz-2.json' })

    const report = fs.readFileSync(path.join(t.reportsDir, `${DATE}-zz.md`), 'utf8')
    expect(report).toContain('| Accepted and imported | 6 | 18 |')
    expect(report).toContain('| Rejected | 0 | 0 |')
    expect(report).toContain('It does not mean a person has read the entry')

    // the library's own validator accepts the result
    const files = r.written.files.map((f) => path.join(t.dataDir, 'families', f))
    const run = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'validate.mjs'), ...files], { encoding: 'utf8' })
    expect(run.stdout).toContain('2 file(s), 6 families, 18 words — 0 error(s), 0 warning(s)')
  }, TIMEOUT)

  it('never overwrites an existing file: a second import with the same name continues the numbering', () => {
    const t = freshData()
    importBatch({ batch: [family('zorb')], name: 'zz', date: DATE, ...t })
    const first = fs.readFileSync(path.join(t.dataDir, 'families', 'zz-1.json'), 'utf8')
    const r = importBatch({ batch: [family('quix')], name: 'zz', date: DATE, ...t })
    expect(r.written.files).toEqual(['zz-2.json'])
    expect(fs.readFileSync(path.join(t.dataDir, 'families', 'zz-1.json'), 'utf8')).toBe(first)
    // and the second report does not replace the first
    expect(fs.existsSync(path.join(t.reportsDir, `${DATE}-zz.md`))).toBe(true)
    expect(fs.existsSync(path.join(t.reportsDir, `${DATE}-zz-2.md`))).toBe(true)
    // importing the same family again is refused as a duplicate
    const again = importBatch({ batch: [family('zorb')], name: 'zz', date: DATE, ...t })
    expect(again.accepted.length).toBe(0)
    expect(reasons(again.rejected[0])).toContain('already exists in the library')
  }, TIMEOUT)
})

describe('import-batch: what it refuses', () => {
  let t
  let lib
  beforeAll(() => { t = freshData(); lib = loadLibrary(t.dataDir) })
  const check = (batch, extra = {}) => importBatch({ batch, name: 'zz', date: DATE, check: true, ...t, ...extra })

  it('a family id that already exists', () => {
    const fam = family('zorb')
    fam.id = lib.families[0].id
    const r = check([fam])
    expect(r.ok).toBe(false)
    expect(r.rejected[0].errors.some((e) => e.check === 'duplicate' && /already exists in the library/.test(e.message))).toBe(true)
  }, TIMEOUT)

  it('a family id used twice in the batch (both copies)', () => {
    const r = check([family('zorb'), family('zorb'), family('quix')])
    expect(r.accepted.map((x) => x.id)).toEqual(['quixify'])
    expect(r.rejected.length).toBe(2)
    for (const x of r.rejected) expect(reasons(x)).toContain('used 2 times in this batch')
  }, TIMEOUT)

  it('a word and part of speech that is already a member of another family', () => {
    const taken = lib.families[0].members[1]
    const fam = family('zorb')
    fam.members.push(member(taken.word, taken.pos, 'derived', fam.base))
    const r = check([fam])
    expect(r.ok).toBe(false)
    const dup = r.rejected[0].errors.filter((e) => e.check === 'duplicate')
    expect(dup.length).toBe(1)
    expect(dup[0].message).toContain(taken.word)
    expect(dup[0].message).toContain(`"${lib.families[0].id}"`)
  }, TIMEOUT)

  it('a word claimed by two families of the batch stays with the first', () => {
    const a = family('zorb')
    const b = family('quix')
    b.members.push(member('zorbifiable', 'adjective', 'derived', b.base))
    const r = check([a, b])
    expect(r.accepted.map((x) => x.id)).toEqual(['zorbify'])
    expect(reasons(r.rejected[0])).toContain('also a member of the family "zorbify" in this batch')
  }, TIMEOUT)

  it('a member that is only an inflection of another member', () => {
    const cases = [
      [member('zorbifies', 'verb', 'derived', 'zorbify'), 'third person'],
      [member('zorbified', 'verb', 'derived', 'zorbify'), 'past form'],
      [member('zorbifying', 'verb', 'derived', 'zorbify'), '-ing form'],
      [member('zorbifications', 'noun', 'derived', 'zorbify'), 'plural'],
    ]
    const batch = cases.map(([m], i) => {
      const fam = family('zorb')
      fam.id = `zorbify-${i}`
      // the verb forms are already listed in "forms" of the base; take them out so only the shape rule applies
      if (m.pos === 'verb') fam.members[0].forms = fam.members[0].forms.filter((f) => f !== m.word)
      fam.members.push(m)
      return fam
    })
    const r = check(batch)
    expect(r.accepted.length).toBe(0)
    r.results.forEach((x, i) => {
      const fam = x.errors.filter((e) => e.check === 'family')
      expect(fam.length, reasons(x)).toBe(1)
      expect(fam[0].message).toContain(cases[i][1])
      expect(fam[0].message).toContain('belongs in "forms"')
    })
  }, TIMEOUT)

  it('a participle that is an adjective is accepted with a note, and --allow accepts a plural that is its own word', () => {
    const adj = family('zorb')
    adj.members.push(member('zorbified', 'adjective', 'derived', 'zorbify'))
    const plural = family('quix')
    plural.members.push(member('quixifications', 'noun', 'derived', 'quixify'))
    const refused = check([adj, plural])
    expect(refused.accepted.map((x) => x.id)).toEqual(['zorbify'])
    expect(refused.accepted[0].notes.some((n) => n.check === 'family' && /common adjective in its own right/.test(n.message))).toBe(true)
    const allowed = check([adj, plural], { allow: ['quixifications|noun'] })
    expect(allowed.ok).toBe(true)
    expect(allowed.accepted[1].notes.some((n) => /Accepted by --allow quixifications\|noun/.test(n.message))).toBe(true)
  }, TIMEOUT)

  it('a missing required field', () => {
    const noDef = family('zorb'); delete noDef.members[1].def
    const noExample = family('quix'); noExample.members[0].ex.writing = ''
    const noRelation = family('blam'); noRelation.relation = '   '
    const noBn = family('trell'); delete noBn.members[2].bn
    const oneMember = family('vork'); oneMember.members.length = 1
    const r = check([noDef, noExample, noRelation, noBn, oneMember])
    expect(r.accepted.length).toBe(0)
    expect(reasons(r.results[0])).toContain('[schema] zorbification: def missing')
    expect(reasons(r.results[1])).toContain('[schema] quixify: ex.writing missing')
    expect(reasons(r.results[2])).toContain('[schema] relation missing')
    expect(reasons(r.results[3])).toContain('[schema] trellifiable: bn missing')
    expect(reasons(r.results[4])).toContain('needs at least 2 members')
  }, TIMEOUT)

  it('an example that does not contain the word', () => {
    const fam = family('zorb')
    fam.members[1].ex.speaking = 'I talk about the process quite often.'
    const r = check([fam])
    expect(reasons(r.rejected[0])).toContain('ex.speaking does not contain the word or one of its forms')
  }, TIMEOUT)

  it('placeholder text and a definition that is only the word', () => {
    const todo = family('zorb'); todo.members[0].memory = 'TODO write this'
    const lorem = family('quix'); lorem.members[1].grammar = 'Lorem ipsum dolor sit amet.'
    const here = family('blam'); here.usage.why = 'Example sentence here'
    const same = family('trell'); same.members[2].def = 'Trellifiable.'
    const dots = family('vork'); dots.members[0].mistakes = '...'
    const r = check([todo, lorem, here, same, dots])
    expect(r.accepted.length).toBe(0)
    expect(reasons(r.results[0])).toContain('[placeholder] zorbify.memory contains "TODO"')
    expect(reasons(r.results[1])).toContain('[placeholder] quixification.grammar contains "lorem"')
    expect(reasons(r.results[2])).toContain('[placeholder] usage.why contains "example sentence here"')
    expect(reasons(r.results[3])).toContain('[placeholder] trellifiable.def is only the word itself')
    expect(reasons(r.results[4])).toContain('[placeholder] vorkify.mistakes contains only punctuation')
  }, TIMEOUT)

  it('broken word-family relationships', () => {
    const wrongBase = family('zorb'); wrongBase.base = 'zorbification'
    const baseLast = family('quix'); baseLast.members.push(baseLast.members.shift())
    const unrelated = family('blam')
    unrelated.relation = 'blamify is the action.'
    unrelated.members[1].formation = 'A noun with the ending -ation.'
    const r = check([wrongBase, baseLast, unrelated])
    expect(r.accepted.length).toBe(0)
    expect(reasons(r.results[0])).toContain('but the family\'s base word is "zorbification"')
    expect(reasons(r.results[1])).toContain('must be the first member')
    expect(reasons(r.results[2])).toContain('Neither the formation note of "blamification" nor the family\'s "relation" mentions "blamification"')
  }, TIMEOUT)

  it('things that are not families at all, without crashing', () => {
    const r = check([null, 'analyze', { id: 'x', members: 'none' }, { id: 'y', members: [null, 3] }, family('zorb')])
    expect(r.accepted.map((x) => x.id)).toEqual(['zorbify'])
    expect(r.rejected.length).toBe(4)
    for (const x of r.rejected) expect(x.errors.length).toBeGreaterThan(0)
  }, TIMEOUT)

  it('an empty batch, an oversized batch and a bad name', () => {
    expect(() => check([])).toThrow(/empty/)
    expect(() => check({ id: 'x' })).toThrow(/array/)
    expect(() => check(Array.from({ length: BATCH_LIMIT + 1 }, (_, i) => family(`w${i}`)))).toThrow(/limit is 150/)
    expect(() => check([family('zorb')], { name: 'Bad Name' })).toThrow(/not a usable name/)
  })
})

describe('import-batch: --check and rejected families', () => {
  it('--check writes nothing at all', () => {
    const t = freshData()
    const before = snapshot(t.dir)
    const bad = family('quix'); delete bad.members[0].def
    const r = importBatch({ batch: [family('zorb'), bad], name: 'zz', date: DATE, check: true, ...t })
    expect(r.accepted.length).toBe(1)
    expect(r.rejected.length).toBe(1)
    expect(r.written).toBe(null)
    expect(r.report).toContain('check only, nothing written')
    expect(snapshot(t.dir)).toBe(before)
    expect(fs.existsSync(t.reportsDir)).toBe(false)
  }, TIMEOUT)

  it('rejected families never enter the library; accepted ones do', () => {
    const t = freshData()
    const bad = family('quix'); bad.members[0].def = 'TODO'
    const r = importBatch({ batch: [family('zorb'), bad, family('blam')], name: 'zz', date: DATE, ...t })
    expect(r.ok).toBe(false)
    const lib = loadLibrary(t.dataDir)
    expect(lib.famById.zorbify).toBeTruthy()
    expect(lib.famById.blamify).toBeTruthy()
    expect(lib.famById.quixify).toBeUndefined()
    const review = JSON.parse(fs.readFileSync(path.join(t.dataDir, 'meta', 'review.json'), 'utf8'))
    expect(review.quixify).toBeUndefined()
    expect(fs.readFileSync(path.join(t.dataDir, 'families', 'zz-1.json'), 'utf8')).not.toContain('quixify')
    const report = fs.readFileSync(path.join(t.reportsDir, `${DATE}-zz.md`), 'utf8')
    expect(report).toContain('### quixify (item 2 of the batch)')
    expect(report).toContain('[placeholder] quixify.def contains "TODO"')
  }, TIMEOUT)

  it('--strict imports nothing when one family is rejected', () => {
    const t = freshData()
    const famFiles = snapshot(t.dataDir)
    const bad = family('quix'); bad.members[0].def = 'TODO'
    const r = importBatch({ batch: [family('zorb'), bad], name: 'zz', date: DATE, strict: true, ...t })
    expect(r.ok).toBe(false)
    expect(snapshot(t.dataDir)).toBe(famFiles)
    expect(fs.readFileSync(path.join(t.reportsDir, `${DATE}-zz.md`), 'utf8')).toContain('strict: nothing imported')
  }, TIMEOUT)

  it('restamp gives a family without a review record an "unreviewed" one, with its source', () => {
    const t = freshData()
    importBatch({ batch: [family('zorb')], name: 'zz', date: DATE, ...t })
    const reviewFile = path.join(t.dataDir, 'meta', 'review.json')
    const review = JSON.parse(fs.readFileSync(reviewFile, 'utf8'))
    const someId = Object.keys(review).find((id) => id !== 'zorbify')
    delete review.zorbify
    delete review[someId]
    fs.writeFileSync(reviewFile, JSON.stringify(review, null, 1) + '\n')
    expect(restamp({ check: true, date: '2027-02-01', ...t }).added.sort()).toEqual([someId, 'zorbify'].sort())
    expect(JSON.parse(fs.readFileSync(reviewFile, 'utf8')).zorbify).toBeUndefined()
    restamp({ date: '2027-02-01', ...t })
    const after = JSON.parse(fs.readFileSync(reviewFile, 'utf8'))
    expect(after.zorbify).toEqual({ status: 'unreviewed', date: DATE, corrections: 0, source: `import:${DATE}-zz` })
    expect(after[someId]).toEqual({ status: 'unreviewed', date: '2027-02-01', corrections: 0 })
    expect(restamp(t).added).toEqual([])
  }, TIMEOUT)

  it('the command line reports, exits 1 on a rejection and writes nothing with --check', () => {
    const t = freshData()
    const bad = family('quix'); bad.members[0].def = 'TODO'
    const batchFile = path.join(t.dir, 'candidate.json')
    fs.writeFileSync(batchFile, JSON.stringify([family('zorb'), bad]))
    const before = snapshot(t.dir)
    const args = [SCRIPT, batchFile, '--check', '--name', 'zz', '--data', t.dataDir, '--reports', t.reportsDir]
    const run = spawnSync(process.execPath, args, { encoding: 'utf8' })
    expect(run.status).toBe(1)
    expect(run.stdout).toContain('Accepted: 1 family (3 entries). Rejected: 1 family (3 entries).')
    expect(run.stdout).toContain('Check only: nothing was written.')
    expect(snapshot(t.dir)).toBe(before)
    fs.writeFileSync(batchFile, JSON.stringify([family('zorb')]))
    expect(spawnSync(process.execPath, args, { encoding: 'utf8' }).status).toBe(0)
    expect(spawnSync(process.execPath, [SCRIPT, path.join(t.dir, 'missing.json'), '--check'], { encoding: 'utf8' }).status).toBe(2)
  }, TIMEOUT)
})

describe('import-batch: the checks on their own', () => {
  it('builds the regular inflections of a noun and a verb', () => {
    expect([...regularInflections('city', 'noun').keys()]).toEqual(expect.arrayContaining(['cities']))
    expect(regularInflections('box', 'noun').get('boxes')).toBe('plural')
    expect(regularInflections('life', 'noun').get('lives')).toBe('plural')
    const stop = regularInflections('stop', 'verb')
    expect(stop.get('stops')).toBe('third person')
    expect(stop.get('stopped')).toBe('past form')
    expect(stop.get('stopping')).toBe('-ing form')
    expect(regularInflections('create', 'verb').get('creating')).toBe('-ing form')
    expect(regularInflections('study', 'verb').get('studied')).toBe('past form')
    expect(regularInflections('quick', 'adjective').size).toBe(0)
  })
  it('tells an inflection from a derived word', () => {
    const v = { word: 'decide', pos: 'verb', forms: ['decides', 'decided', 'deciding'] }
    expect(inflectionOf(v, { word: 'decides', pos: 'verb' }).level).toBe('error')
    expect(inflectionOf(v, { word: 'decided', pos: 'adjective' }).level).toBe('note')
    expect(inflectionOf(v, { word: 'decision', pos: 'noun' })).toBe(null)
    expect(inflectionOf(v, { word: 'decisive', pos: 'adjective' })).toBe(null)
    // an irregular form is caught because the other member lists it
    const go = { word: 'go', pos: 'verb', forms: ['goes', 'went', 'gone', 'going'] }
    expect(inflectionOf(go, { word: 'went', pos: 'verb' }).kind).toBe('listed form')
    // the same spelling as another part of speech is not an inflection
    expect(inflectionOf({ word: 'stress', pos: 'noun', forms: ['stresses'] }, { word: 'stress', pos: 'verb' })).toBe(null)
  })
  it('accepts the finished example family and every family already in the library, apart from plurals that are words in their own right', () => {
    const lib = loadLibrary(REAL_DATA)
    const problems = []
    for (const fam of lib.families) {
      expect(checkShape(fam)).toEqual([])
      expect(checkPlaceholders(fam)).toEqual([])
      for (const e of checkRelationships(fam).errors) problems.push(`${fam.id}: ${e}`)
    }
    // "customs", "savings" and the like are plural in shape and entries in their own right: the case --allow exists for
    for (const p of problems) expect(p).toMatch(/is the plural of/)
    expect(problems.length).toBeLessThan(lib.families.length * 0.02)
  }, TIMEOUT)
})
