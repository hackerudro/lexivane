import React, { useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { LISTS } from '../lib/data.js'
import { getPool } from '../lib/exercises.js'
import { shuffle } from '../lib/util.js'
import { Icon, Field } from '../components/ui.jsx'
import { ReviewSession, DIRECTIONS } from '../components/Review.jsx'

const DECKS = [
  { id: 'due', name: 'Due for review', note: 'The cards your schedule wants now. Ratings move them forward.' },
  { id: 'studied', name: 'All studied words', note: 'Extra practice. Only “Forgot” changes the schedule.' },
  { id: 'difficult', name: 'Difficult words', note: 'Words you have answered wrongly.' },
  { id: 'bookmarks', name: 'Bookmarked words', note: 'Words you marked with a star.' },
  { id: 'all', name: 'Browse the whole library', note: 'Preview any word. Unstudied words are not scheduled.' },
]

export default function Flashcards({ stats }) {
  const { s, index } = useStore()
  const [deck, setDeck] = useState(stats.due.length ? 'due' : stats.introduced ? 'studied' : 'all')
  const [list, setList] = useState('')
  const [dir, setDir] = useState('word')
  const [count, setCount] = useState(20)
  const [session, setSession] = useState(null)

  const pool = (id) => {
    let p = getPool(id, { index, s })
    if (list) p = p.filter((w) => index.famById[w.famId].lists.includes(list))
    return p
  }
  const sizes = Object.fromEntries(DECKS.map((d) => [d.id, pool(d.id).length]))

  const start = () => {
    let words = pool(deck)
    words = deck === 'due' ? words.sort((a, b) => s.words[a.key].due - s.words[b.key].due) : shuffle(words)
    const usable = dir === 'bn' ? words.filter((w) => w.bn) : dir === 'def' ? words.filter((w) => w.def) : words
    setSession(usable.slice(0, count).map((w) => ({ key: w.key, dir })))
  }

  if (session) return <div className="page"><ReviewSession items={session} title={DECKS.find((d) => d.id === deck).name} onExit={() => setSession(null)} /></div>

  return (
    <div className="page">
      <div className="page-head"><div><h1>Flashcards</h1><p>See the prompt, recall the answer in your head, then reveal it and rate yourself honestly. That effort of recalling is what builds memory.</p></div></div>

      <div className="grid g2">
        <div className="card stack">
          <h3>1. Choose a deck</h3>
          <div className="opts">
            {DECKS.map((d) => (
              <button key={d.id} className={`opt${deck === d.id ? ' right' : ''}`} onClick={() => setDeck(d.id)} aria-pressed={deck === d.id}>
                <span className="grow"><strong>{d.name}</strong><br /><span className="small muted">{d.note}</span></span>
                <span className="pill">{sizes[d.id]}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="card stack">
          <h3>2. Choose the direction</h3>
          <div className="opts">
            {DIRECTIONS.map((d) => (
              <button key={d.id} className={`opt${dir === d.id ? ' right' : ''}`} onClick={() => setDir(d.id)} aria-pressed={dir === d.id}>
                <span><strong>{d.name}</strong><br /><span className="small muted">{d.note}</span></span>
              </button>
            ))}
          </div>
          <div className="grid g2">
            <Field label="Category" id="fc-list"><select id="fc-list" className="select" value={list} onChange={(e) => setList(e.target.value)}><option value="">All categories</option>{LISTS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
            <Field label="Cards in this session" id="fc-count"><select id="fc-count" className="select" value={count} onChange={(e) => setCount(Number(e.target.value))}>{[10, 20, 30, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}</select></Field>
          </div>
          <button className="btn primary lg" disabled={!sizes[deck]} onClick={start}><Icon name="play" />Start {Math.min(count, sizes[deck])} cards</button>
          {!sizes[deck] ? <p className="small muted">This deck is empty. Choose another deck, or learn a family first.</p> : null}
        </div>
      </div>
    </div>
  )
}
