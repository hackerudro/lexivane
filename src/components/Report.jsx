// "Report a problem" dialog for one vocabulary entry.
// The report is always saved on this device first. It is sent to the site's server only
// when one is configured, and the dialog says plainly which of the two happened.
import React, { useEffect, useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { useCloud } from '../lib/cloud.jsx'
import { Modal, Field, Icon, useUI } from './ui.jsx'

export const REPORT_FIELDS = [
  { id: 'definition', name: 'Definition' },
  { id: 'example', name: 'Example sentence' },
  { id: 'translation', name: 'Translation' },
  { id: 'pronunciation', name: 'Pronunciation' },
  { id: 'spelling', name: 'Spelling' },
  { id: 'family', name: 'Word family' },
  { id: 'other', name: 'Other' },
]
const MIN = 10
const MAX = 2000
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

// target: { famId, key?, word? }
export function ReportDialog({ target, onClose }) {
  const { index, act } = useStore()
  const cloud = useCloud()
  const ui = useUI()
  const t = target || {}
  const entry = t.key ? index.byKey[t.key] : null
  const famId = t.famId || (entry ? entry.famId : '')
  const fam = famId ? index.famById[famId] : null
  const label = t.word || (entry ? entry.word : '') || (fam ? fam.base : '') || famId || 'this entry'

  const [field, setField] = useState(t.key ? 'definition' : 'family')
  const [message, setMessage] = useState('')
  const [suggestion, setSuggestion] = useState('')
  const [contact, setContact] = useState('')
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(null) // the local record once it exists
  const [result, setResult] = useState(null) // { kind: 'sent' | 'local' | 'failed', text }

  // The dialog belongs to the page it was opened on: leaving that page (Back, a link) closes it.
  useEffect(() => {
    window.addEventListener('hashchange', onClose)
    return () => window.removeEventListener('hashchange', onClose)
  }, [onClose])

  const text = message.trim()
  const messageError = text.length < MIN ? `Describe the problem in at least ${MIN} characters (${text.length} so far).` : text.length > MAX ? `Keep the description under ${MAX} characters (${text.length} now).` : ''
  const suggestionError = suggestion.trim().length > MAX ? `Keep the correction under ${MAX} characters.` : ''
  const contactError = contact.trim() && (!EMAIL.test(contact.trim()) || contact.trim().length > 200) ? 'This does not look like an email address. Leave it empty if you do not want a reply.' : ''
  const invalid = !!(messageError || suggestionError || contactError)

  const send = async (rec) => {
    setBusy(true)
    const r = await cloud.submitReport({ famId, key: t.key || '', field: rec.field, message: rec.message, suggestion: rec.suggestion, contact: contact.trim() })
    setBusy(false)
    if (r.ok) {
      act.updateReport(rec.id, { sent: true, ...(r.id !== null && r.id !== undefined ? { serverId: r.id } : {}) })
      setResult({ kind: 'sent', text: 'Your report was sent to the editors. Thank you: every report is read.' })
    } else {
      setResult({ kind: 'failed', text: r.error || 'The report could not be sent.' })
    }
  }

  const submit = async (e) => {
    if (e) e.preventDefault()
    setTouched(true)
    if (invalid || busy) return
    if (!famId) { setResult({ kind: 'failed', text: 'This entry could not be identified, so there is nothing to attach the report to.' }); return }
    // Save on this device first; that part cannot fail because of the network.
    const rec = saved || act.addReport({ famId, key: t.key || '', word: label, field, message: text, suggestion: suggestion.trim() })
    setSaved(rec)
    if (!cloud.enabled) {
      setResult({ kind: 'local', text: 'Saved on this device. This copy of Lexivane has no report server, so nothing was sent to anyone.' })
      return
    }
    await send(rec)
  }

  const done = result && result.kind !== 'failed'
  const foot = done ? (
    <>
      {result.kind === 'local' ? <button className="btn" onClick={() => { onClose(); ui.go('dictionary', 'reports') }}>Open My words</button> : null}
      <button className="btn primary" onClick={onClose}>Close</button>
    </>
  ) : (
    <>
      <button className="btn" onClick={onClose} disabled={busy}>{saved ? 'Close' : 'Cancel'}</button>
      {saved ? <button className="btn primary" onClick={() => send(saved)} disabled={busy}><Icon name="review" size={15} />{busy ? 'Sending…' : 'Send again'}</button>
        : <button className="btn primary" onClick={submit} disabled={busy}><Icon name="flag" size={15} />{busy ? 'Sending…' : cloud.enabled ? 'Send report' : 'Save report'}</button>}
    </>
  )

  return (
    <Modal narrow title={`Report a problem with “${label}”`} onClose={onClose} foot={foot}>
      {done ? (
        <>
          <div className={`note ${result.kind === 'sent' ? 'good' : 'accent'}`} role="status">{result.text}</div>
          {result.kind === 'local' ? <p className="small muted">Your reports are listed under My words, where you can export them and send the file to the people who run this copy.</p> : null}
        </>
      ) : (
        <form className="stack" onSubmit={submit} noValidate>
          {saved ? (
            <div className="note warn" role="alert">
              {result ? result.text : ''} The report is saved on this device and has not been sent. You can send it again now. It also stays listed under My words, where you can export it.
            </div>
          ) : result && result.kind === 'failed' ? (
            <div className="note bad" role="alert">{result.text}</div>
          ) : (
            <p className="small muted">
              {cloud.enabled ? 'Tell the editors what is wrong. The report is sent with the entry’s name and the page you are on; no other personal data is attached.' : 'This copy of Lexivane has no report server. The report is saved on this device, and you can export it from My words.'}
            </p>
          )}
          <Field label="What is wrong?" id="rp-field">
            <select id="rp-field" className="select" value={field} onChange={(e) => setField(e.target.value)} disabled={!!saved}>
              {REPORT_FIELDS.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </Field>
          <div className="field">
            <label htmlFor="rp-message">Description</label>
            <textarea id="rp-message" className="textarea" value={message} maxLength={MAX + 200} readOnly={!!saved} required
              aria-invalid={touched && !!messageError} aria-describedby="rp-message-help"
              onChange={(e) => setMessage(e.target.value)} onBlur={() => setTouched(true)} />
            <span id="rp-message-help" className={touched && messageError ? 'err' : 'help'} role={touched && messageError ? 'alert' : undefined}>
              {touched && messageError ? messageError : `What is wrong, and where? ${text.length} of ${MAX} characters.`}
            </span>
          </div>
          <div className="field">
            <label htmlFor="rp-suggestion">Suggested correction (optional)</label>
            <textarea id="rp-suggestion" className="textarea" style={{ minHeight: 64 }} value={suggestion} readOnly={!!saved} aria-invalid={!!suggestionError}
              onChange={(e) => setSuggestion(e.target.value)} />
            {suggestionError ? <span className="err" role="alert">{suggestionError}</span> : null}
          </div>
          {cloud.enabled ? (
            <div className="field">
              <label htmlFor="rp-contact">Reply email (optional)</label>
              <input id="rp-contact" className="input" type="email" autoComplete="email" inputMode="email" value={contact} aria-invalid={!!contactError} aria-describedby="rp-contact-help"
                onChange={(e) => setContact(e.target.value)} />
              <span id="rp-contact-help" className={contactError ? 'err' : 'help'} role={contactError ? 'alert' : undefined}>
                {contactError || 'Used only to reply to this report. It is not saved on this device and is never used for anything else.'}
              </span>
            </div>
          ) : null}
        </form>
      )}
    </Modal>
  )
}
