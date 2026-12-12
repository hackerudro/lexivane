// Add a personal word, or edit any word (built-in words keep their original underneath).
import React, { useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { LISTS, LEVELS, POS, wordKey } from '../lib/data.js'
import { slug } from '../lib/util.js'
import { Modal, Field, useUI } from './ui.jsx'

const split = (t) => String(t || '').split(/[,;]/).map((x) => x.trim()).filter(Boolean)

export function WordForm({ edit, onClose }) {
  const { s, index, act } = useStore()
  const ui = useUI()
  const existing = edit.key ? index.byKey[edit.key] : null
  const fam = existing ? index.famById[existing.famId] : null
  const isCustom = !!(fam && fam.custom)
  const startFam = !existing && edit.famId ? s.custom.find((f) => f.id === edit.famId) : null
  const [f, setF] = useState(() => ({
    family: existing ? fam.base : startFam ? startFam.base : '',
    list: 'personal',
    relation: '',
    word: existing ? existing.word : '',
    pos: existing ? existing.pos : 'noun',
    def: existing ? existing.def : '',
    bn: existing ? existing.bn : '',
    ipa: existing ? existing.ipa : '',
    say: existing ? existing.say : '',
    everyday: existing ? existing.ex.everyday : '',
    professional: existing ? existing.ex.professional : '',
    speaking: existing ? existing.ex.speaking : '',
    writing: existing ? existing.ex.writing : '',
    syn: existing ? existing.syn.join(', ') : '',
    ant: existing ? existing.ant.join(', ') : '',
    col: existing ? existing.col.join(', ') : '',
    forms: existing ? existing.forms.join(', ') : '',
    grammar: existing ? existing.grammar : '',
    mistakes: existing ? existing.mistakes : '',
    cefr: existing ? existing.cefr || '' : '',
    freq: existing ? existing.freq : 'medium',
    memory: existing ? existing.memory : '',
    formation: existing ? existing.formation : '',
  }))
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })

  const member = () => ({
    word: f.word.trim(), pos: f.pos, def: f.def.trim(), bn: f.bn.trim(), ipa: f.ipa.trim(), say: f.say.trim(),
    ex: { everyday: f.everyday.trim(), professional: f.professional.trim(), speaking: f.speaking.trim(), writing: f.writing.trim() },
    syn: split(f.syn), ant: split(f.ant), col: split(f.col), forms: split(f.forms),
    grammar: f.grammar.trim(), mistakes: f.mistakes.trim(), cefr: f.cefr || null, freq: f.freq, memory: f.memory.trim(), formation: f.formation.trim(),
  })

  const save = () => {
    if (!f.word.trim()) return setErr('Type the word.')
    if (!f.def.trim()) return setErr('Add a simple definition so the word can be practised.')
    const m = member()
    if (existing && !isCustom) {
      const { word, pos, ...patch } = m
      act.saveOverride(existing.key, patch)
      ui.toast(`Your version of “${existing.word}” is saved.`)
    } else if (existing) {
      const raw = s.custom.find((x) => x.id === fam.id)
      act.saveCustomFamily({ ...raw, members: raw.members.map((x) => (wordKey(x.word, x.pos) === existing.key ? { ...x, ...m, word: x.word, pos: x.pos } : x)) })
      ui.toast(`“${existing.word}” updated.`)
    } else {
      const key = wordKey(m.word, m.pos)
      if (index.byKey[key]) return setErr(`“${m.word}” (${m.pos}) is already in the library. Open it and use Edit instead.`)
      const base = (f.family.trim() || m.word)
      const id = `my-${slug(base)}`
      const raw = s.custom.find((x) => x.id === id)
      if (raw) act.saveCustomFamily({ ...raw, members: [...raw.members, { ...m, role: 'derived', affixes: [] }] })
      else act.saveCustomFamily({ id, base, lists: [...new Set(['personal', f.list])], topics: [], level: m.cefr || 'B2', priority: 2, relation: f.relation.trim(), members: [{ ...m, role: 'base', affixes: [] }] })
      ui.toast(`“${m.word}” added to your notebook.`)
    }
    onClose()
  }

  const remove = () => {
    const raw = s.custom.find((x) => x.id === fam.id)
    const left = raw.members.filter((x) => wordKey(x.word, x.pos) !== existing.key)
    if (left.length) act.saveCustomFamily({ ...raw, members: left })
    else act.deleteCustomFamily(raw.id)
    ui.closeWord()
    ui.toast(`“${existing.word}” deleted.`)
    onClose()
  }

  const customFams = s.custom.map((x) => x.base)
  return (
    <Modal title={existing ? `Edit “${existing.word}”` : 'Add a word'} onClose={onClose} foot={<>
      {existing && !isCustom && existing.edited ? <button className="btn" onClick={() => { act.clearOverride(existing.key); ui.toast('Original entry restored.'); onClose() }}>Restore the original</button> : null}
      {existing && isCustom ? <button className="btn danger" onClick={remove}>Delete word</button> : null}
      <button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn primary" onClick={save}>Save</button>
    </>}>
      {err ? <div className="note bad" role="alert">{err}</div> : null}
      {!existing ? (
        <div className="grid g2">
          <Field label="Word family (base word)" id="wf-family" help="Words with the same family name are grouped. Leave empty to start a new family from this word.">
            <input id="wf-family" className="input" list="wf-fams" value={f.family} onChange={set('family')} placeholder="e.g. resilient" />
            <datalist id="wf-fams">{customFams.map((b) => <option key={b} value={b} />)}</datalist>
          </Field>
          <Field label="Category" id="wf-list">
            <select id="wf-list" className="select" value={f.list} onChange={set('list')}>{LISTS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
          </Field>
        </div>
      ) : null}
      <div className="grid g3">
        <Field label="Word" id="wf-word"><input id="wf-word" className="input" value={f.word} onChange={set('word')} disabled={!!existing} autoCapitalize="off" /></Field>
        <Field label="Part of speech" id="wf-pos"><select id="wf-pos" className="select" value={f.pos} onChange={set('pos')} disabled={!!existing}>{POS.map((p) => <option key={p}>{p}</option>)}</select></Field>
        <Field label="CEFR level" id="wf-cefr"><select id="wf-cefr" className="select" value={f.cefr} onChange={set('cefr')}><option value="">Not sure</option>{['A1', ...LEVELS].map((l) => <option key={l}>{l}</option>)}</select></Field>
      </div>
      <Field label="Simple English definition" id="wf-def"><textarea id="wf-def" className="textarea" style={{ minHeight: 56 }} value={f.def} onChange={set('def')} /></Field>
      <div className="grid g3">
        <Field label="Bengali meaning" id="wf-bn"><input id="wf-bn" className="input bn" value={f.bn} onChange={set('bn')} /></Field>
        <Field label="IPA" id="wf-ipa"><input id="wf-ipa" className="input" value={f.ipa} onChange={set('ipa')} placeholder="/…/" /></Field>
        <Field label="Easy pronunciation" id="wf-say"><input id="wf-say" className="input" value={f.say} onChange={set('say')} placeholder="rih-ZIL-ee-unt" /></Field>
      </div>
      <Field label="Everyday example" id="wf-e1"><input id="wf-e1" className="input" value={f.everyday} onChange={set('everyday')} /></Field>
      <Field label="Professional example" id="wf-e2"><input id="wf-e2" className="input" value={f.professional} onChange={set('professional')} /></Field>
      <Field label="Speaking example" id="wf-e3"><input id="wf-e3" className="input" value={f.speaking} onChange={set('speaking')} /></Field>
      <Field label="Academic writing example" id="wf-e4"><input id="wf-e4" className="input" value={f.writing} onChange={set('writing')} /></Field>
      <div className="grid g2">
        <Field label="Synonyms" id="wf-syn" help="Separate with commas."><input id="wf-syn" className="input" value={f.syn} onChange={set('syn')} /></Field>
        <Field label="Antonyms" id="wf-ant"><input id="wf-ant" className="input" value={f.ant} onChange={set('ant')} /></Field>
        <Field label="Collocations" id="wf-col"><input id="wf-col" className="input" value={f.col} onChange={set('col')} /></Field>
        <Field label="Inflected forms" id="wf-forms" help="Plural, -s, -ed, -ing."><input id="wf-forms" className="input" value={f.forms} onChange={set('forms')} /></Field>
        <Field label="Grammar and usage" id="wf-gr"><input id="wf-gr" className="input" value={f.grammar} onChange={set('grammar')} /></Field>
        <Field label="Common mistakes" id="wf-mis"><input id="wf-mis" className="input" value={f.mistakes} onChange={set('mistakes')} /></Field>
        <Field label="Memory trick" id="wf-mem"><input id="wf-mem" className="input" value={f.memory} onChange={set('memory')} /></Field>
        <Field label="Word formation" id="wf-form"><input id="wf-form" className="input" value={f.formation} onChange={set('formation')} /></Field>
        <Field label="Priority" id="wf-freq"><select id="wf-freq" className="select" value={f.freq} onChange={set('freq')}><option value="high">Very common</option><option value="medium">Common</option><option value="low">Less common</option></select></Field>
        {!existing ? <Field label="How the family words relate (optional)" id="wf-rel"><input id="wf-rel" className="input" value={f.relation} onChange={set('relation')} /></Field> : null}
      </div>
      {existing && !isCustom ? <p className="tiny faint">This is a built-in word. Your changes are stored as your own version; the original can be restored at any time.</p> : null}
    </Modal>
  )
}
