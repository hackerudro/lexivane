// Sentence Lab: turning known words into sentences. Every check here is a fixed rule
// (word order, a required word form), and the page says so. Nothing is graded by an online service.
import React, { useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { buildQuiz, getPool } from '../lib/exercises.js'
import { Icon, Tabs, useUI } from '../components/ui.jsx'
import { QuizRunner } from '../components/Quiz.jsx'
import { Pronounce, Shadow, UseIt } from './Speaking.jsx'

const TABS = [
  { id: 'build', name: 'Build' },
  { id: 'upgrade', name: 'Upgrade' },
  { id: 'write', name: 'Write your own' },
  { id: 'say', name: 'Pronunciation' },
  { id: 'shadow', name: 'Listen and repeat' },
]
// Addresses: #sentences, #sentences-upgrade, #sentences-write, #sentences-speak, #sentences-speak-shadow.
// The old Speaking Practice addresses arrive as speak, speak-shadow, speak-useit, speak-improve.
const fromParam = (p) => ({ '': 'build', build: 'build', upgrade: 'upgrade', write: 'write', speak: 'say', 'speak-shadow': 'shadow', 'speak-useit': 'write', 'speak-improve': 'upgrade' }[p || ''] || 'build')
const toParam = { build: '', upgrade: 'upgrade', write: 'write', say: 'speak', shadow: 'speak-shadow' }

const BUILD = [
  { mode: 'order', n: 8, name: 'Rebuild sentences', desc: 'The words of a model sentence are mixed up. Put them back in order. Checked word for word against the model.' },
  { mode: 'fill', n: 10, name: 'Complete sentences', desc: 'Choose the word that fits the gap in both grammar and meaning.' },
  { mode: 'collocation', n: 10, name: 'Word partnerships', desc: 'Find the one word that completes a set of natural collocations.' },
  { mode: 'context', n: 8, name: 'Right word, right sentence', desc: 'One word and four sentences. Decide which sentence was written for it.' },
]

export default function SentenceLab({ param }) {
  const { s, index } = useStore()
  const ui = useUI()
  const tab = fromParam(param)
  const [quiz, setQuiz] = useState(null)
  const studied = getPool('studied', { index, s })
  const useStudied = studied.length >= 12
  const pool = useStudied ? studied : index.words
  const start = (mode, n, title) => setQuiz({ title, questions: buildQuiz(mode, { index, s, pool, n, showBengali: s.settings.showBengali }) })

  if (quiz) return <div className="page"><QuizRunner title={quiz.title} questions={quiz.questions} onExit={() => setQuiz(null)} /></div>
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Sentences</h1><p>Knowing a word is not the same as using it. Build, upgrade, write and say sentences with the words you are learning.</p></div>
      </div>
      <Tabs value={tab} onChange={(id) => ui.go('sentences', toParam[id])} tabs={TABS} />

      {tab === 'build' ? (
        <>
          <p className="small muted">{useStudied ? `Questions use the ${studied.length} words you have studied.` : 'You have studied fewer than 12 words, so questions are drawn from the whole library for now.'}</p>
          <div className="card pad0 list">
            {BUILD.map((b) => (
              <div className="list-row" key={b.mode}>
                <div className="grow" style={{ minWidth: 0 }}><div style={{ fontWeight: 550 }}>{b.name}</div><div className="small muted">{b.desc}</div></div>
                <span className="small muted num hide-s">{b.n} questions</span>
                <button className="btn sm" onClick={() => start(b.mode, b.n, b.name)}><Icon name="play" size={13} />Start</button>
              </div>
            ))}
          </div>
        </>
      ) : null}

      {tab === 'upgrade' ? (
        <div className="card stack" style={{ maxWidth: 720 }}>
          <h3>Upgrade a basic sentence</h3>
          <p className="muted">You get a plain sentence such as “The company made the process better.” Rewrite it with a more precise word from the family named in the task. Then compare your version with a model answer and read why the model is more precise.</p>
          <div className="note">How it is checked: Lexivane confirms only that your sentence contains a form of the target word. It cannot judge grammar or style, so the model answer is always shown for you to compare.</div>
          <div className="row"><button className="btn primary" onClick={() => start('improve', 8, 'Sentence upgrade')}><Icon name="play" size={15} />Start 8 sentences</button></div>
        </div>
      ) : null}

      {tab === 'write' ? <div className="study" style={{ maxWidth: 760, margin: 0 }}><UseIt /></div> : null}
      {tab === 'say' ? <div className="study" style={{ maxWidth: 760, margin: 0 }}><Pronounce /></div> : null}
      {tab === 'shadow' ? <div className="study" style={{ maxWidth: 760, margin: 0 }}><Shadow /></div> : null}
    </div>
  )
}
