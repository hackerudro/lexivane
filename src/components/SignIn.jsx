// The three ways into Lexivane, and only these three: Google, Microsoft, guest.
// A provider button is shown only when accounts are configured and the provider is
// listed in VITE_AUTH_PROVIDERS. There is no email field and no password anywhere.
import React, { useEffect, useState } from 'react'
import { useCloud } from '../lib/cloud.jsx'

// The providers' own marks, drawn as they publish them. Do not recolour or reshape them.
function GoogleMark({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  )
}
function MicrosoftMark({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 21 21" aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="9" height="9" fill="#F25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
      <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
      <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
    </svg>
  )
}
const MARK = { google: GoogleMark, azure: MicrosoftMark }

// A neutral button: the page's own surface, a plain border, the provider's mark on the
// leading side and the standard wording. The mark keeps a fixed column so the two labels
// line up under each other.
const providerStyle = (compact) => ({
  display: 'grid',
  gridTemplateColumns: '20px minmax(0, 1fr) 20px',
  alignItems: 'center',
  gap: 10,
  width: '100%',
  height: compact ? 36 : 44,
  padding: '0 14px',
  borderRadius: 'var(--r-md)',
  border: '1px solid var(--line-strong)',
  background: 'var(--surface)',
  color: 'var(--ink)',
  fontWeight: 500,
  fontSize: compact ? 'var(--t-md)' : '0.9375rem',
  cursor: 'pointer',
  textAlign: 'center',
})

export function SignInOptions({ onGuest, compact = false, note }) {
  const cloud = useCloud()
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const providers = cloud.enabled ? cloud.providers || [] : []

  // The browser may bring this page back from its cache when the visitor presses Back on
  // the provider's page: the buttons must be usable again.
  useEffect(() => {
    const reset = () => setBusy('')
    window.addEventListener('pageshow', reset)
    return () => window.removeEventListener('pageshow', reset)
  }, [])

  const start = async (p) => {
    if (busy) return
    setErr('')
    setBusy(p.id)
    const r = await cloud.signInWith(p.id)
    // On success the browser is already leaving for the provider; keep the button busy.
    if (!r || !r.ok) { setBusy(''); setErr((r && r.error) || 'Sign-in could not be started. Try again.') }
  }

  if (!providers.length && !onGuest) return null
  return (
    <div className="stack" style={{ gap: compact ? 8 : 10 }}>
      {cloud.enabled && cloud.notice ? (
        <div className="note warn row between" role="alert">
          <span className="grow">{cloud.notice}</span>
          <button type="button" className="btn sm ghost" onClick={cloud.clearNotice}>Dismiss</button>
        </div>
      ) : null}
      {providers.map((p) => {
        const Mark = MARK[p.id]
        return (
          <button key={p.id} type="button" style={{ ...providerStyle(compact), opacity: busy && busy !== p.id ? 0.55 : 1 }} disabled={!!busy} aria-busy={busy === p.id} onClick={() => start(p)}>
            {Mark ? <Mark size={compact ? 16 : 18} /> : <span />}
            <span>{busy === p.id ? `Opening ${p.name}…` : `Continue with ${p.name}`}</span>
            <span aria-hidden="true" />
          </button>
        )
      })}
      {onGuest ? (
        <button type="button" className={`btn block${compact ? '' : ' lg'}${providers.length ? '' : ' primary'}`} style={compact ? { height: 36 } : { height: 44 }} disabled={!!busy} onClick={onGuest}>{providers.length ? 'Continue as guest' : 'Start learning'}</button>
      ) : null}
      {err ? <div className="note bad" role="alert">{err}</div> : null}
      {note ? <p className="small muted" style={{ textAlign: 'center' }}>{note}</p> : null}
    </div>
  )
}

export default SignInOptions
