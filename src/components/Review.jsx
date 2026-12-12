// Flashcard session with self-rating (Forgot / Difficult / Good / Easy).
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { GRADES, previewGrades } from '../lib/srs.js'
import { allExamples, findSurface } from '../lib/data.js'
import { speak } from '../lib/tts.js'
import { norm, humanInterval } from '../lib/util.js'
import { Icon, SpeakBtn, Bar, Marked, useKey, useUI } from './ui.jsx'

export const DIRECTIONS = [
  { id: 'word', name: 'Word → meaning', note: 'Understanding: see the word, remember the meaning.' },
  { id: 'def', name: 'Definition → word', note: 'Using: read the English definition, remember the word.' },
  { id: 'bn', name: 'Bengali → word', note: 'Using: read the Bengali meaning, remember the English word.' },
]

export function ReviewSession({ items, title = 'Review', onExit, exitLabel = 'Done' }) {
  const { s, index, act } = useStore()
  const ui = useUI()
  const [queue, setQueue] = useState(() => items.filter((it) => index.byKey[it.key]))
  const [pos, setPos] = useState(0)
  const [shown, setShown] = useState(false)
  const [typed, setTyped] = useState('')
  const [tally, setTally] = useState({ forgot: 0, hard: 0, good: 0, easy: 0 })
  const [lastInfo, setLastInfo] = useState('')
  const inputRef = useRef(null)
  const total = queue.length
  const item = queue[pos]
  const m = item ? index.byKey[item.key] : null
  const card = m ? s.words[m.key] : null
  const now = Date.now()
  const cfg = { intervals: s.settings.intervals, intensity: s.settings.plan.intensity }
  const preview = useMemo(() => (card ? previewGrades(card, now, cfg) : null), [card, pos]) // eslint-disable-line react-hooks/exhaustive-deps
  const due = card ? card.due <= now : false
  const tts = { rate: s.settings.ttsRate, voiceURI: s.settings.ttsVoice }

  useEffect(() => {
    setShown(false); setTyped('')
    const t = setTimeout(() => inputRef.current && inputRef.current.focus(), 30)
    return () => clearTimeout(t)
  }, [pos])

  const grade = (g) => {
    if (!m || !shown) return
    setTally((t) => ({ ...t, [g]: t[g] + 1 }))
    if (card) {
      if (due || g === 'forgot') {
        const interval = act.gradeWord(m.key, g, item.dir === 'word' ? 'recog' : 'prod')
        setLastInfo(`${m.word}: next review in ${humanInterval(interval)}`)
      } else setLastInfo(`${m.word}: not due yet, schedule unchanged`)
    } else setLastInfo(`${m.word}: preview only. Study its family to schedule it.`)
    if (g === 'forgot' && queue.filter((q) => q.key === m.key).length < 3) setQueue((q) => [...q, { ...item, again: true }])
    setPos(pos + 1)
  }

  useKey((e, typing) => {
    if (!m) return
    if (!shown && (e.key === 'Enter' || (e.key === ' ' && !typing))) { e.preventDefault(); setShown(true); return }
    if (typing) return
    if (shown) { const g = GRADES.find((x) => x.key === e.key); if (g) { e.preventDefault(); grade(g.id) } }
    if (e.key.toLowerCase() === 'r') speak(m.word, tts)
    if (e.key.toLowerCase() === 'b') act.toggleBookmark(m.key)
  }, [m, shown, pos, queue])

  if (!total) {
    return <div className="study"><div className="card empty"><h3>Nothing to review here</h3><p style={{ marginTop: 6 }}>This deck is empty right now.</p><div style={{ marginTop: 14 }}><button className="btn primary" onClick={onExit}>Back</button></div></div></div>
  }

  if (!m) {
    const n = tally.forgot + tally.hard + tally.good + tally.easy
    return (
      <div className="study">
        <div className="card stack">
          <h2>Session complete</h2>
          <p className="muted">{n} card{n === 1 ? '' : 's'} answered. Words you forgot return in about 10 minutes; the others move further away.</p>
          <div className="grid g4">
            {GRADES.map((g) => <div className="tile" key={g.id}><span className="big">{tally[g.id]}</span><span className="cap">{g.label}</span></div>)}
          </div>
          <div className="row"><button className="btn primary" onClick={onExit}>{exitLabel}</button></div>
        </div>
      </div>
    )
  }

  const fam = index.famById[m.famId]
  const exs = allExamples(m)
  const ex = exs.length ? exs[(card ? card.reps : 0) % exs.length] : null
  const typedOk = typed.trim() ? [m.word, ...m.alt].map(norm).includes(norm(typed)) : null
  const front = item.dir === 'word' ? m.word : item.dir === 'bn' && m.bn ? m.bn : m.def || m.word

  return (
    <div className="study">
      <div className="row between">
        <span className="small muted">{title} · card {Math.min(pos + 1, total)} of {total}{item.again ? ' · again' : ''}</span>
        <button className="btn sm ghost" onClick={onExit}>Stop</button>
      </div>
      <Bar value={pos} max={total} />

      <div className="card flash">
        <span className="pill">{item.dir === 'word' ? m.pos : `${m.pos} · which word is this?`}</span>
        <div className={`front${item.dir === 'word' ? '' : ' long'}${item.dir === 'bn' && m.bn ? ' bn' : ''}`}>{front}</div>
        {item.dir === 'word' ? <SpeakBtn text={m.word} small={false} withText label="Listen" /> : null}
        {item.dir !== 'word' && !shown ? (
          <input ref={inputRef} id="flash-type" className="input" style={{ maxWidth: 300, textAlign: 'center' }} placeholder="Type the word (optional)" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} aria-label="Type the word" />
        ) : null}

        {!shown ? (
          <button className="btn primary lg" onClick={() => setShown(true)}>Show the answer <kbd>Space</kbd></button>
        ) : (
          <div className="back">
            {item.dir !== 'word' ? (
              <div className="row" style={{ justifyContent: 'center' }}>
                <span className="word-title">{m.word}</span><SpeakBtn text={m.word} small={false} />
                {typedOk !== null ? <span className={`pill ${typedOk ? 'good' : 'bad'}`}>{typedOk ? 'You typed it correctly' : `You typed: ${typed}`}</span> : null}
              </div>
            ) : null}
            <div className="pron">{m.ipa} {m.say ? <>· <strong>{m.say}</strong></> : null}</div>
            <p className="def">{m.def}</p>
            {s.settings.showBengali && m.bn ? <p className="bn muted">{m.bn}</p> : null}
            {ex ? <p className="sentence muted" style={{ maxWidth: '60ch' }}>“<Marked text={ex.text} hit={findSurface(ex.text, m)} />” <SpeakBtn text={ex.text} /></p> : null}
            {m.col.length ? <div className="row" style={{ gap: 6, justifyContent: 'center' }}>{m.col.slice(0, 4).map((c) => <span key={c} className="chip static">{c}</span>)}</div> : null}
            {m.memory ? <p className="small faint">Memory trick: {m.memory}</p> : null}
            <p className="small faint">Family: {fam.members.map((x) => x.word).join(' · ')}</p>
            <button className="btn sm ghost" onClick={() => ui.openWord(m.key)}>Full details</button>
          </div>
        )}
      </div>

      {shown ? (
        <>
          <div className="grades">
            {GRADES.map((g) => (
              <button key={g.id} className={`grade ${g.id}`} onClick={() => grade(g.id)}>
                <span>{g.label} <kbd>{g.key}</kbd></span>
                <small>{card ? (due || g.id === 'forgot' ? preview[g.id] : 'no change') : 'preview'}</small>
              </button>
            ))}
          </div>
          {!card ? <p className="tiny faint">This word is not in your review schedule yet. Study its family on the Today page to schedule it.</p>
            : !due ? <p className="tiny faint">This card is not due yet. Only “Forgot” changes its schedule, so extra practice cannot inflate your progress.</p> : null}
        </>
      ) : <p className="tiny faint" style={{ textAlign: 'center' }}>Say the answer in your head (or aloud) before you reveal it. <kbd>R</kbd> replays the sound, <kbd>B</kbd> bookmarks.</p>}
      {lastInfo ? <p className="tiny faint" style={{ textAlign: 'center' }}><Icon name="clock" size={12} /> {lastInfo}</p> : null}
    </div>
  )
}
