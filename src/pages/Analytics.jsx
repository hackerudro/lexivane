import React, { useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { LISTS } from '../lib/data.js'
import { lastDays, familyProgress } from '../lib/stats.js'
import { isMastered, STAGES, STAGE_LABEL } from '../lib/srs.js'
import { fmtDate, pct, DAY, startOfDay } from '../lib/util.js'
import { Tile, Bar, Empty, useUI } from '../components/ui.jsx'
import { BarChart, LineChart, ChartCard, Ring, Heat } from '../components/charts.jsx'

export default function Analytics({ stats }) {
  const { s, index } = useStore()
  const ui = useUI()
  const [range, setRange] = useState(30)
  const days = lastDays(s, range)
  const short = (t) => fmtDate(t, { day: 'numeric', month: 'short' })

  // cumulative totals, walking backwards from today's real totals
  let intro = stats.introduced
  let mast = stats.mastered
  const cumIntro = []
  const cumMast = []
  for (let i = days.length - 1; i >= 0; i--) {
    cumIntro[i] = Math.max(0, intro)
    cumMast[i] = Math.max(0, mast)
    intro -= days[i].newWords
    mast -= days[i].mastered
  }

  // weekly accuracy = retention
  const weeks = []
  const nWeeks = Math.ceil(range / 7)
  const all = lastDays(s, nWeeks * 7)
  for (let w = 0; w < nWeeks; w++) {
    const chunk = all.slice(w * 7, w * 7 + 7)
    const n = chunk.reduce((a, d) => a + d.reviews + d.ex, 0)
    const ok = chunk.reduce((a, d) => a + d.correct + d.exOk, 0)
    weeks.push({ label: short(chunk[0].t), n, acc: n ? Math.round((ok / n) * 100) : null })
  }
  let lastAcc = 0
  const accSeries = weeks.map((w) => { if (w.acc !== null) lastAcc = w.acc; return w.acc === null ? lastAcc : w.acc })

  // months
  const months = []
  const now = new Date()
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    const entries = Object.entries(s.log).filter(([k]) => k.startsWith(key)).map(([, v]) => v)
    months.push({
      label: d.toLocaleDateString(undefined, { month: 'short' }),
      newWords: entries.reduce((a, e) => a + (e.newWords || 0), 0),
      newFam: entries.reduce((a, e) => a + (e.newFam || 0), 0),
      answers: entries.reduce((a, e) => a + (e.reviews || 0) + (e.ex || 0), 0),
      mastered: entries.reduce((a, e) => a + (e.mastered || 0), 0),
      days: entries.filter((e) => e.reviews || e.ex || e.newFam).length,
    })
  }

  const heat = lastDays(s, 18 * 7 - (6 - new Date().getDay())).map((d) => ({ key: d.key, value: d.reviews + d.ex }))
  // pad the start so that columns are whole weeks (Sunday first)
  const pad = new Date(startOfDay() - (heat.length - 1) * DAY).getDay()
  const heatDays = [...Array.from({ length: pad }, (_, i) => ({ key: `pad${i}`, value: 0 })), ...heat]

  const cats = LISTS.map((l) => {
    const fams = index.families.filter((f) => f.lists.includes(l.id))
    const words = [...new Set(fams.flatMap((f) => f.keys))]
    return { ...l, fams: fams.length, famDone: fams.filter((f) => familyProgress(f, s).introduced).length, words: words.length, intro: words.filter((k) => s.words[k]).length, mastered: words.filter((k) => isMastered(s.words[k])).length }
  }).filter((c) => c.fams)

  const labelEvery = range <= 30 ? 5 : 15

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Progress</h1><p>How much you have met, how much you can recall, and how much you can really use.</p></div>
        <div className="row">{[30, 90, 180].map((r) => <button key={r} className={`chip${range === r ? ' on' : ''}`} onClick={() => setRange(r)}>{r} days</button>)}</div>
      </div>

      {!stats.introduced ? <Empty title="No data yet" action={<button className="btn primary" onClick={() => ui.go('today')}>Start learning</button>}>Charts appear after your first lesson and review.</Empty> : null}

      <div className="grid g4">
        <Tile label="Words introduced" value={stats.introduced} sub={`of ${stats.totalWords} unique words`} />
        <Tile label="Recalled correctly" value={stats.recalled} sub={`${pct(stats.recalled, stats.introduced)}% of introduced`} />
        <Tile label="Mastered" value={stats.mastered} sub={`${pct(stats.mastered, stats.introduced)}% of introduced`} tone="good" />
        <Tile label="Families mastered" value={stats.famMastered} sub={`of ${stats.famIntroduced} studied`} />
      </div>

      <div className="grid g2">
        <ChartCard title="Learning progress" sub="Total unique words introduced and mastered" columns={['Day', 'Introduced', 'Mastered']} rows={days.map((d, i) => [short(d.t), cumIntro[i], cumMast[i]])}>
          <LineChart labels={days.map((d) => short(d.t))} labelEvery={labelEvery} series={[{ name: 'Introduced', color: 'var(--series-1)', values: cumIntro }, { name: 'Mastered', color: 'var(--series-3)', values: cumMast }]} />
        </ChartCard>
        <ChartCard title="Retention" sub="Share of correct answers per week (reviews and exercises)" columns={['Week starting', 'Answers', 'Accuracy']} rows={weeks.map((w) => [w.label, w.n, w.acc === null ? '—' : `${w.acc}%`])}>
          <LineChart labels={weeks.map((w) => w.label)} labelEvery={Math.max(1, Math.ceil(weeks.length / 6))} max={100} unit="%" series={[{ name: 'Accuracy', color: 'var(--series-1)', values: accSeries }]} />
        </ChartCard>
      </div>

      <div className="grid g2">
        <ChartCard title="Daily work" sub={`Answers per day, last ${range} days`} columns={['Day', 'Answers', 'Correct', 'New words']} rows={days.map((d) => [short(d.t), d.reviews + d.ex, d.correct + d.exOk, d.newWords])}>
          <BarChart data={days.map((d) => ({ label: short(d.t), value: d.reviews + d.ex, tip: `${short(d.t)}: ${d.reviews + d.ex} answers, ${d.newWords} new words` }))} labelEvery={labelEvery} />
        </ChartCard>
        <ChartCard title="Monthly progress" sub="New words introduced each month" columns={['Month', 'New words', 'New families', 'Mastered', 'Answers', 'Active days']} rows={months.map((m) => [m.label, m.newWords, m.newFam, m.mastered, m.answers, m.days])}>
          <BarChart data={months.map((m) => ({ label: m.label, value: m.newWords, tip: `${m.label}: ${m.newWords} new words, ${m.mastered} mastered, ${m.days} active days` }))} color="var(--series-2)" />
        </ChartCard>
      </div>

      <div className="grid g3">
        <div className="card stack">
          <h3>Understanding and using</h3>
          <div className="ring-wrap"><Ring value={stats.recog.pct} color="var(--series-1)" label="Understanding" /><div><strong>Words you understand</strong><p className="small muted">{stats.recog.ok} words · average score {stats.recog.avg}%</p></div></div>
          <div className="ring-wrap"><Ring value={stats.prod.pct} color="var(--series-2)" label="Using" /><div><strong>Words you can use</strong><p className="small muted">{stats.prod.ok} words · average score {stats.prod.avg}%</p></div></div>
          <p className="tiny faint">A word counts when its skill score reaches 70%, which takes several correct answers in a row. Most learners understand far more words than they can use; exercises where you type the word close the gap.</p>
        </div>
        <div className="card stack">
          <h3>Mastery stages of studied words</h3>
          {STAGES.map((k) => (
            <div className="stack-s" key={k}><div className="row between small"><span>{STAGE_LABEL[k]}</span><span className="num">{stats.stages[k]}</span></div><Bar value={stats.stages[k]} max={Math.max(1, stats.introduced)} /></div>
          ))}
        </div>
        <div className="card stack">
          <h3>Consistency</h3>
          <div className="row" style={{ gap: 18 }}><span className="tile"><span className="big">{stats.streak.current}</span><span className="cap">day streak</span></span><span className="tile"><span className="big">{stats.streak.best}</span><span className="cap">best streak</span></span></div>
          <Heat days={heatDays} />
          <p className="tiny faint">Each square is one day in the last 18 weeks. Darker means more answers.</p>
        </div>
      </div>

      <div className="card stack">
        <h3>Coverage by category</h3>
        <div className="table-wrap"><table>
          <thead><tr><th>Category</th><th className="n">Families studied</th><th className="n">Words introduced</th><th className="n">Mastered</th><th style={{ width: '26%' }}>Coverage</th></tr></thead>
          <tbody>{cats.map((c) => (
            <tr key={c.id}><td><strong>{c.name}</strong></td><td className="n">{c.famDone} / {c.fams}</td><td className="n">{c.intro} / {c.words}</td><td className="n">{c.mastered}</td><td><Bar value={c.intro} max={c.words} /></td></tr>
          ))}</tbody>
        </table></div>
        <p className="tiny faint">A family can belong to several categories. The totals at the top of this page count every word once.</p>
      </div>
    </div>
  )
}
