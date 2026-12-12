// Words the learner marked to come back to.
import React, { useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { buildQuiz, getPool } from '../lib/exercises.js'
import { Icon, Empty, useUI } from '../components/ui.jsx'
import { StatusPill, Bn } from '../components/Word.jsx'
import { QuizRunner } from '../components/Quiz.jsx'
import { ReviewSession } from '../components/Review.jsx'

export default function Bookmarks() {
  const { s, index, act } = useStore()
  const ui = useUI()
  const [run, setRun] = useState(null)
  const [sort, setSort] = useState('recent')
  if (run && run.kind === 'quiz') return <div className="page"><QuizRunner title="Bookmarked words" questions={run.questions} onExit={() => setRun(null)} /></div>
  if (run && run.kind === 'cards') return <div className="page"><ReviewSession title="Bookmarked words" items={run.items} onExit={() => setRun(null)} /></div>

  let keys = Object.keys(s.bookmarks).filter((k) => index.byKey[k])
  if (sort === 'az') keys.sort((a, b) => index.byKey[a].word.localeCompare(index.byKey[b].word))
  else keys.sort((a, b) => (s.bookmarks[b] === true ? 0 : s.bookmarks[b]) - (s.bookmarks[a] === true ? 0 : s.bookmarks[a]))
  const pool = getPool('bookmarks', { index, s })

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Saved words</h1><p>{keys.length ? `${keys.length} ${keys.length === 1 ? 'word' : 'words'} you marked to come back to.` : 'Words you mark with the star are collected here.'}</p></div>
        {keys.length ? (
          <div className="row">
            <button className="btn" onClick={() => setRun({ kind: 'cards', items: keys.map((key) => ({ key, dir: 'word' })) })}><Icon name="cards" size={15} />Flashcards</button>
            <button className="btn primary" disabled={pool.length < 2} onClick={() => setRun({ kind: 'quiz', questions: buildQuiz('mixed', { index, s, pool, n: Math.min(12, Math.max(4, pool.length * 2)), showBengali: s.settings.showBengali }) })}><Icon name="tests" size={15} />Practise</button>
          </div>
        ) : null}
      </div>
      {keys.length ? (
        <>
          <div className="toolbar"><select className="select" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort bookmarks"><option value="recent">Newest first</option><option value="az">A to Z</option></select></div>
          <div className="card pad0 list">
            {keys.map((k) => {
              const m = index.byKey[k]
              return (
                <div className="list-row" key={k}>
                  <button className="member-word" onClick={() => ui.openWord(k)}>{m.word}</button>
                  <span className="small muted">{m.pos}</span>
                  <span className="grow small muted trunc">{m.def}<Bn text={m.bn} inline /></span>
                  <StatusPill wkey={k} />
                  <button className="btn sm ghost icon" aria-label={`Remove the bookmark from ${m.word}`} title="Remove bookmark" onClick={() => act.toggleBookmark(k)}><Icon name="star" size={15} fill /></button>
                </div>
              )
            })}
          </div>
        </>
      ) : <Empty title="No saved words yet" action={<button className="btn primary" onClick={() => ui.go('explorer')}>Browse all words</button>}>Open any word and choose Bookmark. Bookmarked words can be practised as their own set.</Empty>}
    </div>
  )
}
