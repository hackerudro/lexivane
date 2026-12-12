import React, { useMemo, useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { LISTS, levelRank } from '../lib/data.js'
import { MODES, buildQuiz, getPool, buildAssessment } from '../lib/exercises.js'
import { ttsSupported } from '../lib/tts.js'
import { fmtDate, pct, cap } from '../lib/util.js'
import { Icon, Field, Bar, useUI } from '../components/ui.jsx'
import { QuizRunner } from '../components/Quiz.jsx'
import { pathwayFor, mixFor, planSettings } from '../lib/pathway.js'

// Timed practice: number of questions and minutes. Thirty seconds a question.
const TIMED = [[10, 5], [20, 10], [30, 15]]

const SCOPES = [
  ['studied', 'Words I have studied'], ['due', 'Words due for review'], ['difficult', 'Difficult words'],
  ['mistakes', 'Words from my mistakes'], ['bookmarks', 'Bookmarked words'], ['all', 'Whole library'],
]

// Modes where the learner has to produce the word, not just recognise it.
const PRODUCTION = new Set(['completion', 'transform', 'improve', 'reverse', 'listening', 'recall', 'order', 'numbers'])

export function Tests({ stats }) {
  const { s, index } = useStore()
  const ui = useUI()
  const [scope, setScope] = useState(stats.introduced >= 8 ? 'studied' : 'all')
  const [n, setN] = useState(10)
  const [quiz, setQuiz] = useState(null)
  const [timed, setTimed] = useState(1)
  const pool = useMemo(() => getPool(scope, { index, s }), [scope, index, stats.introduced]) // eslint-disable-line react-hooks/exhaustive-deps
  // With learning goals, mixed practice follows the pathway: its exercise types, and its share of production.
  const pathway = useMemo(() => (s.settings.goals ? pathwayFor(s.settings.goals) : null), [s.settings.goals])
  const recipe = pathway ? mixFor(pathway) : undefined

  if (quiz) return <div className="page"><QuizRunner title={quiz.title} questions={quiz.questions} timeLimit={quiz.timeLimit} onExit={() => setQuiz(null)} /></div>

  const start = (mode) => {
    const usePool = mode.fixed ? [] : pool
    setQuiz({ title: mode.name, questions: buildQuiz(mode.id, { index, s, pool: usePool, n, showBengali: s.settings.showBengali, recipe: mode.id === 'mixed' ? recipe : undefined }) })
  }
  const startTimed = () => {
    const [count, minutes] = TIMED[timed]
    const questions = buildQuiz('mixed', { index, s, pool, n: count, showBengali: s.settings.showBengali, recipe })
    setQuiz({ title: `Timed test: ${minutes} minutes`, questions, timeLimit: minutes * 60 })
  }

  return (
    <div className="page">
      <div className="page-head"><div><h1>Tests</h1><p>{MODES.length} ways to practise. Every question explains its answer, and every result feeds your review schedule: wrong answers bring the word back sooner.</p></div></div>

      <div className="card flat">
        <div className="grid g3">
          <Field label="Which words" id="t-scope">
            <select id="t-scope" className="select" value={scope} onChange={(e) => setScope(e.target.value)}>
              {SCOPES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              {LISTS.map((l) => <option key={l.id} value={`list:${l.id}`}>Pathway: {l.name}</option>)}
            </select>
          </Field>
          <Field label="Number of questions" id="t-n"><select id="t-n" className="select" value={n} onChange={(e) => setN(Number(e.target.value))}>{[5, 10, 15, 20, 30].map((x) => <option key={x} value={x}>{x}</option>)}</select></Field>
          <div className="field"><span className="label">Words in this set</span><span style={{ padding: '9px 0' }}><strong>{pool.length}</strong>{pool.length < 4 ? <span className="small" style={{ color: 'var(--warn)' }}> · too few for most exercises, choose a larger set</span> : null}</span></div>
        </div>
      </div>

      <div className="card pad0 list">
        {MODES.map((m) => (
          <div className="list-row" key={m.id}>
            <div className="grow" style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 550 }}>{m.name}</div>
              <div className="small muted">{m.desc}{m.id === 'listening' && !ttsSupported ? ' This browser cannot speak; a written pronunciation guide is shown instead.' : ''}</div>
            </div>
            <span className="pill hide-s">{PRODUCTION.has(m.id) ? 'Using words' : m.id === 'mixed' ? 'Both skills' : 'Understanding words'}</span>
            <button className="btn sm" disabled={!m.fixed && pool.length < 2} onClick={() => start(m)}><Icon name="play" size={13} />Start</button>
          </div>
        ))}
      </div>
      <div className="card stack">
        <div className="row between">
          <div className="grow" style={{ minWidth: 0 }}><div style={{ fontWeight: 550 }}>Timed test</div><div className="small muted">Mixed questions against the clock, thirty seconds each, from the set chosen above. {pathway ? 'The mix follows your pathway. ' : ''}When the time ends, the test ends. It is practice under time pressure, not an exam score.{s.practice.timed ? ` Finished ${s.practice.timed.n} so far.` : ''}</div></div>
          <div className="row">
            <div className="seg" role="group" aria-label="Length of the timed test">{TIMED.map(([q, m], i) => <button type="button" key={q} aria-pressed={timed === i} onClick={() => setTimed(i)}>{q} in {m} min</button>)}</div>
            <button className="btn" disabled={pool.length < 4} onClick={startTimed}><Icon name="clock" size={14} />Start</button>
          </div>
        </div>
      </div>
      <div className="card row between">
        <div style={{ minWidth: 0 }}><div style={{ fontWeight: 550 }}>Placement test</div><div className="small muted">24 questions at three levels. It suggests where to start and lets you skip families you already know.{s.assessment ? ` Last taken ${fmtDate(s.assessment.date)}: suggested level ${s.assessment.level}.` : ''}</div></div>
        <button className="btn" onClick={() => ui.go('assessment')}>{s.assessment ? 'Take it again' : 'Take the test'}</button>
      </div>
    </div>
  )
}

const AREAS = ['Meaning recognition', 'Word formation', 'Sentence completion', 'Synonyms', 'Grammatical usage', 'Active recall']

export function Assessment() {
  const { s, index, act } = useStore()
  const ui = useUI()
  const [questions, setQuestions] = useState(null)
  const [result, setResult] = useState(null)
  const [skip, setSkip] = useState({})

  if (questions && !result) {
    return (
      <div className="page">
        <QuizRunner title="Vocabulary assessment" questions={questions} record={false} onExit={() => setQuestions(null)}
          onDone={(res) => {
            const by = (key, val) => { const r = res.filter((x) => x.q[key] === val); return { n: r.length, ok: r.filter((x) => x.correct).length } }
            const levels = Object.fromEntries(['B1', 'B2', 'C1'].map((l) => [l, by('level', l)]))
            const areas = Object.fromEntries(AREAS.map((a) => [a, by('area', a)]))
            const rate = (l) => (levels[l].n ? levels[l].ok / levels[l].n : 0)
            const level = rate('B1') < 0.7 ? 'B1' : rate('B2') < 0.7 ? 'B2' : 'C1'
            const out = { date: Date.now(), level, levels, areas, score: res.filter((x) => x.correct).length, total: res.length }
            act.setAssessment(out)
            const easier = index.families.filter((f) => levelRank(f.level) < levelRank(level) && !s.families[f.id])
            setSkip(level === 'B1' ? {} : Object.fromEntries(easier.map((f) => [f.id, true])))
            setResult(out)
          }} />
      </div>
    )
  }

  if (result) {
    const easier = index.families.filter((f) => levelRank(f.level) < levelRank(result.level) && !s.families[f.id])
    const chosen = easier.filter((f) => skip[f.id])
    const weak = AREAS.filter((a) => result.areas[a].n && result.areas[a].ok / result.areas[a].n < 0.6)
    return (
      <div className="page">
        <div className="page-head"><div><h1>Assessment result</h1><p>{result.score} of {result.total} correct. This is a guide for choosing a starting point, not an exam score.</p></div></div>
        <div className="grid g2">
          <div className="card stack">
            <h3>By level</h3>
            {['B1', 'B2', 'C1'].map((l) => (
              <div className="stack-s" key={l}><div className="row between small"><strong>{l}</strong><span className="num">{result.levels[l].ok} / {result.levels[l].n}</span></div><Bar value={pct(result.levels[l].ok, result.levels[l].n)} tone={pct(result.levels[l].ok, result.levels[l].n) >= 70 ? 'good' : ''} /></div>
            ))}
            <div className="note accent"><strong>Suggested starting level: {result.level}.</strong> {result.level === 'C1' ? 'You handle B1 and B2 vocabulary well. Start with C1 families and use the easier ones for fast review.' : `Your accuracy at ${result.level} was below 70%, so this is where new learning will help most.`}</div>
          </div>
          <div className="card stack">
            <h3>By skill</h3>
            {AREAS.map((a) => (
              <div className="row between small" key={a}><span>{a}</span><span className="num">{result.areas[a].ok} / {result.areas[a].n}</span></div>
            ))}
            {weak.length ? <p className="small muted">Weakest: {weak.join(', ').toLowerCase()}. {weak.includes('Word formation') || weak.includes('Active recall') ? 'Use Word Transformation and Reverse Recall in Tests to build active vocabulary.' : 'The matching exercises in Tests target these skills.'}</p> : <p className="small muted">No skill was clearly weaker than the others.</p>}
          </div>
        </div>
        <div className="card stack">
          <h3>Apply the result</h3>
          <p className="muted">Your plan will introduce {result.level} families first, then harder ones.</p>
          {easier.length ? (
            <>
              <p><strong>{easier.length} families are below your level.</strong> Tick the ones you already know. They skip their lessons but still return for review in about a week, so nothing is lost.</p>
              <div className="row" style={{ gap: 6 }}>
                {easier.map((f) => <button key={f.id} className={`chip${skip[f.id] ? ' on' : ''}`} aria-pressed={!!skip[f.id]} onClick={() => setSkip({ ...skip, [f.id]: !skip[f.id] })}>{cap(f.base)} <span className="tiny">{f.level}</span></button>)}
              </div>
              <div className="row"><button className="btn sm ghost" onClick={() => setSkip(Object.fromEntries(easier.map((f) => [f.id, true])))}>Select all</button><button className="btn sm ghost" onClick={() => setSkip({})}>Select none</button></div>
            </>
          ) : null}
          <div className="row">
            <button className="btn primary" onClick={() => {
              if (s.settings.goals) {
                // the plan is recalculated from the goals, starting at the tested level
                const goals = { ...s.settings.goals, proficiency: result.level }
                act.setGoals({ proficiency: result.level })
                const ps = planSettings(goals, index)
                if (ps.band === undefined) delete ps.band
                act.setPlan(ps)
              } else act.setPlan({ proficiency: result.level })
              chosen.forEach((f) => act.introduceFamily(f, { known: true }))
              ui.toast(`Starting level set to ${result.level}${chosen.length ? `; ${chosen.length} families marked as known` : ''}.`)
              ui.go('today')
            }}>Use level {result.level}{chosen.length ? ` and skip ${chosen.length} known families` : ''}</button>
            <button className="btn" onClick={() => ui.go('dashboard')}>Keep my current plan</button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="page">
      <div className="study">
        <div className="card stack">
          <h1>Placement test</h1>
          <p className="muted">24 questions, about 8 minutes. Eight questions each at B1, B2 and C1 level.</p>
          <table><tbody>
            <tr><td><strong>Meaning recognition</strong></td><td className="small">Choose the correct definition.</td></tr>
            <tr><td><strong>Word formation</strong></td><td className="small">Change a base word to fit a sentence.</td></tr>
            <tr><td><strong>Sentence completion</strong></td><td className="small">Pick the word that fits the context.</td></tr>
            <tr><td><strong>Synonyms</strong></td><td className="small">Find the closest meaning.</td></tr>
            <tr><td><strong>Grammatical usage</strong></td><td className="small">Choose the right form: noun, verb, adjective or adverb.</td></tr>
            <tr><td><strong>Active recall</strong></td><td className="small">Type a word from its definition.</td></tr>
          </tbody></table>
          <p className="small muted">Answer without a dictionary and do not guess wildly: an honest result gives you a better plan. The assessment does not change your review schedule.</p>
          <div className="row">
            <button className="btn primary lg" onClick={() => setQuestions(buildAssessment({ index, s }))}><Icon name="play" />Start the assessment</button>
            <button className="btn" onClick={() => ui.go('today')}>Skip it</button>
          </div>
        </div>
      </div>
    </div>
  )
}
