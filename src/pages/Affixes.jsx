import React, { useMemo, useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { AFFIXES, affixMatches } from '../lib/data.js'
import { affixQ } from '../lib/exercises.js'
import { shuffle } from '../lib/util.js'
import { Tabs, Empty, Icon, SpeakBtn, useUI } from '../components/ui.jsx'
import { WordLink } from '../components/Word.jsx'
import { QuizRunner } from '../components/Quiz.jsx'

const KINDS = [
  { id: 'prefixes', name: 'Prefixes', one: 'prefix', code: 'p', note: 'Added to the start of a word. A prefix changes the meaning.' },
  { id: 'suffixes', name: 'Suffixes', one: 'suffix', code: 's', note: 'Added to the end of a word. A suffix usually changes the part of speech.' },
  { id: 'roots', name: 'Roots', one: 'root', code: 'r', note: 'The core of a word, often from Latin or Greek. One root, many words.' },
]
const clean = (x) => String(x).toLowerCase().replace(/[^a-z]/g, '')

export default function Affixes({ param }) {
  const { index } = useStore()
  const ui = useUI()
  const [quiz, setQuiz] = useState(null)
  const [q, setQ] = useState('')

  // The address is "p-re", "s-tion" or "r-spect".
  const code = param ? param[0] : ''
  const kind = KINDS.find((k) => k.code === code) || KINDS[0]
  const want = param ? param.slice(2) : ''
  const items = AFFIXES[kind.id] || []
  const label = want ? (kind.code === 'p' ? `${want}-` : kind.code === 's' ? `-${want}` : want) : ''
  const sel = want ? items.find((it) => clean(it.id) === want) || items.find((it) => affixMatches(it, label)) : null

  const inLibrary = useMemo(() => {
    if (!sel || kind.id === 'roots') return []
    return index.words.filter((w) => w.affixes.some((a) => affixMatches(sel, a))).slice(0, 60)
  }, [sel, index, kind.id])

  if (quiz) return <div className="page"><QuizRunner title="Word building" questions={quiz} onExit={() => setQuiz(null)} /></div>

  const startQuiz = (list, k) => setQuiz(shuffle(list.flatMap((it) => [affixQ(it, k), affixQ(it, k)])).filter(Boolean).filter((x, i, a) => a.findIndex((y) => y.answer === x.answer) === i).slice(0, 10))
  const t = q.trim().toLowerCase()
  const shown = items.filter((it) => !t || it.affix.toLowerCase().includes(t) || it.meaning.toLowerCase().includes(t) || (it.examples || []).some((e) => e.word.toLowerCase().includes(t)))

  if (!AFFIXES.prefixes.length && !AFFIXES.suffixes.length) return <div className="page"><Empty title="Word-building lessons are not installed">The file src/data/affixes.json is missing.</Empty></div>

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Word parts</h1><p>Learn the building blocks and you can understand hundreds of new words. But check each word: the same letters do not always mean the same thing.</p></div>
        <button className="btn primary" onClick={() => startQuiz(items, kind.one)}>Test me on {kind.name.toLowerCase()}</button>
      </div>
      <Tabs value={kind.id} onChange={(id) => ui.go('affixes', KINDS.find((k) => k.id === id).code)} tabs={KINDS.map((k) => ({ id: k.id, name: k.name, count: (AFFIXES[k.id] || []).length }))} />

      {sel ? (
        <div className="stack">
          <div className="row"><button className="btn sm ghost" onClick={() => ui.go('affixes', kind.code)}><Icon name="left" size={15} />All {kind.name.toLowerCase()}</button></div>
          <div className="card stack">
            <div className="row between">
              <div className="row"><span className="word-title">{sel.affix}</span>{sel.makes ? <span className="pill accent">makes {sel.makes}s</span> : null}{sel.origin ? <span className="pill outline">{sel.origin}</span> : null}</div>
              <button className="btn sm" onClick={() => startQuiz([sel, sel, sel], kind.one)}>Quick quiz</button>
            </div>
            <p className="def"><strong>Meaning:</strong> {sel.meaning}</p>
            <p>{sel.explain}</p>
            <div className="table-wrap"><table>
              <thead><tr><th>Word</th>{kind.id !== 'roots' ? <th>Built from</th> : null}<th>Meaning</th></tr></thead>
              <tbody>{(sel.examples || []).map((e) => (
                <tr key={e.word}><td><WordLink word={e.word}><strong>{e.word}</strong></WordLink> <SpeakBtn text={e.word} /></td>{kind.id !== 'roots' ? <td>{e.from || '—'}</td> : null}<td>{e.meaning}</td></tr>
              ))}</tbody>
            </table></div>
            {sel.notes ? <div className="note"><strong>Spelling changes and exceptions.</strong> {sel.notes}</div> : null}
            {(sel.traps || []).length ? (
              <div className="stack-s">
                <h4>Careful: these only look like {sel.affix} words</h4>
                {sel.traps.map((x) => <p key={x.word}><span className="chip static">{x.word}</span> <span className="muted">{x.note}</span></p>)}
              </div>
            ) : null}
            {inLibrary.length ? (
              <div className="stack-s">
                <h4>In your library ({inLibrary.length})</h4>
                <div className="row" style={{ gap: 6 }}>{inLibrary.map((w) => <button key={w.key} className="chip link" onClick={() => ui.openWord(w.key)}>{w.word}</button>)}</div>
              </div>
            ) : null}
          </div>
        </div>
      ) : (
        <>
          <div className="row between"><p className="muted">{kind.note}</p><input className="input" id="af-q" style={{ maxWidth: 280 }} placeholder={`Search ${kind.name.toLowerCase()} or example words`} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" /></div>
          <div className="grid gauto">
            {shown.map((it) => (
              <button key={it.id} className="card fam-card" onClick={() => ui.go('affixes', `${kind.code}-${clean(it.id)}`)}>
                <div className="row between"><h3>{it.affix}</h3>{it.makes ? <span className="pill">{it.makes}</span> : it.origin ? <span className="pill">{it.origin}</span> : null}</div>
                <span>{it.meaning}</span>
                <span className="fam-forms">{(it.examples || []).slice(0, 4).map((e) => e.word).join(' · ')}</span>
              </button>
            ))}
          </div>
          {!shown.length ? <Empty title="Nothing found">Try a different search.</Empty> : null}
        </>
      )}
    </div>
  )
}
