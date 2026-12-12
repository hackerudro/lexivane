import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { allExamples, findSurface, surfaces } from '../lib/data.js'
import { buildQuiz, getPool } from '../lib/exercises.js'
import { speak, listenOnce, Recognition, ttsSupported } from '../lib/tts.js'
import { shuffle, escRe, pick } from '../lib/util.js'
import { Icon, Tabs, Marked, useUI } from '../components/ui.jsx'
import { QuizRunner } from '../components/Quiz.jsx'
import { Bn } from '../components/Word.jsx'

const CONTEXTS = [
  'Describe something that happened at your work or studies.',
  'Say something true about your family or friends.',
  'Give your opinion about life in your city.',
  'Answer as if an examiner asked you about your future plans.',
  'Explain a problem in your country and what should be done.',
  'Talk about something you learned recently.',
  'Say it as you would in a professional meeting.',
]

// Record yourself and listen back. Stays on this device.
function Recorder() {
  const ui = useUI()
  const [state, setState] = useState('idle')
  const [url, setUrl] = useState('')
  const rec = useRef(null)
  const stream = useRef(null)
  useEffect(() => () => { if (stream.current) stream.current.getTracks().forEach((t) => t.stop()); if (url) URL.revokeObjectURL(url) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const start = async () => {
    try {
      if (!navigator.mediaDevices || typeof MediaRecorder === 'undefined') throw new Error('unsupported')
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true })
      const chunks = []
      const r = new MediaRecorder(stream.current)
      r.ondataavailable = (e) => chunks.push(e.data)
      r.onstop = () => {
        if (url) URL.revokeObjectURL(url)
        setUrl(URL.createObjectURL(new Blob(chunks, { type: r.mimeType || 'audio/webm' })))
        stream.current.getTracks().forEach((t) => t.stop())
        setState('idle')
      }
      rec.current = r
      r.start()
      setState('rec')
    } catch (e) {
      ui.toast('The microphone is not available here. Open the app in Chrome or Edge and allow the microphone.')
    }
  }
  return (
    <div className="row">
      {state === 'rec' ? <button className="btn danger" onClick={() => rec.current && rec.current.stop()}>Stop recording</button> : <button className="btn" onClick={start}><Icon name="speaking" />Record myself</button>}
      {url ? <audio controls src={url} style={{ height: 36, maxWidth: '100%' }} /> : null}
    </div>
  )
}

function usePool() {
  const { s, index } = useStore()
  const [scope, setScope] = useState(() => (getPool('studied', { index, s }).length >= 5 ? 'studied' : 'all'))
  const words = useMemo(() => shuffle(getPool(scope, { index, s })), [scope, index]) // eslint-disable-line react-hooks/exhaustive-deps
  const picker = (
    <select className="select" id="sp-scope" style={{ maxWidth: 220 }} value={scope} onChange={(e) => setScope(e.target.value)} aria-label="Which words">
      <option value="studied">Words I have studied</option><option value="difficult">Difficult words</option><option value="bookmarks">Bookmarked words</option><option value="all">Whole library</option>
    </select>
  )
  return { words, picker }
}

function Pronounce() {
  const { s, act } = useStore()
  const used = useRef(false) // the learner listened to or tried this word, so moving on counts as one practice
  const ui = useUI()
  const { words, picker } = usePool()
  const [i, setI] = useState(0)
  const [heard, setHeard] = useState(null)
  const [listening, setListening] = useState(false)
  const m = words[i % Math.max(1, words.length)]
  const tts = { rate: s.settings.ttsRate, voiceURI: s.settings.ttsVoice }
  useEffect(() => { setHeard(null); used.current = false }, [i, m && m.key])
  if (!m) return <div className="card empty">{picker}<p style={{ marginTop: 10 }}>No words in this set yet.</p></div>
  const nextWord = () => { if (used.current) act.notePractice('pronounce', !heard || heard.ok); setI((x) => x + 1) }
  const checkMe = () => {
    used.current = true
    setListening(true); setHeard(null)
    const r = listenOnce({
      onResult: (alts) => setHeard({ alts, ok: alts.some((a) => new RegExp(`(^|[^a-z])(${surfaces(m).map(escRe).join('|')})([^a-z]|$)`, 'i').test(a)) }),
      onError: (code) => { setListening(false); ui.toast(code === 'unsupported' ? 'Speech recognition is not available in this browser. Record yourself and compare instead.' : 'The microphone could not be used. Check the permission and try again.') },
      onEnd: () => setListening(false),
    })
    if (!r) setListening(false)
  }
  return (
    <div className="stack">
      <div className="row between">{picker}<span className="small muted">Word {(i % words.length) + 1} of {words.length}</span></div>
      <div className="card flash">
        <span className="pill">{m.pos}</span>
        <div className="front">{m.word}</div>
        <div className="pron" style={{ fontSize: '1.15rem' }}>{m.ipa} {m.say ? <>· <strong>{m.say}</strong></> : null}</div>
        <p className="muted">{m.def}</p><Bn text={m.bn} />
        <div className="row" style={{ justifyContent: 'center' }}>
          <button className="btn primary" onClick={() => { used.current = true; if (!speak(m.word, tts)) ui.toast('This browser has no speech voice.') }}><Icon name="volume" />Listen</button>
          <button className="btn" onClick={() => { used.current = true; speak(m.word, { ...tts, rate: 0.55 }) }}>Slowly</button>
          <button className="btn" onClick={checkMe} disabled={listening}>{listening ? 'Listening…' : 'Check my pronunciation'}</button>
        </div>
        {heard ? <div className={`note ${heard.ok ? 'good' : 'warn'}`}>{heard.ok ? `The browser understood “${m.word}”. Well said.` : `The browser heard “${heard.alts[0]}”. Listen again, stress the syllable in capitals (${m.say}), and retry.`}</div> : null}
        <Recorder />
        {!ttsSupported ? <p className="tiny faint">Speech output is not supported here, so follow the pronunciation guide.</p> : null}
        {!Recognition ? <p className="tiny faint">Automatic checking needs Chrome or Edge. Recording and listening back works as a self-check.</p> : null}
      </div>
      <div className="row between"><button className="btn" onClick={() => setI((x) => (x - 1 + words.length) % words.length)}><Icon name="left" />Previous</button><button className="btn primary" onClick={nextWord}>Next word<Icon name="right" /></button></div>
    </div>
  )
}

function Shadow() {
  const { s, act } = useStore()
  const used = useRef(false)
  const { words, picker } = usePool()
  const [i, setI] = useState(0)
  const items = useMemo(() => words.flatMap((m) => { const e = allExamples(m).filter((x) => x.kind === 'speaking' || x.kind === 'everyday'); return e.length ? [{ m, text: pick(e).text }] : [] }), [words])
  const it = items[i % Math.max(1, items.length)]
  const tts = { rate: s.settings.ttsRate, voiceURI: s.settings.ttsVoice }
  if (!it) return <div className="card empty">{picker}<p style={{ marginTop: 10 }}>No sentences in this set yet.</p></div>
  return (
    <div className="stack">
      <div className="row between">{picker}<span className="small muted">Sentence {(i % items.length) + 1} of {items.length}</span></div>
      <div className="card flash">
        <span className="pill accent">{it.m.word}</span>
        <div className="front long sentence"><Marked text={it.text} hit={findSurface(it.text, it.m)} /></div>
        <p className="small muted">1. Listen. 2. Say it together with the voice. 3. Say it alone, without reading.</p>
        <div className="row" style={{ justifyContent: 'center' }}>
          <button className="btn primary" onClick={() => { used.current = true; speak(it.text, tts) }}><Icon name="volume" />Listen</button>
          <button className="btn" onClick={() => { used.current = true; speak(it.text, { ...tts, rate: 0.65 }) }}>Slowly</button>
        </div>
        <Recorder />
      </div>
      <div className="row between"><button className="btn" onClick={() => setI((x) => (x - 1 + items.length) % items.length)}><Icon name="left" />Previous</button><button className="btn primary" onClick={() => { if (used.current) act.notePractice('shadow', true); used.current = false; setI((x) => x + 1) }}>Next sentence<Icon name="right" /></button></div>
    </div>
  )
}

function UseIt() {
  const { s, act } = useStore()
  const ui = useUI()
  const { words, picker } = usePool()
  const [i, setI] = useState(0)
  const [text, setText] = useState('')
  const [res, setRes] = useState(null)
  const [listening, setListening] = useState(false)
  const m = words[i % Math.max(1, words.length)]
  const context = useMemo(() => pick(CONTEXTS), [i])
  useEffect(() => { setText(''); setRes(null) }, [i])
  if (!m) return <div className="card empty">{picker}<p style={{ marginTop: 10 }}>No words in this set yet.</p></div>
  const check = () => {
    const ok = !!findSurface(text, m) && text.trim().split(/\s+/).length >= 4
    setRes(ok)
    act.recordAnswer({ keys: [m.key], skill: 'prod', correct: ok, mode: 'useit', type: 'Use it in a sentence', prompt: `Use “${m.word}”: ${context}`, given: text, answer: m.ex.speaking || m.ex.everyday })
  }
  const dictate = () => {
    setListening(true)
    const r = listenOnce({ onResult: (alts) => setText(alts[0]), onError: () => { setListening(false); ui.toast('Dictation is not available here. Type your sentence instead.') }, onEnd: () => setListening(false) })
    if (!r) setListening(false)
  }
  return (
    <div className="stack">
      <div className="row between">{picker}<span className="small muted">Word {(i % words.length) + 1} of {words.length}</span></div>
      <div className="card stack">
        <div className="row"><span className="word-title">{m.word}</span><span className="pill">{m.pos}</span></div>
        <p className="muted">{m.def}</p>
        <div className="note accent"><strong>Your task.</strong> {context} Use “{m.word}” (any form: {surfaces(m).slice(0, 4).join(', ')}).</div>
        <textarea className="textarea" id="useit" value={text} onChange={(e) => setText(e.target.value)} disabled={res !== null} placeholder="Say your sentence aloud first, then type it here" aria-label="Your sentence" />
        {res === null ? (
          <div className="row"><button className="btn primary" onClick={check} disabled={!text.trim()}>Check</button><button className="btn" onClick={dictate} disabled={listening}><Icon name="speaking" />{listening ? 'Listening…' : 'Dictate'}</button></div>
        ) : (
          <div className={`result ${res ? 'ok' : 'no'}`}>
            <span className="verdict"><Icon name={res ? 'check' : 'x'} />{res ? 'You used the word in a full sentence.' : `The sentence needs a form of “${m.word}” and at least four words.`}</span>
            <p className="small">The app checks only that the word is there. Compare your grammar with these models:</p>
            <ul>{allExamples(m).slice(0, 3).map((e) => <li key={e.kind}>{e.text}</li>)}</ul>
            {m.grammar ? <p className="small"><strong>Grammar:</strong> {m.grammar}</p> : null}
            {res ? <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => { act.setNote(m.key, { sentences: [...((s.notes[m.key] || {}).sentences || []), text.trim()] }); ui.toast('Saved in your notebook.') }}>Save my sentence in the notebook</button> : null}
          </div>
        )}
      </div>
      <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn primary" onClick={() => setI((x) => x + 1)}>Next word<Icon name="right" /></button></div>
    </div>
  )
}

export default function Speaking({ param }) {
  const { s, index } = useStore()
  const ui = useUI()
  const tab = ['shadow', 'useit', 'improve'].includes(param) ? param : 'say'
  const [quiz, setQuiz] = useState(null)
  if (quiz) return <div className="page"><QuizRunner title="Sentence improvement" questions={quiz} onExit={() => setQuiz(null)} /></div>
  return (
    <div className="page">
      <div className="page-head"><div><h1>Speaking</h1><p>Vocabulary becomes active only when you say it. Speak aloud, even alone: your mouth needs the practice as much as your memory does. Lexivane does not score your speaking; it helps you practise and compare.</p></div></div>
      <Tabs value={tab} onChange={(t) => ui.go('speaking', t === 'say' ? '' : t)} tabs={[{ id: 'say', name: 'Pronunciation' }, { id: 'shadow', name: 'Listen and repeat' }, { id: 'useit', name: 'Use it in a sentence' }, { id: 'improve', name: 'Sentence improvement' }]} />
      <div className="study" style={{ maxWidth: 760 }}>
        {tab === 'say' ? <Pronounce /> : null}
        {tab === 'shadow' ? <Shadow /> : null}
        {tab === 'useit' ? <UseIt /> : null}
        {tab === 'say' || tab === 'useit' ? <div className="note row between"><span className="grow">For longer answers, each exam topic has Part 1, Part 2 and Part 3 style questions to answer aloud.</span><button className="btn sm" onClick={() => ui.go('ielts')}>Open exam topics</button></div> : null}
        {tab === 'improve' ? (
          <div className="card stack">
            <h3>Upgrade a basic sentence</h3>
            <p className="muted">You get a plain sentence such as “The company made the process better.” Say a stronger version aloud, then type it. You see a model answer and the reason it is more precise.</p>
            <div className="row"><button className="btn primary" onClick={() => setQuiz(buildQuiz('improve', { index, s, pool: getPool('studied', { index, s }).length >= 8 ? getPool('studied', { index, s }) : index.words, n: 8 }))}><Icon name="play" />Start 8 sentences</button></div>
          </div>
        ) : null}
      </div>
    </div>
  )
}

export { Pronounce, Shadow, UseIt }
