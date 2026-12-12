// Learning pathways: our own selections of word families for a purpose. Progress on
// each one is computed from the learner's saved cards.
import React, { useMemo, useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { LISTS, TOPICS, IELTS } from '../lib/data.js'
import { familyProgress, newQueue } from '../lib/stats.js'
import { cap } from '../lib/util.js'
import { Icon, Bar, Empty, Tabs, useUI } from '../components/ui.jsx'
import { FamilyRow } from '../components/Word.jsx'

function usePathStats(filter) {
  const { s, index, tick } = useStore()
  return useMemo(() => {
    const fams = index.families.filter(filter)
    let started = 0
    let mastered = 0
    let score = 0
    for (const f of fams) { const p = familyProgress(f, s); if (p.started) started++; if (p.mastered) mastered++; score += p.score }
    return { fams, started, mastered, score: fams.length ? Math.round(score / fams.length) : 0 }
  }, [index, tick]) // eslint-disable-line react-hooks/exhaustive-deps
}

function PathRow({ name, note, filter, onOpen, active, onToggle }) {
  const st = usePathStats(filter)
  if (!st.fams.length) return null
  return (
    <div className="list-row">
      <button className="grow" style={{ minWidth: 0, border: 0, background: 'none', padding: 0, textAlign: 'start', cursor: 'pointer', color: 'inherit' }} onClick={onOpen}>
        <div style={{ fontWeight: 550 }}>{name}</div>
        <div className="small muted trunc">{note}</div>
      </button>
      <span className="small muted num hide-s" style={{ width: 150, textAlign: 'end' }}>{st.started} of {st.fams.length} started</span>
      <span className="fam-meter" style={{ width: 120 }}><Bar value={st.score} /><span className="tiny">{st.score}%</span></span>
      {onToggle ? <button className={`btn sm${active ? ' on' : ''}`} aria-pressed={active} onClick={onToggle} title={active ? 'New families come from this pathway first' : 'Put this pathway first in your daily plan'}>{active ? 'In my plan' : 'Add to plan'}</button> : null}
      <button className="btn sm ghost icon" onClick={onOpen} aria-label={`Open ${name}`}><Icon name="right" size={14} /></button>
    </div>
  )
}

function PathDetail({ title, note, filter, onBack, extra }) {
  const { s, index } = useStore()
  const ui = useUI()
  const st = usePathStats(filter)
  const [limit, setLimit] = useState(60)
  const next = useMemo(() => newQueue(s, index).find(filter), [s, index, filter])
  return (
    <div className="page">
      <nav className="crumbs" aria-label="Breadcrumb"><button onClick={onBack}>Word lists</button><span aria-hidden="true">/</span><span>{title}</span></nav>
      <div className="page-head">
        <div><h1>{title}</h1><p>{note}</p></div>
        {next ? <button className="btn primary" onClick={() => ui.go('lesson', next.id)}><Icon name="play" size={15} />Next: {next.base}</button> : null}
      </div>
      <div className="stats" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
        <div className="tile"><span className="cap">Families</span><span className="big">{st.fams.length}</span><span className="sub">{st.fams.reduce((a, f) => a + f.members.length, 0)} words</span></div>
        <div className="tile"><span className="cap">Started</span><span className="big">{st.started}</span><span className="sub">{st.mastered} fully mastered</span></div>
        <div className="tile"><span className="cap">Average mastery</span><span className="big">{st.score}%</span><span className="sub">across the whole pathway</span></div>
      </div>
      {extra}
      <div className="card pad0 fam-list">{st.fams.slice(0, limit).map((f) => <FamilyRow key={f.id} fam={f} />)}</div>
      {st.fams.length > limit ? <div className="row" style={{ justifyContent: 'center' }}><button className="btn" onClick={() => setLimit(limit + 60)}>Show 60 more</button></div> : null}
    </div>
  )
}

export default function Pathways({ param }) {
  const { s, index, act } = useStore()
  const ui = useUI()
  const [tab, setTab] = useState(param && param.startsWith('topic') ? 'topics' : 'paths')
  const chosen = s.settings.plan.lists || []
  const toggle = (id) => act.setPlan({ lists: chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id] })

  const list = LISTS.find((l) => l.id === param)
  if (list) return <PathDetail title={list.name} note={list.note} filter={(f) => f.lists.includes(list.id)} onBack={() => ui.go('pathways')} />

  const topicInfo = (id) => (IELTS.topics || []).find((x) => x.id === id)
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Word lists</h1><p>Selections of word families for a purpose. They are Lexivane's own selections, not the official list of any publisher or exam board.</p></div>
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'paths', name: 'By purpose' }, { id: 'topics', name: 'By topic' }]} />
      {tab === 'paths' ? (
        <>
          <div className="card pad0 list">
            {LISTS.map((l) => <PathRow key={l.id} name={l.name} note={l.note} filter={(f) => f.lists.includes(l.id)} onOpen={() => ui.go('pathways', l.id)} active={chosen.includes(l.id)} onToggle={l.id === 'personal' ? null : () => toggle(l.id)} />)}
          </div>
          <p className="small muted">{chosen.length ? `Your daily plan takes new families from ${chosen.length === 1 ? 'this pathway' : 'these pathways'} first: ${chosen.map((id) => (LISTS.find((l) => l.id === id) || {}).name).filter(Boolean).join(', ')}.` : 'No pathway is selected, so new families are chosen by level and usefulness across the whole library.'}</p>
        </>
      ) : (
        <>
          <p className="small muted">Topics that are common in speaking and writing tasks of English exams. Each topic page adds collocations, topic words, practice questions and a writing task.</p>
          {index.families.length ? (
            <div className="card pad0 list">
              {TOPICS.map((tp) => <PathRow key={tp} name={(topicInfo(tp) || {}).name || cap(tp)} note={((topicInfo(tp) || {}).intro || '').split('. ')[0]} filter={(f) => f.topics.includes(tp)} onOpen={() => ui.go('ielts', tp)} />)}
            </div>
          ) : <Empty title="The library is empty">Import vocabulary in Settings.</Empty>}
        </>
      )}
    </div>
  )
}
