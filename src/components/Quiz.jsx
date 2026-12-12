// Runs any list of questions: shows one at a time, checks the answer, always explains.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { check } from '../lib/exercises.js'
import { speak, ttsSupported } from '../lib/tts.js'
import { Icon, SpeakBtn, Bar, useKey, useUI } from './ui.jsx'

function Prompt({ q }) {
  if (q.listen || q.kind === 'slots') return null
  const cls = q.sentence || q.prompt.length > 28 ? 'q-prompt' : 'q-prompt word'
  return (
    <div className="stack-s">
      <div className="row"><span className={cls}>{q.prompt}</span>{q.showSpeak ? <SpeakBtn text={q.speak} /> : null}</div>
      {q.sub ? <span className={`muted${q.bnSub ? ' bn' : ''}`}>{q.sub}</span> : null}
    </div>
  )
}

export function QuizRunner({ questions, title, onExit, onDone, record = true, doneLabel = 'Finish', timeLimit = 0 }) {
  const { s, act } = useStore()
  const ui = useUI()
  const [i, setI] = useState(0)
  const [value, setValue] = useState('')
  const [slots, setSlots] = useState([])
  const [res, setRes] = useState(null)
  const [hint, setHint] = useState(false)
  const [results, setResults] = useState([])
  const [finished, setFinished] = useState(false)
  const inputRef = useRef(null)
  // optional time limit in seconds: when it runs out the test ends with the answers given so far
  const [left, setLeft] = useState(timeLimit)
  const [timedOut, setTimedOut] = useState(false)
  useEffect(() => {
    if (!timeLimit || finished) return undefined
    const end = Date.now() + left * 1000
    const id = setInterval(() => {
      const rest = Math.max(0, Math.round((end - Date.now()) / 1000))
      setLeft(rest)
      if (rest <= 0) { clearInterval(id); setTimedOut(true); setFinished(true); if (record) act.notePractice('timed', true); onDone && onDone(results) }
    }, 500)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeLimit, finished])
  const q = questions[i]
  const tts = { rate: s.settings.ttsRate, voiceURI: s.settings.ttsVoice }

  useEffect(() => {
    setValue(''); setSlots([]); setRes(null); setHint(false)
    if (q && q.listen) speak(q.speak, tts)
    const t = setTimeout(() => inputRef.current && inputRef.current.focus(), 30)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i, q && q.id])

  const submit = (v) => {
    if (res || !q) return
    const given = q.kind === 'slots' ? slots : v !== undefined ? v : value
    if (q.kind !== 'mc' && q.kind !== 'slots' && !String(given).trim()) return
    const r = check(q, given)
    setRes(r)
    setResults((list) => [...list, { q, ...r }])
    if (record) act.recordAnswer({ keys: q.keys, parts: q.kind === 'slots' ? q.slots.map((sl, k) => ({ keys: sl.keys, correct: r.slots[k] })) : q.kind === 'multi' ? q.targets.map((t, k) => ({ keys: [t.key], correct: r.found[k] })) : null, skill: q.skill, correct: r.correct, type: q.type, mode: q.mode, prompt: q.listen ? `Listening: ${q.answer}` : q.prompt, given: r.given, answer: q.answer })
  }
  const next = () => {
    if (i + 1 >= questions.length) { setFinished(true); if (timeLimit && record) act.notePractice('timed', true); onDone && onDone(results) }
    else setI(i + 1)
  }

  useKey((e, typing) => {
    if (finished || !q) return
    if (e.key === 'Enter') {
      if (res) { e.preventDefault(); next() }
      else if (q.kind === 'slots' || (typing && q.kind !== 'multi' && q.kind !== 'rewrite')) { e.preventDefault(); submit() }
      else if (typing && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit() }
      return
    }
    if (!typing && !res && q.kind === 'mc' && /^[1-9]$/.test(e.key)) {
      const o = q.options[Number(e.key) - 1]
      if (o !== undefined) submit(o)
    }
    if (!typing && e.key.toLowerCase() === 'r' && q.speak) speak(q.speak, tts)
  }, [q, res, value, slots, finished, i])

  const score = useMemo(() => results.filter((r) => r.correct).length, [results])

  if (!questions.length) {
    return (
      <div className="study"><div className="card empty"><h3>No questions could be made</h3>
        <p style={{ marginTop: 6 }}>This word set is too small for this exercise. Choose “Whole library” or study more families first.</p>
        <div style={{ marginTop: 14 }}><button className="btn primary" onClick={onExit}>Back</button></div></div></div>
    )
  }

  if (finished) {
    const wrong = results.filter((r) => !r.correct)
    const p = results.length ? Math.round((score / results.length) * 100) : 0
    return (
      <div className="study">
        <div className="card stack">
          <h2>{title}: result</h2>
          {timedOut ? <div className="note warn">Time is up. You answered {results.length} of {questions.length} questions; the result counts only those.</div> : null}
          <div className="row" style={{ gap: 18 }}>
            <span className="tile"><span className="big">{score}/{results.length}</span><span className="cap">correct</span></span>
            <span className="tile"><span className="big">{p}%</span><span className="cap">accuracy</span></span>
          </div>
          <Bar value={p} tone={p >= 80 ? 'good' : ''} />
          <p className="muted">{wrong.length ? 'The words you missed will come back sooner in your reviews. Read the explanations below once more.' : 'Everything correct. These words stay on their normal review schedule.'}</p>
          <div className="row"><button className="btn primary" onClick={onExit}>{doneLabel}</button></div>
        </div>
        {wrong.map((r, k) => (
          <div className="card stack-s" key={k}>
            <span className="pill bad">{r.q.type}</span>
            <p style={{ fontWeight: 600 }}>{r.q.listen ? `Listening: “${r.q.answer}”` : r.q.prompt}</p>
            <p className="small">Your answer: <span style={{ color: 'var(--bad)' }}>{r.given || '(empty)'}</span> · Correct: <strong>{r.q.answer}</strong></p>
            <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>{r.q.explain.map((l, j) => <li key={j}>{l}</li>)}</ul>
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className="study">
      <div className="row between">
        <span className="small muted">{title} · question {i + 1} of {questions.length}{q.level ? ` · level ${q.level}` : ''}</span>
        {timeLimit ? <span className={`small num${left <= 30 ? '' : ' muted'}`} role="timer" aria-label="Time left" style={left <= 30 ? { color: 'var(--bad)', fontWeight: 600 } : null}>{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span> : null}
        <button className="btn sm ghost" onClick={onExit}>Stop</button>
      </div>
      <Bar value={i + (res ? 1 : 0)} max={questions.length} />

      <div className="card stack">
        <div className="row between"><h4>{q.title}</h4><span className="pill">{q.type}</span></div>
        <Prompt q={q} />

        {q.listen ? (
          <div className="stack-s">
            <div className="row">
              <button className="btn lg primary" onClick={() => { if (!speak(q.speak, tts)) ui.toast('Speech is not available in this browser.') }}><Icon name="volume" size={22} />{q.mode === 'numbers' ? 'Play' : 'Play the word'} <kbd>R</kbd></button>
              <button className="btn" onClick={() => speak(q.speak, { ...tts, rate: 0.6 })}>Play slowly</button>
            </div>
            {!ttsSupported ? <div className="note warn">This browser cannot speak. Use this pronunciation guide instead: <strong>{q.fallback}</strong></div> : null}
          </div>
        ) : null}

        {q.kind === 'mc' ? (
          <div className="opts">
            {q.options.map((o, k) => {
              let cls = 'opt'
              if (res) { if (o === q.answer) cls += ' right'; else if (o === res.given) cls += ' wrong' }
              return <button key={o} className={cls} disabled={!!res} onClick={() => submit(o)}><kbd>{k + 1}</kbd><span>{o}</span></button>
            })}
          </div>
        ) : null}

        {q.kind === 'type' ? (
          <div className="stack-s">
            <input ref={inputRef} id="quiz-answer" className="input big" value={value} disabled={!!res} onChange={(e) => setValue(e.target.value)} placeholder="Type your answer" autoComplete="off" autoCapitalize="off" spellCheck={false} aria-label="Your answer" />
            {!res && q.hint ? (hint ? <span className="small muted">Hint: {q.hint}</span> : <button className="btn sm ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setHint(true)}>Show a hint</button>) : null}
          </div>
        ) : null}

        {q.kind === 'slots' ? (
          <div className="stack-s">
            <div className="slot"><span className="label">{q.given.label}</span><strong>{q.given.word}</strong></div>
            {q.slots.map((sl, k) => (
              <div className="slot" key={sl.label}>
                <label className="label" htmlFor={`slot-${k}`}>{sl.label}</label>
                <div className="row" style={{ flexWrap: 'nowrap' }}>
                  <input ref={k === 0 ? inputRef : null} id={`slot-${k}`} className="input" disabled={!!res} value={slots[k] || ''} autoComplete="off" autoCapitalize="off" spellCheck={false}
                    onChange={(e) => { const a = slots.slice(); a[k] = e.target.value; setSlots(a) }} />
                  {res ? <span className={`pill ${res.slots[k] ? 'good' : 'bad'}`}>{res.slots[k] ? 'correct' : sl.show}</span> : null}
                </div>
              </div>
            ))}
          </div>
        ) : null}

        {q.kind === 'multi' || q.kind === 'rewrite' ? (
          <div className="stack-s">
            <textarea ref={inputRef} id="quiz-text" className="textarea" value={value} disabled={!!res} onChange={(e) => setValue(e.target.value)} spellCheck={q.kind === 'rewrite'}
              placeholder={q.kind === 'multi' ? 'Type the words, separated by commas' : 'Write your improved sentence'} aria-label="Your answer" />
            <span className="tiny faint">Press <kbd>Ctrl</kbd> + <kbd>Enter</kbd> to check.</span>
          </div>
        ) : null}

        {!res && q.kind !== 'mc' ? <div className="row"><button className="btn primary" onClick={() => submit()}>Check answer <kbd>Enter</kbd></button></div> : null}

        {res ? (
          <div className={`result ${res.correct ? 'ok' : 'no'}`} role="status">
            <span className="verdict"><Icon name={res.correct ? 'check' : 'x'} />
              {q.kind === 'multi' ? `You remembered ${res.hit} of ${q.targets.length}.` : res.correct ? (q.selfCheck ? 'Good: you used the target vocabulary.' : 'Correct') : (q.selfCheck ? 'The target vocabulary is missing.' : 'Not quite')}
            </span>
            {q.kind === 'multi' ? (
              <div className="row" style={{ gap: 6 }}>
                {q.targets.map((t, k) => <span key={t.word} className={`pill ${res.found[k] ? 'good' : 'bad'}`}>{t.word} ({t.pos})</span>)}
                {res.extra.map((w) => <span key={w} className="pill warn">{w}: not in this family</span>)}
              </div>
            ) : (!res.correct || q.selfCheck) ? <p>{q.selfCheck ? 'Model answer' : 'Correct answer'}: <strong>{q.answer}</strong> {q.kind !== 'rewrite' ? <SpeakBtn text={q.answer} /> : null}</p> : null}
            {q.selfCheck ? <p className="small">The app only checks that you used the target word. Compare your sentence with the model to judge grammar and naturalness yourself.</p> : null}
            {q.full ? <p className="sentence">{q.full} <SpeakBtn text={q.full} /></p> : null}
            <ul>{q.explain.map((l, k) => <li key={k}>{l}</li>)}</ul>
          </div>
        ) : null}

        {res ? <div className="row"><button className="btn primary" onClick={next} autoFocus>{i + 1 >= questions.length ? 'See result' : 'Next question'} <kbd>Enter</kbd></button></div> : null}
      </div>
    </div>
  )
}
