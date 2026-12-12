// Users: the account list and one account's record.
// Everything comes from admin_users() and admin_user(), which return no email address,
// no notes and no learning content. Status and role changes go through admin_set_status()
// and admin_set_role(); the database checks the caller, refuses what is not allowed
// (suspending yourself, removing the last administrator) and writes the audit log.
import React, { useEffect, useState } from 'react'
import { providerName } from '../../lib/cloud.jsx'
import { Icon, Modal, Empty, useUI } from '../../components/ui.jsx'
import { useAdmin, db, UUID, plain, when, isObj, useRpc, Loading, Failure, Select, AdminOnly, SortTh, Drawer, fmtInt, fmtShare, dateOnly, ago } from './shared.jsx'

const SIZE = 25
const ROLE_NAME = { learner: 'Learner', editor: 'Editor', admin: 'Administrator' }
const OBJECTIVE_SHORT = {
  'ielts-academic': 'IELTS Academic', 'ielts-general': 'IELTS General', toefl: 'TOEFL', everyday: 'Everyday', speaking: 'Speaking', professional: 'Professional',
  'academic-writing': 'Academic writing', business: 'Business', vocabulary: 'Vocabulary', 'study-abroad': 'Study abroad', interviews: 'Interviews', general: 'General',
}
const objectives = (list) => (Array.isArray(list) && list.length ? list.map((o) => OBJECTIVE_SHORT[o] || plain(o)).join(', ') : '')
const band = (v) => (v === null || v === undefined || v === '' ? '' : Number(v).toFixed(1))
const StatusPill = ({ status }) => <span className={`pill ${status === 'suspended' ? 'warn' : 'outline'}`}>{status === 'suspended' ? 'Suspended' : 'Active'}</span>
const nameOf = (r) => r.display_name || `Account ${String(r.id || '').slice(0, 8)}`
let regionNames = null
const countryName = (code) => {
  if (!code) return ''
  try { regionNames ||= new Intl.DisplayNames(undefined, { type: 'region' }); return `${regionNames.of(code)} (${code})` } catch (e) { return code }
}

// ---------- suspend / restore ----------
function StatusDialog({ person, onClose, onDone }) {
  const { client } = useAdmin()
  const suspending = person.status !== 'suspended'
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const submit = async (e) => {
    if (e) e.preventDefault()
    if (suspending && reason.trim().length < 5) { setErr('Write the reason in at least five characters. The learner sees it on their Account page.'); return }
    setBusy(true)
    setErr('')
    try {
      await db.setStatus(client, person.id, suspending ? 'suspended' : 'active', reason.trim().slice(0, 500) || null)
      onDone(suspending ? `${nameOf(person)} is suspended.` : `${nameOf(person)} is active again.`)
    } catch (e2) { setErr(e2.message) } finally { setBusy(false) }
  }
  return (
    <Modal narrow title={suspending ? `Suspend ${nameOf(person)}?` : `Restore ${nameOf(person)}?`} onClose={onClose} foot={<>
      <button className="btn" onClick={onClose} disabled={busy}>Cancel</button>
      <button className={`btn ${suspending ? 'danger' : 'primary'}`} onClick={submit} disabled={busy}>{busy ? 'Saving…' : suspending ? 'Suspend account' : 'Restore account'}</button>
    </>}>
      <form className="stack" onSubmit={submit}>
        {suspending ? (
          <p>A suspended account can still sign in, read and export its own data, and delete itself. It cannot save progress to the account or send reports. Nothing is deleted, and the suspension can be lifted at any time.</p>
        ) : (
          <p>The account can save progress and send reports again. What was changed on the learner’s devices during the suspension is merged at their next sync.</p>
        )}
        <div className="field">
          <label htmlFor="us-reason">{suspending ? 'Reason (required)' : 'Note (optional)'}</label>
          <textarea id="us-reason" className="textarea" style={{ minHeight: 72 }} maxLength={500} value={reason} onChange={(e) => { setReason(e.target.value); setErr('') }} />
          <span className="help">{suspending ? 'Shown to the learner on their Account page. The audit log records that the status changed and who changed it, not this text.' : 'Kept on the account record for administrators. The audit log records that the status changed, not this text.'}</span>
        </div>
        {err ? <div className="note bad" role="alert">{err}</div> : null}
      </form>
    </Modal>
  )
}

// ---------- one account ----------
function UserDrawer({ id, onClose, onChanged }) {
  const { client, user, refreshProfile } = useAdmin()
  const ui = useUI()
  const state = useRpc(() => db.user(client, id), [client, id])
  const [dialog, setDialog] = useState(false)
  const [role, setRole] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const d = isObj(state.data) ? state.data : null
  const self = !!user && user.id === id
  useEffect(() => { if (d) setRole(d.role || 'learner') }, [d && d.role]) // eslint-disable-line react-hooks/exhaustive-deps

  const applyRole = () => ui.confirm({
    title: `Make ${nameOf(d)} ${role === 'learner' ? 'a learner' : role === 'editor' ? 'an editor' : 'an administrator'}?`,
    danger: role === 'admin' || self, yes: 'Change role',
    body: `${self ? 'This is your own account. ' : ''}${role === 'admin' ? 'An administrator can publish content, suspend accounts, change every role and see every figure in this workspace.' : role === 'editor' ? 'An editor can read error reports (including reply addresses), write corrections and submit them for review.' : 'A learner has no access to this workspace.'}${self && role !== 'admin' ? ' You will lose administrator access immediately and cannot undo this yourself.' : ''} The change is recorded in the audit log.`,
    onYes: async () => {
      setBusy(true)
      setErr('')
      try {
        await db.setRole(client, id, role)
        ui.toast(`${nameOf(d)} is now ${ROLE_NAME[role].toLowerCase()}.`)
        if (self) refreshProfile()
        state.reload()
        onChanged()
      } catch (e) { setErr(e.message); setRole(d.role || 'learner') } finally { setBusy(false) }
    },
  })
  const copyId = async () => { try { await navigator.clipboard.writeText(id); ui.toast('Account ID copied.') } catch (e) { ui.toast('Copy was blocked. Select the ID and copy it by hand.') } }

  const m = d && isObj(d.metrics) ? d.metrics : null
  const acc = (ok, all) => (Number(all) > 0 ? fmtShare(Number(ok) / Number(all)) : 'Not measured')
  return (
    <Drawer title={d ? nameOf(d) : 'Account'} onClose={onClose}>
      {state.loading && !d ? <Loading rows={8} /> : state.error && !d ? <Failure what="This account" error={state.error} retry={state.reload} /> : !d ? (
        <Empty title="Account not found">The account may have been deleted. Close this panel and refresh the list.</Empty>
      ) : (
        <>
          {state.error ? <Failure what="The latest figures for this account" error={state.error} retry={state.reload} /> : null}
          <div className="row">
            <StatusPill status={d.status} />
            <span className="pill">{ROLE_NAME[d.role] || d.role}</span>
            {self ? <span className="pill accent">you</span> : null}
          </div>
          {d.status === 'suspended' ? (
            <div className="note warn">Suspended{d.status_changed_at ? ` on ${dateOnly(d.status_changed_at)}` : ''}. Reason: {d.status_reason || 'none recorded'}.</div>
          ) : null}
          <dl className="kv">
            <dt>Account ID</dt>
            <dd className="row" style={{ gap: 6 }}><span className="mono small" style={{ wordBreak: 'break-all' }}>{id}</span><button type="button" className="btn sm ghost icon" onClick={copyId} aria-label="Copy the account ID"><Icon name="copy" size={14} /></button></dd>
            <dt>Display name</dt><dd>{d.display_name || <span className="faint">None</span>}</dd>
            <dt>Joined</dt><dd>{d.created_at ? when(d.created_at) : 'Unknown'}</dd>
            <dt>Sign-in provider</dt><dd>{providerName(d.auth_provider) || <span className="faint">Unknown</span>}</dd>
            <dt>Last seen</dt><dd>{d.last_seen_at ? when(d.last_seen_at) : 'Never, or statistics are switched off'}</dd>
            <dt>Set-up</dt><dd>{d.onboarded ? 'Finished or skipped' : 'Not yet'}</dd>
            <dt>Country</dt><dd>{countryName(d.country) || <span className="faint">Not given</span>}</dd>
            <dt>Preferred language</dt><dd>{d.preferred_language || <span className="faint">Not set</span>}</dd>
          </dl>

          <div className="stack-s">
            <h3>Goals</h3>
            <dl className="kv">
              <dt>Objectives</dt><dd>{objectives(d.objectives) || <span className="faint">None chosen</span>}</dd>
              <dt>Starting level</dt><dd>{d.proficiency || <span className="faint">Not chosen</span>}</dd>
              <dt>Target band</dt><dd className="mono">{band(d.target_band) || <span className="faint">None</span>}</dd>
              <dt>Daily minutes</dt><dd className="mono">{d.daily_minutes === null || d.daily_minutes === undefined ? <span className="faint">Not set</span> : d.daily_minutes}</dd>
              <dt>Deadline</dt><dd>{d.deadline ? dateOnly(`${String(d.deadline).slice(0, 10)}T12:00:00`) : <span className="faint">None</span>}</dd>
            </dl>
          </div>

          <div className="stack-s">
            <h3>Learning totals</h3>
            {m ? (
              <div className="card pad0 table-wrap">
                <table>
                  <tbody>
                    <tr><th scope="row">Study sessions</th><td className="n">{fmtInt(m.sessions)}</td></tr>
                    <tr><th scope="row">Active minutes</th><td className="n">{fmtInt(m.minutes)}</td></tr>
                    <tr><th scope="row">Active days</th><td className="n">{fmtInt(m.active_days)}</td></tr>
                    <tr><th scope="row">Exercise answers</th><td className="n">{fmtInt(m.exercises)} <span className="faint">{acc(m.exercises_ok, m.exercises)} correct</span></td></tr>
                    <tr><th scope="row">Review answers</th><td className="n">{fmtInt(m.reviews)} <span className="faint">{acc(m.reviews_ok, m.reviews)} correct</span></td></tr>
                    <tr><th scope="row">Families started</th><td className="n">{fmtInt(m.families_started)}</td></tr>
                    <tr><th scope="row">Words started</th><td className="n">{fmtInt(m.words_started)}</td></tr>
                    <tr><th scope="row">Words mastered</th><td className="n">{fmtInt(m.words_mastered)}</td></tr>
                    <tr><th scope="row">Last activity</th><td className="n">{m.last_activity ? dateOnly(`${String(m.last_activity).slice(0, 10)}T12:00:00`) : 'None'}</td></tr>
                  </tbody>
                </table>
              </div>
            ) : <p className="small muted">Not measured: the server has no totals for this account. Either it has not synced any progress yet, or its owner switched statistics off, which deletes the totals.</p>}
            {m && m.updated_at ? <p className="tiny faint">Computed by the server when the account last saved, {when(m.updated_at)}.</p> : null}
          </div>

          <div className="stack" style={{ borderTop: '1px solid var(--line)', paddingTop: 16 }}>
            <h3>Role</h3>
            <div className="row">
              <select className="select" style={{ width: 170 }} value={role} onChange={(e) => { setRole(e.target.value); setErr('') }} aria-label={`Role of ${nameOf(d)}`} disabled={busy}>
                {Object.entries(ROLE_NAME).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <button className="btn" onClick={applyRole} disabled={busy || role === (d.role || 'learner')}>{busy ? 'Saving…' : 'Change role'}</button>
            </div>
            <h3>Status</h3>
            {self ? <p className="small muted">This is your own account. An administrator cannot suspend themselves.</p> : (
              <div className="row">
                <button className={`btn ${d.status === 'suspended' ? '' : 'danger'}`} onClick={() => setDialog(true)}>{d.status === 'suspended' ? 'Restore account' : 'Suspend account'}</button>
                <span className="small muted">{d.status === 'suspended' ? 'Lets the account save and report again.' : 'Stops the account saving and reporting. A reason is required.'}</span>
              </div>
            )}
            {err ? <div className="note bad" role="alert">{err}</div> : null}
          </div>
          <p className="small muted">Not shown here, because the database does not give it to this page: the email address, notes, saved and own words, answers and any other learning content.</p>
        </>
      )}
      {dialog && d ? <StatusDialog person={d} onClose={() => setDialog(false)} onDone={(text) => { setDialog(false); ui.toast(text); state.reload(); onChanged() }} /> : null}
    </Drawer>
  )
}

// ---------- the list ----------
export function UsersSection() {
  const { client, isAdmin } = useAdmin()
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [role, setRole] = useState('all')
  const [provider, setProvider] = useState('all')
  const [sort, setSort] = useState('created_at')
  const [dir, setDir] = useState('desc')
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState('')

  // The search is sent a moment after typing stops.
  useEffect(() => {
    const t = setTimeout(() => { setSearch(q.trim()); setPage(0) }, 350)
    return () => clearTimeout(t)
  }, [q])
  const any = (v) => (v === 'all' ? null : v)
  const state = useRpc(() => db.users(client, { search, status: any(status), role: any(role), provider: any(provider), sort, dir, limit: SIZE, offset: page * SIZE }),
    [client, search, status, role, provider, sort, dir, page], { enabled: isAdmin })

  if (!isAdmin) return <AdminOnly what="The account list" />
  const d = isObj(state.data) ? state.data : null
  const rows = d && Array.isArray(d.rows) ? d.rows : []
  const total = d ? Number(d.total) || 0 : 0
  const pages = Math.max(1, Math.ceil(total / SIZE))
  const onSort = (id) => { if (id === sort) setDir(dir === 'asc' ? 'desc' : 'asc'); else { setSort(id); setDir(id === 'display_name' ? 'asc' : 'desc') } setPage(0) }
  const filter = (set) => (v) => { set(v); setPage(0) }
  const filtered = !!search || status !== 'all' || role !== 'all' || provider !== 'all'
  const clear = () => { setQ(''); setSearch(''); setStatus('all'); setRole('all'); setProvider('all'); setPage(0) }
  const th = { sort, dir, onSort }

  return (
    <div className="stack">
      <p className="small muted">Accounts created with Google or Microsoft. This page shows what an administrator needs to run the site and nothing else: no email address, no notes and no learning content appear here, because the database does not give them to it. Search by display name, or paste a whole account ID.</p>
      <div className="toolbar">
        <div className="search" style={{ flex: '1 1 240px' }}>
          <Icon name="search" size={15} />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Display name or account ID" aria-label="Search accounts by display name or account ID" autoComplete="off" />
        </div>
        <Select id="us-status" label="Status" value={status} onChange={filter(setStatus)} options={[{ id: 'all', name: 'All' }, { id: 'active', name: 'Active' }, { id: 'suspended', name: 'Suspended' }]} />
        <Select id="us-role" label="Role" value={role} onChange={filter(setRole)} options={[{ id: 'all', name: 'All' }, { id: 'learner', name: 'Learner' }, { id: 'editor', name: 'Editor' }, { id: 'admin', name: 'Administrator' }]} />
        <Select id="us-provider" label="Provider" value={provider} onChange={filter(setProvider)} options={[{ id: 'all', name: 'All' }, { id: 'google', name: 'Google' }, { id: 'azure', name: 'Microsoft' }]} />
        {filtered ? <button className="btn sm ghost" onClick={clear}>Clear filters</button> : null}
      </div>
      {q.includes('@') ? <div className="note warn" role="status">Accounts cannot be found by email address: the database does not show email addresses to anyone, administrators included. Ask the person for the account ID on their Account page, or search for their display name.</div> : null}
      {q.trim() && /^[0-9a-f-]{20,}$/i.test(q.trim()) && !UUID.test(q.trim()) ? <div className="note" role="status">An account ID has 36 characters. Paste the whole ID to find the account.</div> : null}

      {state.loading && !d ? <Loading rows={8} /> : state.error && !d ? <Failure what="The account list" error={state.error} retry={state.reload} /> : !d ? <Failure what="The account list" error="The server sent an empty answer." retry={state.reload} /> : (
        <>
          {state.error ? <Failure what="The latest account list" error={state.error} retry={state.reload} /> : null}
          {rows.length ? (
            <div className="card pad0 table-wrap" aria-busy={state.loading}>
              <table style={{ fontSize: 'var(--t-sm)' }}>
                <thead>
                  <tr>
                    <SortTh id="display_name" {...th}>Account</SortTh>
                    <SortTh id="created_at" {...th}>Joined</SortTh>
                    <th>Provider</th>
                    <SortTh id="last_seen_at" {...th}>Last seen</SortTh>
                    <th>Status</th>
                    <th>Role</th>
                    <th>Objectives</th>
                    <th className="n">Target</th>
                    <th>Level</th>
                    <SortTh id="sessions" numeric {...th}>Sessions</SortTh>
                    <th>Set-up</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="click" onClick={() => setOpen(r.id)}>
                      <th scope="row" style={{ whiteSpace: 'normal', minWidth: 150 }}>
                        <button className="member-word" style={{ fontSize: 'var(--t-md)' }} onClick={(e) => { e.stopPropagation(); setOpen(r.id) }}>{r.display_name || <span className="faint" style={{ fontWeight: 400 }}>No name</span>}</button>
                        <div className="tiny faint mono" title={r.id}>{String(r.id).slice(0, 8)}</div>
                      </th>
                      <td style={{ whiteSpace: 'nowrap' }}>{dateOnly(r.created_at)}</td>
                      <td>{providerName(r.auth_provider) || <span className="faint">Unknown</span>}</td>
                      <td style={{ whiteSpace: 'nowrap' }} title={r.last_seen_at ? when(r.last_seen_at) : undefined}>{ago(r.last_seen_at)}</td>
                      <td><StatusPill status={r.status} /></td>
                      <td>{r.role && r.role !== 'learner' ? <span className="pill accent">{ROLE_NAME[r.role] || r.role}</span> : 'Learner'}</td>
                      <td style={{ maxWidth: 200 }}><div className="trunc" title={objectives(r.objectives)}>{objectives(r.objectives) || <span className="faint">None</span>}</div></td>
                      <td className="n">{band(r.target_band) || <span className="faint">none</span>}</td>
                      <td>{r.proficiency || <span className="faint">none</span>}</td>
                      <td className="n">{r.sessions === null || r.sessions === undefined ? <span className="faint" title="The server has no totals for this account: it has not synced any progress, or it switched statistics off">not measured</span> : fmtInt(r.sessions)}</td>
                      <td>{r.onboarded ? 'Done' : <span className="faint">Not yet</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title={filtered ? 'No account matches' : 'No accounts yet'} action={filtered ? <button className="btn" onClick={clear}>Clear filters</button> : null}>
              {filtered ? 'Change the search or the filters. The search looks at display names and at whole account IDs only.' : 'Accounts appear here after the first person signs in with Google or Microsoft.'}
            </Empty>
          )}
          <div className="row between">
            <span className="small muted mono">{total ? `${fmtInt(page * SIZE + 1)}–${fmtInt(Math.min(total, page * SIZE + rows.length))} of ${fmtInt(total)}` : '0'}{state.loading ? ' · loading…' : ''}</span>
            {pages > 1 ? (
              <div className="row">
                <button className="btn sm" disabled={page === 0 || state.loading} onClick={() => setPage(page - 1)}><Icon name="left" size={14} />Previous</button>
                <span className="small muted">Page {page + 1} of {fmtInt(pages)}</span>
                <button className="btn sm" disabled={page >= pages - 1 || state.loading} onClick={() => setPage(page + 1)}>Next<Icon name="right" size={14} /></button>
              </div>
            ) : null}
          </div>
        </>
      )}
      {open ? <UserDrawer id={open} onClose={() => setOpen('')} onChanged={state.reload} /> : null}
    </div>
  )
}
