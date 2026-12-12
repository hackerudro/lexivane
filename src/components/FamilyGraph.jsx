// The word-family graph: the base word in the middle, every real member around it,
// and words that are related only in meaning in a separate dashed band.
// The same information is available as a plain list (the accessible view).
import React, { useMemo, useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { layoutFamily, edgePath, readingOrder } from '../lib/graph.js'
import { findSurface } from '../lib/data.js'
import { stageOf, stageIndex, STAGE_LABEL } from '../lib/srs.js'
import { translationFor } from '../i18n/index.js'
import { Icon, Seg, SpeakBtn, Marked, useUI } from './ui.jsx'
import { StatusPill, LevelPill, MemberTable } from './Word.jsx'

const EX = [['everyday', 'Everyday'], ['professional', 'Professional'], ['writing', 'Academic']]

function NodePanel({ m, fam }) {
  const { s } = useStore()
  const ui = useUI()
  const tr = s.settings.showBengali ? translationFor(s.settings.nativeLang) : null
  return (
    <div className="graph-panel" aria-live="polite">
      <div className="stack-s">
        <div className="row" style={{ gap: 8 }}>
          <span className="word-title" style={{ fontSize: '1.375rem' }}>{m.word}</span>
          <SpeakBtn text={m.word} />
        </div>
        <div className="row" style={{ gap: 6 }}>
          <span className="pill">{m.pos}</span>
          {m.role === 'base' ? <span className="pill accent">base word</span> : m.role === 'negative' ? <span className="pill">negative form</span> : null}
          <LevelPill level={m.cefr} />
        </div>
        {m.ipa || m.say ? <div className="pron">{m.ipa}{m.say ? <> · <strong>{m.say}</strong></> : null}</div> : null}
      </div>
      <p className="def" style={{ fontSize: '1.0625rem' }}>{m.def}</p>
      {tr && m[tr.field] ? <p className={`muted ${tr.id === 'bn' ? 'bn' : ''}`}>{m[tr.field]}</p> : null}
      <StatusPill wkey={m.key} />
      <div className="ex-list">
        {EX.filter(([k]) => m.ex[k]).map(([k, label]) => (
          <div className="ex" key={k} style={{ gridTemplateColumns: '88px minmax(0,1fr)' }}>
            <span className="ex-kind">{label}</span>
            <span className="sentence" style={{ fontSize: '1rem' }}><Marked text={m.ex[k]} hit={findSurface(m.ex[k], m)} /></span>
          </div>
        ))}
      </div>
      <dl className="kv" style={{ gridTemplateColumns: '104px minmax(0,1fr)' }}>
        {m.col.length ? <><dt>Collocations</dt><dd>{m.col.slice(0, 5).join(' · ')}</dd></> : null}
        {m.grammar ? <><dt>Grammar</dt><dd>{m.grammar}</dd></> : null}
        {m.mistakes ? <><dt>Watch out</dt><dd>{m.mistakes}</dd></> : null}
        {fam.usage && fam.usage.avoid && m.role === 'base' ? <><dt>Not for</dt><dd>{fam.usage.avoid}</dd></> : null}
        {m.formation ? <><dt>Formation</dt><dd>{m.formation}</dd></> : null}
        {m.syn.length ? <><dt>Similar meaning</dt><dd>{m.syn.join(', ')}</dd></> : null}
        {m.ant.length ? <><dt>Opposite</dt><dd>{m.ant.join(', ')}</dd></> : null}
      </dl>
      <div className="row"><button className="btn sm" onClick={() => ui.openWord(m.key)}>Full entry<Icon name="right" size={14} /></button></div>
    </div>
  )
}

export function FamilyGraph({ fam }) {
  const { s, index } = useStore()
  const ui = useUI()
  const [view, setView] = useState('graph')
  const layout = useMemo(() => layoutFamily(fam), [fam])
  const order = useMemo(() => readingOrder(layout), [layout])
  const [sel, setSel] = useState(order[0] ? order[0].id : null)
  const [relSel, setRelSel] = useState(null)
  const byId = useMemo(() => Object.fromEntries(layout.nodes.map((n) => [n.id, n])), [layout])
  const member = fam.members.find((m) => m.key === sel) || fam.members[0]
  const base = layout.nodes.find((n) => n.kind === 'base')
  const move = (d) => {
    const i = order.findIndex((n) => n.id === sel)
    const next = order[(i + d + order.length) % order.length]
    setSel(next.id); setRelSel(null)
    const el = document.getElementById(`gn-${next.id}`)
    if (el) el.focus()
  }
  const onKey = (e, id) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSel(id); setRelSel(null) }
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); move(1) }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); move(-1) }
  }
  const rel = relSel ? (fam.related || []).find((r) => r.word === relSel) : null
  const relKey = rel ? index.surface[rel.word.toLowerCase()] : null

  return (
    <div className="stack-s">
      <div className="row between">
        <p className="small muted">Solid lines join words built from the same base (morphological family). Dashed words are related in meaning only.</p>
        <Seg label="View" value={view} onChange={setView} options={[{ id: 'graph', name: 'Graph', icon: 'graph' }, { id: 'list', name: 'List', icon: 'list' }]} />
      </div>
      {view === 'list' ? <div className="card"><MemberTable fam={fam} /></div> : (
        <div className="graph-wrap">
          <div className="graph">
            <svg viewBox={`0 0 ${layout.width} ${layout.height}`} role="group" aria-label={`Word family of ${fam.base}: ${fam.members.length} words. Use the arrow keys to move between words.`}>
              {layout.edges.map((e) => <path key={`${e.from}>${e.to}`} className={`edge${e.from === sel || e.to === sel ? ' on' : ''}`} d={edgePath(byId[e.from], byId[e.to])} />)}
              {layout.related.map((r) => <path key={r.id} className="edge rel" d={edgePath(base, r)} />)}
              {layout.nodes.map((n) => {
                const c = s.words[n.key]
                return (
                  <g key={n.id} id={`gn-${n.id}`} className={`node${n.kind === 'base' ? ' base' : ''}${n.id === sel && !relSel ? ' sel' : ''}`} transform={`translate(${n.x - n.w / 2} ${n.y - n.h / 2})`}
                    tabIndex={n.id === sel ? 0 : -1} role="button" aria-pressed={n.id === sel}
                    aria-label={`${n.word}, ${n.pos}${n.kind === 'base' ? ', base word' : ''}. ${STAGE_LABEL[stageOf(c)]}.`}
                    onClick={() => { setSel(n.id); setRelSel(null) }} onKeyDown={(e) => onKey(e, n.id)}>
                    <rect width={n.w} height={n.h} rx="6" />
                    <text x={n.w / 2} y={n.h / 2 - 3} textAnchor="middle" dominantBaseline="middle">{n.word}</text>
                    <text className="pos" x={n.w / 2} y={n.h - 8} textAnchor="middle">{n.posLabel}</text>
                    {stageIndex(c) ? <circle cx={n.w - 8} cy={8} r="3" fill={`var(--stage-${stageIndex(c)})`} /> : null}
                  </g>
                )
              })}
              {layout.related.map((r) => (
                <g key={r.id} className={`node rel${relSel === r.word ? ' sel' : ''}`} transform={`translate(${r.x - r.w / 2} ${r.y - r.h / 2})`} tabIndex={0} role="button"
                  aria-label={`${r.word}: related in meaning, not a member of this family`} onClick={() => setRelSel(r.word)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setRelSel(r.word) } }}>
                  <rect width={r.w} height={r.h} rx="6" />
                  <text x={r.w / 2} y={r.h / 2 + 1} textAnchor="middle" dominantBaseline="middle">{r.word}</text>
                </g>
              ))}
            </svg>
            <div className="graph-legend" aria-hidden="true"><span><i />same family</span><span><i className="rel" />related meaning</span></div>
          </div>
          {rel ? (
            <div className="graph-panel" aria-live="polite">
              <div className="stack-s"><span className="word-title" style={{ fontSize: '1.375rem' }}>{rel.word}</span><span className="pill">related in meaning</span></div>
              <p className="def" style={{ fontSize: '1.0625rem' }}>{rel.note}</p>
              <p className="small muted">This word is not built from “{fam.base}”. It is shown because learners often choose between the two.</p>
              {relKey ? <div className="row"><button className="btn sm" onClick={() => ui.openWord(relKey)}>Open its entry<Icon name="right" size={14} /></button></div> : null}
            </div>
          ) : <NodePanel m={member} fam={fam} />}
        </div>
      )}
    </div>
  )
}
