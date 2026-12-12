import React, { useMemo, useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { newQueue, familyProgress } from '../lib/stats.js'
import { buildQuiz } from '../lib/exercises.js'
import { dayKey, cap, startOfDay } from '../lib/util.js'
import { pathwayFor, mixFor } from '../lib/pathway.js'
import { Icon, Bar, Empty, useUI } from '../components/ui.jsx'
import { Lesson } from '../components/Lesson.jsx'
import { ReviewSession } from '../components/Review.jsx'
import { QuizRunner } from '../components/Quiz.jsx'

export default function Today({ stats, lessonId }) {
  const { s, index, act } = useStore()
  const ui = useUI()
  const [mode, setMode] = useState(null) // 'review' | 'practice'
  const [session, setSession] = useState(null)
  const queue = useMemo(() => newQueue(s, index), [s, index, stats.famIntroduced]) // eslint-disable-line react-hooks/exhaustive-deps

  const lessonFam = lessonId ? index.famById[lessonId] : null
  if (lessonFam) return <div className="page"><Lesson key={lessonFam.id} fam={lessonFam} onExit={() => ui.go('today')} onDone={() => ui.go('today')} /></div>

  if (mode === 'review' && session) return <div className="page"><ReviewSession items={session} title="Today's reviews" onExit={() => { setMode(null); setSession(null) }} /></div>
  if (mode === 'practice' && session) return <div className="page"><QuizRunner title="Today's practice" questions={session} onExit={() => { setMode(null); setSession(null) }} /></div>

  const todayStart = startOfDay()
  const todaysFams = index.families.filter((f) => s.families[f.id] && s.families[f.id].introduced >= todayStart)
  const todaysWords = todaysFams.flatMap((f) => f.members)
  const next = queue.slice(0, Math.max(stats.plan.newLeft, 0))
  const extra = queue.slice(next.length, next.length + 6)

  const startReview = () => { setSession(stats.due.map((key) => ({ key, dir: 'word' }))); setMode('review') }
  const startPractice = () => {
    const pool = todaysWords.length >= 3 ? todaysWords : index.words.filter((w) => s.words[w.key])
    setSession(buildQuiz('mixed', { index, s, pool, n: 10, showBengali: s.settings.showBengali, recipe: s.settings.goals ? mixFor(pathwayFor(s.settings.goals)) : undefined }))
    setMode('practice')
  }

  const steps = [stats.due.length === 0 && stats.introduced > 0, stats.plan.newLeft === 0 && stats.plan.newTarget > 0, (s.log[dayKey()] || {}).ex >= 5]
  const done = steps.filter(Boolean).length

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Today's plan</h1><p>Review first, then learn new families, then practise. About {stats.plan.estMinutes} minutes are left in today's plan (your limit is {s.settings.plan.dailyMinutes}).</p></div>
        <span className="pill accent">{done} of 3 steps done</span>
      </div>

      {stats.plan.reasons.map((r) => <div className="note warn" key={r}>{r}</div>)}

      <div className="card stack">
        <div className="row between">
          <div><h4>Step 1</h4><h2>Review what is due</h2></div>
          {steps[0] ? <span className="pill good"><Icon name="check" size={13} />Done</span> : <span className="pill warn">{stats.due.length} due{stats.overdue ? ` · ${stats.overdue} overdue` : ''}</span>}
        </div>
        <p className="muted">{stats.due.length ? 'Reviews come first. A word reviewed on time needs far less work than a word learned twice.' : stats.introduced ? 'No word is due right now. New words return 10 minutes after their lesson.' : 'You have no words yet. Start with step 2.'}</p>
        <div className="row"><button className="btn primary" disabled={!stats.due.length} onClick={startReview}><Icon name="cards" />Start {stats.due.length || ''} review{stats.due.length === 1 ? '' : 's'}</button></div>
      </div>

      <div className="card stack">
        <div className="row between">
          <div><h4>Step 2</h4><h2>Learn new word families</h2></div>
          <span className={`pill ${steps[1] ? 'good' : 'accent'}`}>{stats.today.newFam} of {stats.plan.newTarget} today</span>
        </div>
        <Bar value={stats.today.newFam} max={Math.max(1, stats.plan.newTarget)} tone={steps[1] ? 'good' : ''} />
        {stats.plan.newTarget !== stats.plan.baseNew ? <p className="small muted">Your plan says {stats.plan.baseNew} per day. Today's number was adjusted to {stats.plan.newTarget} from your accuracy, overdue reviews and study time.</p> : null}
        {next.length ? (
          <div className="stack-s">
            {next.map((f, i) => (
              <div className="row between" key={f.id} style={{ padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
                <div className="grow"><strong>{cap(f.base)}</strong> <span className="pill outline">{f.level}</span><div className="small muted">{f.members.map((m) => m.word).join(' · ')}</div></div>
                <div className="row">
                  <button className="btn sm ghost" onClick={() => { act.introduceFamily(f, { known: true }); ui.toast(`“${f.base}” marked as known. It returns for review in about a week.`) }}>I know this</button>
                  <button className={`btn sm ${i === 0 ? 'primary' : ''}`} onClick={() => ui.go('lesson', f.id)}>Start lesson</button>
                </div>
              </div>
            ))}
          </div>
        ) : queue.length ? (
          <p className="muted">{stats.plan.newTarget === 0 ? 'New families are paused until the overdue reviews are cleared.' : "Today's new families are complete. You can still add more below."}</p>
        ) : <p className="muted">You have introduced every family in the library. Import more vocabulary in Settings, or keep reviewing.</p>}
        {!next.length && extra.length && stats.plan.newTarget > 0 ? (
          <div className="stack-s">
            <h4>Optional extra families</h4>
            <div className="row" style={{ gap: 6 }}>{extra.map((f) => <button key={f.id} className="chip" onClick={() => ui.go('lesson', f.id)}>{f.base}</button>)}</div>
          </div>
        ) : null}
      </div>

      <div className="card stack">
        <div className="row between">
          <div><h4>Step 3</h4><h2>Practise actively</h2></div>
          {steps[2] ? <span className="pill good"><Icon name="check" size={13} />Done</span> : <span className="pill">10 mixed questions</span>}
        </div>
        <p className="muted">{todaysWords.length >= 3 ? `A mixed test on today's ${todaysWords.length} new words: meaning, word forms, spelling and context.` : 'A mixed test on the words you have studied so far.'}</p>
        <div className="row">
          <button className="btn primary" disabled={!stats.introduced} onClick={startPractice}><Icon name="tests" />Start practice</button>
          <button className="btn" onClick={() => ui.go('tests')}>Choose another exercise</button>
        </div>
      </div>

      {todaysFams.length ? (
        <div className="card stack-s">
          <h3>Learned today</h3>
          <div className="row" style={{ gap: 6 }}>{todaysFams.map((f) => <button key={f.id} className="chip" onClick={() => ui.go('family', f.id)}>{f.base}{familyProgress(f, s).known ? <span className="pill">known</span> : null}</button>)}</div>
        </div>
      ) : null}
      {!index.families.length ? <Empty title="The library is empty">Import vocabulary in Settings.</Empty> : null}
    </div>
  )
}
