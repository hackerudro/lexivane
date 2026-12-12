// IELTS pathways and Roadmap management: read-only views of the two planning files,
// src/data/bands.json and src/data/roadmap.json. They are edited in the repository and
// released with a build, so there is nothing to save here; the page exists so that an
// editor can check the plan against what the library really holds.
import React, { useMemo, useState } from 'react'
import BANDS from '../../data/bands.json'
import ROADMAP from '../../data/roadmap.json'
import { LEVELS, LIST_NAME } from '../../lib/data.js'
import { STAGES, STAGE_LABEL } from '../../lib/srs.js'
import { Bar } from '../../components/ui.jsx'
import { useAdmin, Section, fmtInt } from './shared.jsx'

const pctText = (v) => `${Math.round((Number(v) || 0) * 100)}%`
const list = (v) => (Array.isArray(v) ? v : [])

function RepoNote({ file, what }) {
  return (
    <div className="note">
      {what} are edited in the repository file <span className="mono">{file}</span> and reach learners with the next build and release. Nothing on this page can be changed here, and nothing is stored in the database.
    </div>
  )
}

// ---------- IELTS pathways ----------
function levelRange(start, ceiling) {
  const a = LEVELS.indexOf(start)
  const b = LEVELS.indexOf(ceiling)
  if (a < 0 || b < 0 || b < a) return []
  return LEVELS.slice(a, b + 1)
}

export function PathwaysSection() {
  const { lib } = useAdmin()
  const bands = list(BANDS && BANDS.bands)
  const [open, setOpen] = useState(bands[0] ? bands[0].id : '')

  // Entries per level. An entry's level is its own when it has one, otherwise its family's.
  const perLevel = useMemo(() => {
    const count = Object.fromEntries(LEVELS.map((l) => [l, 0]))
    let other = 0
    for (const w of lib.words) {
      const fam = lib.famById[w.famId]
      const level = LEVELS.includes(w.cefr) ? w.cefr : fam ? fam.level : ''
      if (level in count) count[level] += 1
      else other += 1
    }
    return { count, other }
  }, [lib])
  const inRange = (b) => levelRange(b.engine && b.engine.start, b.engine && b.engine.ceiling).reduce((a, l) => a + perLevel.count[l], 0)
  const current = bands.find((b) => b.id === open) || bands[0]

  if (!bands.length) return <div className="note warn">src/data/bands.json holds no pathways in this build.</div>
  return (
    <div className="stack-l">
      <RepoNote file="src/data/bands.json" what="The pathways" />
      {BANDS.note ? <div className="note warn">{BANDS.note}</div> : null}

      <Section title="Planning targets and what the library holds" sub="The target is an internal planning figure for the curriculum. “Entries in range” counts the entries of this build whose level lies in the pathway’s level range (levels A2 to C2; an entry’s level is an editorial estimate). Pathways share entries, so the rows do not add up to the library.">
        <div className="card pad0 table-wrap">
          <table>
            <thead>
              <tr><th>Pathway</th><th className="n">Planning target</th><th>Level range</th><th className="n">Entries in range</th><th style={{ width: 170 }}>Of the target</th><th>Vocabulary lists</th></tr>
            </thead>
            <tbody>
              {bands.map((b) => {
                const have = inRange(b)
                const range = levelRange(b.engine && b.engine.start, b.engine && b.engine.ceiling)
                const target = Number(b.target) || 0
                return (
                  <tr key={b.id} className="click" onClick={() => setOpen(b.id)} aria-selected={current && current.id === b.id}>
                    <th scope="row"><button className="member-word" onClick={(e) => { e.stopPropagation(); setOpen(b.id) }} aria-pressed={current && current.id === b.id}>Band {b.id}</button> <span className="faint mono tiny">{b.slug}</span></th>
                    <td className="n">{fmtInt(target)}</td>
                    <td className="mono small">{range.length ? `${range[0]} to ${range[range.length - 1]}` : <span className="faint">not set</span>}</td>
                    <td className="n">{fmtInt(have)}</td>
                    <td><div className="row nowrap"><div className="grow"><Bar value={have} max={target || 1} /></div><span className="mono tiny" style={{ minWidth: 40, textAlign: 'end' }}>{target ? `${Math.round((have / target) * 100)}%` : ''}</span></div></td>
                    <td className="small">{list(b.engine && b.engine.lists).map((l) => LIST_NAME[l] || l).join(', ')}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="small muted mono">
          Entries by level in this build: {LEVELS.map((l) => `${l} ${fmtInt(perLevel.count[l])}`).join(' · ')}{perLevel.other ? ` · other ${fmtInt(perLevel.other)}` : ''} · total {fmtInt(lib.words.length)}
        </p>
      </Section>

      {current ? (
        <Section title={`Band ${current.id}`} sub={current.represents}>
          <div className="grid g2" style={{ alignItems: 'start' }}>
            <div className="card stack">
              <h3>Focus</h3>
              <ul className="small" style={{ margin: 0, paddingInlineStart: 18 }}>{list(current.focus).map((x) => <li key={x}>{x}</li>)}</ul>
              <h3>Skills</h3>
              <ul className="small" style={{ margin: 0, paddingInlineStart: 18 }}>{list(current.skills).map((x) => <li key={x}>{x}</li>)}</ul>
              <h3>Vocabulary</h3>
              <ul className="small" style={{ margin: 0, paddingInlineStart: 18 }}>{list(current.vocabulary).map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
            <div className="card stack">
              <h3>Engine settings</h3>
              <p className="small muted">What the workspace does differently for a learner on this pathway.</p>
              <dl className="kv">
                <dt>Starts at level</dt><dd className="mono">{(current.engine && current.engine.start) || 'not set'}</dd>
                <dt>Ceiling level</dt><dd className="mono">{(current.engine && current.engine.ceiling) || 'not set'}</dd>
                <dt>Vocabulary lists</dt><dd>{list(current.engine && current.engine.lists).map((l) => LIST_NAME[l] || l).join(', ') || 'None'}</dd>
                <dt>Production share</dt><dd><span className="mono">{pctText(current.engine && current.engine.production)}</span> <span className="small muted">of practice asks the learner to produce the word (<span className="mono">production</span>)</span></dd>
                <dt>New-material share</dt><dd><span className="mono">{pctText(current.engine && current.engine.newShare)}</span> <span className="small muted">of the daily time is planned for new families (<span className="mono">newShare</span>)</span></dd>
                <dt>Exercise types</dt><dd className="small">{list(current.engine && current.engine.modes).join(', ') || 'None'}</dd>
                <dt>Reading levels</dt><dd className="mono">{list(current.engine && current.engine.reading).join(', ') || 'None'}</dd>
                <dt>Example shown first</dt><dd>{(current.engine && current.engine.example) || 'not set'}</dd>
              </dl>
              <h3>Intensity</h3>
              <p className="small">{current.intensity}</p>
              <h3>Activities</h3>
              <p className="small">{list(current.activities).join(', ')}</p>
            </div>
          </div>
        </Section>
      ) : null}
    </div>
  )
}

// ---------- Roadmap ----------
const STAGE_NAME = (i) => STAGE_LABEL[STAGES[i - 1]] || `stage ${i}`
// How the workspace decides that a milestone is reached, in words. An unknown rule is
// shown as it is written in the file.
function describeMeasure(m) {
  if (!m || typeof m !== 'object') return 'No rule: never marked as reached automatically.'
  const acc = m.accuracy ? ` with at least ${pctText(m.accuracy)} correct` : ''
  switch (m.type) {
    case 'assessment': return 'The placement test has been taken.'
    case 'families': return `${pctText(m.share)} of the pathway’s families started${m.min ? ` (at least ${m.min})` : ''}.`
    case 'days': return `Reviews answered on ${m.n} different days.`
    case 'practice': return `${m.n} answers in ${list(m.modes).join(', ') || 'the named'} exercises${acc}.`
    case 'stage': return `${pctText(m.share)} of ${m.of === 'studied' ? 'the words studied so far' : 'the pathway’s words'} at “${STAGE_NAME(m.stage)}” or higher${m.min ? ` (at least ${m.min} words)` : ''}.`
    case 'topics': return `Words studied from ${m.n} different topics.`
    case 'reading': return `${m.n} reading passages finished${m.pathway ? ' at the pathway’s reading levels' : ''}${m.hardest ? ' at the pathway’s hardest reading level' : ''}.`
    case 'language': return `${m.n} exam language sets for ${m.skill || 'any skill'} practised.`
    case 'drafts': return `${m.n} writing drafts saved.`
    case 'attention': return `No more than ${m.max} words marked as needing attention.`
    case 'accuracy': return `At least ${pctText(m.accuracy)} correct over the last ${m.days} days, with ${m.answers} answers or more.`
    case 'checks': return `Ticked by the learner: ${list(m.items).length} checklist items. Not measured by the workspace.`
    default: return `Rule “${m.type || 'unknown'}”: ${JSON.stringify(m)}`
  }
}

export function RoadmapSection() {
  const stages = list(ROADMAP && ROADMAP.stages)
  const totalWeight = stages.reduce((a, s) => a + (Number(s.weight) || 0), 0)
  if (!stages.length) return <div className="note warn">src/data/roadmap.json holds no stages in this build.</div>
  return (
    <div className="stack-l">
      <RepoNote file="src/data/roadmap.json" what="The roadmap’s stages and milestones" />
      {ROADMAP.note ? <div className="note warn">{ROADMAP.note}</div> : null}

      <Section title="Stages" sub="The weight is each stage’s share of the whole roadmap. Under each stage, “How it is measured” puts the milestone’s rule into words; the rule itself, as written in the file, is printed beneath it and is what the workspace follows.">
        <div className="card pad0 table-wrap">
          <table>
            <thead><tr><th>Stage</th><th>Summary</th><th className="n">Milestones</th><th className="n">Weight</th></tr></thead>
            <tbody>
              {stages.map((s, i) => (
                <tr key={s.id}>
                  <th scope="row" style={{ whiteSpace: 'normal' }}><button className="member-word" onClick={() => { const el = document.getElementById(`rm-${s.id}`); if (el) el.scrollIntoView({ block: 'start' }) }}>{i + 1}. {s.title}</button> <span className="faint mono tiny">{s.id}</span></th>
                  <td className="small muted">{s.summary}</td>
                  <td className="n">{list(s.milestones).length}</td>
                  <td className="n">{s.weight === undefined ? '' : pctText(s.weight)}</td>
                </tr>
              ))}
              <tr><th scope="row">Total</th><td /><td className="n"><strong>{stages.reduce((a, s) => a + list(s.milestones).length, 0)}</strong></td><td className="n"><strong>{pctText(totalWeight)}</strong></td></tr>
            </tbody>
          </table>
        </div>
        {Math.abs(totalWeight - 1) > 0.001 ? <div className="note bad" role="alert">The stage weights add up to {pctText(totalWeight)}, not 100%. Correct src/data/roadmap.json.</div> : null}
      </Section>

      {stages.map((s, i) => (
        <section className="stack" key={s.id} id={`rm-${s.id}`}>
          <div><h2>{i + 1}. {s.title}</h2><p className="small muted" style={{ marginTop: 2 }}>{s.summary}</p></div>
          <div className="card pad0 table-wrap">
            <table>
              <thead><tr><th style={{ width: '24%' }}>Milestone</th><th>What the learner is told</th><th style={{ width: '30%' }}>How it is measured</th><th>Skill</th><th>Opens</th></tr></thead>
              <tbody>
                {list(s.milestones).map((m) => (
                  <tr key={m.id}>
                    <th scope="row" style={{ whiteSpace: 'normal' }}>{m.title}<div className="faint mono tiny" style={{ fontWeight: 400 }}>{m.id}</div></th>
                    <td className="small">{m.text}</td>
                    <td className="small">
                      {describeMeasure(m.measure)}
                      <div className="faint mono tiny" style={{ wordBreak: 'break-word' }}>{m.measure && m.measure.type !== 'checks' ? JSON.stringify(m.measure) : ''}</div>
                      {m.measure && m.measure.type === 'checks' ? <ul style={{ margin: '4px 0 0', paddingInlineStart: 16 }}>{list(m.measure.items).map((it) => <li key={it.id}>{it.text}</li>)}</ul> : null}
                    </td>
                    <td className="small">{m.skill || <span className="faint">any</span>}</td>
                    <td className="mono small">{m.link ? `#${m.link}` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  )
}
