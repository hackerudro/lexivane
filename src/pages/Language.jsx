// Exam language: sets of phrases for a job (comparing, giving an opinion, describing a
// chart, writing a letter, gaining time when speaking), each with a short check.
// The content is in src/data/functions.json and is original to Lexivane.
import React, { useMemo, useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { FUNCTIONS } from '../lib/data.js'
import { pathwayFor } from '../lib/pathway.js'
import { shuffle } from '../lib/util.js'
import { Icon, Empty, SpeakBtn, useUI } from '../components/ui.jsx'

const SKILLS = [['writing', 'Writing'], ['speaking', 'Speaking'], ['listening', 'Listening'], ['reading', 'Reading'], ['general', 'General']]
const MODULE = { academic: 'Academic', general: 'General Training' }
export const DONE_AT = 4 // answers that count a set as practised (the roadmap uses the same number)
// "task2" -> "Task 2", "part1" -> "Part 1", "letter" -> "Letter"
const taskName = (t) => String(t || '').replace(/^(task|part|section)[-_ ]?(d)$/i, (m, a, b) => `${a.charAt(0).toUpperCase()}${a.slice(1).toLowerCase()} ${b}`).replace(/^./, (c) => c.toUpperCase())
const answerOf = (q) => (typeof q.answer === 'number' ? q.options[q.answer] : q.answer)

function Practice({ set }) {
  const { act } = useStore()
  const [round, setRound] = useState(0)
  const items = useMemo(() => shuffle(set.practice || []).map((q) => ({ ...q, shown: shuffle(q.options) })), [set.id, round]) // eslint-disable-line react-hooks/exhaustive-deps
  const [i, setI] = useState(0)
  const [picked, setPicked] = useState(null)
  const [score, setScore] = useState(0)
  if (!items.length) return null
  if (i >= items.length) {
    return (
      <div className="card stack">
        <h3>Practice finished</h3>
        <p>{score} of {items.length} correct. {score === items.length ? 'Every answer was right.' : 'Read the phrases again, then try once more: the questions come in a new order.'}</p>
        <div className="row"><button className="btn primary" onClick={() => { setRound(round + 1); setI(0); setPicked(null); setScore(0) }}>Practise again</button></div>
      </div>
    )
  }
  const q = items[i]
  const right = answerOf(q)
  const choose = (o) => {
    if (picked !== null) return
    setPicked(o)
    const ok = o === right
    if (ok) setScore(score + 1)
    act.notePractice(`language:${set.id}`, ok)
  }
  return (
    <div className="card stack">
      <div className="row between"><h3>Check yourself</h3><span className="small muted">Question {i + 1} of {items.length}</span></div>
      <p style={{ fontSize: '1.0625rem' }}>{q.q}</p>
      <div className="opts">
        {q.shown.map((o) => <button key={o} className={`opt${picked !== null && o === right ? ' right' : picked === o ? ' wrong' : ''}`} disabled={picked !== null} onClick={() => choose(o)}>{o}</button>)}
      </div>
      {picked !== null ? (
        <div className={`result ${picked === right ? 'ok' : 'no'}`} role="status">
          <span className="verdict"><Icon name={picked === right ? 'check' : 'x'} />{picked === right ? 'Correct' : `The answer is: ${right}`}</span>
          {q.why ? <p className="small">{q.why}</p> : null}
          <button className="btn primary" style={{ alignSelf: 'flex-start' }} onClick={() => { setI(i + 1); setPicked(null) }} autoFocus>{i + 1 < items.length ? 'Next question' : 'See the result'}</button>
        </div>
      ) : null}
    </div>
  )
}

function Detail({ set }) {
  const { s } = useStore()
  const ui = useUI()
  const p = s.practice[`language:${set.id}`]
  return (
    <div className="page narrow">
      <div><button className="btn sm ghost" onClick={() => ui.go('language')}><Icon name="left" size={14} />All language sets</button></div>
      <div className="page-head">
        <div>
          <h1>{set.title}</h1>
          <p>{set.intro}</p>
        </div>
      </div>
      <div className="row" style={{ gap: 6 }}>
        <span className="pill accent">{(SKILLS.find((x) => x[0] === set.skill) || [0, set.skill])[1]}</span>
        {set.module ? <span className="pill">{MODULE[set.module] || set.module}</span> : null}
        {set.task ? <span className="pill">{taskName(set.task)}</span> : null}
        {set.level ? <span className="pill outline" title="An editorial estimate, not an official rating">{set.level}</span> : null}
        {p ? <span className="pill good">{p.ok} of {p.n} answers correct so far</span> : null}
      </div>
      <div className="card pad0">
        <div className="list">
          {set.items.map((it) => (
            <div className="list-row" key={it.phrase} style={{ alignItems: 'flex-start' }}>
              <div className="grow stack-s" style={{ minWidth: 0 }}>
                <div className="row" style={{ gap: 6 }}><strong style={{ fontWeight: 600 }}>{it.phrase}</strong>{it.register ? <span className="pill">{it.register}</span> : null}</div>
                {it.use ? <div className="small muted">{it.use}</div> : null}
                {it.example ? <div className="sentence">{it.example}</div> : null}
              </div>
              {it.example ? <SpeakBtn text={it.example} /> : null}
            </div>
          ))}
        </div>
      </div>
      {set.avoid && set.avoid.length ? (
        <div className="card stack-s">
          <h3>Common mistakes</h3>
          <ul className="plain">{set.avoid.map((x) => <li key={typeof x === 'string' ? x : x.wrong}>{typeof x === 'string' ? x : <><s>{x.wrong}</s>{x.right ? <> → {x.right}</> : null}{x.why ? <span className="muted"> ({x.why})</span> : null}</>}</li>)}</ul>
        </div>
      ) : null}
      <Practice set={set} />
      <p className="tiny muted">Written for Lexivane. These are practice phrases, not official examination material, and using them does not guarantee a score.</p>
    </div>
  )
}

export default function Language({ param }) {
  const { s } = useStore()
  const ui = useUI()
  const set = FUNCTIONS.find((f) => f.id === param)
  const pathway = useMemo(() => pathwayFor(s.settings.goals), [s.settings.goals])
  if (set) return <Detail key={set.id} set={set} />
  if (!FUNCTIONS.length) return <div className="page"><Empty title="Language sets are not installed">The file src/data/functions.json is missing from this build.</Empty></div>
  const done = FUNCTIONS.filter((f) => ((s.practice[`language:${f.id}`] || {}).n || 0) >= DONE_AT).length
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Exam phrases</h1><p>Ready-made phrases for the jobs every test asks of you: comparing, giving reasons, describing a chart, writing a letter, gaining time while you think. Each set ends with a short check.</p></div>
        <span className="pill accent">{done} of {FUNCTIONS.length} practised</span>
      </div>
      {SKILLS.map(([id, name]) => {
        const sets = FUNCTIONS.filter((f) => (f.skill || 'general') === id)
        if (!sets.length) return null
        return (
          <div className="stack-s" key={id}>
            <h3>{name}</h3>
            <div className="card pad0 list">
              {sets.map((f) => {
                const p = s.practice[`language:${f.id}`]
                const mine = !f.module || !pathway.module || f.module === pathway.module
                return (
                  <button className="list-row" key={f.id} onClick={() => ui.go('language', f.id)}>
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 550 }}>{f.title}</div>
                      <div className="small muted trunc">{f.intro}</div>
                    </div>
                    {f.task ? <span className="pill hide-s">{taskName(f.task)}</span> : null}
                    {f.module ? <span className={`pill${mine ? '' : ' outline'} hide-s`}>{MODULE[f.module] || f.module}</span> : null}
                    <span className="small muted num hide-s">{f.items.length} phrases</span>
                    {p && p.n >= DONE_AT ? <span className="pill good"><Icon name="check" size={12} />Practised</span> : p ? <span className="pill">Started</span> : null}
                    <Icon name="right" size={14} />
                  </button>
                )
              })}
            </div>
          </div>
        )
      })}
      <div className="note">Practice material written for Lexivane. It is not taken from real examination papers, and Lexivane is not affiliated with any examination board.</div>
    </div>
  )
}
