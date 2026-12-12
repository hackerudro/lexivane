import React, { useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { buildQuiz, getPool } from '../lib/exercises.js'
import { familiesToCSV, toCSV } from '../lib/io.js'
import { fmtDate, cap } from '../lib/util.js'
import { Icon, Tabs, Empty, ExportBox, useUI } from '../components/ui.jsx'
import { StatusPill, Bn } from '../components/Word.jsx'
import { QuizRunner } from '../components/Quiz.jsx'
import { ReviewSession } from '../components/Review.jsx'

function WordRows({ keys, extra }) {
  const { index } = useStore()
  const ui = useUI()
  return (
    <div className="card table-wrap" style={{ padding: 0 }}>
      <table><tbody>
        {keys.filter((k) => index.byKey[k]).map((k) => {
          const w = index.byKey[k]
          return (
            <tr key={k} className="click" onClick={() => ui.openWord(k)}>
              <td><strong>{w.word}</strong> <span className="pill">{w.pos}</span></td>
              <td>{extra ? extra(k, w) : <>{w.def}<Bn text={w.bn} inline /></>}</td>
              <td><StatusPill wkey={k} /></td>
            </tr>
          )
        })}
      </tbody></table>
    </div>
  )
}

export default function Notebook({ param }) {
  const { s, index, act } = useStore()
  const ui = useUI()
  const tab = ['notes', 'mistakes', 'reports', 'export'].includes(param) ? param : 'mine'
  const [run, setRun] = useState(null)
  const [box, setBox] = useState(null)
  const [q, setQ] = useState('')

  if (run && run.kind === 'quiz') return <div className="page"><QuizRunner title={run.title} questions={run.questions} onExit={() => setRun(null)} /></div>
  if (run && run.kind === 'cards') return <div className="page"><ReviewSession title={run.title} items={run.items} onExit={() => setRun(null)} /></div>

  const mine = index.families.filter((f) => f.custom)
  const bookmarks = Object.keys(s.bookmarks).filter((k) => index.byKey[k])
  const noted = Object.keys(s.notes).filter((k) => index.byKey[k])
  const edited = Object.keys(s.overrides).filter((k) => index.byKey[k])
  const t = q.trim().toLowerCase()
  const mineShown = mine.filter((f) => !t || f.members.some((m) => m.word.toLowerCase().includes(t) || m.def.toLowerCase().includes(t)))

  const exportNotebook = (fmt) => {
    const fams = mine
    if (fmt === 'json') setBox({ title: 'My vocabulary (JSON)', filename: 'lexivane-my-vocabulary.json', mime: 'application/json', text: JSON.stringify(s.custom, null, 1) })
    else setBox({ title: 'My vocabulary (CSV)', filename: 'lexivane-my-vocabulary.csv', mime: 'text/csv', text: familiesToCSV(fams) })
  }
  const exportStudy = () => {
    const rows = [['word', 'part of speech', 'definition', 'bengali', 'pronunciation', 'example', 'my note', 'my sentences', 'bookmarked', 'correct', 'wrong']]
    const keys = new Set([...bookmarks, ...noted, ...Object.keys(s.words)])
    for (const k of keys) {
      const w = index.byKey[k]
      if (!w) continue
      const n = s.notes[k] || {}
      const c = s.words[k] || {}
      rows.push([w.word, w.pos, w.def, w.bn, w.say, w.ex.everyday || w.ex.professional, n.note || '', (n.sentences || []).join(' | '), s.bookmarks[k] ? 'yes' : '', c.ok || 0, c.bad || 0])
    }
    setBox({ title: 'Study list (CSV)', filename: 'lexivane-study-list.csv', mime: 'text/csv', text: toCSV(rows) })
  }
  const exportAll = () => setBox({ title: 'Whole library (CSV)', filename: 'lexivane-library.csv', mime: 'text/csv', text: familiesToCSV(index.families) })

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>My own words</h1><p>Your own words, your notes and sentences, the answers you got wrong and the problems you reported.</p></div>
        <button className="btn primary" onClick={() => ui.newWord()}><Icon name="plus" />Add a word</button>
      </div>
      <Tabs value={tab} onChange={(id) => ui.go('notebook', id === 'mine' ? '' : id)} tabs={[
        { id: 'mine', name: 'Words I added', count: mine.reduce((a, f) => a + f.members.length, 0) },
        { id: 'notes', name: 'Notes and sentences', count: noted.length },
        { id: 'mistakes', name: 'Incorrect answers', count: s.mistakes.length },
        { id: 'reports', name: 'Reported problems', count: (s.reports || []).length },
        { id: 'export', name: 'Export' },
      ]} />

      {tab === 'mine' ? (
        <div className="stack">
          {mine.length ? <input className="input" id="nb-q" style={{ maxWidth: 320 }} placeholder="Search my words" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search my words" /> : null}
          {mineShown.map((f) => (
            <div className="card stack-s" key={f.id}>
              <div className="row between">
                <h3>{cap(f.base)} <span className="faint small">family · {f.members.length} word{f.members.length === 1 ? '' : 's'}</span></h3>
                <div className="row">
                  <button className="btn sm" onClick={() => ui.newWord(f.id)}><Icon name="plus" size={15} />Add a form</button>
                  <button className="btn sm" onClick={() => ui.go('family', f.id)}>Open</button>
                  {!s.families[f.id] ? <button className="btn sm primary" onClick={() => ui.go('lesson', f.id)}>Study</button> : null}
                </div>
              </div>
              {f.members.map((m) => (
                <div className="row between" key={m.key} style={{ borderTop: '1px solid var(--line)', paddingTop: 6 }}>
                  <span className="grow"><button className="member-word" onClick={() => ui.openWord(m.key)}>{m.word}</button> <span className="pill">{m.pos}</span> <span className="muted">{m.def}</span><Bn text={m.bn} inline /></span>
                  <button className="btn sm ghost icon" aria-label={`Edit ${m.word}`} onClick={() => ui.editWord(m.key)}><Icon name="edit" size={15} /></button>
                </div>
              ))}
            </div>
          ))}
          {!mine.length ? <Empty title="No personal words yet" action={<button className="btn primary" onClick={() => ui.newWord()}>Add your first word</button>}>Add words you meet in books, meetings or films. Give several words the same family name to build your own word family. You can also import a CSV or JSON file in Settings.</Empty> : null}
          {edited.length ? (
            <div className="stack-s"><h4>Built-in words you edited ({edited.length})</h4><WordRows keys={edited} /></div>
          ) : null}
        </div>
      ) : null}

      {tab === 'bookmarks' ? (
        bookmarks.length ? (
          <div className="stack">
            <div className="row"><button className="btn primary" onClick={() => setRun({ kind: 'cards', title: 'Bookmarked words', items: bookmarks.map((key) => ({ key, dir: 'word' })) })}><Icon name="cards" />Flashcards</button>
              <button className="btn" disabled={bookmarks.length < 2} onClick={() => setRun({ kind: 'quiz', title: 'Bookmarked words', questions: buildQuiz('mixed', { index, s, pool: getPool('bookmarks', { index, s }), n: 10, showBengali: s.settings.showBengali }) })}>Mixed test</button></div>
            <WordRows keys={bookmarks.sort((a, b) => s.bookmarks[b] - s.bookmarks[a])} />
          </div>
        ) : <Empty title="No bookmarks yet">Open any word and press Bookmark, or press B on a flashcard, to collect difficult words here.</Empty>
      ) : null}

      {tab === 'notes' ? (
        noted.length ? <WordRows keys={noted} extra={(k) => { const n = s.notes[k]; return <>{n.note ? <div>{n.note}</div> : null}{(n.sentences || []).map((x, i) => <div key={i} className="muted">“{x}”</div>)}</> }} />
          : <Empty title="No notes yet">Every word page has a place for your own note, memory trick and example sentences. They are collected here.</Empty>
      ) : null}

      {tab === 'mistakes' ? (
        s.mistakes.length ? (
          <div className="stack">
            <div className="row">
              <button className="btn primary" onClick={() => setRun({ kind: 'quiz', title: 'Mistake review', questions: buildQuiz('mixed', { index, s, pool: getPool('mistakes', { index, s }), n: 12, showBengali: s.settings.showBengali }) })} disabled={getPool('mistakes', { index, s }).length < 2}><Icon name="tests" />Practise these words</button>
              <button className="btn danger" onClick={() => ui.confirm({ title: 'Clear the mistake list?', body: 'The list is emptied. Your review schedule does not change.', danger: true, yes: 'Clear list', onYes: act.clearMistakes })}>Clear list</button>
            </div>
            <div className="card table-wrap" style={{ padding: 0 }}>
              <table>
                <thead><tr><th>Date</th><th>Exercise</th><th>Question</th><th>Your answer</th><th>Correct answer</th><th /></tr></thead>
                <tbody>{s.mistakes.slice(0, 150).map((m) => (
                  <tr key={m.t + m.prompt}>
                    <td className="small faint" style={{ whiteSpace: 'nowrap' }}>{fmtDate(m.t, { day: 'numeric', month: 'short' })}</td>
                    <td><span className="pill">{m.type}</span></td>
                    <td>{m.prompt}</td>
                    <td style={{ color: 'var(--bad)' }}>{m.given || '(empty)'}</td>
                    <td>{(m.keys || []).length === 1 && index.byKey[m.keys[0]] ? <button className="member-word" style={{ fontSize: '1rem' }} onClick={() => ui.openWord(m.keys[0])}>{m.answer}</button> : <strong>{m.answer}</strong>}</td>
                    <td><button className="btn sm ghost icon" aria-label="Remove" onClick={() => act.removeMistake(m.t)}><Icon name="x" size={14} /></button></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </div>
        ) : <Empty title="No incorrect answers recorded">Wrong answers from tests and exercises are listed here so you can study them again.</Empty>
      ) : null}

      {tab === 'reports' ? (
        (s.reports || []).length ? (
          <div className="stack">
            <div className="row between"><p className="small muted">Problems you reported on vocabulary entries. {s.reports.some((r) => !r.sent) ? 'Reports marked “On this device” have not been sent to anyone; export them to share them.' : 'All of these were sent to the editors.'}</p>
              <button className="btn sm" onClick={() => setBox({ title: 'Reported problems (JSON)', filename: 'lexivane-reports.json', mime: 'application/json', text: JSON.stringify(s.reports, null, 1) })}><Icon name="download" size={14} />Export</button></div>
            <div className="card pad0 list">
              {s.reports.map((r) => (
                <div className="list-row" key={r.id} style={{ alignItems: 'flex-start' }}>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div><button className="member-word" onClick={() => (r.key && index.byKey[r.key] ? ui.openWord(r.key) : ui.go('family', r.famId))}>{r.word || (r.key || '').split('|')[0] || r.famId}</button> <span className="pill">{r.field || 'entry'}</span> <span className={`pill ${r.sent ? 'good' : ''}`}>{r.sent ? 'Sent' : 'On this device'}</span></div>
                    <div className="small">{r.message}</div>
                    {r.suggestion ? <div className="small muted">Suggested: {r.suggestion}</div> : null}
                  </div>
                  <span className="small faint" style={{ whiteSpace: 'nowrap' }}>{fmtDate(r.t, { day: 'numeric', month: 'short' })}</span>
                  <button className="btn sm ghost icon" aria-label="Delete this report from this device" onClick={() => act.removeReport(r.id)}><Icon name="trash" size={14} /></button>
                </div>
              ))}
            </div>
          </div>
        ) : <Empty title="No problems reported">If a definition, example or translation looks wrong, open the word and choose “Report a problem”. Your reports are listed here.</Empty>
      ) : null}

      {tab === 'export' ? (
        <div className="grid g2">
          <div className="card stack-s"><h3>Study list</h3><p className="small muted grow">Every word you have studied, bookmarked or annotated, with your notes and results. Opens in Excel, Google Sheets or Anki.</p><button className="btn" style={{ alignSelf: 'flex-start' }} onClick={exportStudy}><Icon name="download" />Export CSV</button></div>
          <div className="card stack-s"><h3>My vocabulary</h3><p className="small muted grow">Only the words and families you added yourself, in the same format the import accepts.</p><div className="row"><button className="btn" disabled={!mine.length} onClick={() => exportNotebook('csv')}><Icon name="download" />CSV</button><button className="btn" disabled={!mine.length} onClick={() => exportNotebook('json')}><Icon name="download" />JSON</button></div></div>
          <div className="card stack-s"><h3>Whole library</h3><p className="small muted grow">All {index.words.length} words with every field, one row per word.</p><button className="btn" style={{ alignSelf: 'flex-start' }} onClick={exportAll}><Icon name="download" />Export CSV</button></div>
          <div className="card stack-s"><h3>Full backup</h3><p className="small muted grow">Progress, settings, notes and your own words in one file. Backup and restore are in Settings.</p><button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => ui.go('prefs', 'data')}>Open Settings</button></div>
        </div>
      ) : null}

      {box ? <ExportBox {...box} onClose={() => setBox(null)} /> : null}
    </div>
  )
}
