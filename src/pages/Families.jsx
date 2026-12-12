import React, { useMemo, useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { LISTS, LIST_NAME, LEVELS, TOPICS } from '../lib/data.js'
import { familyProgress } from '../lib/stats.js'
import { buildQuiz } from '../lib/exercises.js'
import { cap } from '../lib/util.js'
import { Icon, Bar, Empty, Tabs, useUI } from '../components/ui.jsx'
import { FamilyRow, MemberTable, UsageBlock, FamilyExtras, WordDetail, LevelPill, ReviewLine } from '../components/Word.jsx'
import { FamilyGraph } from '../components/FamilyGraph.jsx'
import { QuizRunner } from '../components/Quiz.jsx'
import { ReviewSession } from '../components/Review.jsx'

export function Families() {
  const { s, index, tick } = useStore()
  const ui = useUI()
  const [q, setQ] = useState('')
  const [list, setList] = useState('')
  const [level, setLevel] = useState('')
  const [topic, setTopic] = useState('')
  const [status, setStatus] = useState('')
  const [sort, setSort] = useState('plan')
  const [limit, setLimit] = useState(80)
  const [showFilters, setShowFilters] = useState(false)
  const [openGroups, setOpenGroups] = useState({ status: true, level: true, list: true, topic: false })
  const counts = useMemo(() => {
    const c = { level: {}, list: {}, topic: {}, status: { new: 0, learning: 0, mastered: 0 } }
    for (const f of index.families) {
      c.level[f.level] = (c.level[f.level] || 0) + 1
      for (const l of f.lists) c.list[l] = (c.list[l] || 0) + 1
      for (const t of f.topics) c.topic[t] = (c.topic[t] || 0) + 1
      const p = familyProgress(f, s)
      c.status[p.mastered ? 'mastered' : p.started ? 'learning' : 'new']++
    }
    return c
  }, [index, tick]) // eslint-disable-line react-hooks/exhaustive-deps
  const active = [list, level, topic, status].filter(Boolean).length
  const clear = () => { setList(''); setLevel(''); setTopic(''); setStatus('') }
  const group = (id, name, icon, value, set, items) => (
    <>
      <button className="tree-group" aria-expanded={!!openGroups[id]} onClick={() => setOpenGroups({ ...openGroups, [id]: !openGroups[id] })}>
        <Icon name={icon} size={17} />{name}<span className="tree-chev"><Icon name="right" size={14} /></span>
      </button>
      {openGroups[id] ? items.filter((it) => it.n).map((it) => (
        <button key={it.id} className={`tree-row${value === it.id ? ' on' : ''}${it.cls ? ' ' + it.cls : ''}`} aria-pressed={value === it.id} onClick={() => { set(value === it.id ? '' : it.id); setLimit(80) }}>
          <span title={it.name}>{it.name}</span><span className="tree-count">{it.n}</span><span className="tree-dot" />
        </button>
      )) : null}
    </>
  )

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase()
    let out = index.families.map((f) => ({ f, p: familyProgress(f, s) }))
    if (t) out = out.filter(({ f }) => f.members.some((m) => m.word.toLowerCase().includes(t)))
    if (list) out = out.filter(({ f }) => f.lists.includes(list))
    if (level) out = out.filter(({ f }) => f.level === level)
    if (topic) out = out.filter(({ f }) => f.topics.includes(topic))
    if (status === 'new') out = out.filter(({ p }) => !p.started)
    if (status === 'learning') out = out.filter(({ p }) => p.started && !p.mastered)
    if (status === 'mastered') out = out.filter(({ p }) => p.mastered)
    if (sort === 'az') out.sort((a, b) => a.f.base.localeCompare(b.f.base))
    if (sort === 'level') out.sort((a, b) => LEVELS.indexOf(a.f.level) - LEVELS.indexOf(b.f.level) || a.f.priority - b.f.priority)
    if (sort === 'progress') out.sort((a, b) => b.p.score - a.p.score)
    if (sort === 'plan') out.sort((a, b) => a.f.priority - b.f.priority || LEVELS.indexOf(a.f.level) - LEVELS.indexOf(b.f.level))
    return out
  }, [index, q, list, level, topic, status, sort, tick]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Word families</h1><p>One base word and every form that is built from it. {index.families.length} families, {index.words.length} words.</p></div>
        <button className="btn" onClick={() => ui.newWord()}><Icon name="plus" size={15} />Add a family</button>
      </div>
      <div className="split">
        <aside className={`filters${showFilters ? ' open' : ''}`} aria-label="Filters">
          <div className="filters-head"><strong>Filters</strong><button className="btn sm ghost" disabled={!active} onClick={clear}><Icon name="sliders" size={15} />Clear{active ? ` (${active})` : ''}</button></div>
          {group('status', 'Progress', 'target', status, setStatus, [{ id: 'new', name: 'Not started', n: counts.status.new }, { id: 'learning', name: 'In progress', n: counts.status.learning }, { id: 'mastered', name: 'Mastered', n: counts.status.mastered }])}
          {group('level', 'Estimated level', 'level', level, setLevel, LEVELS.map((l) => ({ id: l, name: l, n: counts.level[l] || 0 })))}
          {group('list', 'Word list', 'tag', list, setList, LISTS.map((l) => ({ id: l.id, name: l.name, n: counts.list[l.id] || 0 })))}
          {group('topic', 'Topic', 'globe', topic, setTopic, TOPICS.filter((t) => counts.topic[t] || topic === t).map((t) => ({ id: t, name: cap(t), n: counts.topic[t] || 0 })))}
        </aside>
        <div className="stack">
          <div className="toolbar">
            <button className={`btn icon show-m${showFilters ? ' on' : ''}`} onClick={() => setShowFilters(!showFilters)} aria-label="Show or hide filters" aria-expanded={showFilters}><Icon name="sliders" /></button>
            <div className="search grow"><Icon name="search" size={16} /><input id="fam-q" type="search" placeholder="Filter by word" value={q} onChange={(e) => { setQ(e.target.value); setLimit(80) }} aria-label="Filter families by word" /></div>
            <select className="select" id="fam-sort" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort"><option value="plan">Most useful first</option><option value="az">A to Z</option><option value="level">Easiest first</option><option value="progress">Most progress first</option></select>
            <span className="small muted" style={{ marginInlineStart: 'auto' }}>{rows.length} famil{rows.length === 1 ? 'y' : 'ies'}</span>
          </div>
          {list ? <p className="small muted">{LISTS.find((l) => l.id === list).note}</p> : null}
          {rows.length ? <div className="card pad0 fam-list">{rows.slice(0, limit).map(({ f }) => <FamilyRow key={f.id} fam={f} />)}</div>
            : <Empty title="No family matches these filters">Clear a filter, or add your own family.</Empty>}
          {rows.length > limit ? <div className="row" style={{ justifyContent: 'center' }}><button className="btn" onClick={() => setLimit(limit + 80)}>Show 80 more</button></div> : null}
        </div>
      </div>
    </div>
  )
}

export function FamilyPage({ param }) {
  const { s, index, act } = useStore()
  const ui = useUI()
  const fam = index.famById[param]
  const [tab, setTab] = useState('graph')
  const [run, setRun] = useState(null)
  if (!fam) return <div className="page"><Empty title="Family not found" action={<button className="btn primary" onClick={() => ui.go('families')}>All families</button>} /></div>
  const p = familyProgress(fam, s)

  if (run && run.kind === 'quiz') return <div className="page"><QuizRunner title={`Practice: ${fam.base}`} questions={run.questions} onExit={() => setRun(null)} /></div>
  if (run && run.kind === 'cards') return <div className="page"><ReviewSession title={`Flashcards: ${fam.base}`} items={run.items} onExit={() => setRun(null)} /></div>

  const practise = () => {
    const pool = fam.members
    const qs = [...buildQuiz('completion', { index, s, pool, n: 1 }), ...buildQuiz('fill', { index, s, pool, n: 3 }), ...buildQuiz('transform', { index, s, pool, n: 3 }), ...buildQuiz('reverse', { index, s, pool, n: 2, showBengali: s.settings.showBengali }), ...buildQuiz('recall', { index, s, pool, n: 1 })]
    setRun({ kind: 'quiz', questions: qs })
  }

  return (
    <div className="page">
      <nav className="crumbs" aria-label="Breadcrumb"><button onClick={() => ui.go('families')}>Word families</button><span aria-hidden="true">/</span><span>{fam.base}</span></nav>
      <div className="page-head">
        <div>
          <h1>{fam.base}</h1>
          <div className="row" style={{ marginTop: 8, gap: 6 }}>
            <LevelPill level={fam.level} />
                        {fam.lists.map((l) => <span className="pill" key={l}>{LIST_NAME[l] || l}</span>)}
            {fam.topics.map((t) => <button className="pill accent" style={{ border: 0, cursor: 'pointer' }} key={t} onClick={() => ui.go('ielts', t)}>{t}</button>)}
            
          </div>
        </div>
        <div className="row">
          {!p.introduced ? <button className="btn primary" onClick={() => ui.go('lesson', fam.id)}><Icon name="play" />Start lesson</button> : null}
          <button className="btn" onClick={() => setRun({ kind: 'cards', items: fam.members.map((m) => ({ key: m.key, dir: 'word' })) })}><Icon name="cards" />Flashcards</button>
          <button className="btn" onClick={practise}><Icon name="tests" />Practise</button>
        </div>
      </div>

      <div className="card stack-s">
        <div className="row between small"><strong>Family mastery {p.score}%</strong><span className="muted">{p.masteredWords} of {fam.members.length} words mastered{p.known ? ' · marked as already known' : ''}</span></div>
        <Bar value={p.score} tone={p.mastered ? 'good' : ''} />
        {!p.introduced ? <p className="small muted">Not in your review schedule yet. <button className="btn sm ghost" onClick={() => { act.introduceFamily(fam, { known: true }); ui.toast('Marked as known. It returns for review in about a week.') }}>I already know this family</button></p> : null}
      </div>

      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'graph', name: 'Family map' }, { id: 'overview', name: 'Overview' }, { id: 'words', name: 'Every word in detail', count: fam.members.length }, { id: 'usage', name: 'Usage' }]} />

      {tab === 'graph' ? <FamilyGraph fam={fam} /> : null}
      {tab === 'overview' ? (
        <div className="card stack">
          {fam.relation ? <div className="note accent"><strong>How the words relate.</strong> {fam.relation}</div> : null}
          <MemberTable fam={fam} />
          <FamilyExtras fam={fam} />
          <ReviewLine fam={fam} word={fam.base} />
          {fam.custom ? <div className="row"><button className="btn sm" onClick={() => ui.newWord(fam.id)}><Icon name="plus" size={15} />Add a word to this family</button>
            <button className="btn sm danger" onClick={() => ui.confirm({ title: 'Delete this family?', body: `“${fam.base}” and its ${fam.members.length} words will be removed from your personal dictionary.`, danger: true, yes: 'Delete', onYes: () => { act.deleteCustomFamily(fam.id); ui.go('families') } })}>Delete family</button></div> : null}
        </div>
      ) : null}
      {tab === 'words' ? fam.members.map((m) => <div className="card" key={m.key}><WordDetail m={m} showFamily={false} /></div>) : null}
      {tab === 'usage' ? (
        <div className="card stack">
          {fam.usage && fam.usage.basic ? <UsageBlock fam={fam} /> : <p className="muted">No usage note for this family yet.</p>}
          <div className="stack-s">
            <h4>Natural collocations</h4>
            <div className="row" style={{ gap: 6 }}>{fam.members.flatMap((m) => m.col.slice(0, 3)).map((c, i) => <span key={c + i} className="chip static">{c}</span>)}</div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
