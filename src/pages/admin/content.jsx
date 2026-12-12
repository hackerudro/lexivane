// The content sections of the administration workspace: user feedback (error reports),
// per-word and per-family corrections, translations, bulk import with validation and
// duplicate detection, the review queue and the library's quality checks.
// Nothing here publishes without an administrator: see docs/ACCOUNTS.md, "Content corrections".
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../../lib/store.jsx'
import { BUILTIN, findSurface, LIST_NAME } from '../../lib/data.js'
import { auditFamily, auditFamilies, findDuplicates, countByCode, CODES, EXAMPLE_KINDS } from '../../lib/audit.js'
import { csvToFamilies, jsonToFamilies, toCSV, readFile } from '../../lib/io.js'
import { VOCAB_TRANSLATIONS } from '../../i18n/index.js'
import { fmtDate, slug, cap } from '../../lib/util.js'
import { Icon, Modal, Bar, Tile, Field, Empty, Seg, ExportBox, useUI } from '../../components/ui.jsx'
import { useAdmin, db, REPORT_STATUS, PATCH_STATUS, plain, StatusPill, when, shortId, isObj, useList, Loading, ListFrame, Pager, usePages, Select, statusOptions } from './shared.jsx'

// ---------- patch fields ----------
const TRANSLATIONS = VOCAB_TRANSLATIONS.map((t) => ({ ...t, script: t.id === 'bn' ? /[ঀ-৿]/ : undefined }))
const WORD_FIELDS = [
  { path: 'def', label: 'Definition', kind: 'text', required: true },
  ...TRANSLATIONS.map((t) => ({ path: t.field, label: `${t.name} translation`, kind: 'line', cls: t.id === 'bn' ? 'bn' : '' })),
  { path: 'ipa', label: 'Pronunciation (IPA)', kind: 'line' },
  { path: 'say', label: 'Pronunciation guide', kind: 'line' },
  ...EXAMPLE_KINDS.map((k) => ({ path: `ex.${k}`, label: `Example, ${k}`, kind: 'text', example: true, required: true })),
  { path: 'col', label: 'Collocations', kind: 'list', help: 'One per line.' },
  { path: 'grammar', label: 'Grammar', kind: 'text' },
  { path: 'mistakes', label: 'Common mistakes', kind: 'text' },
]
const FAMILY_FIELDS = [
  { path: 'relation', label: 'How the members relate', kind: 'text', required: true },
  { path: 'usage.basic', label: 'Usage pair, basic sentence', kind: 'text' },
  { path: 'usage.improved', label: 'Usage pair, improved sentence', kind: 'text' },
  { path: 'usage.target', label: 'Usage pair, target word', kind: 'line' },
  { path: 'usage.why', label: 'Usage pair, why it is better', kind: 'text' },
  { path: 'usage.avoid', label: 'Usage pair, when to avoid it', kind: 'text' },
  { path: 'related', label: 'Related words', kind: 'pairs', help: 'Words related in meaning that are not members of the family.' },
]
const FIELD_LABEL = Object.fromEntries([...WORD_FIELDS, ...FAMILY_FIELDS].map((f) => [f.path, f.label]))

const getPath = (o, path) => path.split('.').reduce((v, k) => (v === null || v === undefined ? undefined : v[k]), o)
function setPath(o, path, value) {
  const keys = path.split('.')
  let cur = o
  keys.slice(0, -1).forEach((k) => { if (!isObj(cur[k])) cur[k] = {}; cur = cur[k] })
  cur[keys[keys.length - 1]] = value
}
// value in the data -> value in the form
const toInput = (f, v) => (f.kind === 'pairs' ? (Array.isArray(v) ? v : []).map((r) => ({ word: String((r && r.word) || ''), note: String((r && r.note) || '') }))
  : f.kind === 'list' ? (Array.isArray(v) ? v : []).join('\n') : v === null || v === undefined ? '' : String(v))
// value in the form -> value in the data
const fromInput = (f, v) => (f.kind === 'pairs' ? v.map((r) => ({ word: r.word.trim(), note: r.note.trim() })).filter((r) => r.word || r.note)
  : f.kind === 'list' ? String(v).split('\n').map((x) => x.trim()).filter(Boolean) : String(v).trim())
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const show = (v) => (Array.isArray(v) ? v.map((x) => (isObj(x) ? `${x.word || ''}: ${x.note || ''}` : String(x))).join('\n')
  : v === null || v === undefined ? '' : isObj(v) ? JSON.stringify(v, null, 1) : String(v))
function flatten(fields) {
  const out = []
  for (const [k, v] of Object.entries(isObj(fields) ? fields : {})) {
    if (isObj(v)) for (const [k2, v2] of Object.entries(v)) out.push({ path: `${k}.${k2}`, value: v2 })
    else out.push({ path: k, value: v })
  }
  return out
}
export function withFields(base, fields) {
  const out = { ...(base || {}) }
  for (const [k, v] of Object.entries(isObj(fields) ? fields : {})) out[k] = isObj(v) && isObj(out[k]) ? { ...out[k], ...v } : v
  return out
}

function DiffTable({ rows }) {
  if (!rows.length) return <p className="small muted">This patch changes no field.</p>
  return (
    <div className="card pad0 table-wrap">
      <table>
        <thead><tr><th>Field</th><th>Before</th><th>After</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.path}>
              <th scope="row">{r.label}</th>
              <td className="muted" style={{ whiteSpace: 'pre-wrap' }}>{r.before || <span className="faint">(empty)</span>}</td>
              <td style={{ whiteSpace: 'pre-wrap' }}>{r.after || <span className="faint">(empty)</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ---------- the editor that produces a patch ----------
// target: { familyId, wordKey? }. `base` holds the current values; only changed fields are saved.
function PatchEditor({ title, intro, spec, base, target, kind, locale, reportId, existing, noteRequired = true, member, onClose, onSaved }) {
  const { client } = useAdmin()
  const start = useMemo(() => {
    const src = existing ? withFields(base, existing.patch && existing.patch.fields) : base
    return Object.fromEntries(spec.map((f) => [f.path, toInput(f, getPath(src, f.path))]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [vals, setVals] = useState(start)
  const [note, setNote] = useState(existing ? existing.note || '' : reportId ? `Correction for report #${reportId}` : '')
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const set = (path, v) => { setVals((old) => ({ ...old, [path]: v })); setErr('') }

  const changes = spec.map((f) => ({ f, before: fromInput(f, toInput(f, getPath(base, f.path))), after: fromInput(f, vals[f.path]) })).filter((x) => !same(x.before, x.after))
  const changed = new Set(changes.map((x) => x.f.path))
  // Examples must still contain the word: shown as a warning while typing.
  const surface = member ? { word: member.word, forms: member.forms || [], alt: member.alt || [] } : null
  const warnings = surface ? spec.filter((f) => f.example && vals[f.path].trim() && !findSurface(vals[f.path], surface)).map((f) => `${f.label}: the sentence does not contain “${member.word}” or one of its forms.`) : []

  const save = async (status) => {
    if (!changes.length) { setErr('Nothing is changed yet. Edit at least one field.'); return }
    const empty = changes.filter((x) => x.f.required && (Array.isArray(x.after) ? !x.after.length : !x.after))
    if (empty.length) { setErr(`${empty.map((x) => x.f.label).join(', ')}: this field cannot be empty.`); return }
    if (noteRequired && note.trim().length < 3) { setErr('Write a short note that says why this change is needed.'); return }
    if (note.trim().length > 2000) { setErr('Keep the note under 2000 characters.'); return }
    const fields = {}
    for (const x of changes) setPath(fields, x.f.path, x.after)
    // A nested group that is not "ex" is saved whole, so a reader never sees half of a usage pair.
    for (const k of Object.keys(fields)) if (isObj(fields[k]) && k !== 'ex') fields[k] = { ...(isObj(base[k]) ? base[k] : {}), ...fields[k] }
    const patch = { fields }
    if (JSON.stringify(patch).length > 240000) { setErr('This patch is too large to save (the limit is 256 KB).'); return }
    setBusy(status)
    try {
      const row = existing
        ? await db.updatePatch(client, existing.id, { patch, note: note.trim() || null, status })
        : await db.insertPatch(client, { family_id: target.familyId, word_key: target.wordKey || null, kind, locale: locale || null, patch, note: note.trim() || null, status, report_id: reportId || null })
      onSaved(row)
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy('')
    }
  }

  return (
    <Modal title={title} onClose={onClose} foot={<>
      <button className="btn" onClick={onClose} disabled={!!busy}>Cancel</button>
      <button className="btn" onClick={() => save('draft')} disabled={!!busy}>{busy === 'draft' ? 'Saving…' : 'Save as draft'}</button>
      <button className="btn primary" onClick={() => save('in_review')} disabled={!!busy}>{busy === 'in_review' ? 'Saving…' : 'Submit for review'}</button>
    </>}>
      {intro}
      {reportId ? <div className="note accent">Linked to report #{reportId}.</div> : null}
      {spec.map((f) => {
        const id = `pe-${f.path.replace(/\W/g, '-')}`
        const isChanged = changed.has(f.path)
        const before = show(getPath(base, f.path))
        return (
          <div className="field" key={f.path}>
            <label htmlFor={f.kind === 'pairs' ? undefined : id} id={`${id}-l`}>{f.label}{isChanged ? <span className="pill accent" style={{ marginInlineStart: 8 }}>changed</span> : null}</label>
            {f.kind === 'line' ? <input id={id} className={`input ${f.cls || ''}`} value={vals[f.path]} onChange={(e) => set(f.path, e.target.value)} />
              : f.kind === 'pairs' ? <PairsInput id={id} labelledBy={`${id}-l`} value={vals[f.path]} onChange={(v) => set(f.path, v)} />
                : <textarea id={id} className="textarea" style={{ minHeight: f.kind === 'list' ? 96 : 64 }} value={vals[f.path]} onChange={(e) => set(f.path, e.target.value)} />}
            {f.help ? <span className="help">{f.help}</span> : null}
            {isChanged ? <span className="help" style={{ whiteSpace: 'pre-wrap' }}>Current: {before || '(empty)'}</span> : null}
          </div>
        )
      })}
      <div className="field">
        <label htmlFor="pe-note">{noteRequired ? 'Why is this change needed?' : 'Note (optional)'}</label>
        <textarea id="pe-note" className="textarea" style={{ minHeight: 64 }} value={note} maxLength={2000} onChange={(e) => { setNote(e.target.value); setErr('') }} />
        <span className="help">A published patch is public, including this note. Do not put names or addresses in it.</span>
      </div>
      {warnings.length ? <div className="note warn" role="status">{warnings.join(' ')}</div> : null}
      {err ? <div className="note bad" role="alert">{err}</div> : null}
      <p className="small muted">{changes.length ? `${changes.length} field${changes.length === 1 ? '' : 's'} changed.` : 'No field changed yet.'} Only changed fields are saved.</p>
    </Modal>
  )
}

function PairsInput({ id, labelledBy, value, onChange }) {
  const edit = (i, key, v) => onChange(value.map((r, j) => (j === i ? { ...r, [key]: v } : r)))
  return (
    <div className="stack-s" role="group" aria-labelledby={labelledBy}>
      {value.map((r, i) => (
        <div className="row nowrap" key={i} style={{ alignItems: 'flex-start' }}>
          <input id={`${id}-w${i}`} className="input" style={{ width: 160, flex: 'none' }} value={r.word} aria-label={`Related word ${i + 1}`} placeholder="Word" onChange={(e) => edit(i, 'word', e.target.value)} />
          <input id={`${id}-n${i}`} className="input" value={r.note} aria-label={`Note for related word ${i + 1}`} placeholder="How it differs" onChange={(e) => edit(i, 'note', e.target.value)} />
          <button type="button" className="btn ghost icon" aria-label={`Remove related word ${i + 1}`} onClick={() => onChange(value.filter((_, j) => j !== i))}><Icon name="trash" size={15} /></button>
        </div>
      ))}
      <div><button type="button" className="btn sm" onClick={() => onChange([...value, { word: '', note: '' }])}><Icon name="plus" size={14} />Add a related word</button></div>
    </div>
  )
}

function WordEditor({ wordKey, reportId, existing, onClose, onSaved }) {
  const { currentWord, lib } = useAdmin()
  const m = currentWord(wordKey)
  if (!m) return <Modal narrow title="Entry not found" onClose={onClose}><p>“{wordKey}” is not in the built-in library, so it cannot be corrected here.</p></Modal>
  const fam = lib.famById[m.famId]
  return (
    <PatchEditor title={`Correct “${m.word}” (${m.pos})`} spec={WORD_FIELDS} base={m} member={m} kind="edit" reportId={reportId} existing={existing}
      target={{ familyId: m.famId, wordKey }} onClose={onClose} onSaved={onSaved}
      intro={<p className="small muted">Family: {fam ? fam.base : m.famId}. The form shows what learners see now, including corrections that are already published.</p>} />
  )
}
function FamilyEditor({ familyId, reportId, existing, onClose, onSaved }) {
  const { currentFamily } = useAdmin()
  const fam = currentFamily(familyId)
  if (!fam) return <Modal narrow title="Family not found" onClose={onClose}><p>“{familyId}” is not in the built-in library, so it cannot be corrected here.</p></Modal>
  return (
    <PatchEditor title={`Correct the family “${fam.base}”`} spec={FAMILY_FIELDS} base={fam} kind="edit" reportId={reportId} existing={existing}
      target={{ familyId }} onClose={onClose} onSaved={onSaved}
      intro={<p className="small muted">{fam.members.length} members: {fam.members.map((x) => x.word).join(', ')}.</p>} />
  )
}
function TranslationEditor({ wordKey, tr, existing, onClose, onSaved }) {
  const { currentWord } = useAdmin()
  const m = currentWord(wordKey)
  if (!m) return <Modal narrow title="Entry not found" onClose={onClose}><p>“{wordKey}” is not in the built-in library.</p></Modal>
  const example = EXAMPLE_KINDS.map((k) => m.ex && m.ex[k]).find(Boolean)
  return (
    <PatchEditor title={`${tr.name} translation of “${m.word}” (${m.pos})`} kind="translation" locale={tr.id} noteRequired={false} existing={existing}
      spec={[{ path: tr.field, label: `${tr.name} meaning`, kind: 'line', cls: tr.id === 'bn' ? 'bn' : '', help: `Write it in ${tr.name} script. Give the meaning, not a transliteration.` }]}
      base={m} target={{ familyId: m.famId, wordKey }} onClose={onClose} onSaved={onSaved}
      intro={<dl className="kv"><dt>Definition</dt><dd>{m.def}</dd>{example ? <><dt>Example</dt><dd>{example}</dd></> : null}</dl>} />
  )
}

function RetireDialog({ fam, onClose, onSaved }) {
  const { client } = useAdmin()
  const [scope, setScope] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const save = async (status) => {
    if (reason.trim().length < 10) { setErr('Explain in at least 10 characters why this should be retired.'); return }
    setBusy(status)
    try {
      onSaved(await db.insertPatch(client, { family_id: fam.id, word_key: scope || null, kind: 'retire', locale: null, patch: { reason: reason.trim() }, note: reason.trim().slice(0, 2000), status, report_id: null }))
    } catch (e) { setErr(e.message) } finally { setBusy('') }
  }
  return (
    <Modal narrow title={`Propose retiring from “${fam.base}”`} onClose={onClose} foot={<>
      <button className="btn" onClick={onClose} disabled={!!busy}>Cancel</button>
      <button className="btn" onClick={() => save('draft')} disabled={!!busy}>Save as draft</button>
      <button className="btn primary" onClick={() => save('in_review')} disabled={!!busy}>Submit for review</button>
    </>}>
      <p className="small muted">A retire proposal removes nothing by itself. If an administrator publishes it, the entry is taken out of the built-in files at the next release. Learners who already study the word keep their progress.</p>
      <Field label="What should be retired?" id="rt-scope">
        <select id="rt-scope" className="select" value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="">The whole family ({fam.members.length} words)</option>
          {fam.members.map((m) => <option key={m.key} value={m.key}>Only “{m.word}” ({m.pos})</option>)}
        </select>
      </Field>
      <Field label="Reason" id="rt-reason" help="Public once published.">
        <textarea id="rt-reason" className="textarea" value={reason} maxLength={2000} onChange={(e) => { setReason(e.target.value); setErr('') }} />
      </Field>
      {err ? <div className="note bad" role="alert">{err}</div> : null}
    </Modal>
  )
}

// ---------- patch list and detail ----------
function patchSummary(p) {
  if (p.kind === 'new_family') { const f = p.patch && p.patch.family; return f && Array.isArray(f.members) ? `${f.members.length} words: ${f.members.map((m) => m && m.word).filter(Boolean).slice(0, 6).join(', ')}` : 'New family' }
  if (p.kind === 'retire') return (p.patch && p.patch.reason) || 'Retire'
  const flat = flatten(p.patch && p.patch.fields)
  return flat.length ? flat.map((x) => FIELD_LABEL[x.path] || x.path).join(', ') : 'No fields'
}

function PatchDetail({ patch: initial, onClose, onChanged }) {
  const { client, user, isAdmin, lib, currentWord, currentFamily, reloadPublished } = useAdmin()
  const ui = useUI()
  const [p, setP] = useState(initial)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [editing, setEditing] = useState(false)
  const mine = !!user && p.created_by === user.id
  // A published patch has to be unpublished before it is edited: learners are reading it.
  const canEdit = (p.kind === 'edit' || p.kind === 'translation') && p.status !== 'published' && (isAdmin || (mine && p.status === 'draft'))

  const move = async (status) => {
    setBusy(status)
    setErr('')
    try {
      const row = await db.updatePatch(client, p.id, { status })
      const touchedPublic = p.status === 'published' || status === 'published'
      setP(row)
      onChanged()
      if (touchedPublic) reloadPublished()
      ui.toast(`Patch #${row.id} is now ${plain(row.status)}.`)
    } catch (e) { setErr(e.message) } finally { setBusy('') }
  }
  const remove = () => ui.confirm({
    title: `Delete patch #${p.id}?`, danger: true, yes: 'Delete patch',
    body: 'The patch is removed for good. The deletion is recorded in the history. If it was published, learners stop seeing it.',
    onYes: async () => {
      try { await db.deletePatch(client, p.id); onChanged(); if (p.status === 'published') reloadPublished(); onClose() } catch (e) { setErr(e.message) }
    },
  })

  if (editing) {
    const done = (row) => { setP(row); setEditing(false); onChanged(); if (row.status === 'published') reloadPublished() }
    const tr = TRANSLATIONS.find((t) => t.id === p.locale) || TRANSLATIONS[0]
    if (p.kind === 'translation' && tr) return <TranslationEditor wordKey={p.word_key} tr={tr} existing={p} onClose={() => setEditing(false)} onSaved={done} />
    return p.word_key ? <WordEditor wordKey={p.word_key} existing={p} onClose={() => setEditing(false)} onSaved={done} /> : <FamilyEditor familyId={p.family_id} existing={p} onClose={() => setEditing(false)} onSaved={done} />
  }

  // "Before" is the built-in text for a published patch (the overlay already contains it), otherwise what learners see now.
  let body = null
  if (p.kind === 'edit' || p.kind === 'translation') {
    const base = p.word_key ? (p.status === 'published' ? lib.byKey[p.word_key] : currentWord(p.word_key)) : (p.status === 'published' ? lib.famById[p.family_id] : currentFamily(p.family_id))
    const rows = flatten(p.patch && p.patch.fields).map((x) => ({ path: x.path, label: FIELD_LABEL[x.path] || x.path, before: show(getPath(base || {}, x.path)), after: show(x.value) })).filter((r) => r.before !== r.after)
    body = <>
      {!base ? <div className="note warn">This entry is not in the built-in library of this build, so there is nothing to compare with.</div> : null}
      <DiffTable rows={rows} />
    </>
  } else if (p.kind === 'retire') {
    body = <div className="stack-s"><h4>Reason</h4><p style={{ whiteSpace: 'pre-wrap' }}>{(p.patch && p.patch.reason) || 'No reason given.'}</p></div>
  } else {
    const fam = p.patch && p.patch.family
    const audit = isObj(fam) ? auditFamily(fam, { translations: TRANSLATIONS }) : { errors: [{ code: 'family-id', message: 'The patch holds no family.', word: '' }], warnings: [] }
    const dups = isObj(fam) ? findDuplicates([fam], lib) : []
    body = isObj(fam) ? <>
      <dl className="kv">
        <dt>Base word</dt><dd>{fam.base}</dd>
        <dt>Level</dt><dd>{fam.level || 'None'}</dd>
        <dt>Lists</dt><dd>{(fam.lists || []).map((l) => LIST_NAME[l] || l).join(', ') || 'None'}</dd>
        <dt>Relation</dt><dd>{fam.relation || 'None'}</dd>
      </dl>
      <div className="card pad0 table-wrap"><table>
        <thead><tr><th>Word</th><th>Part of speech</th><th>Definition</th></tr></thead>
        <tbody>{(fam.members || []).map((m, i) => <tr key={i}><td><strong>{m.word}</strong></td><td>{m.pos}</td><td>{m.def}</td></tr>)}</tbody>
      </table></div>
      <FindingList errors={[...audit.errors, ...dups.filter((d) => d.severity === 'error')]} warnings={[...audit.warnings, ...dups.filter((d) => d.severity !== 'error')]} />
    </> : <div className="note bad">The patch holds no family.</div>
  }

  const actions = []
  if (p.status === 'draft' && (mine || isAdmin)) actions.push(['in_review', 'Submit for review', ''])
  if (isAdmin) {
    if (p.status === 'draft' || p.status === 'in_review') actions.push(['approved', 'Approve', ''])
    if (p.status !== 'published' && p.status !== 'rejected') actions.push(['published', 'Publish', 'primary'])
    if (p.status === 'published') actions.push(['approved', 'Unpublish', ''])
    if (p.status !== 'rejected' && p.status !== 'published') actions.push(['rejected', 'Reject', 'danger'])
    if (p.status === 'in_review' || p.status === 'approved' || p.status === 'rejected') actions.push(['draft', 'Return to draft', ''])
  }

  return (
    <Modal title={`Patch #${p.id}: ${p.word_key || p.family_id}`} onClose={onClose} foot={<>
      {isAdmin ? <button className="btn danger" onClick={remove} disabled={!!busy}>Delete</button> : null}
      {canEdit ? <button className="btn" onClick={() => setEditing(true)} disabled={!!busy}><Icon name="edit" size={15} />Edit</button> : null}
      {actions.map(([status, label, cls]) => <button key={label} className={`btn ${cls}`} onClick={() => move(status)} disabled={!!busy}>{busy === status ? 'Saving…' : label}</button>)}
    </>}>
      <dl className="kv">
        <dt>Status</dt><dd><StatusPill status={p.status} /></dd>
        <dt>Kind</dt><dd>{plain(p.kind)}{p.locale ? ` (${p.locale})` : ''}</dd>
        <dt>Entry</dt><dd><span className="mono small">{p.family_id}{p.word_key ? ` / ${p.word_key}` : ''}</span></dd>
        <dt>Created</dt><dd>{when(p.created_at)}{p.created_by ? <> by <span className="mono small" title={p.created_by}>{mine ? 'you' : shortId(p.created_by)}</span></> : ''}</dd>
        {p.reviewed_at ? <><dt>Reviewed</dt><dd>{when(p.reviewed_at)}{p.reviewed_by ? <> by <span className="mono small" title={p.reviewed_by}>{user && p.reviewed_by === user.id ? 'you' : shortId(p.reviewed_by)}</span></> : ''}</dd></> : null}
        {p.published_at ? <><dt>Published</dt><dd>{when(p.published_at)}</dd></> : null}
        {p.report_id ? <><dt>Report</dt><dd>#{p.report_id}</dd></> : null}
        <dt>Note</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{p.note || <span className="faint">None</span>}</dd>
      </dl>
      {body}
      {p.kind === 'new_family' || p.kind === 'retire' ? <p className="small muted">Publishing marks this as accepted. It reaches learners when the built-in files are rebuilt for the next release, not before.</p> : null}
      {!isAdmin && p.status !== 'draft' ? <p className="small muted">Only an administrator can approve, publish or reject. An editor can change a patch while it is their own draft.</p> : null}
      {err ? <div className="note bad" role="alert">{err}</div> : null}
    </Modal>
  )
}

const KIND_NAME = { edit: 'Correction', translation: 'Translation', new_family: 'New family', retire: 'Retire' }
export function PatchList({ scope, title, refresh, emptyText, defaultStatus = 'all' }) {
  const { client } = useAdmin()
  const [status, setStatus] = useState(defaultStatus)
  const [open, setOpen] = useState(null)
  const list = useList((page) => db.patches(client, { scope, status, page }), [scope, status, refresh])
  return (
    <section className="stack" aria-label={title}>
      <div className="row between">
        <h2>{title}</h2>
        <Select id={`pl-status-${scope}`} label="Status" value={status} onChange={setStatus} options={statusOptions(PATCH_STATUS)} />
      </div>
      <ListFrame list={list} what="The patch list" empty={<Empty title={status === 'all' ? 'No patches yet' : `No patches with status “${plain(status)}”`}>{emptyText}</Empty>}>
        <div className="card pad0 table-wrap">
          <table>
            <thead><tr><th>Patch</th>{scope === 'all' ? <th>Kind</th> : null}<th>Entry</th><th>Changes</th><th>Status</th><th>Created</th></tr></thead>
            <tbody>
              {list.rows.map((p) => (
                <tr key={p.id} className="click" onClick={() => setOpen(p)}>
                  <td><button className="member-word mono" onClick={(e) => { e.stopPropagation(); setOpen(p) }} aria-label={`Open patch ${p.id}`}>#{p.id}</button></td>
                  {scope === 'all' ? <td className="small">{KIND_NAME[p.kind] || plain(p.kind)}{p.locale ? <span className="faint mono"> {p.locale}</span> : null}</td> : null}
                  <td><strong>{p.word_key ? p.word_key.replace('|', ', ') : p.family_id}</strong>{p.kind === 'retire' && scope !== 'all' ? <span className="pill warn" style={{ marginInlineStart: 6 }}>retire</span> : null}</td>
                  <td className="muted" style={{ maxWidth: 360 }}><div className="trunc">{patchSummary(p)}</div></td>
                  <td><StatusPill status={p.status} /></td>
                  <td className="small muted" style={{ whiteSpace: 'nowrap' }}>{fmtDate(new Date(p.created_at).getTime())}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ListFrame>
      {open ? <PatchDetail patch={open} onClose={() => setOpen(null)} onChanged={list.reload} /> : null}
    </section>
  )
}

export const PUBLISH_LINE = 'A published patch reaches learners immediately as an overlay on the built-in text. It becomes part of the built-in files at the next release, when the maintainer runs node scripts/pull-patches.mjs.'

// ---------- 1. Reports ----------
function ReportDetail({ report: initial, onClose, onChanged }) {
  const { client, lib } = useAdmin()
  const { index } = useStore()
  const ui = useUI()
  const [r, setR] = useState(initial)
  const [status, setStatus] = useState(initial.status)
  const [resolution, setResolution] = useState(initial.resolution || '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [fix, setFix] = useState(false)
  const inLibWord = !!r.word_key && !!lib.byKey[r.word_key]
  const inLibFamily = !!lib.famById[r.family_id]
  const canOpen = (r.word_key && index.byKey[r.word_key]) || index.famById[r.family_id]
  const dirty = status !== r.status || resolution.trim() !== (r.resolution || '')

  const save = async () => {
    if (resolution.trim().length > 2000) { setErr('Keep the resolution under 2000 characters.'); return }
    setBusy(true)
    setErr('')
    try {
      const row = await db.updateReport(client, r.id, { status, resolution: resolution.trim() || null })
      setR(row)
      setStatus(row.status)
      setResolution(row.resolution || '')
      onChanged()
      ui.toast(`Report #${row.id} saved.`)
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }

  if (fix) {
    const done = (row) => { setFix(false); ui.toast(`Correction saved as patch #${row.id} (${plain(row.status)}). It is listed under Content review.`) }
    return inLibWord ? <WordEditor wordKey={r.word_key} reportId={r.id} onClose={() => setFix(false)} onSaved={done} /> : <FamilyEditor familyId={r.family_id} reportId={r.id} onClose={() => setFix(false)} onSaved={done} />
  }
  return (
    <Modal title={`Report #${r.id}`} onClose={onClose} foot={<>
      <button className="btn" onClick={() => setFix(true)} disabled={!inLibWord && !inLibFamily} title={!inLibWord && !inLibFamily ? 'The entry is not in the built-in library' : undefined}><Icon name="edit" size={15} />Create a correction</button>
      <button className="btn primary" onClick={save} disabled={busy || !dirty}>{busy ? 'Saving…' : 'Save'}</button>
    </>}>
      <dl className="kv">
        <dt>Received</dt><dd>{when(r.created_at)}</dd>
        <dt>Entry</dt>
        <dd className="row" style={{ gap: 8 }}>
          <span className="mono small">{r.family_id}{r.word_key ? ` / ${r.word_key}` : ''}</span>
          {canOpen ? <button className="btn sm" onClick={() => (r.word_key && index.byKey[r.word_key] ? ui.openWord(r.word_key) : ui.go('family', r.family_id))}><Icon name="open" size={14} />Open the entry</button> : <span className="small muted">Not in this library (it may be a learner’s own word).</span>}
        </dd>
        <dt>About</dt><dd>{r.field || 'Not said'}</dd>
        <dt>Sent from</dt><dd className="small">{r.user_id ? 'A signed-in learner' : 'A visitor without an account'}{r.page ? <>, page <span className="mono">{r.page}</span></> : ''}{r.content_version ? `, content version ${r.content_version}` : ''}</dd>
        <dt>Reply address</dt><dd>{r.contact || <span className="faint">None given</span>}</dd>
      </dl>
      <div className="stack-s"><h4>What is wrong</h4><p style={{ whiteSpace: 'pre-wrap' }}>{r.message}</p></div>
      {r.suggestion ? <div className="stack-s"><h4>Suggested correction</h4><p style={{ whiteSpace: 'pre-wrap' }}>{r.suggestion}</p></div> : null}
      <div className="grid g2">
        <Field label="Status" id="rd-status">
          <select id="rd-status" className="select" value={status} onChange={(e) => setStatus(e.target.value)}>{REPORT_STATUS.map((s) => <option key={s} value={s}>{cap(s)}</option>)}</select>
        </Field>
        <div className="small muted" style={{ alignSelf: 'end' }}>{r.resolved_at ? `Resolved ${when(r.resolved_at)}.` : 'Accepted, rejected and fixed count as resolved; the server records who and when.'}</div>
      </div>
      <Field label="Resolution" id="rd-resolution" help="What was decided or changed. Staff only.">
        <textarea id="rd-resolution" className="textarea" style={{ minHeight: 64 }} value={resolution} maxLength={2000} onChange={(e) => setResolution(e.target.value)} />
      </Field>
      {err ? <div className="note bad" role="alert">{err}</div> : null}
    </Modal>
  )
}

export function ReportsTab() {
  const { client } = useAdmin()
  const [status, setStatus] = useState('new')
  const [open, setOpen] = useState(null)
  const list = useList((page) => db.reports(client, { status, page }), [status])
  return (
    <div className="stack">
      <div className="row between">
        <p className="small muted grow">Problems that learners reported on vocabulary entries, newest first.</p>
        <Select id="rp-status" label="Status" value={status} onChange={setStatus} options={statusOptions(REPORT_STATUS)} />
      </div>
      <ListFrame list={list} what="The reports" empty={<Empty title={status === 'all' ? 'No reports yet' : `No reports with status “${status}”`}>Reports that learners send from a word or family page appear here.</Empty>}>
        <div className="card pad0 table-wrap">
          <table>
            <thead><tr><th>Received</th><th>Entry</th><th>About</th><th>Report</th><th>Status</th></tr></thead>
            <tbody>
              {list.rows.map((r) => (
                <tr key={r.id} className="click" onClick={() => setOpen(r)}>
                  <td className="small muted" style={{ whiteSpace: 'nowrap' }}>{fmtDate(new Date(r.created_at).getTime())}</td>
                  <td><button className="member-word" onClick={(e) => { e.stopPropagation(); setOpen(r) }} aria-label={`Open report ${r.id}`}>{r.word_key ? r.word_key.replace('|', ', ') : r.family_id}</button></td>
                  <td>{r.field || ''}</td>
                  <td className="muted" style={{ maxWidth: 420 }}><div className="trunc">{r.message}</div></td>
                  <td><StatusPill status={r.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ListFrame>
      {open ? <ReportDetail report={open} onClose={() => setOpen(null)} onChanged={list.reload} /> : null}
    </div>
  )
}

// ---------- 2. Content ----------
function searchWords(lib, term, limit = 20) {
  const t = term.trim().toLowerCase()
  if (!t) return []
  const starts = []
  const has = []
  for (const w of lib.words) {
    const forms = [w.word, ...w.forms, ...w.alt].map((x) => x.toLowerCase())
    if (forms.some((f) => f.startsWith(t))) starts.push(w)
    else if (forms.some((f) => f.includes(t)) || w.famId.includes(t)) has.push(w)
    if (starts.length >= limit) break
  }
  return [...starts, ...has].slice(0, limit)
}

export function ContentTab() {
  const { lib, currentWord } = useAdmin()
  const ui = useUI()
  const [q, setQ] = useState('')
  const [edit, setEdit] = useState('')
  const [refresh, setRefresh] = useState(0)
  const results = useMemo(() => searchWords(lib, q), [lib, q])
  return (
    <div className="stack-l">
      <section className="stack">
        <p className="small muted">{PUBLISH_LINE}</p>
        <Field label="Find a word to correct" id="ct-q" help={`Searches the ${lib.words.length} words of the built-in library by word, form or family.`}>
          <input id="ct-q" className="input" type="search" style={{ maxWidth: 420 }} value={q} autoComplete="off" onChange={(e) => setQ(e.target.value)} />
        </Field>
        {q.trim() ? (results.length ? (
          <div className="card pad0">
            {results.map((w) => (
              <button key={w.key} className="list-row" onClick={() => setEdit(w.key)}>
                <strong style={{ minWidth: 140 }}>{w.word}</strong><span className="pill">{w.pos}</span>
                <span className="muted small grow trunc">{(currentWord(w.key) || w).def}</span>
                <span className="small faint">{w.famId}</span>
              </button>
            ))}
          </div>
        ) : <p className="small muted">No built-in word matches “{q.trim()}”.</p>) : null}
      </section>
      <PatchList scope="word" title="Word corrections" refresh={refresh} emptyText="Corrections to a word’s definition, translation, examples, collocations, grammar, mistakes or pronunciation appear here." />
      {edit ? <WordEditor wordKey={edit} onClose={() => setEdit('')} onSaved={(row) => { setEdit(''); setRefresh((n) => n + 1); ui.toast(`Saved as patch #${row.id} (${plain(row.status)}).`) }} /> : null}
    </div>
  )
}

// ---------- 3. Word families ----------
export function FamiliesTab() {
  const { lib } = useAdmin()
  const ui = useUI()
  const [q, setQ] = useState('')
  const [edit, setEdit] = useState('')
  const [retire, setRetire] = useState(null)
  const [refresh, setRefresh] = useState(0)
  const results = useMemo(() => {
    const t = q.trim().toLowerCase()
    if (!t) return []
    return lib.families.filter((f) => f.id.includes(t) || f.base.toLowerCase().includes(t) || f.members.some((m) => m.word.toLowerCase().startsWith(t))).slice(0, 20)
  }, [lib, q])
  const saved = (row) => { setEdit(''); setRetire(null); setRefresh((n) => n + 1); ui.toast(`Saved as patch #${row.id} (${plain(row.status)}).`) }
  return (
    <div className="stack-l">
      <section className="stack">
        <p className="small muted">Family-level text: how the members relate, the usage pair and the related words. {PUBLISH_LINE}</p>
        <Field label="Find a family" id="fm-q" help={`Searches the ${lib.families.length} built-in families by base word or member.`}>
          <input id="fm-q" className="input" type="search" style={{ maxWidth: 420 }} value={q} autoComplete="off" onChange={(e) => setQ(e.target.value)} />
        </Field>
        {q.trim() ? (results.length ? (
          <div className="card pad0">
            {results.map((f) => (
              <div key={f.id} className="list-row">
                <strong style={{ minWidth: 140 }}>{f.base}</strong><span className="pill">{f.level}</span>
                <span className="muted small grow trunc">{f.members.map((m) => m.word).join(', ')}</span>
                <button className="btn sm" onClick={() => setEdit(f.id)}><Icon name="edit" size={14} />Edit family text</button>
                <button className="btn sm danger" onClick={() => setRetire(f)}>Propose retiring</button>
              </div>
            ))}
          </div>
        ) : <p className="small muted">No built-in family matches “{q.trim()}”.</p>) : null}
      </section>
      <PatchList scope="family" title="Family corrections and retire proposals" refresh={refresh} emptyText="Corrections to family text and proposals to retire a family or a member appear here." />
      {edit ? <FamilyEditor familyId={edit} onClose={() => setEdit('')} onSaved={saved} /> : null}
      {retire ? <RetireDialog fam={retire} onClose={() => setRetire(null)} onSaved={saved} /> : null}
    </div>
  )
}

// ---------- 4. Translations ----------
export function TranslationsTab() {
  const { lib, currentWord } = useAdmin()
  const ui = useUI()
  const [lang, setLang] = useState(TRANSLATIONS[0] ? TRANSLATIONS[0].id : '')
  const [view, setView] = useState('missing')
  const [q, setQ] = useState('')
  const [edit, setEdit] = useState('')
  const [refresh, setRefresh] = useState(0)
  const tr = TRANSLATIONS.find((t) => t.id === lang)

  // Coverage counts what learners see now: the built-in text plus published patches.
  const coverage = useMemo(() => TRANSLATIONS.map((t) => {
    let have = 0
    for (const w of lib.words) { const cur = currentWord(w.key); if (cur && String(cur[t.field] || '').trim()) have += 1 }
    return { ...t, have, missing: lib.words.length - have, total: lib.words.length }
  }), [lib, currentWord])
  const entries = useMemo(() => {
    if (!tr) return []
    const t = q.trim().toLowerCase()
    const out = []
    for (const w of lib.words) {
      const cur = currentWord(w.key)
      const value = String((cur && cur[tr.field]) || '').trim()
      if (view === 'missing' && value) continue
      if (t && !w.word.toLowerCase().includes(t) && !value.includes(q.trim())) continue
      out.push({ w, value })
    }
    return out
  }, [lib, currentWord, tr, view, q])
  const pages = usePages(entries)

  if (!TRANSLATIONS.length) return <Empty title="No vocabulary translations are defined">Add a language to VOCAB_TRANSLATIONS in src/i18n/index.js to track it here.</Empty>
  return (
    <div className="stack-l">
      <section className="stack">
        <h2>Coverage</h2>
        <div className="card pad0 table-wrap">
          <table>
            <thead><tr><th>Language</th><th>Review status</th><th className="n">Entries</th><th className="n">With a translation</th><th className="n">Without</th><th style={{ width: 160 }}>Coverage</th></tr></thead>
            <tbody>
              {coverage.map((c) => (
                <tr key={c.id}>
                  <th scope="row">{c.name} <span className={c.id === 'bn' ? 'bn muted' : 'muted'}>{c.native}</span></th>
                  <td>{c.status}</td>
                  <td className="n">{c.total}</td><td className="n">{c.have}</td><td className="n">{c.missing}</td>
                  <td><div className="row nowrap"><div className="grow"><Bar value={c.have} max={c.total} tone="good" /></div><span className="mono tiny">{c.total ? Math.floor((c.have / c.total) * 100) : 0}%</span></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="small muted">Counted over the {lib.words.length} words of the built-in library, including translations that are published as patches. Interface languages are not tracked here.</p>
      </section>

      <section className="stack">
        <div className="row between">
          <h2>Entries</h2>
          <div className="row">
            {TRANSLATIONS.length > 1 ? <Select id="tr-lang" label="Language" value={lang} onChange={setLang} options={TRANSLATIONS.map((t) => ({ id: t.id, name: t.name }))} /> : null}
            <Seg label="Which entries" value={view} onChange={(v) => { setView(v); pages.setPage(0) }} options={[{ id: 'missing', name: 'Missing' }, { id: 'all', name: 'All' }]} />
            <input className="input" type="search" style={{ width: 200 }} placeholder="Filter by word" aria-label="Filter entries by word" value={q} onChange={(e) => { setQ(e.target.value); pages.setPage(0) }} />
          </div>
        </div>
        {entries.length ? (
          <>
            <div className="card pad0 table-wrap">
              <table>
                <thead><tr><th>Word</th><th>Definition</th><th>{tr.name}</th><th /></tr></thead>
                <tbody>
                  {pages.rows.map(({ w, value }) => (
                    <tr key={w.key}>
                      <td><strong>{w.word}</strong> <span className="pill">{w.pos}</span></td>
                      <td className="muted">{(currentWord(w.key) || w).def}</td>
                      <td className={tr.id === 'bn' ? 'bn' : ''}>{value || <span className="faint">Missing</span>}</td>
                      <td><button className="btn sm" onClick={() => setEdit(w.key)} aria-label={`${value ? 'Edit' : 'Add'} the ${tr.name} translation of ${w.word}`}>{value ? 'Edit' : 'Add'}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="row between"><span className="small muted">{entries.length} entr{entries.length === 1 ? 'y' : 'ies'}</span><Pager list={pages} /></div>
          </>
        ) : (
          <Empty title={view === 'missing' && !q.trim() ? `Every entry has a ${tr.name} translation` : 'No entry matches'}>
            {view === 'missing' && !q.trim() ? 'Switch to All to correct an existing translation.' : 'Change the filter to see more entries.'}
          </Empty>
        )}
      </section>

      <PatchList scope="translation" title="Translation patches" refresh={refresh} emptyText="Translations that editors add or correct appear here until they are published." />
      {edit && tr ? <TranslationEditor wordKey={edit} tr={tr} onClose={() => setEdit('')} onSaved={(row) => { setEdit(''); setRefresh((n) => n + 1); ui.toast(`Saved as patch #${row.id} (${plain(row.status)}).`) }} /> : null}
    </div>
  )
}

// ---------- findings (import and quality) ----------
function FindingList({ errors, warnings }) {
  if (!errors.length && !warnings.length) return <div className="note good">No problems found.</div>
  const line = (it, i, tone) => <li key={`${tone}${i}`}><span className={`pill ${tone}`}>{tone === 'bad' ? 'error' : 'warning'}</span> {it.word ? <strong>{it.word}: </strong> : null}{it.message}</li>
  return (
    <ul className="small stack-s" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {errors.map((it, i) => line(it, i, 'bad'))}
      {warnings.map((it, i) => line(it, i, 'warn'))}
    </ul>
  )
}

// ---------- 5. Import ----------
const INTERNAL_KEYS = ['keys', 'custom', 'review']
function prepareFamily(raw) {
  const f = { ...raw }
  INTERNAL_KEYS.forEach((k) => delete f[k])
  const firstWord = Array.isArray(f.members) && f.members[0] ? f.members[0].word : ''
  f.id = slug(String(f.id || '').replace(/^my-/, '') || f.base || firstWord)
  if (!f.base && firstWord) f.base = firstWord
  if (Array.isArray(f.lists)) f.lists = f.lists.filter((l) => l !== 'personal')
  f.members = (Array.isArray(f.members) ? f.members : []).filter(isObj).map(({ key, famId, edited, ...m }) => m)
  return f
}

export function ImportTab() {
  const { client, lib } = useAdmin()
  const [text, setText] = useState('')
  const [items, setItems] = useState(null) // [{ fam, errors, warnings, accept, result }]
  const [skipped, setSkipped] = useState(0)
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const [work, setWork] = useState(null) // { done, total }
  const [refresh, setRefresh] = useState(0)
  const file = useRef(null)

  const check = (raw, name = '') => {
    setErr('')
    setItems(null)
    try {
      const trimmed = String(raw).trim()
      if (!trimmed) throw new Error('There is nothing to import yet.')
      const json = name.toLowerCase().endsWith('.json') || trimmed.startsWith('[') || trimmed.startsWith('{')
      const parsed = json ? jsonToFamilies(trimmed) : csvToFamilies(trimmed)
      const fams = parsed.families.map(prepareFamily)
      if (!fams.length) throw new Error('No word families were found.')
      const dups = findDuplicates(fams, lib)
      setSkipped(parsed.skipped || 0)
      setItems(fams.map((fam) => {
        const a = auditFamily(fam, { translations: TRANSLATIONS })
        const mine = dups.filter((d) => d.family === (fam.id || fam.base || '?'))
        const errors = [...a.errors, ...mine.filter((d) => d.severity === 'error')]
        const warnings = [...a.warnings, ...mine.filter((d) => d.severity !== 'error')]
        if (JSON.stringify({ family: fam }).length > 240000) errors.push({ family: fam.id, word: '', code: 'too-large', message: 'This family is larger than the 256 KB a patch can hold.' })
        const duplicate = mine.some((d) => d.severity !== 'error')
        return { fam, errors, warnings, duplicate, accept: !errors.length && !duplicate, result: null }
      }))
    } catch (e) {
      setErr(`The import could not be read. ${e.message}`)
    }
  }
  const onFile = async (e) => {
    const f = e.target.files && e.target.files[0]
    e.target.value = ''
    if (!f) return
    try { const t = await readFile(f); setText(t); check(t, f.name) } catch (e2) { setErr(e2.message) }
  }

  const accepted = items ? items.filter((it) => it.accept && !it.errors.length && !(it.result && it.result.ok)) : []
  const create = async () => {
    if (note.trim().length < 3) { setErr('Write a note that says where these families come from. It is saved with every patch.'); return }
    setErr('')
    const todo = accepted
    setWork({ done: 0, total: todo.length })
    for (let i = 0; i < todo.length; i++) {
      const it = todo[i]
      let result
      try {
        const row = await db.insertPatch(client, { family_id: it.fam.id, word_key: null, kind: 'new_family', locale: null, patch: { family: it.fam }, note: note.trim().slice(0, 2000), status: 'in_review', report_id: null })
        result = { ok: true, id: row.id }
      } catch (e) {
        result = { ok: false, error: e.message }
      }
      setItems((old) => old.map((x) => (x === it || x.fam === it.fam ? { ...x, result } : x)))
      setWork({ done: i + 1, total: todo.length })
    }
    setWork(null)
    setRefresh((n) => n + 1)
  }

  const blocked = items ? items.filter((it) => it.errors.length).length : 0
  const created = items ? items.filter((it) => it.result && it.result.ok).length : 0
  return (
    <div className="stack-l">
      <section className="card stack">
        <h2>Import families into the review queue</h2>
        <p className="small muted">Paste JSON (a list of families in the format of docs/SCHEMA.md) or CSV with a header row, or choose a file. Every family is checked first. Accepted families become one “new family” patch each, with status “in review”. Nothing is published by an import.</p>
        <textarea className="textarea mono" style={{ minHeight: 140, fontSize: 12 }} value={text} onChange={(e) => setText(e.target.value)} aria-label="JSON or CSV to import" spellCheck={false} />
        <div className="row">
          <button className="btn primary" onClick={() => check(text)} disabled={!text.trim() || !!work}>Check</button>
          <button className="btn" onClick={() => file.current.click()} disabled={!!work}><Icon name="upload" size={15} />Choose a JSON or CSV file</button>
          <input ref={file} type="file" accept=".json,.csv,text/csv,application/json" hidden onChange={onFile} />
          {items ? <button className="btn ghost" onClick={() => { setItems(null); setText(''); setErr('') }} disabled={!!work}>Clear</button> : null}
        </div>
        {err ? <div className="note bad" role="alert">{err}</div> : null}
      </section>

      {items ? (
        <section className="stack">
          <div className="stats">
            <Tile label="Families found" value={items.length} sub={skipped ? `${skipped} rows without a word skipped` : undefined} />
            <Tile label="Blocked by errors" value={blocked} tone={blocked ? 'bad' : undefined} />
            <Tile label="Selected" value={accepted.length} />
            <Tile label="Patches created" value={created} tone={created ? 'good' : undefined} />
          </div>
          <div className="card pad0">
            {items.map((it, i) => (
              <div key={i} className="list-row" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
                <label className="row nowrap" style={{ minWidth: 220 }}>
                  <input type="checkbox" checked={it.accept && !it.errors.length} disabled={!!it.errors.length || !!work || !!(it.result && it.result.ok)}
                    onChange={(e) => setItems((old) => old.map((x, j) => (j === i ? { ...x, accept: e.target.checked } : x)))} />
                  <span><strong>{it.fam.base || it.fam.id || 'Unnamed family'}</strong> <span className="small muted">{it.fam.members.length} word{it.fam.members.length === 1 ? '' : 's'}</span></span>
                </label>
                <div className="grow stack-s" style={{ minWidth: 260 }}>
                  <div className="row">
                    {it.errors.length ? <span className="pill bad">{it.errors.length} error{it.errors.length === 1 ? '' : 's'}: blocked</span> : null}
                    {it.duplicate ? <span className="pill warn">possible duplicate</span> : null}
                    {it.warnings.length ? <span className="pill warn">{it.warnings.length} warning{it.warnings.length === 1 ? '' : 's'}</span> : null}
                    {!it.errors.length && !it.warnings.length ? <span className="pill good">no problems</span> : null}
                    {it.result ? (it.result.ok ? <span className="pill good">patch #{it.result.id} created</span> : <span className="pill bad">not created</span>) : null}
                  </div>
                  {it.result && !it.result.ok ? <div className="small" style={{ color: 'var(--bad)' }}>{it.result.error}</div> : null}
                  {it.errors.length || it.warnings.length ? (
                    <details><summary className="small" style={{ cursor: 'pointer' }}>Show the findings</summary><div style={{ marginTop: 6 }}><FindingList errors={it.errors} warnings={it.warnings} /></div></details>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
          <Field label="Note for the reviewers" id="im-note" help="Where the families come from and who wrote them. Saved with every patch; public once a patch is published.">
            <input id="im-note" className="input" value={note} maxLength={2000} onChange={(e) => { setNote(e.target.value); setErr('') }} />
          </Field>
          <div className="row">
            <button className="btn primary" onClick={create} disabled={!accepted.length || !!work}>{work ? `Creating ${work.done} of ${work.total}…` : `Create ${accepted.length} review patch${accepted.length === 1 ? '' : 'es'}`}</button>
            {work ? <div style={{ width: 160 }}><Bar value={work.done} max={work.total} /></div> : null}
            <span className="small muted">Families with errors cannot be selected. A possible duplicate can be selected after you have checked it.</span>
          </div>
        </section>
      ) : null}

      <PatchList scope="new_family" title="Imported families waiting for review" refresh={refresh} emptyText="Families created by an import appear here for review." />
    </div>
  )
}

// ---------- 6. Quality ----------
const CHUNK = 40
export const REVIEW_NAMES = { 'editor-reviewed': 'Checked by an editor', 'auto-reviewed': 'Automated review only', unreviewed: 'Unreviewed', personal: 'Personal' }

export function QualityTab() {
  const { lib } = useAdmin()
  const [run, setRun] = useState({ state: 'idle', done: 0, total: 0, errors: [], warnings: [] })
  const [severity, setSeverity] = useState('errors')
  const [code, setCode] = useState('all')
  const [box, setBox] = useState(null)
  const timer = useRef(null)

  const start = useCallback(() => {
    clearTimeout(timer.current)
    const families = BUILTIN // the files as written, before any defaults are filled in
    const errors = []
    const warnings = []
    let at = 0
    setRun({ state: 'running', done: 0, total: families.length, errors: [], warnings: [] })
    const step = () => {
      const r = auditFamilies(families.slice(at, at + CHUNK), { duplicates: false, translations: TRANSLATIONS })
      errors.push(...r.errors)
      warnings.push(...r.warnings)
      at += CHUNK
      if (at < families.length) {
        setRun((old) => ({ ...old, done: at }))
        timer.current = setTimeout(step, 0)
        return
      }
      for (const { severity: sev, ...item } of findDuplicates(families, null)) (sev === 'error' ? errors : warnings).push(item)
      setRun({ state: 'done', done: families.length, total: families.length, errors, warnings })
    }
    timer.current = setTimeout(step, 0)
  }, [])
  useEffect(() => { start(); return () => clearTimeout(timer.current) }, [start])

  const review = useMemo(() => {
    const n = {}
    for (const f of lib.families) { const s = (f.review && f.review.status) || 'unreviewed'; n[s] = (n[s] || 0) + 1 }
    return Object.entries(n).sort((a, b) => b[1] - a[1])
  }, [lib])
  const byCode = useMemo(() => [
    ...countByCode(run.errors).map((c) => ({ ...c, severity: 'error' })),
    ...countByCode(run.warnings).map((c) => ({ ...c, severity: 'warning' })),
  ], [run.errors, run.warnings])
  const findings = useMemo(() => {
    const all = severity === 'errors' ? run.errors.map((x) => ({ ...x, severity: 'error' })) : severity === 'warnings' ? run.warnings.map((x) => ({ ...x, severity: 'warning' }))
      : [...run.errors.map((x) => ({ ...x, severity: 'error' })), ...run.warnings.map((x) => ({ ...x, severity: 'warning' }))]
    return code === 'all' ? all : all.filter((x) => x.code === code)
  }, [run.errors, run.warnings, severity, code])
  const pages = usePages(findings)
  const words = lib.words.length

  const exportCsv = () => {
    const rows = [['severity', 'family', 'word', 'code', 'problem', 'message']]
    for (const x of run.errors) rows.push(['error', x.family, x.word, x.code, CODES[x.code] || x.code, x.message])
    for (const x of run.warnings) rows.push(['warning', x.family, x.word, x.code, CODES[x.code] || x.code, x.message])
    setBox({ title: 'Quality report (CSV)', filename: `lexivane-quality-${new Date().toISOString().slice(0, 10)}.csv`, mime: 'text/csv', text: toCSV(rows) })
  }

  return (
    <div className="stack-l">
      <section className="stack">
        <div className="row between">
          <p className="small muted grow">Checks every built-in family in this browser: duplicates, missing required fields, examples that do not contain the word or one of its forms, missing translations and missing levels. Nothing is sent to the server.</p>
          <div className="row">
            <button className="btn" onClick={start} disabled={run.state === 'running'}><Icon name="review" size={15} />Run again</button>
            <button className="btn" onClick={exportCsv} disabled={run.state !== 'done'}><Icon name="download" size={15} />Download CSV</button>
          </div>
        </div>
        {run.state === 'running' ? (
          <div className="card stack-s" role="status" aria-live="polite">
            <span className="small muted">Checking family {Math.min(run.done + 1, run.total)} of {run.total}…</span>
            <Bar value={run.done} max={run.total} />
          </div>
        ) : null}
        {run.state === 'done' ? (
          <div className="stats">
            <Tile label="Families checked" value={run.total} />
            <Tile label="Words" value={words} />
            <Tile label="Errors" value={run.errors.length} tone={run.errors.length ? 'bad' : 'good'} />
            <Tile label="Warnings" value={run.warnings.length} tone={run.warnings.length ? 'warn' : undefined} />
          </div>
        ) : null}
      </section>

      <div className="grid g2">
        <section className="stack">
          <h2>Review status</h2>
          <div className="card pad0 table-wrap">
            <table>
              <thead><tr><th>Status</th><th className="n">Families</th><th className="n">Share</th></tr></thead>
              <tbody>{review.map(([s, n]) => <tr key={s}><th scope="row">{REVIEW_NAMES[s] || cap(plain(s))}</th><td className="n">{n}</td><td className="n">{lib.families.length ? Math.round((n / lib.families.length) * 100) : 0}%</td></tr>)}</tbody>
            </table>
          </div>
          <p className="small muted">From the review record of each family. Only “Checked by an editor” means a person has signed the family off; an automated review is a second machine pass, not an editorial one.</p>
        </section>
        <section className="stack">
          <h2>Findings by kind</h2>
          {run.state !== 'done' ? <Loading rows={4} /> : byCode.length ? (
            <div className="card pad0 table-wrap">
              <table>
                <thead><tr><th>Problem</th><th>Severity</th><th className="n">Count</th></tr></thead>
                <tbody>{byCode.map((c) => (
                  <tr key={c.severity + c.code} className="click" onClick={() => { setSeverity(c.severity === 'error' ? 'errors' : 'warnings'); setCode(c.code); pages.setPage(0) }}>
                    <td><button className="member-word" style={{ fontWeight: 500 }}>{c.title}</button></td>
                    <td><span className={`pill ${c.severity === 'error' ? 'bad' : 'warn'}`}>{c.severity}</span></td>
                    <td className="n">{c.count}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <div className="note good">The check found no problems.</div>}
        </section>
      </div>

      {run.state === 'done' ? (
        <section className="stack">
          <div className="row between">
            <h2>Findings</h2>
            <div className="row">
              <Seg label="Severity" value={severity} onChange={(v) => { setSeverity(v); setCode('all'); pages.setPage(0) }} options={[{ id: 'errors', name: `Errors ${run.errors.length}` }, { id: 'warnings', name: `Warnings ${run.warnings.length}` }, { id: 'all', name: 'All' }]} />
              <Select id="ql-code" label="Problem" value={code} onChange={(v) => { setCode(v); pages.setPage(0) }} options={[{ id: 'all', name: 'All' }, ...byCode.filter((c) => severity === 'all' || (severity === 'errors') === (c.severity === 'error')).map((c) => ({ id: c.code, name: c.title }))]} />
            </div>
          </div>
          {findings.length ? (
            <>
              <div className="card pad0 table-wrap">
                <table>
                  <thead><tr><th>Family</th><th>Word</th><th>Severity</th><th>Finding</th></tr></thead>
                  <tbody>{pages.rows.map((x, i) => (
                    <tr key={`${pages.page}-${i}`}>
                      <td><strong>{x.family}</strong></td><td>{x.word}</td>
                      <td><span className={`pill ${x.severity === 'error' ? 'bad' : 'warn'}`}>{x.severity}</span></td>
                      <td>{x.message}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
              <div className="row between"><span className="small muted">{findings.length} finding{findings.length === 1 ? '' : 's'}</span><Pager list={pages} /></div>
            </>
          ) : <Empty title="Nothing to show">{severity === 'errors' ? 'The check found no errors.' : 'No finding matches this filter.'}</Empty>}
        </section>
      ) : null}
      {box ? <ExportBox {...box} onClose={() => setBox(null)} /> : null}
    </div>
  )
}

// ---------- the sections, as the administration page lists them ----------
export const FeedbackSection = ReportsTab
export const FamiliesSection = FamiliesTab
export const TranslationsSection = TranslationsTab

// Vocabulary: per-word editing, and bulk import into the review queue.
export function VocabularySection({ sub }) {
  const [view, setView] = useState(sub === 'import' ? 'import' : 'entries')
  return (
    <div className="stack-l">
      <div className="row between">
        <p className="small muted grow">Correct one word at a time, or import new families. Both produce patches; nothing reaches learners until an administrator publishes it.</p>
        <Seg label="Vocabulary view" value={view} onChange={setView} options={[{ id: 'entries', name: 'Entries' }, { id: 'import', name: 'Import' }]} />
      </div>
      {view === 'entries' ? <ContentTab /> : <ImportTab />}
    </div>
  )
}

// Content review: every patch that waits for a decision, and the automatic quality checks.
export function ReviewSection({ sub }) {
  const { isAdmin } = useAdmin()
  const [view, setView] = useState(sub === 'quality' ? 'quality' : 'queue')
  return (
    <div className="stack-l">
      <div className="row between">
        <p className="small muted grow">{view === 'queue'
          ? `Corrections, translations, new families and retire proposals from every section, newest first. ${isAdmin ? 'Open one to approve, publish or reject it.' : 'Only an administrator can approve, publish or reject.'} ${PUBLISH_LINE}`
          : 'Automatic checks over the built-in library. They find missing and inconsistent fields; they do not replace an editor reading the entry.'}</p>
        <Seg label="Review view" value={view} onChange={setView} options={[{ id: 'queue', name: 'Review queue' }, { id: 'quality', name: 'Quality checks' }]} />
      </div>
      {view === 'queue'
        ? <PatchList scope="all" title="Patches" defaultStatus="in_review" emptyText="Patches that editors save or submit appear here. Change the status filter to see drafts, approved, published and rejected ones." />
        : <QualityTab />}
    </div>
  )
}
