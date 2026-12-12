// Shared pieces of the administration workspace: every database call, the context, and
// the small list, table and state components the sections are built from.
//
// What a person may read or change is decided by the database (row-level security and
// the admin_* functions, see docs/DATABASE.md). Nothing here grants anything.
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { explainError } from '../../lib/cloud.jsx'
import { buildIndex } from '../../lib/data.js'
import { fmtDate, cap } from '../../lib/util.js'
import { Icon, Empty, Skeleton } from '../../components/ui.jsx'

// ---------- database calls ----------
export const PAGE = 25
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function ask(make) {
  try {
    const { data, error } = await make()
    if (error) throw error
    return data
  } catch (e) {
    throw new Error(explainError(e))
  }
}
// One row more than a page: its presence says there is a next page, without counting the table.
const span = (page) => [page * PAGE, page * PAGE + PAGE]
const changedRow = (row) => { if (!row) throw new Error('Nothing was changed. The entry no longer exists, or your account may not edit it in its current state.'); return row }

const PATCH_SCOPES = {
  word: (q) => q.eq('kind', 'edit').not('word_key', 'is', null),
  family: (q) => q.or('kind.eq.retire,and(kind.eq.edit,word_key.is.null)'),
  translation: (q) => q.eq('kind', 'translation'),
  new_family: (q) => q.eq('kind', 'new_family'),
  all: (q) => q,
}

export const db = {
  reports: (c, { status, page }) => ask(() => {
    let q = c.from('error_reports').select('*')
    if (status !== 'all') q = q.eq('status', status)
    return q.order('created_at', { ascending: false }).order('id', { ascending: false }).range(...span(page))
  }),
  updateReport: (c, id, patch) => ask(() => c.from('error_reports').update(patch).eq('id', id).select('*').maybeSingle()).then(changedRow),

  patches: (c, { scope, status, page }) => ask(() => {
    let q = PATCH_SCOPES[scope](c.from('content_patches').select('*'))
    if (status !== 'all') q = q.eq('status', status).order('created_at', { ascending: false })
    return q.order('id', { ascending: false }).range(...span(page))
  }),
  // created_by, created_at and the review stamps are set by the server.
  insertPatch: (c, row) => ask(() => c.from('content_patches').insert(row).select('*').single()),
  updatePatch: (c, id, patch) => ask(() => c.from('content_patches').update(patch).eq('id', id).select('*').maybeSingle()).then(changedRow),
  deletePatch: (c, id) => ask(() => c.from('content_patches').delete().eq('id', id).select('id')).then((rows) => { if (!rows || !rows.length) throw new Error('The patch was not deleted. Only administrators can delete patches.') }),

  flags: (c) => ask(() => c.from('feature_flags').select('*').order('key', { ascending: true }).range(0, 199)),
  insertFlag: (c, row) => ask(() => c.from('feature_flags').insert(row).select('*').single()),
  updateFlag: (c, key, patch) => ask(() => c.from('feature_flags').update(patch).eq('key', key).select('*').maybeSingle()).then(changedRow),
  deleteFlag: (c, key) => ask(() => c.from('feature_flags').delete().eq('key', key).select('key')).then((rows) => { if (!rows || !rows.length) throw new Error('The flag was not deleted.') }),

  staff: (c, { page }) => ask(() => c.from('profiles').select('id, display_name, role, created_at, last_seen_at').in('role', ['editor', 'admin']).order('id', { ascending: true }).range(...span(page))),
  findProfiles: (c, term) => ask(() => {
    const q = c.from('profiles').select('id, display_name, role, created_at, last_seen_at')
    if (UUID.test(term)) return q.eq('id', term.toLowerCase()).range(0, 0)
    return q.ilike('display_name', `%${term.replace(/[\\%_]/g, (m) => `\\${m}`)}%`).order('id', { ascending: true }).range(0, 9)
  }),
  // Role and status changes go through functions that check the caller, refuse to remove
  // the last administrator or to suspend oneself, and write the audit log.
  setRole: (c, id, role) => ask(() => c.rpc('admin_set_role', { p_user: id, p_role: role })),
  setStatus: (c, id, status, reason) => ask(() => c.rpc('admin_set_status', { p_user: id, p_status: status, p_reason: reason || null })),

  // Read-only figures. Administrators only; the functions raise "forbidden" for anyone else.
  overview: (c) => ask(() => c.rpc('admin_overview')),
  live: (c) => ask(() => c.rpc('admin_live')),
  users: (c, { search, status, role, provider, sort, dir, limit, offset }) => ask(() => c.rpc('admin_users', {
    p_search: search || null, p_status: status || null, p_role: role || null, p_provider: provider || null,
    p_sort: sort, p_dir: dir, p_limit: limit, p_offset: offset,
  })),
  user: (c, id) => ask(() => c.rpc('admin_user', { p_user: id })),
  analytics: (c, days) => ask(() => c.rpc('admin_analytics', { p_days: days })),
  wordStats: (c, limit) => ask(() => c.rpc('admin_word_stats', { p_limit: limit })),

  appSettings: (c) => ask(() => c.from('app_settings').select('*').order('key', { ascending: true }).range(0, 199)),
  updateAppSetting: (c, key, value) => ask(() => c.from('app_settings').update({ value }).eq('key', key).select('*').maybeSingle()).then(changedRow),
  runRetention: (c) => ask(() => c.rpc('admin_run_retention')),

  audit: (c, { entity, page }) => ask(() => {
    let q = c.from('audit_log').select('*')
    if (entity !== 'all') q = q.eq('entity', entity)
    return q.order('at', { ascending: false }).order('id', { ascending: false }).range(...span(page))
  }),
  stats: (c) => ask(() => c.rpc('admin_stats')),
}

// ---------- shared pieces ----------
export const AdminCtx = createContext(null)
export const useAdmin = () => useContext(AdminCtx)

// The built-in library on its own: no learner edits, no personal words.
let libCache = null
export const getLib = () => (libCache ||= buildIndex([], {}))

export const REPORT_STATUS = ['new', 'triaged', 'accepted', 'rejected', 'fixed']
export const PATCH_STATUS = ['draft', 'in_review', 'approved', 'published', 'rejected']
export const TONE = { new: 'accent', triaged: 'warn', accepted: 'good', fixed: 'good', rejected: 'bad', draft: '', in_review: 'warn', approved: 'accent', published: 'good' }
export const plain = (s) => String(s || '').replace(/_/g, ' ')
export const StatusPill = ({ status }) => <span className={`pill ${TONE[status] || ''}`}>{plain(status)}</span>
export const when = (t) => { try { return new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) } catch (e) { return fmtDate(new Date(t).getTime()) } }
export const shortId = (id) => (id ? String(id).slice(0, 8) : '')
export const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v)

// A paginated list: `fetcher(page)` resolves to at most PAGE + 1 rows.
export function useList(fetcher, deps) {
  const [page, setPage] = useState(0)
  const [nonce, setNonce] = useState(0)
  const [state, setState] = useState({ rows: [], more: false, loading: true, error: '' })
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    setPage(0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  useEffect(() => {
    let gone = false
    setState((s) => ({ ...s, loading: true, error: '' }))
    fetcher(page).then((data) => {
      if (gone) return
      const rows = Array.isArray(data) ? data : []
      setState({ rows: rows.slice(0, PAGE), more: rows.length > PAGE, loading: false, error: '' })
    }).catch((e) => { if (!gone) setState({ rows: [], more: false, loading: false, error: e.message || 'Unknown error.' }) })
    return () => { gone = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, page, nonce])
  const reload = useCallback(() => setNonce((n) => n + 1), [])
  return { ...state, page, setPage, reload }
}

export function Loading({ rows = 5 }) {
  return <div className="card stack" aria-busy="true" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <Skeleton key={i} h={18} />)}</div>
}
// Is the browser online? Follows the browser's own events.
export function useOnline() {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])
  return online
}
// An error with "Try again". Offline is said as such, and the list is asked for again
// by itself when the connection returns.
export function Failure({ what, error, retry }) {
  const online = useOnline()
  const was = useRef(online)
  useEffect(() => {
    if (online && !was.current && retry) retry()
    was.current = online
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online])
  return (
    <div className={`note ${online ? 'bad' : 'warn'} row between`} role="alert">
      <span className="grow">{online ? <>{what} could not be loaded. {error}</> : <>You are offline. {what} comes from the server and will load when the connection returns.</>}</span>
      {retry ? <button className="btn sm" onClick={retry}>Try again</button> : null}
    </div>
  )
}
export function Pager({ list }) {
  if (list.page === 0 && !list.more) return null
  return (
    <div className="row between">
      <span className="small muted">Page {list.page + 1}{list.loading ? ', loading…' : ''}</span>
      <div className="row">
        <button className="btn sm" disabled={list.page === 0 || list.loading} onClick={() => list.setPage(list.page - 1)}><Icon name="left" size={14} />Previous</button>
        <button className="btn sm" disabled={!list.more || list.loading} onClick={() => list.setPage(list.page + 1)}>Next<Icon name="right" size={14} /></button>
      </div>
    </div>
  )
}
export function ListFrame({ list, what, empty, children }) {
  if (list.loading && !list.rows.length) return <Loading />
  if (list.error) return <Failure what={what} error={list.error} retry={list.reload} />
  if (!list.rows.length) {
    if (list.page > 0) return <Empty title="No more entries" action={<button className="btn" onClick={() => list.setPage(0)}>Back to the first page</button>}>This page is empty.</Empty>
    return empty
  }
  return <div className="stack">{children}<Pager list={list} /></div>
}
// Client-side pages for lists that are computed in the browser.
export function usePages(items) {
  const [page, setPage] = useState(0)
  const pages = Math.max(1, Math.ceil(items.length / PAGE))
  const p = Math.min(page, pages - 1)
  return { rows: items.slice(p * PAGE, p * PAGE + PAGE), page: p, setPage, more: p < pages - 1, loading: false, total: items.length, pages }
}
export function Select({ id, label, value, onChange, options }) {
  return (
    <label className="row nowrap small" htmlFor={id} style={{ gap: 6 }}>
      <span className="muted">{label}</span>
      <select id={id} className="select" style={{ width: 'auto' }} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </label>
  )
}
export const statusOptions = (list) => [{ id: 'all', name: 'All' }, ...list.map((s) => ({ id: s, name: cap(plain(s)) }))]

// ---------- pieces added for the analytics sections ----------
export const fmtInt = (n) => { const v = Number(n); if (!Number.isFinite(v)) return ''; try { return v.toLocaleString() } catch (e) { return String(v) } }
export const fmtShare = (v, digits = 0) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? '' : `${(Number(v) * 100).toFixed(digits)}%`)
export const dayLabel = (d) => { try { return new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) } catch (e) { return String(d) } }
export const dateOnly = (t) => (t ? fmtDate(new Date(t).getTime()) : '')
export const ago = (t) => {
  if (!t) return 'Never'
  const ms = Date.now() - new Date(t).getTime()
  if (!Number.isFinite(ms)) return ''
  if (ms < 60000) return 'Just now'
  if (ms < 3600000) return `${Math.round(ms / 60000)} min ago`
  if (ms < 86400000) return `${Math.round(ms / 3600000)} h ago`
  if (ms < 30 * 86400000) return `${Math.round(ms / 86400000)} d ago`
  return dateOnly(t)
}

// One server call with loading, error and reload. `fetcher` resolves to the data.
export function useRpc(fetcher, deps, { enabled = true } = {}) {
  const [nonce, setNonce] = useState(0)
  const [state, setState] = useState({ data: null, loading: enabled, error: '' })
  useEffect(() => {
    if (!enabled) { setState({ data: null, loading: false, error: '' }); return undefined }
    let gone = false
    setState((s) => ({ ...s, loading: true, error: '' }))
    fetcher().then((data) => { if (!gone) setState({ data: data === undefined ? null : data, loading: false, error: '' }) })
      .catch((e) => { if (!gone) setState((s) => ({ data: s.data, loading: false, error: e.message || 'Unknown error.' })) })
    return () => { gone = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce, enabled])
  const reload = useCallback(() => setNonce((n) => n + 1), [])
  return { ...state, reload }
}
// Loading, error and "empty answer" around a block that needs `state.data`.
export function Frame({ state, what, rows = 4, children }) {
  if (state.loading && !state.data) return <Loading rows={rows} />
  if (state.error && !state.data) return <Failure what={what} error={state.error} retry={state.reload} />
  if (!isObj(state.data)) return <Failure what={what} error="The server sent an empty answer." retry={state.reload} />
  return (
    <>
      {state.error ? <Failure what={what} error={`${state.error} The figures below are the last ones that loaded.`} retry={state.reload} /> : null}
      {children(state.data)}
    </>
  )
}

export function AdminOnly({ what }) {
  return <Empty title="Administrators only">{what} can be seen by administrators. Editors work in the content sections: Vocabulary, Word families, Translations, Content review and User feedback.</Empty>
}

// A section heading with an optional line of explanation and controls on the far side.
export function Section({ title, sub, action, children }) {
  return (
    <section className="stack">
      <div className="row between" style={{ alignItems: 'flex-end' }}>
        <div className="grow"><h2>{title}</h2>{sub ? <p className="small muted" style={{ marginTop: 2, maxWidth: '78ch' }}>{sub}</p> : null}</div>
        {action || null}
      </div>
      {children}
    </section>
  )
}

// A dense row of figures: label, number in the mono font, one line underneath.
// A value of null or undefined is shown as "Not measured" with the reason, never as 0.
export function Figures({ items, min = 150 }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${min}px, 1fr))`, gap: 1, background: 'var(--line)', border: '1px solid var(--line)', borderRadius: 'var(--r-lg)', overflow: 'hidden' }}>
      {items.map((it) => {
        const missing = it.value === null || it.value === undefined
        return (
          <div key={it.label} style={{ background: 'var(--surface)', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <span className="tiny muted">{it.label}</span>
            {missing
              ? <span className="small" style={{ color: 'var(--ink-3)', fontWeight: 500, lineHeight: '1.75rem' }}>Not measured</span>
              : <span className="mono" style={{ fontSize: '1.25rem', fontWeight: 500, lineHeight: '1.75rem', letterSpacing: '-0.02em', color: it.tone ? `var(--${it.tone})` : undefined }}>{typeof it.value === 'number' ? fmtInt(it.value) : it.value}</span>}
            {missing ? <span className="tiny faint">{it.why || 'The server has no value for this figure yet.'}</span> : it.sub ? <span className="tiny faint">{it.sub}</span> : null}
          </div>
        )
      })}
    </div>
  )
}

// A column heading that sorts the table. `sort` is the active column, `dir` 'asc' or 'desc'.
export function SortTh({ id, sort, dir, onSort, numeric, children }) {
  const on = sort === id
  return (
    <th className={numeric ? 'n' : ''} aria-sort={on ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => onSort(id)} style={{ border: 0, background: 'none', padding: 0, cursor: 'pointer', font: 'inherit', color: on ? 'var(--ink)' : 'inherit', fontWeight: on ? 600 : 'inherit', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
        {children}<span aria-hidden="true" className="mono">{on ? (dir === 'asc' ? '↑' : '↓') : '↕'}</span>
      </button>
    </th>
  )
}
// Sorting and paging for a table whose rows are all in the browser.
export function useSorted(rows, initial, dirInitial = 'desc', size = 10) {
  const [sort, setSort] = useState(initial)
  const [dir, setDir] = useState(dirInitial)
  const [page, setPage] = useState(0)
  const onSort = (id) => { if (id === sort) setDir(dir === 'asc' ? 'desc' : 'asc'); else { setSort(id); setDir('desc') } setPage(0) }
  const list = Array.isArray(rows) ? rows : []
  const sorted = [...list].sort((a, b) => {
    const x = a[sort]
    const y = b[sort]
    const c = typeof x === 'number' || typeof y === 'number' ? (Number(x) || 0) - (Number(y) || 0) : String(x ?? '').localeCompare(String(y ?? ''))
    return dir === 'asc' ? c : -c
  })
  const pages = Math.max(1, Math.ceil(sorted.length / size))
  const p = Math.min(page, pages - 1)
  return { rows: sorted.slice(p * size, p * size + size), sort, dir, onSort, page: p, setPage, more: p < pages - 1, loading: false, total: sorted.length }
}

// A panel that slides in from the far side for one record. Escape and the scrim close it.
export function Drawer({ title, onClose, children, foot }) {
  const ref = useRef(null)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    // A dialog opened from the panel sits above it and gets Escape first.
    const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('.overlay')) { e.stopPropagation(); close.current() } }
    window.addEventListener('keydown', onKey, true)
    const prev = document.activeElement
    if (ref.current) ref.current.focus()
    return () => { window.removeEventListener('keydown', onKey, true); if (prev && prev.focus) prev.focus() }
  }, [])
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 55, background: 'var(--scrim)', display: 'flex', justifyContent: 'flex-end' }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <aside role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : 'Details'} tabIndex={-1} ref={ref}
        style={{ width: 'min(520px, 100%)', height: '100%', background: 'var(--surface)', borderInlineStart: '1px solid var(--line)', boxShadow: 'var(--shadow-pop)', display: 'flex', flexDirection: 'column', outline: 'none' }}>
        <div className="modal-head"><h2>{title}</h2><button className="btn ghost icon" onClick={onClose} aria-label="Close"><Icon name="x" /></button></div>
        <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16, overflowY: 'auto', flex: 1 }}>{children}</div>
        {foot ? <div className="modal-foot">{foot}</div> : null}
      </aside>
    </div>
  )
}
