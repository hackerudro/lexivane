// How a word and a word family are shown everywhere in the app.
import React, { useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { findSurface, LIST_NAME } from '../lib/data.js'
import { translationFor } from '../i18n/index.js'
import { fmtDate } from '../lib/util.js'
import { stageOf, stageIndex, STAGE_LABEL, STAGE_NOTE, needsAttention, wordScore, isMastered } from '../lib/srs.js'
import { familyProgress } from '../lib/stats.js'
import { relDue } from '../lib/util.js'
import { Icon, SpeakBtn, Marked, Bar, useUI, Modal } from './ui.jsx'

const EX_LABEL = { everyday: 'Everyday', professional: 'Professional', speaking: 'Speaking', writing: 'Academic writing' }
const FREQ = { high: 'Very common', medium: 'Common', low: 'Less common' }

export function StatusPill({ wkey }) {
  const { s } = useStore()
  const c = s.words[wkey]
  const st = stageOf(c)
  return (
    <span className={`stage s${stageIndex(c)}`} title={STAGE_NOTE[st] || 'Not studied yet'}>
      <span className="stage-dots" aria-hidden="true"><i /><i /><i /><i /><i /></span>{STAGE_LABEL[st]}
      {needsAttention(c) ? <span className="pill warn">Needs attention</span> : null}
    </span>
  )
}

// The learner's native-language meaning. Shown only when they chose that language and the
// translation exists; "text" is the Bengali gloss, the only translation stored so far.
export function Bn({ text, inline }) {
  const { s } = useStore()
  const tr = translationFor(s.settings.nativeLang)
  if (!s.settings.showBengali || !text || !tr || tr.id !== 'bn') return null
  return inline ? <span className="bn muted" lang="bn"> · {text}</span> : <p className="bn muted" lang="bn">{text}</p>
}

// Levels are our own editorial estimates, so they are labelled as such; a missing level says so.
export function LevelPill({ level }) {
  return level
    ? <span className="pill outline" title="Estimated CEFR level. An editorial estimate, not an official classification.">{level} <span className="faint">est.</span></span>
    : <span className="pill outline" title="No level has been assigned to this word yet.">Level not set</span>
}

const REVIEW_TEXT = {
  'editor-reviewed': 'Checked by an editor',
  'auto-reviewed': 'Checked by an automated review, not yet by a human editor',
  unreviewed: 'Not yet reviewed',
  personal: 'Your own entry',
}
export function ReviewLine({ fam, wkey, word }) {
  const ui = useUI()
  const r = fam.review || { status: 'unreviewed' }
  return (
    <div className="row between small muted">
      <span>{REVIEW_TEXT[r.status] || REVIEW_TEXT.unreviewed}{r.date ? ` · ${fmtDate(new Date(r.date + 'T00:00:00').getTime())}` : ''}{r.corrections ? ` · ${r.corrections} correction${r.corrections === 1 ? '' : 's'} applied` : ''}{fam.patched || (wkey && fam.members.some((x) => x.key === wkey && x.patched)) ? ' · includes a correction published after this version' : ''}</span>
      {r.status !== 'personal' ? <button className="btn sm ghost" onClick={() => ui.reportWord({ famId: fam.id, key: wkey, word })}><Icon name="flag" size={14} />Report a problem</button> : null}
    </div>
  )
}

export function WordLink({ word, children }) {
  const { index } = useStore()
  const ui = useUI()
  const key = index.surface[String(word).toLowerCase()]
  if (!key) return <span className="chip static">{children || word}</span>
  return <button className="chip link" onClick={() => ui.openWord(key)}>{children || word}</button>
}

// The complete entry for one word: all twenty pieces of information.
export function WordDetail({ m, showFamily = true }) {
  const { s, index, act } = useStore()
  const ui = useUI()
  const fam = index.famById[m.famId]
  const card = s.words[m.key]
  const note = s.notes[m.key] || { note: '', memory: '', sentences: [] }
  const [draft, setDraft] = useState('')
  const marked = !!s.bookmarks[m.key]
  return (
    <div className="stack">
      <div className="row between" style={{ alignItems: 'flex-start' }}>
        <div className="stack-s">
          <div className="row">
            <span className="word-title">{m.word}</span>
            <SpeakBtn text={m.word} small={false} />
            <span className="pill">{m.pos}</span>
            <LevelPill level={m.cefr} />
            <StatusPill wkey={m.key} />
          </div>
          <div className="pron">{m.ipa} {m.say ? <>· <strong>{m.say}</strong></> : null}{m.alt.length ? <> · also spelled {m.alt.join(', ')}</> : null}</div>
        </div>
        <div className="row">
          <button className={`btn sm${marked ? ' on' : ''}`} onClick={() => act.toggleBookmark(m.key)} aria-pressed={marked}><Icon name="star" size={15} fill={marked} />{marked ? 'Bookmarked' : 'Bookmark'}</button>
          <button className="btn sm" onClick={() => ui.editWord(m.key)}><Icon name="edit" size={15} />Edit</button>
        </div>
      </div>

      <div className="stack-s">
        <p className="def">{m.def || <span className="faint">No definition yet. Use Edit to add one.</span>}</p>
        <Bn text={m.bn} />
      </div>

      <div className="ex-list">
        {Object.keys(EX_LABEL).filter((k) => m.ex[k]).map((k) => (
          <div className="ex" key={k}>
            <span className="ex-kind">{EX_LABEL[k]}</span>
            <span className="sentence"><Marked text={m.ex[k]} hit={findSurface(m.ex[k], m)} /></span>
            <SpeakBtn text={m.ex[k]} label="Listen to the sentence" />
          </div>
        ))}
      </div>

      <dl className="kv">
        {m.col.length ? <><dt>Collocations</dt><dd className="row" style={{ gap: 6 }}>{m.col.map((c) => <span className="chip static" key={c}>{c}</span>)}</dd></> : null}
        {m.syn.length ? <><dt>Synonyms</dt><dd className="row" style={{ gap: 6 }}>{m.syn.map((w) => <WordLink key={w} word={w} />)}</dd></> : null}
        {m.ant.length ? <><dt>Antonyms</dt><dd className="row" style={{ gap: 6 }}>{m.ant.map((w) => <WordLink key={w} word={w} />)}</dd></> : null}
        {m.grammar ? <><dt>Grammar</dt><dd>{m.grammar}</dd></> : null}
        {m.forms.length ? <><dt>Inflected forms</dt><dd>{m.forms.join(', ')}</dd></> : null}
        {m.mistakes ? <><dt>Common mistakes</dt><dd>{m.mistakes}</dd></> : null}
        {m.formation ? <><dt>Word formation</dt><dd>{m.formation}{m.affixes.length ? <span className="row" style={{ gap: 6, marginTop: 6 }}>{m.affixes.map((a) => <button key={a} className="chip link" onClick={() => { ui.closeWord(); ui.go('affixes', (a.trim().startsWith('-') ? 's-' : 'p-') + a.replace(/[^a-z]/gi, '').toLowerCase()) }}>{a}</button>)}</span> : null}</dd></> : null}
        {m.memory ? <><dt>Memory trick</dt><dd>{m.memory}</dd></> : null}
        {m.freq ? <><dt>How common</dt><dd>{FREQ[m.freq]} <span className="faint">(editorial estimate, not a corpus ranking)</span></dd></> : null}
        {fam && fam.lists.length ? <><dt>Pathways</dt><dd>{fam.lists.map((l) => LIST_NAME[l] || l).join(', ')}</dd></> : null}
      </dl>

      {card ? (
        <div className="card flat stack-s" style={{ padding: 12 }}>
          <div className="row between small">
            <span><strong>Mastery {wordScore(card)}%</strong>{isMastered(card) ? ' · mastered' : ''} · next review {relDue(card.due)}</span>
            <span className="muted">{card.ok} correct · {card.bad} wrong · understanding {card.recog || 0}% · using {card.prod || 0}%</span>
          </div>
          <Bar value={wordScore(card)} />
        </div>
      ) : null}

      <div className="stack-s">
        <h4>My notes</h4>
        <textarea className="textarea" style={{ minHeight: 60 }} placeholder="Your own note or memory trick for this word" value={note.note} onChange={(e) => act.setNote(m.key, { note: e.target.value })} aria-label="My note" id={`note-${m.key}`} />
        {(note.sentences || []).map((t, i) => (
          <div className="row between" key={i}><span className="sentence">“{t}”</span><button className="btn sm ghost icon" aria-label="Delete sentence" onClick={() => act.setNote(m.key, { sentences: note.sentences.filter((_, j) => j !== i) })}><Icon name="trash" size={15} /></button></div>
        ))}
        <form className="row" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) { act.setNote(m.key, { sentences: [...(note.sentences || []), draft.trim()] }); setDraft('') } }}>
          <input className="input grow" placeholder={`Write your own sentence with “${m.word}”`} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="My own sentence" id={`sent-${m.key}`} />
          <button className="btn" type="submit">Save sentence</button>
        </form>
      </div>

      {(m.senses || []).length ? (
        <div className="stack-s">
          <h4>Other senses</h4>
          <ol className="small" style={{ margin: 0, paddingInlineStart: 18 }}>{m.senses.map((x, i) => <li key={x.id || i}>{x.def}{x.ex ? <span className="muted"> “{x.ex}”</span> : null}</li>)}</ol>
        </div>
      ) : null}

      {fam ? <ReviewLine fam={fam} wkey={m.key} word={m.word} /> : null}

      {showFamily && fam ? (
        <div className="row between">
          <span className="small muted">Family: {fam.members.map((x) => x.word).join(' · ')}</span>
          <button className="btn sm" onClick={() => { ui.closeWord(); ui.go('family', fam.id) }}>Open the whole family<Icon name="right" size={15} /></button>
        </div>
      ) : null}
    </div>
  )
}

export function WordModal({ wkey, onClose }) {
  const { index } = useStore()
  const m = index.byKey[wkey]
  if (!m) return null
  return <Modal title="Word details" onClose={onClose}><WordDetail m={m} /></Modal>
}

// One line per member: word, part of speech, meaning.
export function MemberTable({ fam }) {
  const ui = useUI()
  return (
    <div>
      {fam.members.map((m) => (
        <div className="member-row" key={m.key}>
          <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
            <button className="member-word" onClick={() => ui.openWord(m.key)}>{m.word}</button>
            <SpeakBtn text={m.word} />
          </div>
          <span className="row" style={{ gap: 4 }}><span className="pill">{m.pos}</span>{m.role === 'negative' ? <span className="pill warn">negative</span> : null}</span>
          <span className="m-def">{m.def}<Bn text={m.bn} inline /></span>
          <StatusPill wkey={m.key} />
        </div>
      ))}
    </div>
  )
}

export function UsageBlock({ fam }) {
  const u = fam.usage
  if (!u || !u.basic) return null
  return (
    <div className="stack">
      <div className="before-after">
        <div><h4>Basic sentence</h4><p className="sentence" style={{ marginTop: 4 }}>{u.basic}</p></div>
        <div className="after"><h4>Improved sentence</h4><p className="sentence" style={{ marginTop: 4 }}>{u.improved} <SpeakBtn text={u.improved} /></p></div>
      </div>
      <dl className="kv">
        <dt>Why it is better</dt><dd>{u.why}</dd>
        {u.avoid ? <><dt>When not to use it</dt><dd>{u.avoid}</dd></> : null}
      </dl>
    </div>
  )
}

export function FamilyExtras({ fam }) {
  return (
    <>
      {fam.root ? (
        <div className="note"><strong>Root:</strong> {fam.root.form}{fam.root.origin ? ` (${fam.root.origin})` : ''}: {fam.root.meaning}</div>
      ) : null}
      {(fam.related || []).length ? (
        <div className="stack-s">
          <h4>Related in meaning, but not in this family</h4>
          {fam.related.map((r) => <p key={r.word}><WordLink word={r.word} /> <span className="muted">{r.note}</span></p>)}
        </div>
      ) : null}
      {(fam.lookalikes || []).length ? (
        <div className="stack-s">
          <h4>Looks similar, but is a different word</h4>
          {fam.lookalikes.map((r) => <p key={r.word}><span className="chip static">{r.word}</span> <span className="muted">{r.note}</span></p>)}
        </div>
      ) : null}
    </>
  )
}

// One family as a row in a list: base word, the other forms, level and progress.
export function FamilyRow({ fam }) {
  const { s } = useStore()
  const ui = useUI()
  const p = familyProgress(fam, s)
  const others = [...new Set(fam.members.map((m) => m.word).filter((w) => w !== fam.base))]
  return (
    <button className="fam-row" onClick={() => ui.go('family', fam.id)}>
      <span className="fam-name">{fam.base}</span>
      <span className="fam-forms">{others.join(' · ')}</span>
      <span className="fam-level tiny muted" title="Estimated level">{fam.level || '–'}</span>
      <span className="fam-meter"><Bar value={p.score} tone={p.mastered ? 'good' : ''} /><span className="tiny">{p.started ? `${p.score}%` : '–'}</span></span>
      <span className="fam-go" aria-hidden="true"><Icon name="right" size={14} /></span>
    </button>
  )
}
export const FamilyCard = FamilyRow
