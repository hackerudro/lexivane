import React, { useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { buildQuiz, getPool } from '../lib/exercises.js'
import { humanInterval, relDue, MIN, fmtDate } from '../lib/util.js'
import { INTENSITY, wordScore } from '../lib/srs.js'
import { Icon, Tile, Empty, useUI } from '../components/ui.jsx'
import { BarChart, ChartCard } from '../components/charts.jsx'
import { ReviewSession } from '../components/Review.jsx'
import { QuizRunner } from '../components/Quiz.jsx'
import { StatusPill } from '../components/Word.jsx'

export default function Revision({ stats }) {
  const { s, index } = useStore()
  const ui = useUI()
  const [run, setRun] = useState(null)
  const now = Date.now()

  if (run && run.kind === 'cards') return <div className="page"><ReviewSession items={run.items} title={run.title} onExit={() => setRun(null)} /></div>
  if (run && run.kind === 'quiz') return <div className="page"><QuizRunner questions={run.questions} title={run.title} onExit={() => setRun(null)} /></div>

  const cards = (keys, title, dir = 'word') => setRun({ kind: 'cards', title, items: keys.map((key) => ({ key, dir })) })
  const overdueKeys = stats.due.filter((k) => s.words[k].due <= now - 86400000)
  const hard = stats.difficult.map((d) => d.key)
  const soon = Object.entries(s.words).filter(([k, c]) => index.byKey[k] && c.due > now).sort((a, b) => a[1].due - b[1].due).slice(0, 12)
  const mistakeWords = getPool('mistakes', { index, s })
  const ladder = s.settings.intervals
  const stageNames = ladder.slice(0, 7).map((m) => humanInterval(m * MIN))

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Review</h1><p>Spaced repetition brings each word back just before you would forget it. Forgotten words return quickly; well-known words wait longer.</p></div>
        <button className="btn primary lg" disabled={!stats.due.length} onClick={() => cards(stats.due, 'Due reviews')}><Icon name="revision" />Review {stats.due.length} due word{stats.due.length === 1 ? '' : 's'}</button>
      </div>

      <div className="grid g4">
        <Tile label="Due now" value={stats.due.length} sub={stats.overdue ? `${stats.overdue} more than a day late` : 'nothing is late'} tone={stats.overdue ? 'bad' : undefined} />
        <Tile label="In your schedule" value={stats.introduced} sub="unique words" />
        <Tile label="Accuracy, 7 days" value={stats.acc7 === null ? 'n/a' : `${stats.acc7}%`} sub="reviews and exercises" />
        <Tile label="Mastered" value={stats.mastered} sub="reached the 30-day step" tone="good" />
      </div>

      {!stats.introduced ? <Empty title="No words to review yet" action={<button className="btn primary" onClick={() => ui.go('today')}>Learn your first family</button>}>Words enter the schedule after their lesson. The first review comes 10 minutes later.</Empty> : null}

      {stats.introduced ? (
        <>
          <div className="grid g2">
            <div className="card stack">
              <h3>Focused sessions</h3>
              <div className="row between"><span className="grow"><strong>Overdue first</strong><br /><span className="small muted">Words more than one day late.</span></span><button className="btn sm" disabled={!overdueKeys.length} onClick={() => cards(overdueKeys, 'Overdue words')}>{overdueKeys.length} cards</button></div>
              <div className="row between"><span className="grow"><strong>Difficult words</strong><br /><span className="small muted">Most often forgotten or answered wrongly.</span></span><button className="btn sm" disabled={!hard.length} onClick={() => cards(hard, 'Difficult words')}>{hard.length} cards</button></div>
              <div className="row between"><span className="grow"><strong>Active recall of due words</strong><br /><span className="small muted">Read the definition, produce the word.</span></span><button className="btn sm" disabled={!stats.due.length} onClick={() => cards(stats.due, 'Active recall', 'def')}>{stats.due.length} cards</button></div>
              <div className="row between"><span className="grow"><strong>Previously incorrect answers</strong><br /><span className="small muted">A mixed test on words from your mistake list.</span></span><button className="btn sm" disabled={mistakeWords.length < 2} onClick={() => setRun({ kind: 'quiz', title: 'Mistake review', questions: buildQuiz('mixed', { index, s, pool: mistakeWords, n: 10, showBengali: s.settings.showBengali }) })}>{mistakeWords.length} words</button></div>
            </div>
            <ChartCard title="Reviews ahead" sub="How many words fall due on each of the next 14 days" columns={['Day', 'Words due']} rows={stats.forecast.map((d, i) => [i === 0 ? 'Today' : fmtDate(d.t, { day: 'numeric', month: 'short' }), d.n])}>
              <BarChart data={stats.forecast.map((d, i) => ({ label: i === 0 ? 'Now' : String(new Date(d.t).getDate()), value: d.n, tip: `${i === 0 ? 'Due now or today' : fmtDate(d.t, { weekday: 'short', day: 'numeric', month: 'short' })}: ${d.n} words` }))} color="var(--series-3)" />
            </ChartCard>
          </div>

          <div className="grid g2">
            <ChartCard title="Where your words are on the ladder" sub="Each correct review moves a word one step to a longer interval"
              columns={['Next interval', 'Words']} rows={stats.byStage.map((n, i) => [i === 6 ? `${stageNames[6] || '60 days'} or longer` : stageNames[i], n])}>
              <BarChart data={stats.byStage.map((n, i) => ({ label: (stageNames[i] || '').replace(' days', 'd').replace(' day', 'd').replace(' min', 'm').replace(' months', 'mo').replace(' month', 'mo') + (i === 6 ? '+' : ''), value: n, tip: `Next interval ${stageNames[i]}${i === 6 ? ' or longer' : ''}: ${n} words` }))} />
            </ChartCard>
            <div className="card stack-s">
              <h3>Your review schedule</h3>
              <p className="small muted">After the first lesson, a word returns after: {ladder.map((m) => humanInterval(m * MIN)).join(' → ')}.</p>
              <table><tbody>
                <tr><td><span className="pill bad">Forgot</span></td><td className="small">Back to the first step. You see it again in {humanInterval(ladder[0] * MIN)}.</td></tr>
                <tr><td><span className="pill warn">Difficult</span></td><td className="small">Stays on the same step and returns in half the time.</td></tr>
                <tr><td><span className="pill good">Good</span></td><td className="small">Moves one step up.</td></tr>
                <tr><td><span className="pill accent">Easy</span></td><td className="small">Moves two steps up.</td></tr>
              </tbody></table>
              <p className="small muted">Review intensity: <strong>{INTENSITY[s.settings.plan.intensity].name}</strong>. Change the intervals in <button className="btn sm ghost" onClick={() => ui.go('prefs')}>Settings</button></p>
            </div>
          </div>

          <div className="card stack-s">
            <h3>Coming up next</h3>
            {soon.length ? (
              <div className="table-wrap"><table>
                <thead><tr><th>Word</th><th>Status</th><th className="n">Mastery</th><th className="n">Due</th></tr></thead>
                <tbody>{soon.map(([k, c]) => (
                  <tr key={k} className="click" onClick={() => ui.openWord(k)}><td><strong>{index.byKey[k].word}</strong> <span className="faint small">{index.byKey[k].pos}</span></td><td><StatusPill wkey={k} /></td><td className="n">{wordScore(c)}%</td><td className="n">{relDue(c.due, now)}</td></tr>
                ))}</tbody>
              </table></div>
            ) : <p className="muted small">Everything in your schedule is due now.</p>}
          </div>
        </>
      ) : null}
    </div>
  )
}
