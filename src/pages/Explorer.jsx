import React, { useMemo, useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { LISTS, LEVELS, POS, CONFUSED, CONVERTER } from '../lib/data.js'
import { statusOf, STATUS_LABEL } from '../lib/srs.js'
import { buildQuiz, converterQ } from '../lib/exercises.js'
import { shuffle, cap } from '../lib/util.js'
import { Tabs, Empty, SpeakBtn, useUI } from '../components/ui.jsx'
import { StatusPill, Bn, WordLink } from '../components/Word.jsx'
import { QuizRunner } from '../components/Quiz.jsx'

function AllWords() {
  const { s, index, tick } = useStore()
  const ui = useUI()
  const [q, setQ] = useState('')
  const [pos, setPos] = useState('')
  const [level, setLevel] = useState('')
  const [list, setList] = useState('')
  const [freq, setFreq] = useState('')
  const [status, setStatus] = useState('')
  const [limit, setLimit] = useState(80)
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase()
    return index.words.filter((w) => {
      if (t && !(w.word.toLowerCase().includes(t) || w.def.toLowerCase().includes(t) || w.bn.includes(q.trim()) || w.syn.some((x) => x.toLowerCase().includes(t)))) return false
      if (pos && w.pos !== pos) return false
      if (level && (w.cefr || index.famById[w.famId].level) !== level) return false
      if (list && !index.famById[w.famId].lists.includes(list)) return false
      if (freq && w.freq !== freq) return false
      if (status && statusOf(s.words[w.key]) !== status) return false
      return true
    }).sort((a, b) => a.word.localeCompare(b.word))
  }, [index, q, pos, level, list, freq, status, tick]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="stack">
      <div className="card flat">
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
          <input className="input" id="ex-q" placeholder="Word, meaning or synonym" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search words" />
          <select className="select" id="ex-pos" value={pos} onChange={(e) => setPos(e.target.value)} aria-label="Part of speech"><option value="">Any part of speech</option>{POS.map((p) => <option key={p} value={p}>{cap(p)}</option>)}</select>
          <select className="select" id="ex-level" value={level} onChange={(e) => setLevel(e.target.value)} aria-label="Difficulty"><option value="">Any difficulty</option>{LEVELS.map((l) => <option key={l}>{l}</option>)}</select>
          <select className="select" id="ex-list" value={list} onChange={(e) => setList(e.target.value)} aria-label="Category"><option value="">All categories</option>{LISTS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
          <select className="select" id="ex-freq" value={freq} onChange={(e) => setFreq(e.target.value)} aria-label="How common the word is"><option value="">Any frequency</option><option value="high">Very common</option><option value="medium">Common</option><option value="low">Less common</option></select>
          <select className="select" id="ex-status" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">Any status</option>{Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </div>
      </div>
      <p className="small muted">{rows.length} unique word{rows.length === 1 ? '' : 's'}. A word that appears in several lists is counted once.</p>
      {rows.length ? (
        <div className="card table-wrap" style={{ padding: 0 }}>
          <table>
            <thead><tr><th>Word</th><th>Type</th><th>Meaning</th><th className="hide-s">Level</th><th>Status</th></tr></thead>
            <tbody>
              {rows.slice(0, limit).map((w) => (
                <tr key={w.key} className="click" onClick={() => ui.openWord(w.key)}>
                  <td><strong>{w.word}</strong><div className="tiny faint">{w.say}</div></td>
                  <td><span className="pill">{w.pos}</span></td>
                  <td>{w.def}<Bn text={w.bn} inline /></td>
                  <td className="hide-s">{w.cefr || '—'}</td>
                  <td><StatusPill wkey={w.key} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <Empty title="No word matches">Try a shorter search or clear a filter.</Empty>}
      {rows.length > limit ? <div className="row" style={{ justifyContent: 'center' }}><button className="btn" onClick={() => setLimit(limit + 80)}>Show 80 more</button></div> : null}
    </div>
  )
}

function Confused({ onQuiz }) {
  const { s } = useStore()
  const [q, setQ] = useState('')
  const [kind, setKind] = useState('')
  const t = q.trim().toLowerCase()
  const groups = CONFUSED.filter((g) => (!kind || g.kind === kind) && (!t || g.title.toLowerCase().includes(t) || g.words.some((w) => w.meaning.toLowerCase().includes(t))))
  return (
    <div className="stack">
      <div className="row between">
        <div className="row grow">
          <input className="input" id="cf-q" style={{ maxWidth: 320 }} placeholder="Search, for example: affect" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search confused words" />
          <button className={`chip${kind === '' ? ' on' : ''}`} onClick={() => setKind('')}>All</button>
          <button className={`chip${kind === 'nuance' ? ' on' : ''}`} onClick={() => setKind('nuance')}>Similar meaning</button>
          <button className={`chip${kind === 'confusable' ? ' on' : ''}`} onClick={() => setKind('confusable')}>Look or sound alike</button>
        </div>
        <button className="btn primary" onClick={onQuiz} disabled={!CONFUSED.length}>Test me on these</button>
      </div>
      {groups.map((g) => (
        <div className="card stack" key={g.id}>
          <div className="row between"><h3>{g.title}</h3><span className="pill">{g.kind === 'confusable' ? 'Look or sound alike' : 'Similar meaning, different use'}</span></div>
          <div className="compare">
            {g.words.map((w) => (
              <div key={w.word} className="stack-s">
                <div className="row" style={{ gap: 4 }}><WordLink word={w.word}><strong>{w.word}</strong></WordLink><span className="pill outline">{w.pos}</span><SpeakBtn text={w.word} /></div>
                <span>{w.meaning}</span>
                {s.settings.showBengali && w.bn ? <span className="bn muted small">{w.bn}</span> : null}
                <span className="small muted">“{w.example}”</span>
              </div>
            ))}
          </div>
          <p><strong>Why they are not interchangeable.</strong> {g.difference}</p>
          {g.tip ? <div className="note accent">{g.tip}</div> : null}
        </div>
      ))}
      {!groups.length ? <Empty title="Nothing found">Try another word.</Empty> : null}
    </div>
  )
}

const CATS = ['change', 'thinking', 'communication', 'problems', 'work', 'quantity', 'cause-effect', 'opinion', 'time', 'people']

function Converter({ onQuiz }) {
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const t = q.trim().toLowerCase()
  const rows = CONVERTER.filter((e) => (!cat || e.category === cat) && (!t || e.basic.toLowerCase().includes(t) || e.alternatives.some((a) => a.word.toLowerCase().includes(t))))
  return (
    <div className="stack">
      <div className="row between">
        <input className="input grow" id="cv-q" style={{ maxWidth: 360 }} placeholder="Type a simple expression, for example: make better" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search basic expressions" />
        <button className="btn primary" onClick={onQuiz} disabled={!CONVERTER.length}>Practise rewriting</button>
      </div>
      <div className="row" style={{ gap: 6 }}>
        <button className={`chip${cat === '' ? ' on' : ''}`} onClick={() => setCat('')}>All</button>
        {CATS.filter((c) => CONVERTER.some((e) => e.category === c)).map((c) => <button key={c} className={`chip${cat === c ? ' on' : ''}`} onClick={() => setCat(c)}>{cap(c.replace('-', ' and '))}</button>)}
      </div>
      <div className="note">A precise word is better only when it fits the situation. Each entry also tells you when the simple expression is the natural choice.</div>
      {rows.map((e) => (
        <div className="card stack" key={e.id}>
          <div className="row" style={{ gap: 8 }}><h3>{e.basic}</h3><span className="faint">→</span>{e.alternatives.map((a) => <WordLink key={a.word} word={a.word} />)}</div>
          <p className="muted">Basic: “{e.basicExample}”</p>
          <div className="compare">
            {e.alternatives.map((a) => (
              <div key={a.word} className="stack-s"><strong>{a.word}</strong><span className="small">{a.when}</span><span className="small muted">“{a.example}” <SpeakBtn text={a.example} /></span></div>
            ))}
          </div>
          {e.keepSimple ? <p className="small"><strong>Keep it simple when:</strong> {e.keepSimple}</p> : null}
        </div>
      ))}
      {!rows.length ? <Empty title="No expression found">Try a different phrase.</Empty> : null}
    </div>
  )
}

export default function Explorer({ param }) {
  const { s, index } = useStore()
  const ui = useUI()
  const tab = ['confused', 'converter'].includes(param) ? param : 'words'
  const [quiz, setQuiz] = useState(null)
  if (quiz) return <div className="page"><QuizRunner title={quiz.title} questions={quiz.questions} onExit={() => setQuiz(null)} /></div>
  return (
    <div className="page">
      <div className="page-head"><div><h1>All words</h1><p>Search every word, compare words that are easy to confuse, and upgrade basic expressions.</p></div></div>
      <Tabs value={tab} onChange={(t) => ui.go('explorer', t === 'words' ? '' : t)} tabs={[{ id: 'words', name: 'All words', count: index.words.length }, { id: 'confused', name: 'Commonly Confused Words', count: CONFUSED.length }, { id: 'converter', name: 'Basic to Advanced', count: CONVERTER.length }]} />
      {tab === 'words' ? <AllWords /> : null}
      {tab === 'confused' ? <Confused onQuiz={() => setQuiz({ title: 'Commonly confused words', questions: buildQuiz('confused', { index, s, pool: [], n: 12 }) })} /> : null}
      {tab === 'converter' ? <Converter onQuiz={() => setQuiz({ title: 'Basic to advanced', questions: shuffle(CONVERTER).map(converterQ).filter(Boolean).slice(0, 8) })} /> : null}
    </div>
  )
}
