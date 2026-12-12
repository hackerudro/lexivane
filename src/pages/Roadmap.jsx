// The personal roadmap: six stages, each with milestones that are measured from what the
// learner has really done. Nothing is ticked by hand except the readiness checklist.
import React, { useMemo, useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { buildRoadmap } from '../lib/roadmap.js'
import { BANDS } from '../lib/data.js'
import { bandLabel } from '../lib/pathway.js'
import { fmtDate } from '../lib/util.js'
import { Icon, Bar, useUI, useNow } from '../components/ui.jsx'

const short = (t) => fmtDate(t, { day: 'numeric', month: 'short' })
const long = (t) => fmtDate(t, { day: 'numeric', month: 'short', year: 'numeric' })
const pct = (x) => Math.round(x * 100)
// For learners who are not preparing for an exam, two stages get a plainer name.
const GENERAL_TITLE = { core: 'Core topics', exam: 'Consolidation' }
const SKILL_NAME = { listening: 'Listening', reading: 'Reading', writing: 'Writing', speaking: 'Speaking' }

function Milestone({ m, onOpen }) {
  const { s, act } = useStore()
  const checks = m.measure && m.measure.type === 'checks' ? m.measure.items : null
  return (
    <div className={`ms${m.done ? ' done' : ''}`}>
      <span className="tick" aria-hidden="true"><Icon name="check" size={12} /></span>
      <div className="stack-s" style={{ minWidth: 0 }}>
        <div className="row" style={{ gap: 6 }}><strong style={{ fontWeight: 550 }}>{m.title}</strong>{m.skill ? <span className="pill">{SKILL_NAME[m.skill]}</span> : null}<span className="sr-only">{m.done ? ' (done)' : ''}</span></div>
        <p className="small muted">{m.text}</p>
        {checks ? (
          <div className="stack-s" style={{ marginTop: 4 }}>
            {checks.map((it) => (
              <label key={it.id} className="row small" style={{ gap: 8, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
                <input type="checkbox" checked={!!s.roadmap.checks[it.id]} onChange={() => act.toggleCheck(it.id)} style={{ marginTop: 3 }} /><span>{it.text}</span>
              </label>
            ))}
          </div>
        ) : null}
        <div className="row nowrap" style={{ gap: 10 }}><span style={{ flex: '0 0 120px' }}><Bar value={pct(m.share)} tone={m.done ? 'good' : ''} /></span><span className="tiny muted">{m.detail}</span></div>
      </div>
      {!m.done && !checks ? <button className="btn sm" onClick={() => onOpen(m.link)}>Open</button> : <span />}
    </div>
  )
}

export default function Roadmap({ param }) {
  const { s, index, act, tick } = useStore()
  const ui = useUI()
  const now = useNow(60000)
  const road = useMemo(() => buildRoadmap(s, index, now), [s, index, now, tick]) // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState(() => ({ [param || '']: true }))
  const goals = s.settings.goals
  const exam = road.pathway.kind === 'ielts'
  const title = (st) => (!exam && GENERAL_TITLE[st.id]) || st.title
  const go = (link) => { const i = link.indexOf('-'); ui.go(i < 0 ? link : link.slice(0, i), i < 0 ? '' : link.slice(i + 1)) }
  const cur = road.stages[road.current]
  const allDone = road.stages.every((st) => st.done)
  const statusText = road.status === 'open' ? 'No deadline' : road.status === 'on-track' ? 'On schedule' : 'Behind schedule'

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{exam ? 'IELTS Roadmap' : 'Learning Roadmap'}</h1>
          <p>{road.pathway.label}. Six stages from your first word families to {exam ? 'the week of your test' : 'confident, active use'}. Progress here is measured from your own answers, never from pages you opened.</p>
        </div>
        <button className="btn" onClick={() => ui.go('prefs', 'goals')}><Icon name="sliders" size={15} />Change goals and dates</button>
      </div>

      {!goals ? (
        <div className="note accent row between"><span className="grow">You have not set learning goals yet, so this roadmap uses a general plan at your current level.</span><button className="btn sm" onClick={() => ui.go('prefs', 'goals')}>Set my goals</button></div>
      ) : goals.derived ? (
        <div className="note row between"><span className="grow">These goals were worked out from the plan you already had. Check that they still describe what you want.</span><button className="btn sm" onClick={() => ui.go('prefs', 'goals')}>Review my goals</button></div>
      ) : null}

      <div className="stats">
        <div className="tile"><span className="cap">Roadmap completed</span><span className="big">{pct(road.overall)}%</span><span className="sub">{road.stages.reduce((n, st) => n + st.doneCount, 0)} of {road.stages.reduce((n, st) => n + st.milestones.length, 0)} milestones</span></div>
        <div className="tile"><span className="cap">Current stage</span><span className="big" style={{ fontFamily: 'inherit', fontSize: '1.125rem', lineHeight: 1.6 }}>{allDone ? 'All stages done' : title(cur)}</span><span className="sub">{allDone ? 'Keep reviewing to hold what you learned' : `Stage ${road.current + 1} of ${road.stages.length} · planned until ${short(cur.to)}`}</span></div>
        <div className="tile"><span className="cap">{road.hasDeadline ? 'Target date' : 'Estimated finish'}</span><span className="big" style={{ fontFamily: 'inherit', fontSize: '1.125rem', lineHeight: 1.6 }}>{long(road.end)}</span><span className="sub">{road.hasDeadline ? 'the date you chose' : 'an estimate at your daily time'}</span></div>
        <div className="tile"><span className="cap">Pace</span><span className="big" style={{ fontFamily: 'inherit', fontSize: '1.125rem', lineHeight: 1.6 }}>{statusText}</span><span className="sub">{road.started} of {road.total} pathway families started</span></div>
      </div>

      {road.status === 'behind' ? (
        <div className="note warn row between">
          <span className="grow">You are behind the dates of this roadmap. That is common and easy to fix: move the dates, or give the plan more time each day.</span>
          <span className="row">
            {goals && goals.deadline && goals.deadline.kind === 'days' ? <button className="btn sm" onClick={() => ui.confirm({ title: 'Start the dates again from today?', yes: 'Move the dates', body: `Your ${goals.deadline.days}-day plan will run from today. Your learning progress is not changed.`, onYes: () => { act.setGoals({ startedAt: Date.now() }); ui.toast('The roadmap now starts from today.') } })}>Start the dates from today</button> : null}
            <button className="btn sm" onClick={() => ui.go('prefs', 'goals')}>Change the plan</button>
          </span>
        </div>
      ) : null}
      {road.plan.issues.length && !road.plan.feasible ? <div className="note">{road.plan.issues[0]}</div> : null}

      {!allDone && road.next.length ? (
        <div className="card pad0">
          <div className="sec-head"><h2>What to do next</h2><span className="small muted">{title(cur)}</span></div>
          <div className="list">
            {road.next.map((m) => (
              <div className="list-row" key={m.id}>
                <div className="grow" style={{ minWidth: 0 }}><div style={{ fontWeight: 500 }}>{m.title}</div><div className="small muted">{m.detail}</div></div>
                <button className="btn sm" onClick={() => go(m.link)}>Open<Icon name="right" size={14} /></button>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <ol className="road">
        {road.stages.map((st, i) => {
          const isOpen = open[st.id] !== undefined ? open[st.id] : st.state === 'current'
          return (
            <li key={st.id} className={`road-stage ${st.state}`} id={`stage-${st.id}`}>
              <button className="road-head" aria-expanded={isOpen} onClick={() => setOpen({ ...open, [st.id]: !isOpen })}>
                <span className="road-num" aria-hidden="true">{st.done ? <Icon name="check" size={14} /> : i + 1}</span>
                <span className="grow stack-s" style={{ minWidth: 0, gap: 2 }}>
                  <span className="row" style={{ gap: 8 }}><strong>{title(st)}</strong>{st.state === 'current' ? <span className="pill accent">Current</span> : st.done ? <span className="pill good">Done</span> : null}{st.late ? <span className="pill warn">Past its date</span> : null}</span>
                  <span className="small muted">{st.summary}</span>
                </span>
                <span className="road-meta"><span className="small num">{st.doneCount}/{st.milestones.length}</span><span className="tiny muted">{short(st.from)} – {short(st.to)}</span></span>
                <Icon name={isOpen ? 'down' : 'right'} size={14} />
              </button>
              <div style={{ padding: '0 16px 12px 52px' }}><Bar value={pct(st.share)} tone={st.done ? 'good' : ''} /></div>
              {isOpen ? <div className="road-body">{st.milestones.map((m) => <Milestone key={m.id} m={m} onOpen={go} />)}</div> : null}
            </li>
          )
        })}
      </ol>

      <div className="card pad0">
        <div className="sec-head"><h2>Weekly checkpoints</h2><span className="small muted">{road.plan.minutes} minutes a day · about {road.plan.newPerDay} new {road.plan.newPerDay === 1 ? 'family' : 'families'} a day</span></div>
        <div style={{ overflowX: 'auto' }}>
          <table>
            <thead><tr><th>Week of</th><th>Stage</th><th className="n">New families</th><th className="n">Reviews due</th><th>So far</th></tr></thead>
            <tbody>
              {road.weeks.map((w) => (
                <tr key={w.from}>
                  <td>{short(w.from)}{w.current ? <span className="pill accent" style={{ marginInlineStart: 6 }}>This week</span> : null}</td>
                  <td>{exam ? w.stage : (GENERAL_TITLE[w.stageId] || w.stage)}{w.ending.length ? <span className="tiny muted"> · planned to finish this week</span> : null}</td>
                  <td className="n">{w.newFamilies}</td>
                  <td className="n">{w.reviewsDue}</td>
                  <td className="small muted">{w.current ? `${w.doneFam} new ${w.doneFam === 1 ? 'family' : 'families'}, ${w.answers} answers` : 'not started'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="tiny muted" style={{ padding: '8px 16px 12px' }}>Review counts are the words already scheduled for that week; words you learn before then will add to them.</p>
      </div>

      <div className="note">{road.note}{exam ? ` ${BANDS.note}` : ''}{exam && road.pathway.band ? ` Your target band (${bandLabel(road.pathway.band)}) sets the difficulty of this pathway; Lexivane does not estimate band scores.` : ''}</div>
    </div>
  )
}
