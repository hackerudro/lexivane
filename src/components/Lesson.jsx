// A guided lesson for one word family: meet the family, study each word, see how to use it, then prove it.
import React, { useMemo, useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { lessonQuiz } from '../lib/exercises.js'
import { cap } from '../lib/util.js'
import { LIST_NAME } from '../lib/data.js'
import { Icon, useKey } from './ui.jsx'
import { WordDetail, MemberTable, UsageBlock, FamilyExtras } from './Word.jsx'
import { QuizRunner } from './Quiz.jsx'

export function Lesson({ fam, onExit, onDone }) {
  const { s, index, act } = useStore()
  const n = fam.members.length
  const steps = n + 3 // overview, each member, usage, check
  const [step, setStep] = useState(0)
  const [quizDone, setQuizDone] = useState(false)
  const base = fam.members.find((m) => m.role === 'base') || fam.members[0]
  const [mine, setMine] = useState('')
  const questions = useMemo(() => (step === steps - 1 ? lessonQuiz(fam, { index, s, showBengali: s.settings.showBengali }) : []), [step === steps - 1]) // eslint-disable-line react-hooks/exhaustive-deps

  const go = (d) => {
    const next = Math.max(0, Math.min(steps - 1, step + d))
    if (next === steps - 1) {
      if (mine.trim()) {
        const note = s.notes[base.key] || { sentences: [] }
        act.setNote(base.key, { sentences: [...(note.sentences || []), mine.trim()] })
        setMine('')
      }
      act.introduceFamily(fam) // the words now enter the review schedule
    }
    setStep(next)
    const el = document.querySelector('.content')
    if (el) el.scrollTop = 0
  }

  useKey((e, typing) => {
    if (typing || step === steps - 1) return
    if (e.key === 'ArrowRight') go(1)
    if (e.key === 'ArrowLeft') go(-1)
  }, [step, mine])

  const isCheck = step === steps - 1
  const member = step >= 1 && step <= n ? fam.members[step - 1] : null

  return (
    <div className="study" style={{ maxWidth: 820 }}>
      <div className="row between">
        <span className="small muted">Lesson · {cap(fam.base)} family · step {step + 1} of {steps}</span>
        <button className="btn sm ghost" onClick={onExit}>Leave lesson</button>
      </div>
      <div className="steps">{Array.from({ length: steps }, (_, i) => <span key={i} className={i <= step ? 'done' : ''} />)}</div>

      {step === 0 ? (
        <div className="card stack">
          <div className="row between">
            <h1>{fam.base}</h1>
            <span className="row" style={{ gap: 4 }}><span className="pill outline">{fam.level}</span>{fam.lists.slice(0, 3).map((l) => <span className="pill" key={l}>{LIST_NAME[l] || l}</span>)}</span>
          </div>
          {fam.relation ? <div className="note accent"><strong>How the words relate.</strong> {fam.relation}</div> : null}
          <MemberTable fam={fam} />
          <FamilyExtras fam={fam} />
        </div>
      ) : null}

      {member ? <div className="card"><WordDetail m={member} showFamily={false} /></div> : null}

      {step === n + 1 ? (
        <div className="card stack">
          <h2>When and how to use it</h2>
          <UsageBlock fam={fam} />
          <div className="stack-s">
            <h4>Make it yours</h4>
            <p className="muted small">Write one true sentence about your own life or work with any word from this family. Personal sentences are remembered much longer.</p>
            <textarea className="textarea" id="lesson-own" style={{ minHeight: 64 }} value={mine} onChange={(e) => setMine(e.target.value)} placeholder={`For example, a sentence with “${fam.members[n > 1 ? 1 : 0].word}”`} aria-label="Your own sentence" />
            <span className="tiny faint">Optional. It is saved in your notebook when you continue.</span>
          </div>
        </div>
      ) : null}

      {isCheck && !quizDone ? (
        <QuizRunner title="Lesson check" questions={questions} onExit={() => setQuizDone(true)} onDone={() => {}} doneLabel="Continue" />
      ) : null}

      {isCheck && quizDone ? (
        <div className="card stack">
          <h2>Family added to your review schedule</h2>
          <p className="muted">All {n} words of the “{fam.base}” family will come back for their first review in about 10 minutes, then after 1 day, 3 days, 7 days and so on. They are counted as mastered only after you recall them correctly over several weeks.</p>
          <div className="row"><button className="btn primary" onClick={onDone}>Continue</button></div>
        </div>
      ) : null}

      {!isCheck ? (
        <div className="row between">
          <button className="btn" onClick={() => go(-1)} disabled={step === 0}><Icon name="left" />Back</button>
          <div className="row">
            {step === 0 ? <button className="btn ghost" onClick={() => { act.introduceFamily(fam, { known: true }); onDone() }} title="Skips the lesson. The words still return for review in a week.">I already know this family</button> : null}
            <button className="btn primary" onClick={() => go(1)}>{step === n + 1 ? 'Check what I learned' : step === 0 ? 'Start with the first word' : 'Next'}<Icon name="right" /></button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
