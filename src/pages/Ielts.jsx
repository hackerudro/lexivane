import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { IELTS } from '../lib/data.js'
import { cap, escRe } from '../lib/util.js'
import { Icon, Tabs, Empty, SpeakBtn, useUI } from '../components/ui.jsx'
import { FamilyCard, WordLink, Bn } from '../components/Word.jsx'
import { BarChart } from '../components/charts.jsx'

const mmss = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`

function useTimer() {
  const [left, setLeft] = useState(0)
  const [label, setLabel] = useState('')
  const ref = useRef(null)
  const stop = () => { clearInterval(ref.current); ref.current = null; setLeft(0); setLabel('') }
  const start = (sec, name) => {
    clearInterval(ref.current)
    setLeft(sec); setLabel(name)
    ref.current = setInterval(() => setLeft((x) => { if (x <= 1) { clearInterval(ref.current); ref.current = null; return 0 } return x - 1 }), 1000)
  }
  useEffect(() => () => clearInterval(ref.current), [])
  return { left, label, start, stop, running: !!ref.current && left > 0 }
}

function Vocab({ words }) {
  if (!words || !words.length) return null
  return <div className="row" style={{ gap: 6 }}><span className="tiny faint">Try to use:</span>{words.map((w) => <WordLink key={w} word={w} />)}</div>
}

// All written forms of the suggested words, to check which ones appear in a draft.
function useUsed(words, text) {
  const { index } = useStore()
  return useMemo(() => words.map((w) => {
    const key = index.surface[w.toLowerCase()]
    const fam = key ? index.famById[index.byKey[key].famId] : null
    const forms = fam ? fam.members.flatMap((m) => [m.word, ...m.forms, ...m.alt]) : [w]
    const re = new RegExp(`(^|[^A-Za-z])(${forms.map(escRe).join('|')})(?![A-Za-z])`, 'i')
    return { word: w, used: re.test(text) }
  }), [words, text, index])
}

function WritingPad({ id, task, minWords, minutes }) {
  const { s, act } = useStore()
  const [text, setText] = useState(() => (s.drafts[id] ? s.drafts[id].text : ''))
  const timer = useTimer()
  const used = useUsed(task.vocab || [], text)
  const count = text.trim() ? text.trim().split(/\s+/).length : 0
  useEffect(() => {
    const t = setTimeout(() => { if (text !== ((s.drafts[id] || {}).text || '')) act.saveDraft(id, text) }, 600)
    return () => clearTimeout(t)
  }, [text]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="stack-s">
      <div className="row between">
        <div className="row" style={{ gap: 6 }}><span className="tiny faint">Target vocabulary:</span>{used.map((u) => <span key={u.word} className={`pill ${u.used ? 'good' : 'outline'}`}>{u.used ? <Icon name="check" size={12} /> : null}{u.word}</span>)}</div>
        <div className="row">
          {timer.left ? <span className="timer">{mmss(timer.left)}</span> : null}
          <button className="btn sm" onClick={() => (timer.left ? timer.stop() : timer.start(minutes * 60, 'write'))}><Icon name="clock" size={15} />{timer.left ? 'Stop timer' : `Start ${minutes}-minute timer`}</button>
        </div>
      </div>
      <textarea className="textarea" id={`draft-${id}`} style={{ minHeight: 190 }} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write your answer here. It is saved on this device as you type." aria-label="Your answer" />
      <div className="row between small">
        <span className={count >= minWords ? '' : 'muted'} style={count >= minWords ? { color: 'var(--good)', fontWeight: 600 } : null}>{count} words · aim for at least {minWords}</span>
        <span className="muted">{used.filter((u) => u.used).length} of {used.length} target words used{text ? <> · <button className="btn sm ghost" onClick={() => setText('')}>Clear</button></> : null}</span>
      </div>
    </div>
  )
}

function Task1Data({ data, type }) {
  if (!data || !data.rows) return null
  const single = data.headers.length === 2
  return (
    <div className="stack-s">
      {single ? <BarChart data={data.rows.map((r) => ({ label: String(r[0]).slice(0, 12), value: Number(r[1]) || 0, tip: `${r[0]}: ${r[1]}${data.unit || ''}` }))} unit={data.unit || ''} height={150} /> : null}
      <div className="table-wrap"><table>
        <thead><tr>{data.headers.map((h, i) => <th key={i} className={i ? 'n' : ''}>{h}{i && data.unit ? ` (${data.unit})` : ''}</th>)}</tr></thead>
        <tbody>{data.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className={j ? 'n' : ''}>{v}</td>)}</tr>)}</tbody>
      </table></div>
      <span className="tiny faint">Invented data for practice. In the test this appears as a {type}.</span>
    </div>
  )
}

function SpeakingTab({ topic }) {
  const timer = useTimer()
  return (
    <div className="stack">
      {timer.left ? <div className="note accent row between"><span><strong>{timer.label}</strong></span><span className="row"><span className="timer">{mmss(timer.left)}</span><button className="btn sm" onClick={timer.stop}>Stop</button></span></div> : null}
      <div className="card stack">
        <div><h3>Part 1: short questions about you</h3><p className="small muted">Answer in two or three sentences. Speak aloud for about 20 seconds each.</p></div>
        {topic.speaking.part1.map((q, i) => (
          <div className="stack-s" key={i}><div className="row between"><strong className="grow">{q.q}</strong><SpeakBtn text={q.q} label="Hear the question" /></div><Vocab words={q.vocab} /></div>
        ))}
      </div>
      {topic.speaking.part2.map((c, i) => (
        <div className="card stack" key={i}>
          <div className="row between"><div><h3>Part 2: cue card {i + 1}</h3><p className="small muted">One minute to prepare, then speak for up to two minutes.</p></div>
            <div className="row"><button className="btn sm" onClick={() => timer.start(60, 'Preparation time')}>1 min to prepare</button><button className="btn sm primary" onClick={() => timer.start(120, 'Speaking time')}>2 min to speak</button></div></div>
          <div className="note"><strong>{c.card}</strong><div style={{ marginTop: 6 }}>You should say:</div><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{c.points.map((p) => <li key={p}>{p}</li>)}</ul></div>
          <Vocab words={c.vocab} />
        </div>
      ))}
      <div className="card stack">
        <div><h3>Part 3: discussion</h3><p className="small muted">Give an opinion, a reason and an example. Aim for 40 to 60 seconds each.</p></div>
        {topic.speaking.part3.map((q, i) => (
          <div className="stack-s" key={i}><div className="row between"><strong className="grow">{q.q}</strong><div className="row"><SpeakBtn text={q.q} label="Hear the question" /><button className="btn sm ghost" onClick={() => timer.start(60, 'Speaking time')}>1 min</button></div></div><Vocab words={q.vocab} /></div>
        ))}
      </div>
    </div>
  )
}

function Topic({ topic }) {
  const { index } = useStore()
  const ui = useUI()
  const [tab, setTab] = useState('vocab')
  const fams = index.families.filter((f) => f.topics.includes(topic.id)).sort((a, b) => a.priority - b.priority)
  return (
    <div className="page">
      <nav className="crumbs" aria-label="Breadcrumb"><button onClick={() => ui.go('pathways')}>Word lists</button><span aria-hidden="true">/</span><button onClick={() => ui.go('ielts')}>Exam topics</button><span aria-hidden="true">/</span><span>{topic.name}</span></nav>
      <div className="page-head"><div><h1>{topic.name}</h1><p>{topic.intro}</p></div></div>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'vocab', name: 'Vocabulary' }, { id: 'speaking', name: 'Speaking practice' }, { id: 'writing', name: 'Writing practice' }]} />

      {tab === 'vocab' ? (
        <div className="stack">
          <div className="card stack">
            <h3>Natural collocations</h3>
            {topic.collocations.map((c) => <div className="row between" key={c.phrase} style={{ alignItems: 'flex-start' }}><span className="grow"><strong>{c.phrase}</strong><br /><span className="small muted">{c.example}</span></span><SpeakBtn text={c.example} /></div>)}
          </div>
          <div className="card stack">
            <h3>Topic words</h3>
            <div className="table-wrap"><table><tbody>{topic.topicWords.map((w) => <tr key={w.word}><td><strong>{w.word}</strong> <SpeakBtn text={w.word} /></td><td><span className="pill">{w.pos}</span></td><td>{w.meaning}<Bn text={w.bn} inline /></td></tr>)}</tbody></table></div>
          </div>
          <h3>Word families for this topic ({fams.length})</h3>
          {fams.length ? <div className="card pad0 fam-list">{fams.map((f) => <FamilyCard key={f.id} fam={f} />)}</div> : <p className="muted">No family is tagged with this topic yet.</p>}
        </div>
      ) : null}

      {tab === 'speaking' ? <SpeakingTab topic={topic} /> : null}

      {tab === 'writing' ? (
        <div className="stack">
          {topic.writing.task1.map((t, i) => (
            <div className="card stack" key={`t1-${i}`}>
              <div className="row between"><h3>Writing Task 1</h3><span className="pill">{t.type}</span></div>
              <p className="def">{t.prompt}</p>
              <Task1Data data={t.data} type={t.type} />
              <WritingPad id={`${topic.id}-t1-${i}`} task={t} minWords={150} minutes={20} />
            </div>
          ))}
          {topic.writing.task2.map((t, i) => (
            <div className="card stack" key={`t2-${i}`}>
              <div className="row between"><h3>Writing Task 2</h3><span className="pill">{cap(t.type.replace(/-/g, ' '))}</span></div>
              <p className="def">{t.prompt}</p>
              {(t.ideas || []).length ? <details><summary className="small" style={{ cursor: 'pointer', fontWeight: 600 }}>Need ideas?</summary><ul className="small muted" style={{ margin: '6px 0 0', paddingLeft: 18 }}>{t.ideas.map((x) => <li key={x}>{x}</li>)}</ul></details> : null}
              <WritingPad id={`${topic.id}-t2-${i}`} task={t} minWords={250} minutes={40} />
            </div>
          ))}
        </div>
      ) : null}
      <p className="tiny faint">This app does not give IELTS band scores. Scores can only come from a trained examiner or an official test. Use these tasks to practise ideas, structure and vocabulary.</p>
    </div>
  )
}

export default function Ielts({ param }) {
  const { s, index } = useStore()
  const ui = useUI()
  const topic = IELTS.topics.find((t) => t.id === param)
  if (topic) return <Topic key={topic.id} topic={topic} />
  if (!IELTS.topics.length) return <div className="page"><Empty title="Topic content is not installed">The file src/data/ielts.json is missing.</Empty></div>
  return (
    <div className="page">
      <div className="page-head"><div><h1>Exam topics</h1><p>Fourteen topics that are common in the speaking and writing tasks of English exams such as IELTS. Each has word families, collocations, speaking questions in three parts and two kinds of writing task.</p></div></div>
      <div className="grid gauto">
        {IELTS.topics.map((t) => {
          const fams = index.families.filter((f) => f.topics.includes(t.id))
          const done = fams.filter((f) => s.families[f.id]).length
          return (
            <button key={t.id} className="card fam-card" onClick={() => ui.go('ielts', t.id)}>
              <div className="row between"><h3>{t.name}</h3><span className="pill">{done}/{fams.length} families</span></div>
              <span className="small muted">{t.intro}</span>
              <span className="tiny faint">{t.speaking.part1.length + t.speaking.part2.length + t.speaking.part3.length} speaking questions · {t.writing.task1.length + t.writing.task2.length} writing tasks</span>
            </button>
          )
        })}
      </div>
      <div className="note">Practice material written for Lexivane in the style of IELTS tasks. It is not taken from real past papers. Lexivane is not affiliated with or endorsed by IELTS or any other exam board, and it does not estimate band scores.</div>
    </div>
  )
}
