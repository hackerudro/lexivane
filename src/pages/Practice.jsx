// Practice: one page that lists the six ways to practise, in plain words, so the
// sidebar does not have to. Each row opens the page that was already there.
import React from 'react'
import { useStore } from '../lib/store.jsx'
import { READINGS, FUNCTIONS } from '../lib/data.js'
import { Icon, useUI } from '../components/ui.jsx'

const MODES = [
  { id: 'sentences', icon: 'pen', name: 'Sentences', text: 'Put words in order, fill gaps and write your own sentences with the words you are learning.' },
  { id: 'builder', icon: 'affixes', name: 'Word parts', text: 'See how prefixes, suffixes and roots change the meaning of a word, then test yourself.' },
  { id: 'reading', icon: 'reading', name: 'Reading', text: 'Short passages that use library words in context. Each one ends with a few questions.' },
  { id: 'speaking', icon: 'speaking', name: 'Speaking', text: 'Listen, repeat and record yourself saying words and full sentences.' },
  { id: 'language', icon: 'ielts', name: 'Exam phrases', text: 'Ready-made phrases for writing and speaking tasks, such as comparing or giving an opinion.' },
  { id: 'tests', icon: 'tests', name: 'Tests', text: 'Quizzes of many kinds, from choosing a meaning to typing a word from memory.' },
]

export default function Practice({ stats }) {
  const { s } = useStore()
  const ui = useUI()
  const read = READINGS.filter((r) => s.reading[r.id]).length
  const sets = FUNCTIONS.filter((f) => ((s.practice[`language:${f.id}`] || {}).n || 0) >= 4).length
  // Only what was really done is shown beside a row. A row with nothing measured shows nothing.
  const done = {
    reading: READINGS.length ? `${read} of ${READINGS.length} passages read` : '',
    language: FUNCTIONS.length ? `${sets} of ${FUNCTIONS.length} sets practised` : '',
  }
  const few = stats.introduced < 12
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Practice</h1><p>Six ways to use the words you are learning. Pick any one: each takes a few minutes, and nothing here is locked or has to be done in order.</p></div>
      </div>
      {few ? (
        <div className="note accent row between">
          <span className="grow">You have studied fewer than 12 words so far, so practice questions use words from the whole library. Learn a few word families first and the questions will use your own words.</span>
          <button className="btn sm primary" onClick={() => ui.go('today')}>Go to today's lesson</button>
        </div>
      ) : null}
      <div className="hub">
        {MODES.map((m) => (
          <button key={m.id} className="hub-card" onClick={() => ui.go(m.id)}>
            <span className="hub-icon" aria-hidden="true"><Icon name={m.icon} size={18} /></span>
            <span className="hub-main">
              <strong>{m.name}</strong>
              <span className="hub-text">{m.text}</span>
              {done[m.id] ? <span className="tiny muted">{done[m.id]}</span> : null}
            </span>
            <span className="hub-go" aria-hidden="true"><Icon name="right" size={16} /></span>
          </button>
        ))}
      </div>
    </div>
  )
}
