// Reading Lab: short original passages that use library words in context, each with
// questions. A result is stored only when the learner answers the questions.
import React, { useMemo, useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { READINGS, surfaces } from '../lib/data.js'
import { cap, escRe, fmtDate } from '../lib/util.js'
import { pathwayFor } from '../lib/pathway.js'
import { Icon, Empty, Seg, useUI } from '../components/ui.jsx'
import { StatusPill, LevelPill } from '../components/Word.jsx'

// Split a paragraph into plain text and target-word hits (longest form first, whole words only).
function markTargets(text, targets) {
  const forms = []
  for (const m of targets) for (const f of surfaces(m)) forms.push([f.toLowerCase(), m.key])
  if (!forms.length) return [text]
  forms.sort((a, b) => b[0].length - a[0].length)
  const keyOf = new Map(forms.map(([f, k]) => [f, k]).reverse())
  const re = new RegExp(`(?<![A-Za-z])(${[...new Set(forms.map(([f]) => f))].map(escRe).join('|')})(?![A-Za-z])`, 'gi')
  const out = []
  let last = 0
  for (const hit of text.matchAll(re)) {
    if (hit.index > last) out.push(text.slice(last, hit.index))
    out.push({ text: hit[0], key: keyOf.get(hit[0].toLowerCase()) })
    last = hit.index + hit[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

function Passage({ r, onBack }) {
  const { s, index, act } = useStore()
  const ui = useUI()
  const targets = useMemo(() => r.targets.map((k) => index.byKey[k]).filter(Boolean), [r, index])
  const [answers, setAnswers] = useState({})
  const [checked, setChecked] = useState(false)
  const total = r.questions.length
  const score = r.questions.filter((q, i) => answers[i] === q.answer).length
  const prev = s.reading[r.id]
  const words = r.text.join(' ').split(/\s+/).length
  const submit = () => { setChecked(true); act.setReading(r.id, { score, total }) }
  return (
    <div className="page narrow">
      <nav className="crumbs" aria-label="Breadcrumb"><button onClick={onBack}>Reading</button><span aria-hidden="true">/</span><span>{r.title}</span></nav>
      <div className="page-head">
        <div>
          <h1>{r.title}</h1>
          <div className="row" style={{ gap: 6, marginTop: 8 }}><LevelPill level={r.level} /><span className="pill">{cap(r.topic)}</span><span className="small muted">{words} words · {targets.length} library words</span>{prev ? <span className="small muted">· last result {prev.score}/{prev.total} on {fmtDate(prev.t)}</span> : null}</div>
        </div>
      </div>
      <article className="reading read def" style={{ fontSize: '1.125rem' }}>
        {r.text.map((p, i) => <p key={i}>{markTargets(p, targets).map((part, j) => (typeof part === 'string' ? part : <button key={j} className="tw" onClick={() => ui.openWord(part.key)}>{part.text}</button>))}</p>)}
      </article>
      <p className="small muted">Underlined words are in your library: select one to open its entry. The passage was written for Lexivane; it is not taken from an exam or a published source.</p>

      <div className="stack">
        <h2>Questions</h2>
        {r.questions.map((q, i) => (
          <fieldset className="card stack-s" key={i} style={{ margin: 0 }}>
            <legend className="sr-only">Question {i + 1}</legend>
            <div className="row between" style={{ alignItems: 'flex-start' }}><p style={{ fontWeight: 550 }}>{i + 1}. {q.q}</p><span className="pill">{q.kind === 'comprehension' ? 'Understanding' : q.kind === 'inference' ? 'Inference' : 'Vocabulary'}</span></div>
            <div className="opts">
              {q.options.map((o, k) => {
                let cls = 'opt'
                if (checked) { if (k === q.answer) cls += ' right'; else if (answers[i] === k) cls += ' wrong' }
                else if (answers[i] === k) cls += ' right'
                return <button type="button" key={k} className={cls} style={!checked && answers[i] === k ? { borderColor: 'var(--accent)', background: 'var(--accent-soft)' } : null} aria-pressed={answers[i] === k} disabled={checked} onClick={() => setAnswers({ ...answers, [i]: k })}><kbd>{'ABCD'[k]}</kbd><span>{o}</span></button>
              })}
            </div>
            {checked ? <div className={`result ${answers[i] === q.answer ? 'ok' : 'no'}`}><span className="verdict"><Icon name={answers[i] === q.answer ? 'check' : 'x'} size={15} />{answers[i] === q.answer ? 'Correct' : `Correct answer: ${'ABCD'[q.answer]}`}</span><p className="small">{q.why}</p></div> : null}
          </fieldset>
        ))}
        {checked ? (
          <div className="card row between" role="status"><div><strong>{score} of {total} correct.</strong> <span className="muted">Saved to your reading record.</span></div><div className="row"><button className="btn" onClick={() => { setAnswers({}); setChecked(false) }}>Try again</button><button className="btn primary" onClick={onBack}>More passages</button></div></div>
        ) : (
          <div className="row"><button className="btn primary" disabled={Object.keys(answers).length < total} onClick={submit}>Check my answers</button><span className="small muted">{Object.keys(answers).length} of {total} answered</span></div>
        )}
      </div>

      <div className="stack-s">
        <h2>Library words in this passage</h2>
        <div className="card pad0 list">
          {targets.map((m) => (
            <button className="list-row" key={m.key} onClick={() => ui.openWord(m.key)}>
              <strong>{m.word}</strong><span className="small muted">{m.pos}</span><span className="grow small muted trunc">{m.def}</span><StatusPill wkey={m.key} />
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

export default function ReadingLab({ param }) {
  const { s } = useStore()
  const ui = useUI()
  const [level, setLevel] = useState('all')
  const open = READINGS.find((r) => r.id === param)
  if (open) return <Passage key={open.id} r={open} onBack={() => ui.go('reading')} />
  if (!READINGS.length) return <div className="page"><Empty title="No reading passages are installed">Passages are stored in src/data/readings.json.</Empty></div>
  const levels = [...new Set(READINGS.map((r) => r.level))].sort()
  // Passages at the pathway's reading levels are listed first; the others stay available below them.
  const pathway = s.settings.goals ? pathwayFor(s.settings.goals) : null
  const mine = (r) => !!pathway && pathway.reading.includes(r.level)
  const rows = READINGS.filter((r) => level === 'all' || r.level === level).sort((a, b) => (mine(a) ? 0 : 1) - (mine(b) ? 0 : 1))
  const done = READINGS.filter((r) => s.reading[r.id]).length
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Reading</h1><p>Short original passages that use library words in context, each followed by questions. {done} of {READINGS.length} finished.</p></div>
        <Seg label="Level" value={level} onChange={setLevel} options={[{ id: 'all', name: 'All' }, ...levels.map((l) => ({ id: l, name: l }))]} />
      </div>
      <div className="card pad0 list">
        {rows.map((r) => {
          const res = s.reading[r.id]
          return (
            <button className="list-row" key={r.id} onClick={() => ui.go('reading', r.id)}>
              <div className="grow" style={{ minWidth: 0 }}><div style={{ fontWeight: 550 }}>{r.title}</div><div className="small muted">{cap(r.topic)} · {r.text.join(' ').split(/\s+/).length} words · {r.questions.length} questions · {r.targets.length} library words</div></div>
              {mine(r) ? <span className="pill accent hide-s">Your pathway</span> : null}
              <span className="small muted" title="Estimated level">{r.level} est.</span>
              <span className="small num" style={{ width: 84, textAlign: 'end', color: res ? 'var(--ink)' : 'var(--ink-3)' }}>{res ? `${res.score}/${res.total}` : 'Not read'}</span>
              <span className="fam-go" aria-hidden="true"><Icon name="right" size={14} /></span>
            </button>
          )
        })}
      </div>
      <p className="small muted">Levels are editorial estimates. A passage counts as finished when you have answered its questions; opening it does not.</p>
    </div>
  )
}
