// System settings (feature flags, presence and retention settings, sign-in providers,
// staff roles) and the audit log. Administrators only, except the audit log, which the
// database also lets editors read.
import React, { useEffect, useState } from 'react'
import { fetchAuthSettings, providerName, AUTH_PROVIDERS } from '../../lib/cloud.jsx'
import { fmtDate } from '../../lib/util.js'
import { Icon, Modal, Switch, Field, Empty, useUI } from '../../components/ui.jsx'
import { useAdmin, db, plain, when, shortId, isObj, useList, useRpc, Loading, Failure, ListFrame, Select, Section, AdminOnly, fmtInt } from './shared.jsx'

// ---------- 8. Settings ----------
function FlagDialog({ flag, onClose, onSaved }) {
  const { client } = useAdmin()
  const [key, setKey] = useState(flag ? flag.key : '')
  const [description, setDescription] = useState(flag ? flag.description || '' : '')
  const [enabled, setEnabled] = useState(flag ? !!flag.enabled : false)
  const [value, setValue] = useState(flag && flag.value !== null && flag.value !== undefined ? JSON.stringify(flag.value, null, 1) : '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const save = async (e) => {
    if (e) e.preventDefault()
    const k = key.trim()
    if (!/^[a-z0-9][a-z0-9_.-]{0,99}$/.test(k)) { setErr('The key must be 1 to 100 lower-case letters, digits, dots, hyphens or underscores.'); return }
    let parsed = null
    if (value.trim()) {
      try { parsed = JSON.parse(value) } catch (e2) { setErr(`The value is not valid JSON. ${e2.message}`); return }
      if (JSON.stringify(parsed).length > 15000) { setErr('The value is too large (the limit is 16 KB).'); return }
    }
    if (description.trim().length > 500) { setErr('Keep the description under 500 characters.'); return }
    setBusy(true)
    setErr('')
    try {
      const row = { enabled, value: parsed, description: description.trim() || null }
      onSaved(flag ? await db.updateFlag(client, flag.key, row) : await db.insertFlag(client, { key: k, ...row }))
    } catch (e2) { setErr(e2.message) } finally { setBusy(false) }
  }
  return (
    <Modal narrow title={flag ? `Edit the flag “${flag.key}”` : 'Add a feature flag'} onClose={onClose} foot={<>
      <button className="btn" onClick={onClose} disabled={busy}>Cancel</button>
      <button className="btn primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save flag'}</button>
    </>}>
      <form className="stack" onSubmit={save}>
        <Field label="Key" id="fl-key" help={flag ? 'The key cannot be changed.' : 'For example: reading_lab'}>
          <input id="fl-key" className="input mono" value={key} disabled={!!flag} maxLength={100} onChange={(e) => { setKey(e.target.value); setErr('') }} />
        </Field>
        <Field label="Description" id="fl-desc"><input id="fl-desc" className="input" value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} /></Field>
        <Switch id="fl-on" checked={enabled} onChange={setEnabled} label="Enabled" />
        <Field label="Value (optional JSON)" id="fl-value" help="Flags are readable by everyone, signed in or not. Never put a secret here.">
          <textarea id="fl-value" className="textarea mono" style={{ minHeight: 72, fontSize: 12 }} value={value} spellCheck={false} onChange={(e) => { setValue(e.target.value); setErr('') }} />
        </Field>
        {err ? <div className="note bad" role="alert">{err}</div> : null}
      </form>
    </Modal>
  )
}

export function FlagsSection() {
  const { client, isAdmin } = useAdmin()
  const ui = useUI()
  const [state, setState] = useState({ loading: true, error: '', rows: [] })
  const [nonce, setNonce] = useState(0)
  const [edit, setEdit] = useState(null) // { flag } | { flag: null }
  const reload = () => setNonce((n) => n + 1)
  useEffect(() => {
    let gone = false
    setState((s) => ({ ...s, loading: true, error: '' }))
    db.flags(client).then((rows) => { if (!gone) setState({ loading: false, error: '', rows: Array.isArray(rows) ? rows : [] }) })
      .catch((e) => { if (!gone) setState({ loading: false, error: e.message, rows: [] }) })
    return () => { gone = true }
  }, [client, nonce])
  const toggle = async (f, enabled) => {
    try { await db.updateFlag(client, f.key, { enabled }); reload() } catch (e) { ui.toast(e.message) }
  }
  const remove = (f) => ui.confirm({
    title: `Delete the flag “${f.key}”?`, danger: true, yes: 'Delete flag',
    body: 'Anything in the app that reads this flag will see it as missing. The deletion is recorded in the history.',
    onYes: async () => { try { await db.deleteFlag(client, f.key); reload() } catch (e) { ui.toast(e.message) } },
  })
  return (
    <section className="stack">
      <div className="row between">
        <h2>Feature flags</h2>
        {isAdmin ? <button className="btn sm" onClick={() => setEdit({ flag: null })}><Icon name="plus" size={14} />Add a flag</button> : null}
      </div>
      {state.loading && !state.rows.length ? <Loading rows={3} /> : state.error ? <Failure what="The feature flags" error={state.error} retry={reload} /> : state.rows.length ? (
        <div className="card pad0 table-wrap">
          <table>
            <thead><tr><th>Key</th><th>Enabled</th><th>Description</th><th>Value</th><th>Changed</th>{isAdmin ? <th /> : null}</tr></thead>
            <tbody>
              {state.rows.map((f) => (
                <tr key={f.key}>
                  <th scope="row" className="mono">{f.key}</th>
                  <td>{isAdmin ? <Switch id={`fl-${f.key}`} checked={!!f.enabled} onChange={(v) => toggle(f, v)} label={<span className="sr-only">Enable {f.key}</span>} /> : (f.enabled ? 'On' : 'Off')}</td>
                  <td className="muted">{f.description}</td>
                  <td className="mono small" style={{ maxWidth: 220 }}><div className="trunc" title={f.value === null || f.value === undefined ? '' : JSON.stringify(f.value)}>{f.value === null || f.value === undefined ? '' : JSON.stringify(f.value)}</div></td>
                  <td className="small muted" style={{ whiteSpace: 'nowrap' }}>{f.updated_at ? fmtDate(new Date(f.updated_at).getTime()) : ''}</td>
                  {isAdmin ? <td style={{ whiteSpace: 'nowrap' }}><button className="btn sm ghost icon" aria-label={`Edit the flag ${f.key}`} onClick={() => setEdit({ flag: f })}><Icon name="edit" size={14} /></button><button className="btn sm ghost icon" aria-label={`Delete the flag ${f.key}`} onClick={() => remove(f)}><Icon name="trash" size={14} /></button></td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <Empty title="No feature flags">{isAdmin ? 'A flag switches a part of the site on or off without a new release. Add one when a feature needs it.' : 'Administrators can add flags that switch parts of the site on or off.'}</Empty>}
      <p className="small muted">Flags are public settings: every visitor’s browser can read them. {isAdmin ? '' : 'Only administrators can change them.'}</p>
      {edit ? <FlagDialog flag={edit.flag} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload() }} /> : null}
    </section>
  )
}

export const ROLE_NAME = { learner: 'Learner', editor: 'Editor', admin: 'Administrator' }
function RoleRow({ person, onChanged }) {
  const { client, user, refreshProfile } = useAdmin()
  const ui = useUI()
  const [role, setRole] = useState(person.role)
  const [err, setErr] = useState('')
  const self = !!user && person.id === user.id
  const label = person.display_name || `account ${shortId(person.id)}`
  const apply = () => ui.confirm({
    title: `Make ${label} ${role === 'learner' ? 'a learner' : role === 'editor' ? 'an editor' : 'an administrator'}?`,
    danger: role === 'admin' || self, yes: 'Change role',
    body: `${self ? 'This is your own account. ' : ''}${role === 'admin' ? 'An administrator can publish content, change every role, and see usage statistics and contact messages.' : role === 'editor' ? 'An editor can read reports (including reply addresses), write corrections and submit them for review.' : 'A learner has no access to this workspace.'}${self && role !== 'admin' ? ' You will lose administrator access immediately and cannot undo this yourself.' : ''} The change is recorded in the history.`,
    onYes: async () => {
      try {
        await db.setRole(client, person.id, role)
        ui.toast(`${label} is now ${ROLE_NAME[role].toLowerCase()}.`)
        if (self) refreshProfile()
        onChanged({ ...person, role })
      } catch (e) { setErr(e.message); setRole(person.role) }
    },
  })
  return (
    <tr>
      <th scope="row">{person.display_name || <span className="faint">No display name</span>}{self ? <span className="pill" style={{ marginInlineStart: 6 }}>you</span> : null}</th>
      <td className="mono small" style={{ wordBreak: 'break-all' }}>{person.id}</td>
      <td className="small muted" style={{ whiteSpace: 'nowrap' }}>{person.last_seen_at ? fmtDate(new Date(person.last_seen_at).getTime()) : 'Never'}</td>
      <td>
        <div className="row nowrap">
          <select className="select" style={{ width: 150 }} value={role} onChange={(e) => setRole(e.target.value)} aria-label={`Role of ${label}`}>
            {Object.entries(ROLE_NAME).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          <button className="btn sm" onClick={() => { setErr(''); apply() }} disabled={role === person.role}>Apply</button>
        </div>
        {err ? <div className="small" role="alert" style={{ color: 'var(--bad)', marginTop: 4, maxWidth: 320, whiteSpace: 'normal' }}>{err}</div> : null}
      </td>
    </tr>
  )
}
const StaffTable = ({ rows, onChanged }) => (
  <div className="card pad0 table-wrap">
    <table>
      <thead><tr><th>Name</th><th>Account ID</th><th>Last seen</th><th>Role</th></tr></thead>
      <tbody>{rows.map((p) => <RoleRow key={p.id + p.role} person={p} onChanged={onChanged} />)}</tbody>
    </table>
  </div>
)

export function StaffSection() {
  const { client } = useAdmin()
  const [refresh, setRefresh] = useState(0)
  const list = useList((page) => db.staff(client, { page }), [refresh])
  const [term, setTerm] = useState('')
  const [found, setFound] = useState(null) // { loading, error, rows }
  const find = async (e) => {
    e.preventDefault()
    const t = term.trim()
    if (t.length < 2) { setFound({ loading: false, error: 'Type at least two characters of the display name, or paste the whole account ID.', rows: [] }); return }
    if (t.includes('@')) { setFound({ loading: false, error: 'Accounts cannot be looked up by email address: the database does not show email addresses to anyone, administrators included. Ask the person for the account ID shown on their Account page, or search for their display name.', rows: [] }); return }
    setFound({ loading: true, error: '', rows: [] })
    try { const rows = await db.findProfiles(client, t); setFound({ loading: false, error: '', rows: Array.isArray(rows) ? rows : [] }) } catch (e2) { setFound({ loading: false, error: e2.message, rows: [] }) }
  }
  const changed = () => { setRefresh((n) => n + 1); setFound(null); setTerm('') }
  return (
    <section className="stack">
      <h2>Staff</h2>
      <ListFrame list={list} what="The staff list" empty={<Empty title="No editors or administrators">Find an account below to give it a role.</Empty>}>
        <StaffTable rows={list.rows} onChanged={changed} />
      </ListFrame>
      <form className="card stack" onSubmit={find}>
        <h3>Give an account a role</h3>
        <p className="small muted">Find the account by its ID or its display name. Every signed-in person can copy their account ID from the Account page. Email addresses are kept by the sign-in service and are not visible here. The Users section has the full account list, with the same role control in each account’s detail panel.</p>
        <div className="row">
          <input className="input" style={{ maxWidth: 380 }} value={term} onChange={(e) => setTerm(e.target.value)} aria-label="Account ID or display name" placeholder="Account ID or display name" autoComplete="off" />
          <button className="btn" type="submit" disabled={found && found.loading}>{found && found.loading ? 'Searching…' : 'Find'}</button>
        </div>
        {found && found.error ? <div className="note bad" role="alert">{found.error}</div> : null}
        {found && !found.loading && !found.error ? (found.rows.length ? <StaffTable rows={found.rows} onChanged={changed} /> : <p className="small muted" role="status">No account matches. Check the ID, or ask the person to set a display name on their Account page.</p>) : null}
      </form>
    </section>
  )
}

// ---------- 9. History ----------
const ENTITIES = [
  { id: 'all', name: 'Everything' },
  { id: 'content_patches', name: 'Content patches' },
  { id: 'error_reports', name: 'Error reports' },
  { id: 'feature_flags', name: 'Feature flags' },
  { id: 'profiles', name: 'Accounts (roles and status)' },
  { id: 'app_settings', name: 'System settings' },
  { id: 'retention', name: 'Retention runs' },
]
const ACTION_NAME = {
  'profile.role': 'Role changed', 'report.status': 'Report status changed', 'patch.create': 'Patch created', 'patch.edit': 'Patch edited',
  'patch.status': 'Patch status changed', 'patch.delete': 'Patch deleted', 'flag.create': 'Flag created', 'flag.update': 'Flag changed', 'flag.delete': 'Flag deleted',
  'profile.status': 'Account status changed', 'setting.create': 'Setting added', 'setting.update': 'Setting changed', 'setting.delete': 'Setting removed', 'retention.run': 'Retention run',
}
// An action this page has no name for is shown as the database wrote it.
const actionName = (a) => ACTION_NAME[a] || plain(String(a || '').replace(/\./g, ': '))
function detailText(d) {
  if (!isObj(d)) return d === null || d === undefined ? '' : String(d)
  const parts = []
  if (typeof d.from === 'string' || typeof d.to === 'string') parts.push(`${d.from ?? ''} → ${d.to ?? ''}`)
  for (const [k, v] of Object.entries(d)) {
    if ((k === 'from' || k === 'to') && (typeof d.from === 'string' || typeof d.to === 'string')) continue
    if (v === null || v === undefined) continue
    parts.push(`${plain(k)}: ${isObj(v) || Array.isArray(v) ? JSON.stringify(v) : v}`)
  }
  return parts.join(' · ')
}

export function HistoryTab() {
  const { client, user } = useAdmin()
  const [entity, setEntity] = useState('all')
  const list = useList((page) => db.audit(client, { entity, page }), [entity])
  return (
    <div className="stack">
      <div className="row between">
        <p className="small muted grow">Every change to patches, report statuses, feature flags, system settings, roles and account status, written by the database itself. Entries cannot be edited. They are removed only by a retention run, and only when an audit retention period is set in System settings. People are shown by the first characters of their account ID, never by name or email.</p>
        <Select id="hs-entity" label="Show" value={entity} onChange={setEntity} options={ENTITIES} />
      </div>
      <ListFrame list={list} what="The history" empty={<Empty title="Nothing recorded yet">Changes appear here as soon as someone makes one.</Empty>}>
        <div className="card pad0 table-wrap">
          <table>
            <thead><tr><th>When</th><th>What</th><th>Entry</th><th>By</th><th>Detail</th></tr></thead>
            <tbody>
              {list.rows.map((a) => (
                <tr key={a.id}>
                  <td className="small muted" style={{ whiteSpace: 'nowrap' }}>{when(a.at)}</td>
                  <td>{actionName(a.action)}</td>
                  <td className="mono small">{plain(a.entity)}{a.entity_id ? ` ${a.entity === 'profiles' ? shortId(a.entity_id) : a.entity_id}` : ''}</td>
                  <td className="mono small" title={a.actor || 'Changed in the database console, without a signed-in account'}>{a.actor ? (user && a.actor === user.id ? 'you' : shortId(a.actor)) : 'database console'}</td>
                  <td className="small" style={{ maxWidth: 380, wordBreak: 'break-word' }}>{detailText(a.detail)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ListFrame>
    </div>
  )
}

export const AuditSection = HistoryTab

// ---------- presence and retention settings (table app_settings) ----------
const SETTING_INFO = {
  presence_interval_seconds: { name: 'Presence interval', unit: 'seconds', min: 15, max: 3600, help: 'How often an open workspace reports that it is open. Whatever is set here, a workspace never reports more often than every 30 seconds or less often than every 15 minutes.' },
  presence_window_seconds: { name: 'Active window', unit: 'seconds', min: 60, max: 86400, help: 'A session counts as active when it reported within this time. Keep it at least twice the interval.' },
  presence_retention_days: { name: 'Keep presence rows', unit: 'days', min: 1, max: 90, help: 'Rows of finished sessions older than this are deleted.' },
  activity_retention_days: { name: 'Keep daily activity', unit: 'days', min: 30, max: 3650, help: 'Daily and hourly activity counts older than this are deleted. The charts cannot go back further than this.' },
  audit_retention_days: { name: 'Keep audit log', unit: 'days', min: 30, max: 3650, nullable: true, help: 'Empty means the audit log is kept for good.' },
}

const RETENTION_NAME = {
  presence: 'Presence rows', user_activity_days: 'Account activity days', activity_daily: 'Daily activity counts', activity_hourly: 'Hourly activity counts',
  rate_limits: 'Rate-limit records', audit_log: 'Audit log entries',
}

function SettingRow({ row, onSaved }) {
  const { client } = useAdmin()
  const info = SETTING_INFO[row.key]
  const shown = row.value === null || row.value === undefined ? '' : isObj(row.value) || Array.isArray(row.value) ? JSON.stringify(row.value) : String(row.value)
  const [val, setVal] = useState(shown)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { setVal(shown) }, [shown])
  const save = async (e) => {
    e.preventDefault()
    let value
    const text = val.trim()
    if (info) {
      if (!text) {
        if (!info.nullable) { setErr('This setting needs a number.'); return }
        value = null
      } else {
        const n = Number(text)
        if (!Number.isInteger(n) || n < info.min || n > info.max) { setErr(`Enter a whole number from ${info.min} to ${fmtInt(info.max)}.`); return }
        value = n
      }
    } else {
      try { value = text ? JSON.parse(text) : null } catch (e2) { setErr(`The value is not valid JSON. ${e2.message}`); return }
    }
    setBusy(true)
    setErr('')
    try { onSaved(await db.updateAppSetting(client, row.key, value)) } catch (e2) { setErr(e2.message) } finally { setBusy(false) }
  }
  const id = `as-${row.key}`
  return (
    <tr>
      <th scope="row" style={{ whiteSpace: 'normal' }}>
        <label htmlFor={id} style={{ color: 'var(--ink)', fontSize: 'var(--t-md)' }}>{info ? info.name : <span className="mono">{row.key}</span>}</label>
        <div className="tiny faint mono">{row.key}{row.public ? ' · public' : ''}</div>
        {info ? <div className="tiny muted" style={{ fontWeight: 400, maxWidth: '52ch' }}>{info.help}</div> : null}
      </th>
      <td>
        <form className="row nowrap" onSubmit={save}>
          <input id={id} className="input mono" style={{ width: info ? 110 : 220 }} inputMode={info ? 'numeric' : undefined} value={val} placeholder={info && info.nullable ? 'keep' : ''} onChange={(e) => { setVal(e.target.value); setErr('') }} />
          {info ? <span className="small muted">{info.unit}</span> : null}
          <button className="btn sm" type="submit" disabled={busy || val.trim() === shown}>{busy ? 'Saving…' : 'Save'}</button>
        </form>
        {err ? <div className="small" role="alert" style={{ color: 'var(--bad)', marginTop: 4 }}>{err}</div> : null}
      </td>
      <td className="small muted" style={{ whiteSpace: 'nowrap' }}>{row.updated_at ? when(row.updated_at) : ''}{row.updated_by ? <span className="mono"> · {shortId(row.updated_by)}</span> : ''}</td>
    </tr>
  )
}

function AppSettingsSection() {
  const { client } = useAdmin()
  const state = useRpc(() => db.appSettings(client), [client])
  const rows = Array.isArray(state.data) ? state.data : []
  return (
    <Section title="Presence and retention" sub="How the “workspace is open” signal is counted and how long activity data is kept. A change takes effect at each workspace’s next report; it is recorded in the audit log.">
      {state.loading && !rows.length ? <Loading rows={5} /> : state.error ? <Failure what="The settings" error={state.error} retry={state.reload} /> : rows.length ? (
        <div className="card pad0 table-wrap">
          <table>
            <thead><tr><th>Setting</th><th>Value</th><th>Changed</th></tr></thead>
            <tbody>{rows.map((r) => <SettingRow key={r.key} row={r} onSaved={state.reload} />)}</tbody>
          </table>
        </div>
      ) : <Empty title="No settings found">The second migration creates five settings. If this list is empty, apply supabase/migrations/0002_oauth_presence_admin.sql.</Empty>}
    </Section>
  )
}

function RetentionSection() {
  const { client } = useAdmin()
  const ui = useUI()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const [err, setErr] = useState('')
  const run = () => ui.confirm({
    title: 'Run retention now?', danger: true, yes: 'Delete expired data',
    body: 'This permanently deletes presence rows and activity counts that are older than the settings above allow, rate-limit records older than a day, and audit entries if an audit retention is set. It cannot be undone. The run is recorded in the audit log.',
    onYes: async () => {
      setBusy(true)
      setErr('')
      setResult(null)
      try { const r = await db.runRetention(client); setResult({ at: Date.now(), counts: isObj(r) ? r : {} }) } catch (e) { setErr(e.message) } finally { setBusy(false) }
    },
  })
  // Rows deleted per table, as the server reports them. null means that table was not touched.
  const entries = result ? Object.entries(result.counts).filter(([k]) => k !== 'generated_at') : []
  return (
    <Section title="Retention" sub="Expired rows are also removed a few at a time while the site is in use. Run it by hand after shortening a retention period.">
      <div className="row">
        <button className="btn danger" onClick={run} disabled={busy}>{busy ? 'Running…' : 'Run retention now'}</button>
      </div>
      {err ? <div className="note bad" role="alert">Retention did not run. {err}</div> : null}
      {result ? (
        <div className="card pad0 table-wrap" role="status">
          <table>
            <thead><tr><th>Result of the run at {when(result.at)}</th><th className="n">Rows deleted</th></tr></thead>
            <tbody>
              {entries.length ? entries.map(([k, v]) => <tr key={k}><th scope="row">{RETENTION_NAME[k] || plain(k)}</th><td className="n">{typeof v === 'number' ? fmtInt(v) : v === null || v === undefined ? <span className="faint">{k === 'audit_log' ? 'kept: no audit retention is set' : 'not touched'}</span> : String(v)}</td></tr>)
                : <tr><td colSpan={2} className="muted">The run finished. The server reported no counts.</td></tr>}
            </tbody>
          </table>
        </div>
      ) : null}
    </Section>
  )
}

// What the sign-in service itself reports as switched on. Lexivane must never cause an
// email to be sent, so the Email provider has to be off: this is where that is checked.
function SignInSection() {
  const [state, setState] = useState({ loading: true, data: null })
  const [nonce, setNonce] = useState(0)
  useEffect(() => {
    let gone = false
    setState((s) => ({ ...s, loading: true }))
    fetchAuthSettings().then((data) => { if (!gone) setState({ loading: false, data }) })
    return () => { gone = true }
  }, [nonce])
  const ext = state.data && isObj(state.data.external) ? state.data.external : null
  const offered = AUTH_PROVIDERS.map((p) => p.id)
  const ids = ext ? [...new Set([...offered, 'email', 'phone', ...Object.keys(ext).filter((k) => ext[k] === true)])] : []
  const verdict = (id) => {
    const on = ext[id] === true
    if (id === 'email' || id === 'phone') return on ? { tone: 'bad', text: 'On. Switch it off: Lexivane has no email or phone sign-in, and this provider is what lets the service send messages.' } : { tone: 'good', text: 'Off, as required.' }
    if (offered.includes(id)) return on ? { tone: 'good', text: 'On, and offered by this build.' } : { tone: 'bad', text: 'Off, but this build offers it. Learners who choose it are told it is not switched on.' }
    return { tone: 'warn', text: 'On, but this build does not offer it (not in VITE_AUTH_PROVIDERS).' }
  }
  return (
    <Section title="Sign-in providers" sub="Read from the sign-in service’s public settings. This build offers the providers listed in VITE_AUTH_PROVIDERS; they are changed in the Supabase dashboard and in the build variables, not here. See docs/OAUTH.md."
      action={<button className="btn sm" onClick={() => setNonce((n) => n + 1)} disabled={state.loading}><Icon name="review" size={14} />Check again</button>}>
      {state.loading && !state.data ? <Loading rows={3} /> : !ext ? (
        <div className="note warn">The sign-in service did not answer the settings request, so nothing can be shown. This build offers: {offered.map(providerName).join(', ') || 'no provider'}. Check the provider switches in the Supabase dashboard by hand.</div>
      ) : (
        <div className="card pad0 table-wrap">
          <table>
            <thead><tr><th>Provider</th><th>Sign-in service</th><th>What it means</th></tr></thead>
            <tbody>
              {ids.map((id) => {
                const v = verdict(id)
                return (
                  <tr key={id}>
                    <th scope="row">{id === 'email' ? 'Email' : id === 'phone' ? 'Phone' : providerName(id)} <span className="faint mono">{id}</span></th>
                    <td><span className={`pill ${ext[id] === true ? '' : 'outline'}`}>{ext[id] === true ? 'On' : 'Off'}</span></td>
                    <td className="small" style={{ color: `var(--${v.tone})` }}>{v.text}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  )
}

export function SettingsSection() {
  const { isAdmin } = useAdmin()
  if (!isAdmin) return <AdminOnly what="System settings" />
  return (
    <div className="stack-l">
      <SignInSection />
      <AppSettingsSection />
      <RetentionSection />
      <FlagsSection />
      <StaffSection />
    </div>
  )
}
