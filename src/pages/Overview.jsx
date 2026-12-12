// The learner's home. Every number here is computed from saved activity; a new learner
// sees what to do first instead of empty charts.
import React, { useMemo } from 'react'
import { useStore } from '../lib/store.jsx'
import { lastDays, newQueue } from '../lib/stats.js'
import { STAGES, STAGE_LABEL } from '../lib/srs.js'
import { READINGS, BANDS } from '../lib/data.js'
import { pathwayFor, libraryFor, listName, bandLabel } from '../lib/pathway.js'
import { buildRoadmap } from '../lib/roadmap.js'
import { MODES } from '../lib/exercises.js'
import { fmtDate, relDue } from '../lib/util.js'
import { t } from '../i18n/index.js'
import { Icon, Bar, useUI } from '../components/ui.jsx'
import { BarChart, ChartCard } from '../components/charts.jsx'
import { FamilyRow } from '../components/Word.jsx'

const wd = (ts) => new Date(ts).toLocaleDateString(undefined, { weekday: 'short' })
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

function greeting(name) {
  const h = new Date().getHours()
  const g = t(h < 12 ? 'greeting.morning' : h < 18 ? 'greeting.afternoon' : 'greeting.evening')
  return name ? `${g}, ${name}` : g
}

function Heatmap({ s }) {
  const days = useMemo(() => {
    const list = lastDays(s, 119).map((d) => ({ key: d.key, t: d.t, n: d.reviews + d.ex }))
    const lead = (new Date(list[0].t).getDay() + 6) % 7 // weeks start on Monday
    return { list, lead, max: Math.max(0, ...list.map((d) => d.n)) }
  }, [s, s.updated]) // eslint-disable-line react-hooks/exhaustive-deps
  const level = (n) => (!n ? '' : n >= days.max * 0.75 ? 'h4' : n >= days.max * 0.5 ? 'h3' : n >= days.max * 0.25 ? 'h2' : 'h1')
  const activeDays = days.list.filter((d) => d.n).length
  return (
    <div className="stack-s">
      <div className="heat" role="img" aria-label={`Activity in the last 17 weeks: active on ${activeDays} of ${days.list.length} days.`}>
        {Array.from({ length: days.lead }, (_, i) => <i key={`o${i}`} className="out" />)}
        {days.list.map((d) => <i key={d.key} className={level(d.n)} title={`${fmtDate(d.t, { weekday: 'short', day: 'numeric', month: 'short' })}: ${plural(d.n, 'answer', 'answers')}`} />)}
      </div>
      <div className="row between">
        <span className="tiny muted">Active on {activeDays} of the last {days.list.length} days</span>
        <span className="heat-key" aria-hidden="true">Less<i /><i className="h1" style={{ background: 'var(--stage-1)' }} /><i style={{ background: 'var(--stage-2)' }} /><i style={{ background: 'var(--stage-3)' }} /><i style={{ background: 'var(--stage-4)' }} />More</span>
      </div>
    </div>
  )
}

const num = (n) => Number(n).toLocaleString('en')
const MODE_NAME = Object.fromEntries(MODES.map((m) => [m.id, m.name]))
const goLink = (ui, link) => { const i = link.indexOf('-'); ui.go(i < 0 ? link : link.slice(0, i), i < 0 ? '' : link.slice(i + 1)) }

// The pathway the learner's goals lead to, and where they are on the roadmap. Both are
// computed from saved goals and saved activity; without goals the cards say so.
function PathwayRow() {
  const { s, index, tick } = useStore()
  const ui = useUI()
  const goals = s.settings.goals
  const road = useMemo(() => buildRoadmap(s, index), [s, index, tick]) // eslint-disable-line react-hooks/exhaustive-deps
  const p = road.pathway
  const lib = p.band ? libraryFor(index, p.band) : null
  const cur = road.stages[road.current]
  const nextStep = road.next[0]
  const least = useMemo(() => p.modes.filter((m) => MODE_NAME[m]).map((m) => ({ m, n: (s.practice[m] || {}).n || 0 })).sort((a, b) => a.n - b.n)[0], [p, s.practice, tick]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="grid g2">
      <div className="card stack">
        <div className="card-head" style={{ marginBottom: 0 }}><div><h3>Your pathway</h3><p className="small muted">{goals ? p.label : 'General English at your level'}</p></div><button className="btn sm ghost" onClick={() => ui.go('prefs', 'goals')}>{goals ? 'Change goals' : 'Set my goals'}</button></div>
        <div className="stack-s">
          <div className="row between small"><span>Word families started</span><span className="num">{road.started} of {road.total}</span></div>
          <Bar value={road.started} max={Math.max(1, road.total)} />
        </div>
        {p.focus.length ? <div className="row" style={{ gap: 6 }}>{p.focus.slice(0, 5).map((x) => <span key={x} className="chip static">{x}</span>)}</div> : <div className="row" style={{ gap: 6 }}>{p.lists.slice(0, 4).map((id) => <span key={id} className="chip static">{listName(id)}</span>)}</div>}
        <p className="small muted">Levels {p.start} to {p.ceiling} come first. About {Math.round(p.production * 10)} of every 10 mixed-practice questions ask you to type the word yourself.{least ? ` Least practised so far: ${MODE_NAME[least.m].toLowerCase()} (${least.n} ${least.n === 1 ? 'answer' : 'answers'}).` : ''}</p>
        {lib ? <p className="tiny muted">Lexivane has {num(lib.entries)} words up to level {p.ceiling} for you to learn{lib.target ? `; our own study plan for band ${bandLabel(p.band)} aims at about ${num(lib.target)}` : ''}. These are our planning figures, not IELTS requirements.</p> : null}
        {!goals ? <p className="tiny muted">Without goals, new families are chosen by level and usefulness. The whole library is open either way.</p> : null}
      </div>
      <div className="card stack">
        <div className="card-head" style={{ marginBottom: 0 }}><div><h3>Roadmap</h3><p className="small muted">Stage {road.current + 1} of {road.stages.length}: {cur.title}</p></div><button className="btn sm ghost" onClick={() => ui.go('roadmap')}>Open roadmap<Icon name="right" size={14} /></button></div>
        <div className="stack-s">
          <div className="row between small"><span>Roadmap completed</span><span className="num">{Math.round(road.overall * 100)}%</span></div>
          <div className="split-bar" role="img" aria-label={road.stages.map((st) => `${st.title}: ${Math.round(st.share * 100)}%`).join(', ')}>
            {road.stages.map((st) => <i key={st.id} style={{ flex: st.weight, background: 'var(--surface-3)', position: 'relative', overflow: 'hidden' }} title={`${st.title}: ${Math.round(st.share * 100)}%`}><b style={{ position: 'absolute', inset: 0, width: `${Math.round(st.share * 100)}%`, background: st.done ? 'var(--good)' : 'var(--accent)' }} /></i>)}
          </div>
        </div>
        {nextStep ? (
          <div className="row between" style={{ gap: 12, flexWrap: 'nowrap' }}>
            <div style={{ minWidth: 0 }}><div style={{ fontWeight: 500 }}>Next: {nextStep.title}</div><div className="small muted">{nextStep.detail}</div></div>
            <button className="btn sm" onClick={() => goLink(ui, nextStep.link)}>Open</button>
          </div>
        ) : <p className="small muted">Every milestone of this stage is done.</p>}
        <p className="tiny muted">{road.hasDeadline ? `Target date ${fmtDate(road.end)} · ${road.status === 'behind' ? 'behind the planned dates' : 'on schedule'}` : `No deadline · estimated finish ${fmtDate(road.end)}`}. A study plan, not a prediction of any exam result.</p>
      </div>
    </div>
  )
}

function FirstVisit({ stats }) {
  const { s, index } = useStore()
  const ui = useUI()
  const first = useMemo(() => newQueue(s, index).slice(0, 5), [s, index])
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>{greeting(s.settings.name)}</h1><p>Nothing has been studied yet, so there is nothing to chart. Start with one word family; it takes about four minutes.</p></div>
      </div>
      <div className="hero-row">
        <div className="card next">
          <div className="stack-s">
            <span className="cap muted small">Start here</span>
            <h2>Learn your first word family</h2>
            <p className="muted">A lesson shows the base word, every form built from it, how the forms differ, and a short check at the end. The words then enter your review schedule.</p>
          </div>
          <div className="row">
            <button className="btn primary lg" onClick={() => ui.go('today')}><Icon name="play" size={16} />Start the first lesson</button>
            {!s.assessment ? <button className="btn lg" onClick={() => ui.go('assessment')}>Take the placement test first</button> : null}
          </div>
        </div>
        <div className="card pad0">
          <div className="sec-head"><h3>How progress is counted</h3></div>
          <div className="plan-steps">
            {[['Discovered', 'You finished the lesson. Nothing is proven yet.'], ['Recognized', 'You answered correctly at least once.'], ['Recalled', 'You remembered it again after a day or more.'], ['Applied', 'You produced the word yourself: typed it or built its form.'], ['Mastered', 'Still correct after about a month, with at least 80% accuracy.']].map(([a, b], i) => (
              <div className="plan-step" key={a} style={{ gridTemplateColumns: '36px minmax(0, 1fr)' }}><span className={`stage s${i + 1}`}><span className="stage-dots" aria-hidden="true"><i /><i /><i /><i /><i /></span></span><div><div className="plan-title">{a}</div><div className="small muted">{b}</div></div></div>
            ))}
          </div>
        </div>
      </div>
      <div className="stack-s">
        <div className="row between"><h3>Suggested first families</h3><button className="btn sm ghost" onClick={() => ui.go('families')}>Browse all {stats.totalFamilies}<Icon name="right" size={14} /></button></div>
        <div className="card pad0 fam-list">{first.map((f) => <FamilyRow key={f.id} fam={f} />)}</div>
        <p className="tiny muted">{s.settings.goals ? `Chosen for your pathway (${pathwayFor(s.settings.goals).label}), starting at level ${s.settings.plan.proficiency} (your own estimate).` : `Chosen from your level (${s.settings.plan.proficiency}, estimated).`} Change this in Settings. Every other family stays open in Word Families.</p>
      </div>
      <PathwayRow />
    </div>
  )
}

export default function Overview({ stats }) {
  const { s, index } = useStore()
  const ui = useUI()
  if (stats.introduced === 0) return <FirstVisit stats={stats} />

  const due = stats.due.length
  const plan = stats.plan
  const queue = useMemo(() => newQueue(s, index), [s, index, s.updated]) // eslint-disable-line react-hooks/exhaustive-deps
  const nextFam = queue[0]
  const recent = Object.entries(s.families).filter(([id]) => index.famById[id]).sort((a, b) => (b[1].introduced || 0) - (a[1].introduced || 0)).slice(0, 5).map(([id]) => index.famById[id])
  const weekAnswers = stats.week.reduce((a, d) => a + d.reviews + d.ex, 0)
  const monthNew = stats.month.reduce((a, d) => a + d.newWords, 0)
  const monthMastered = stats.month.reduce((a, d) => a + d.mastered, 0)
  const monthAnswers = stats.month.reduce((a, d) => a + d.reviews + d.ex, 0)
  const readDone = Object.keys(s.reading || {}).length

  // What to do next: the most urgent real thing, never a made-up task.
  const next = due
    ? { title: `${plural(due, 'word is', 'words are')} ready for review`, body: stats.overdue ? `${stats.overdue} of them ${stats.overdue === 1 ? 'is' : 'are'} more than a day late. Reviewing on time is what moves words toward mastery.` : 'Reviewing at the right moment is what moves words toward mastery.', cta: 'Start review', go: () => ui.go('review'), alt: plan.newLeft ? ['Learn a new family', () => ui.go('today')] : null }
    : plan.newLeft && nextFam
      ? { title: `Next family: ${nextFam.base}`, body: `${plural(plan.newLeft, 'new family', 'new families')} left in today's plan. ${[...new Set(nextFam.members.map((m) => m.word))].slice(0, 5).join(', ')}.`, cta: 'Start the lesson', go: () => ui.go('lesson', nextFam.id), alt: ['Practise instead', () => ui.go('tests')] }
      : { title: "Today's plan is finished", body: 'Nothing is due right now. Extra practice is optional; a reading passage or a short test is a good use of spare time.', cta: 'Read a passage', go: () => ui.go('reading'), alt: ['Take a short test', () => ui.go('tests')] }

  const steps = [
    { title: 'Review due words', sub: due ? `${plural(due, 'word', 'words')} waiting` : stats.today.reviews ? `${plural(stats.today.reviews, 'review', 'reviews')} done today` : 'Nothing due', done: !due && stats.today.reviews > 0, go: () => ui.go('review'), on: due > 0 },
    { title: 'Learn new families', sub: `${stats.today.newFam} of ${plan.newTarget} today`, done: plan.newTarget > 0 && plan.newLeft === 0, go: () => ui.go('today'), on: plan.newLeft > 0 },
    { title: 'Practise from memory', sub: stats.today.ex ? `${plural(stats.today.ex, 'exercise answer', 'exercise answers')} today` : 'Typing and building words counts toward “Applied”', done: stats.today.ex >= 10, go: () => ui.go('tests'), on: true },
  ]

  const recs = []
  if (stats.attention) recs.push({ title: `${plural(stats.attention, 'word needs', 'words need')} attention`, body: 'Answered wrongly several times. A focused session helps more than waiting for the schedule.', label: 'Practise them', go: () => ui.go('review') })
  if (stats.introduced >= 10 && stats.recog.avg - stats.prod.avg >= 15) recs.push({ title: 'You understand more words than you can use', body: `Understanding ${stats.recog.avg}%, using ${stats.prod.avg}%. Tests where you type the word yourself close this gap.`, label: 'Open tests', go: () => ui.go('tests') })
  if (READINGS.length && readDone < READINGS.length && stats.introduced >= 15) recs.push({ title: readDone ? 'Read another passage' : 'Meet your words in a real text', body: `${readDone} of ${READINGS.length} reading passages finished.`, label: 'Reading', go: () => ui.go('reading') })
  if (!s.assessment) recs.push({ title: 'Check your level', body: 'A 24-question placement test suggests where to start. It does not change your review schedule.', label: 'Take the test', go: () => ui.go('assessment') })
  if (stats.acc7 !== null && stats.acc7 < 70) recs.push({ title: 'Slow down the new material', body: `Accuracy this week is ${stats.acc7}%. Fewer new families per day will make reviews easier.`, label: 'Adjust the plan', go: () => ui.go('prefs') })

  const stageTotal = stats.introduced || 1

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>{greeting(s.settings.name)}</h1><p>{due ? `${plural(due, 'review', 'reviews')} due` : 'No reviews due'} · {plan.newLeft ? `${plural(plan.newLeft, 'new family', 'new families')} planned` : 'new families done'} · about {plural(plan.estMinutes, 'minute', 'minutes')} left today</p></div>
      </div>

      <div className="hero-row">
        <div className="card next">
          <div className="stack-s">
            <span className="small muted">Continue learning</span>
            <h2>{next.title}</h2>
            <p className="muted">{next.body}</p>
          </div>
          <div className="row">
            <button className="btn primary lg" onClick={next.go}><Icon name="play" size={16} />{next.cta}</button>
            {next.alt ? <button className="btn lg" onClick={next.alt[1]}>{next.alt[0]}</button> : null}
          </div>
        </div>
        <div className="card pad0">
          <div className="sec-head"><h3>Today's plan</h3><span className="small muted">{steps.filter((x) => x.done).length} of {steps.length}</span></div>
          <div className="plan-steps">
            {steps.map((st) => (
              <div className={`plan-step${st.done ? ' done' : ''}`} key={st.title}>
                <span className="tick" aria-hidden="true"><Icon name="check" size={12} /></span>
                <div><div className="plan-title">{st.title}<span className="sr-only">{st.done ? ' (done)' : ''}</span></div><div className="small muted">{st.sub}</div></div>
                {!st.done && st.on ? <button className="btn sm" onClick={st.go}>Open</button> : <span />}
              </div>
            ))}
          </div>
          {plan.reasons.length ? <p className="small muted" style={{ padding: '8px 16px 12px', borderTop: '1px solid var(--line)' }}>{plan.reasons[0]}</p> : null}
        </div>
      </div>

      <PathwayRow />

      <div className="stats">
        <div className="tile"><span className="cap">Words studied</span><span className="big">{stats.introduced}</span><span className="sub">of {stats.totalWords} in the library</span></div>
        <div className="tile"><span className="cap">Families started</span><span className="big">{stats.famIntroduced}</span><span className="sub">{stats.famMastered} fully mastered</span></div>
        <div className="tile"><span className="cap">Recall accuracy, 7 days</span><span className="big">{stats.acc7 === null ? '–' : `${stats.acc7}%`}</span><span className="sub">{stats.acc7 === null ? 'no answers this week' : `${weekAnswers} answers`}</span></div>
        <div className="tile"><span className="cap">Streak</span><span className="big">{plural(stats.streak.current, 'day', 'days')}</span><span className="sub">longest {stats.streak.best}</span></div>
      </div>

      <div className="grid g2">
        <div className="card stack">
          <div className="card-head"><div><h3>Mastery</h3><p className="small muted">Where your {stats.introduced} studied words stand. A stage is earned by answering, never by viewing.</p></div></div>
          <div className="split-bar" role="img" aria-label={STAGES.map((k) => `${STAGE_LABEL[k]}: ${stats.stages[k]}`).join(', ')}>
            {STAGES.map((k, i) => (stats.stages[k] ? <i key={k} style={{ width: `${(stats.stages[k] / stageTotal) * 100}%`, background: `var(--stage-${i + 1})` }} title={`${STAGE_LABEL[k]}: ${stats.stages[k]}`} /> : null))}
          </div>
          <div className="stack-s">
            {STAGES.map((k, i) => (
              <div className="row between small" key={k}><span className="row" style={{ gap: 8 }}><i aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 2, background: `var(--stage-${i + 1})`, display: 'inline-block' }} />{STAGE_LABEL[k]}</span><span className="num">{stats.stages[k]}</span></div>
            ))}
          </div>
        </div>
        <div className="card stack">
          <div className="card-head"><div><h3>Understanding and using</h3><p className="small muted">Understanding a word when you meet it, and being able to use it yourself, are two skills. Each has its own score.</p></div></div>
          <div className="dual">
            <div className="dual-row"><span>Understanding</span><Bar value={stats.recog.avg} /><span className="v">{stats.recog.avg}%</span></div>
            <div className="dual-row"><span>Using</span><Bar value={stats.prod.avg} /><span className="v">{stats.prod.avg}%</span></div>
          </div>
          <p className="small muted">{stats.recog.ok} words are secure when you read or hear them; {stats.prod.ok} when you have to write or say them yourself. The second number grows only from answers you type or build.</p>
          <div className="row"><button className="btn sm" onClick={() => ui.go('analytics')}>See all progress<Icon name="right" size={14} /></button></div>
        </div>
      </div>

      <div className="grid g2">
        <ChartCard title="This week" sub={`${weekAnswers} answers`} columns={['Day', 'Answers', 'Correct', 'New words']} rows={stats.week.map((d) => [wd(d.t), d.reviews + d.ex, d.correct + d.exOk, d.newWords])}>
          <BarChart data={stats.week.map((d) => ({ label: wd(d.t), value: d.reviews + d.ex, tip: `${wd(d.t)}: ${d.reviews + d.ex} answers, ${d.correct + d.exOk} correct` }))} highlightLast height={150} />
        </ChartCard>
        <ChartCard title="Upcoming reviews" sub="Words becoming due in the next 14 days" columns={['Day', 'Words due']} rows={stats.forecast.map((d, i) => [i === 0 ? 'Today' : fmtDate(d.t, { day: 'numeric', month: 'short' }), d.n])}>
          <BarChart data={stats.forecast.map((d, i) => ({ label: i === 0 ? 'Now' : String(new Date(d.t).getDate()), value: d.n, tip: `${i === 0 ? 'Due now or today' : fmtDate(d.t, { weekday: 'short', day: 'numeric', month: 'short' })}: ${d.n} words` }))} color="var(--series-3)" height={150} />
        </ChartCard>
      </div>

      <div className="grid g2">
        <div className="card stack">
          <div className="card-head"><div><h3>Activity</h3><p className="small muted">Last 30 days: {monthAnswers} answers · {monthNew} new words · {monthMastered} mastered · accuracy {stats.acc30 === null ? 'n/a' : `${stats.acc30}%`}</p></div></div>
          <Heatmap s={s} />
        </div>
        <div className="card pad0">
          <div className="sec-head"><h3>Needs attention</h3>{stats.difficult.length ? <button className="btn sm ghost" onClick={() => ui.go('review')}>Practise</button> : null}</div>
          {stats.difficult.length ? (
            <div className="list">
              {stats.difficult.slice(0, 6).map((d) => (
                <button className="list-row" key={d.key} onClick={() => ui.openWord(d.key)}>
                  <strong>{index.byKey[d.key].word}</strong><span className="muted small">{index.byKey[d.key].pos}</span>
                  <span className="grow" /><span className="small muted num">{d.card.bad} wrong · {d.card.ok} right</span><span className="small muted">{relDue(d.card.due)}</span>
                </button>
              ))}
            </div>
          ) : <p className="small muted" style={{ padding: '12px 16px 16px' }}>No word is causing trouble. Words you get wrong repeatedly are listed here with their record.</p>}
        </div>
      </div>

      <div className="grid g2">
        <div className="stack-s">
          <div className="row between"><h3>Recent families</h3><button className="btn sm ghost" onClick={() => ui.go('families')}>All families<Icon name="right" size={14} /></button></div>
          <div className="card pad0 fam-list compact">{recent.map((f) => <FamilyRow key={f.id} fam={f} />)}</div>
        </div>
        <div className="stack-s">
          <div className="row between" style={{ minHeight: 28 }}><h3>Recommended</h3></div>
          {recs.length ? (
            <div className="card pad0 list">
              {recs.slice(0, 4).map((r) => (
                <div className="list-row" key={r.title}><div className="grow" style={{ minWidth: 0 }}><div style={{ fontWeight: 500 }}>{r.title}</div><div className="small muted">{r.body}</div></div><button className="btn sm" onClick={r.go}>{r.label}</button></div>
              ))}
            </div>
          ) : <div className="card"><p className="small muted">Nothing to suggest beyond today's plan. Recommendations appear when your results show a pattern, such as words you understand but cannot yet use.</p></div>}
        </div>
      </div>
    </div>
  )
}
