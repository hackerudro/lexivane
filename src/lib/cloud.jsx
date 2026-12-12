// Optional accounts and sync.
//
// Lexivane is a complete guest app. When the operator builds the site with
// VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, this module also offers accounts,
// cross-device sync, server-side error reports, published content corrections and an
// anonymous presence count. Only the public "anon" key is ever used here; what a
// signed-in person may read or write is decided by the database's row-level security,
// not by this file.
//
// There are exactly two ways to sign in: Google and Microsoft, both through Supabase
// Auth's OAuth redirect. There is no password, no email code and no email link anywhere
// in this module, so nothing here can make the sign-in service send an email.
//
// The Supabase library is loaded with a dynamic import and only when configured, so a
// guest build never downloads it and the single-file edition does not contain it.
// Nothing in here may block learning: every network failure ends in a status, never in
// an exception that reaches the page.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from './store.jsx'
import { CONTENT_VERSION } from './data.js'
import { fmtDate } from './util.js'
import { mergeStates, summarize, storedSize, STATE_REFUSE_BYTES, STATE_WARN_BYTES } from './merge.js'
import { Modal, Icon } from '../components/ui.jsx'

// ---------- configuration ----------
const SUPABASE_URL = import.meta.env.MODE === 'single' ? '' : String(import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '')
const SUPABASE_ANON_KEY = import.meta.env.MODE === 'single' ? '' : String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim()
export const CLOUD_ENABLED = import.meta.env.MODE !== 'single' && !!SUPABASE_URL && !!SUPABASE_ANON_KEY

// The sign-in providers this build offers. `scopes` is what is asked for on top of what
// Supabase Auth requests by itself (Google: email and profile; Microsoft: openid). Only
// identity scopes, never mailbox, calendar, contacts, files or offline access.
const KNOWN_PROVIDERS = {
  google: { id: 'google', name: 'Google', scopes: '' },
  azure: { id: 'azure', name: 'Microsoft', scopes: 'email profile' },
}
const PROVIDER_ALIAS = { microsoft: 'azure', entra: 'azure' }
function parseProviders(raw) {
  const text = String(raw === undefined || raw === null ? '' : raw).trim() || 'google,azure'
  const out = []
  for (const part of text.split(',')) {
    const id = part.trim().toLowerCase()
    const p = KNOWN_PROVIDERS[PROVIDER_ALIAS[id] || id]
    if (p && !out.includes(p)) out.push(p)
  }
  return out
}
export const AUTH_PROVIDERS = CLOUD_ENABLED ? parseProviders(import.meta.env.VITE_AUTH_PROVIDERS).map(({ id, name }) => ({ id, name })) : []
export const providerName = (id) => (KNOWN_PROVIDERS[id] ? KNOWN_PROVIDERS[id].name : id ? String(id) : '')

const META_KEY = 'lexivane-sync' // { userId, rev, at, pushedUpdated }: kept outside the learning state
const SESSION_KEY = 'lexivane-session' // random id of this tab's visit, for the presence count
const SCHEMA_VERSION = 1
const PUSH_DELAY = 4000
const PULL_EVERY = 5 * 60 * 1000
const PULL_MIN_GAP = 30 * 1000
const PATCH_CAP = 500
const PROFILE_DELAY = 2500
// presence
const BEAT_DEFAULT = 60 // seconds, until the server says otherwise
const BEAT_MIN = 30
const BEAT_MAX = 900
const ACTIVE_WITHIN = 5 * 60 * 1000 // "recent activity": a key, pointer or scroll event in the last five minutes

let clientPromise = null
function loadClient() {
  if (import.meta.env.MODE !== 'single') {
    clientPromise ||= import('@supabase/supabase-js').then(({ createClient }) =>
      createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        // PKCE: the provider sends the visitor back with a one-time "?code=" in the query,
        // which the library exchanges and removes. The "#..." part of the address stays
        // free for the app's own routes, and no token ever appears in the address.
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
      }))
    return clientPromise
  }
  return Promise.reject(new Error('Accounts are not part of this edition.'))
}

// ---------- errors in plain words ----------
export class CloudError extends Error {
  constructor(message, extra = {}) {
    super(message)
    this.name = 'CloudError'
    this.plain = true
    Object.assign(this, extra)
  }
}

const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false

function isNetworkError(err) {
  if (!err) return false
  const msg = `${String(err.message || err || '')} ${String(err.hint || '')}`.toLowerCase()
  if (err.name === 'AuthRetryableFetchError' || err.name === 'AbortError') return true
  if (err.status === 0) return true
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed|aborted|timeout|timed out|err_internet|dynamically imported module|importing a module script failed/.test(msg)
}

const SUSPENDED_TEXT = 'This account is suspended, so nothing new is saved to it. You can still read and export your data, and delete the account.'
const CANCELLED_TEXT = 'Sign-in was cancelled, so nothing changed. You can try again, or keep learning as a guest.'
const RETRY_TEXT = 'Sign-in did not finish. Try again.'

const AUTH_MESSAGES = {
  over_request_rate_limit: 'Too many attempts. Wait a few minutes and try again.',
  signup_disabled: 'New accounts are switched off on this site at the moment.',
  provider_disabled: 'This way of signing in is not switched on for this site.',
  oauth_provider_not_supported: 'This way of signing in is not switched on for this site.',
  provider_email_needs_verification: 'Your sign-in provider has not confirmed your email address. Confirm it with the provider, then sign in again.',
  email_exists: 'This email address already belongs to an account made with the other sign-in provider. Sign in the way you did the first time.',
  identity_already_exists: 'This sign-in is already linked to another account.',
  bad_oauth_state: 'The sign-in took too long or was opened in another window. Try again.',
  bad_oauth_callback: 'The sign-in provider sent an incomplete answer. Try again.',
  flow_state_expired: 'The sign-in took too long. Try again.',
  flow_state_not_found: 'The sign-in was started in another browser or has expired. Try again in this browser.',
  bad_code_verifier: 'The sign-in was started in another browser or has expired. Try again in this browser.',
  user_not_found: 'No account was found for this session. Sign in again.',
  user_banned: 'This account has been blocked by the sign-in service. Contact the site operator.',
  session_not_found: 'Your session has ended. Sign in again.',
  session_expired: 'Your session has ended. Sign in again.',
  refresh_token_not_found: 'Your session has ended. Sign in again.',
  refresh_token_already_used: 'Your session has ended. Sign in again.',
  unexpected_failure: 'The sign-in service had a problem. Try again in a moment.',
}

// What the database said after "forbidden:", in words.
function explainForbidden(msg) {
  const reason = msg.includes(':') ? msg.slice(msg.indexOf(':') + 1).trim() : ''
  const low = reason.toLowerCase()
  if (low.includes('suspended')) return SUSPENDED_TEXT
  if (/last.?(admin|administrator)/.test(low)) return 'This is the last administrator. Make another account an administrator first; the database refused the change.'
  if (/self|yourself|own account/.test(low)) return 'You cannot do this to your own account; the database refused the change.'
  if (!reason) return 'Your account is not allowed to do this.'
  return `Your account is not allowed to do this (the database said: ${reason.replace(/_/g, ' ')}).`
}

// Turn any Supabase / PostgREST / network error into one sentence a learner can act on.
export function explainError(err) {
  if (!err) return 'Something went wrong. Try again.'
  if (err.plain) return err.message
  const msg = String(err.message || err.error_description || err.msg || (typeof err === 'string' ? err : '') || '')
  const low = msg.toLowerCase()
  const code = String(err.code || err.error_code || '')
  const details = String(err.details || err.detail || '')
  const status = Number(err.status) || 0

  // raised by the database functions (see docs/DATABASE.md, "Errors")
  if (code === 'PT429' || low.includes('rate_limited')) {
    if (details === 'day') return 'You have sent the maximum number of messages for today. Try again tomorrow.'
    if (details === 'global') return 'The server is receiving too many messages right now. Try again in an hour.'
    return 'You have sent several messages in the last hour. Wait a while, then send it again.'
  }
  if (low.includes('not_authenticated')) return 'You need to be signed in to do this. Sign in and try again.'
  if (low.startsWith('forbidden')) return explainForbidden(msg)
  if (low.includes('state_too_large') || code === '54000') return 'Your saved data is larger than the 4 MB an account can hold. Remove imported vocabulary you no longer need, then sync again.'
  if (low.startsWith('invalid_input')) {
    const field = msg.split(':')[1] ? msg.split(':')[1].trim().replace(/^p_/, '').replace(/_/g, ' ') : ''
    return field ? `The server did not accept the ${field}: it is missing, too long or not an allowed value.` : 'The server did not accept one of the values: it is missing, too long or not an allowed value.'
  }
  if (isNetworkError(err) || offline()) return 'The server could not be reached. Check your internet connection and try again.'

  // Supabase Auth
  if (AUTH_MESSAGES[code]) return AUTH_MESSAGES[code]
  if (low.includes('unsupported provider') || low.includes('provider is not enabled')) return AUTH_MESSAGES.provider_disabled
  if (low.includes('signups not allowed') || low.includes('signup is disabled')) return AUTH_MESSAGES.signup_disabled
  if (low.includes('code verifier') || low.includes('flow state')) return AUTH_MESSAGES.bad_code_verifier
  if (low.includes('for security purposes') || low.includes('rate limit') || status === 429) return 'Too many attempts. Wait a minute and try again.'
  if (low.includes('auth session missing') || low.includes('jwt expired') || code === 'PGRST301' || code === 'PGRST303') return AUTH_MESSAGES.session_expired

  // Postgres / PostgREST
  if (code === '42501' || low.includes('permission denied') || low.includes('row-level security')) return 'Your account is not allowed to do this.'
  if (code === '23514' || code === '22001') return 'One of the values is too long or not allowed.'
  if (code === '23505') return 'An entry with the same name already exists.'
  if (code === '23503') return 'This refers to something that no longer exists on the server (for example a deleted account or report).'
  if (code === 'PGRST116') return 'Nothing was changed. The entry no longer exists, or your account may not edit it.'
  if (code === 'PGRST202' || code === 'PGRST204' || code === 'PGRST205' || code === '42P01' || code === '42883' || code === '42703') return 'The database of this site is not set up for this yet. The operator has to apply the migrations in supabase/migrations.'
  if (status >= 500 || low.includes('bad gateway') || low.includes('service unavailable')) return 'The server had a problem. Try again in a moment.'
  if (!msg) return 'Something went wrong. Try again.'
  return /[.!?]$/.test(msg) ? msg : `${msg}.`
}

function toCloudError(err) {
  if (err instanceof CloudError) return err
  const raw = err || {}
  const low = String(raw.message || '').toLowerCase()
  const code = String(raw.code || raw.error_code || '')
  const databaseSaid = code === 'PT429' || /rate_limited|not_authenticated|^forbidden|state_too_large|^invalid_input/.test(low)
  return new CloudError(explainError(raw), {
    code,
    details: String(raw.details || ''),
    status: Number(raw.status) || 0,
    network: !databaseSaid && (isNetworkError(raw) || offline()),
    rateLimited: code === 'PT429' || low.includes('rate_limited'),
    suspended: /^forbidden:\s*suspended/.test(low),
    cause: raw,
  })
}

// One request with a time limit. `make(signal)` returns a Supabase query.
// Resolves with the data, rejects with a CloudError.
async function run(make, ms = 20000) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = ctrl ? setTimeout(() => ctrl.abort(), ms) : null
  try {
    const res = await make(ctrl ? ctrl.signal : undefined)
    if (res && res.error) throw res.error
    return res ? res.data : null
  } catch (e) {
    throw toCloudError(e)
  } finally {
    if (timer) clearTimeout(timer)
  }
}

// ---------- every Supabase call of the learner side, one small function each ----------
// The profile is read with "*": the row is the caller's own, and the columns added by the
// second migration (status, goals, ...) are simply absent until that migration is applied.
const api = {
  profile: (c, id) => run((sig) => c.from('profiles').select('*').eq('id', id).abortSignal(sig).maybeSingle()),
  updateProfile: (c, id, patch) => run((sig) => c.from('profiles').update(patch).eq('id', id).select('*').abortSignal(sig).maybeSingle()),
  stateHead: (c, id) => run((sig) => c.from('user_state').select('rev, updated_at').eq('user_id', id).abortSignal(sig).maybeSingle()),
  state: (c, id) => run((sig) => c.from('user_state').select('state, rev, updated_at, device, schema_version').eq('user_id', id).abortSignal(sig).maybeSingle(), 60000),
  saveState: (c, state, expectedRev, device) => run((sig) => c.rpc('save_state', { p_state: state, p_expected_rev: expectedRev, p_schema_version: SCHEMA_VERSION, p_device: device }).abortSignal(sig).single(), 60000),
  deleteAccount: (c) => run((sig) => c.rpc('delete_my_account').abortSignal(sig)),
  submitReport: (c, r) => run((sig) => c.rpc('submit_report', {
    p_family_id: r.family_id, p_word_key: r.word_key || null, p_field: r.field || null, p_message: r.message,
    p_suggestion: r.suggestion || null, p_contact: r.contact || null, p_page: r.page || null, p_content_version: r.content_version || null,
  }).abortSignal(sig)),
  publishedPatches: (c) => run((sig) => c.from('content_patches')
    .select('id, family_id, word_key, kind, locale, patch, published_at')
    .eq('status', 'published').order('published_at', { ascending: false }).order('id', { ascending: false })
    .range(0, PATCH_CAP - 1).abortSignal(sig)),
  heartbeat: (c, session) => run((sig) => c.rpc('heartbeat', { p_session: session }).abortSignal(sig), 10000),
  endSession: (c, session) => run((sig) => c.rpc('end_session', { p_session: session }).abortSignal(sig), 5000),
}

// What the sign-in service says is switched on: { external: { google: true, azure: true, email: false, ... }, ... }.
// Public information, asked for with the anon key. Resolves null when it cannot be read.
export async function fetchAuthSettings(ms = 4000) {
  if (!CLOUD_ENABLED || typeof fetch !== 'function') return null
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = ctrl ? setTimeout(() => ctrl.abort(), ms) : null
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: SUPABASE_ANON_KEY }, signal: ctrl ? ctrl.signal : undefined })
    if (!res.ok) return null
    const data = await res.json()
    return data && typeof data === 'object' && data.external && typeof data.external === 'object' ? data : null
  } catch (e) {
    return null
  } finally {
    if (timer) clearTimeout(timer)
  }
}

// ---------- small helpers ----------
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0)
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const clip = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '')
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function readMeta() {
  try {
    const m = JSON.parse(localStorage.getItem(META_KEY) || 'null')
    return m && typeof m === 'object' ? m : {}
  } catch (e) { return {} }
}
function writeMeta(m) {
  try { localStorage.setItem(META_KEY, JSON.stringify(m)) } catch (e) { /* storage blocked: sync still works for this visit */ }
}
function clearMeta() {
  try { localStorage.removeItem(META_KEY) } catch (e) { /* ignore */ }
}

function deviceLabel() {
  if (typeof navigator === 'undefined') return 'Unknown device'
  const ua = navigator.userAgent || ''
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Mac OS X/.test(ua) ? 'macOS' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : 'unknown system'
  return `${browser} on ${os}`
}

// The workspace address without "?..." and "#...": where the provider sends the visitor back.
const redirectUrl = () => (typeof window === 'undefined' ? undefined : window.location.origin + window.location.pathname)
const mb = (bytes) => (bytes / 1048576).toFixed(1)

function randomUuid() {
  try {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const b = crypto.getRandomValues(new Uint8Array(16))
      b[6] = (b[6] & 0x0f) | 0x40
      b[8] = (b[8] & 0x3f) | 0x80
      const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
      return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
    }
  } catch (e) { /* fall through */ }
  return 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16))
}
// A random id for this tab's visit. It says nothing about the person or the device and is
// forgotten when the tab is closed. Kept in memory when sessionStorage is blocked.
let memorySession = ''
function presenceSession(renew = false) {
  if (!renew) {
    try { const v = sessionStorage.getItem(SESSION_KEY); if (v && UUID.test(v)) return v } catch (e) { /* blocked */ }
    if (memorySession) return memorySession
  }
  memorySession = randomUuid()
  try { sessionStorage.setItem(SESSION_KEY, memorySession) } catch (e) { /* blocked */ }
  return memorySession
}

// The learner's choice about anonymous usage statistics. Until the workspace has stored a
// choice, the browser's Do Not Track / Global Privacy Control signal decides.
function browserOptOut() {
  if (typeof navigator === 'undefined') return false
  return navigator.globalPrivacyControl === true || navigator.doNotTrack === '1' || (typeof window !== 'undefined' && window.doNotTrack === '1')
}
export function analyticsAllowed(settings) {
  const p = settings && settings.privacy
  if (isObj(p) && typeof p.analytics === 'boolean') return p.analytics
  return !browserOptOut()
}

// ---------- profile columns that mirror the learner's settings ----------
const OBJECTIVES = ['ielts-academic', 'ielts-general', 'toefl', 'everyday', 'speaking', 'professional', 'academic-writing', 'business', 'vocabulary', 'study-abroad', 'interviews', 'general']
const PROFICIENCY = ['beginner', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'unsure']
const halfStep = (v, lo, hi) => {
  if (v === null || v === undefined || v === '') return null
  const n = Math.round(Number(v) * 2) / 2
  return Number.isFinite(n) && n >= lo && n <= hi ? n : null
}
const localDay = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

function goalColumns(g) {
  const ielts = isObj(g.ielts) ? g.ielts : null
  const dl = isObj(g.deadline) ? g.deadline : {}
  let deadline = null
  if (dl.kind === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(String(dl.date || ''))) deadline = dl.date
  else if (dl.kind === 'days' && num(dl.days) > 0) deadline = localDay((num(g.startedAt) || num(g.updatedAt) || Date.now()) + Math.round(num(dl.days)) * 86400000)
  const minutes = Math.round(num(g.dailyMinutes))
  return {
    objectives: Array.isArray(g.objectives) ? [...new Set(g.objectives.filter((o) => OBJECTIVES.includes(o)))].slice(0, 12) : [],
    proficiency: PROFICIENCY.includes(g.proficiency) ? g.proficiency : null,
    prior_ielts: halfStep(g.priorIelts, 0, 9),
    target_band: ielts ? halfStep(ielts.band, 5, 9) : null,
    ielts_module: ielts && (ielts.module === 'academic' || ielts.module === 'general') ? ielts.module : null,
    daily_minutes: minutes >= 5 && minutes <= 240 ? minutes : null,
    deadline,
  }
}
// The profile columns as the settings say they should be. A missing setting gives no
// column, so an older workspace state never wipes what the profile holds.
function profileFromSettings(st) {
  const out = {}
  if (!isObj(st)) return out
  const name = clip(st.name, 80)
  if (name) out.display_name = name // an empty name never replaces the one the provider supplied
  if (typeof st.nativeLang === 'string') {
    out.preferred_language = clip(st.nativeLang, 35) || null
    out.native_language = clip(st.nativeLang, 40) || null
  }
  if (typeof st.country === 'string') out.country = /^[A-Za-z]{2}$/.test(st.country.trim()) ? st.country.trim().toUpperCase() : null
  out.analytics_opt_out = !analyticsAllowed(st)
  if (isObj(st.goals)) Object.assign(out, goalColumns(st.goals))
  if (num(st.onboardedAt) > 0) out.onboarding_completed_at = new Date(num(st.onboardedAt)).toISOString()
  return out
}
const sameValue = (a, b) => {
  if (Array.isArray(a) || Array.isArray(b)) return JSON.stringify(a || []) === JSON.stringify(b || [])
  if (typeof a === 'number' || typeof b === 'number') return (a === null || a === undefined) === (b === null || b === undefined) && Number(a || 0) === Number(b || 0)
  if (typeof a === 'boolean' || typeof b === 'boolean') return !!a === !!b
  return (a === undefined || a === '' ? null : a) === (b === undefined || b === '' ? null : b)
}
// Only the columns that exist in the profile row and differ from it.
function profileDiff(profile, want) {
  const patch = {}
  for (const [k, v] of Object.entries(want)) {
    if (!(k in profile)) continue // the column is not in this database (migration 0002 not applied)
    if (k === 'onboarding_completed_at') { if (!profile[k]) patch[k] = v; continue } // only ever set, never changed or cleared
    if (k === 'deadline' || k === 'prior_ielts' || k === 'target_band') {
      const cur = profile[k] === null || profile[k] === undefined ? null : k === 'deadline' ? String(profile[k]).slice(0, 10) : Number(profile[k])
      if (cur !== v) patch[k] = v
      continue
    }
    if (!sameValue(profile[k], v)) patch[k] = v
  }
  return Object.keys(patch).length ? patch : null
}
// What a caller of updateProfile() may send, cleaned. Never role, status or the provider.
function cleanProfilePatch(patch) {
  const p = isObj(patch) ? patch : {}
  const out = {}
  if ('display_name' in p) out.display_name = clip(String(p.display_name || ''), 80) || null
  if ('native_language' in p) out.native_language = clip(String(p.native_language || ''), 40) || null
  if ('preferred_language' in p) out.preferred_language = clip(String(p.preferred_language || ''), 35) || null
  if ('country' in p) out.country = /^[A-Za-z]{2}$/.test(String(p.country || '').trim()) ? String(p.country).trim().toUpperCase() : null
  if ('analytics_opt_out' in p) out.analytics_opt_out = !!p.analytics_opt_out
  if ('objectives' in p) out.objectives = Array.isArray(p.objectives) ? [...new Set(p.objectives.filter((o) => OBJECTIVES.includes(o)))].slice(0, 12) : []
  if ('proficiency' in p) out.proficiency = PROFICIENCY.includes(p.proficiency) ? p.proficiency : null
  if ('prior_ielts' in p) out.prior_ielts = halfStep(p.prior_ielts, 0, 9)
  if ('target_band' in p) out.target_band = halfStep(p.target_band, 5, 9)
  if ('ielts_module' in p) out.ielts_module = p.ielts_module === 'academic' || p.ielts_module === 'general' ? p.ielts_module : null
  if ('daily_minutes' in p) { const m = Math.round(num(p.daily_minutes)); out.daily_minutes = m >= 5 && m <= 240 ? m : null }
  if ('deadline' in p) out.deadline = /^\d{4}-\d{2}-\d{2}$/.test(String(p.deadline || '')) ? p.deadline : null
  if (p.onboarding_completed_at) { const d = new Date(p.onboarding_completed_at); if (!Number.isNaN(d.getTime())) out.onboarding_completed_at = d.toISOString() }
  return out
}

// Settings that describe a person rather than a device.
function hasPersonalSettings(state) {
  const g = isObj(state) && isObj(state.settings) ? state.settings : null
  return !!g && (!!String(g.name || '').trim() || isObj(g.goals) || !!String(g.country || '').trim())
}

// ---------- coming back from the sign-in provider ----------
// Success arrives as "?code=..." (the library exchanges it). A refusal or a cancelled
// sign-in arrives as "error", "error_code" and "error_description", in the query and
// sometimes in the "#..." part as well. Both are read here once, before the router or the
// library sees the address, and the address is cleaned so nothing of it stays behind.
const AUTH_PARAMS = ['code', 'state', 'error', 'error_code', 'error_description', 'error_uri', 'sb']

function explainAuthReturn(error, code, description) {
  const low = `${error} ${code} ${description}`.toLowerCase()
  if (AUTH_MESSAGES[code]) return AUTH_MESSAGES[code]
  if (/unsupported provider|not enabled|provider_disabled/.test(low)) return AUTH_MESSAGES.provider_disabled
  if (/signups? (are )?(not allowed|disabled)/.test(low)) return AUTH_MESSAGES.signup_disabled
  if (/banned/.test(low)) return AUTH_MESSAGES.user_banned
  if (/unverified email|needs verification/.test(low)) return AUTH_MESSAGES.provider_email_needs_verification
  if (/code verifier|flow state|invalid state|state (parameter|mismatch)/.test(low)) return AUTH_MESSAGES.bad_code_verifier
  if (error === 'access_denied' || /denied|cancel|consent_required|interaction_required/.test(low)) return CANCELLED_TEXT
  if (error === 'server_error' || error === 'temporarily_unavailable') return 'The sign-in provider had a problem. Try again in a moment.'
  const text = String(description || '').replace(/\s+/g, ' ').trim().slice(0, 200)
  return text ? `Sign-in did not finish. The sign-in service said: ${/[.!?]$/.test(text) ? text : `${text}.`}` : RETRY_TEXT
}

function cleanAddress(hash) {
  try {
    const url = new URL(window.location.href)
    for (const k of AUTH_PARAMS) url.searchParams.delete(k)
    const h = hash === undefined ? url.hash : hash
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${h}`)
  } catch (e) { /* leave the address alone */ }
}

function takeAuthReturn() {
  const none = { error: '', code: false }
  if (typeof window === 'undefined') return none
  try {
    const query = new URLSearchParams(window.location.search)
    const rawHash = String(window.location.hash || '').replace(/^#/, '')
    const hashIsAnswer = /(^|&)(error|error_code|error_description|access_token|refresh_token)=/.test(rawHash)
    const frag = hashIsAnswer ? new URLSearchParams(rawHash) : new URLSearchParams()
    const get = (k) => query.get(k) || frag.get(k) || ''
    const error = get('error')
    const code = get('error_code')
    const description = get('error_description')
    if (error || code || description) {
      cleanAddress('#account') // the account page shows the message
      return { error: explainAuthReturn(error, code, description), code: false }
    }
    if (hashIsAnswer) {
      // Tokens in the address are not how this app signs in. Never leave them there.
      cleanAddress('#account')
      return { error: RETRY_TEXT, code: false }
    }
    return { error: '', code: query.has('code') }
  } catch (e) {
    return none
  }
}
const AUTH_RETURN = CLOUD_ENABLED ? takeAuthReturn() : { error: '', code: false }
let returnSettled = false

// Only what the page needs from the sign-in service's record of the person.
function userFrom(su) {
  const meta = isObj(su.user_metadata) ? su.user_metadata : {}
  const app = isObj(su.app_metadata) ? su.app_metadata : {}
  const picture = String(meta.avatar_url || meta.picture || '')
  return {
    id: su.id,
    email: String(su.email || meta.email || ''), // shown to its owner only; never written to a table by this app
    provider: String(app.provider || ''),
    name: clip(String(meta.full_name || meta.name || ''), 80),
    avatarUrl: /^https:\/\//i.test(picture) && picture.length <= 500 ? picture : '',
  }
}
const sameUser = (a, b) => !!a && !!b && a.id === b.id && a.email === b.email && a.provider === b.provider && a.name === b.name && a.avatarUrl === b.avatarUrl

// ---------- context ----------
const NOT_CONFIGURED = 'This copy of Lexivane has no account server.'
const no = async () => ({ ok: false, error: NOT_CONFIGURED })
const OFF = {
  enabled: false, ready: true, user: null, profile: null, profileStatus: 'idle', status: 'off', isStaff: false, isAdmin: false,
  lastSync: 0, error: '', notice: '', sizeWarning: '', client: null, providers: [], firstSync: 'idle', suspended: false, needsChoice: false,
  contentPatches: [], patchesStatus: 'off', patchFor: () => null, familyPatchFor: () => null, reloadPatches: no,
  signInWith: no, signOut: no,
  syncNow: no, updateProfile: no, refreshProfile: no, resetProgress: no, deleteAccount: no, submitReport: no,
  openChoice: () => {}, clearNotice: () => {},
}
const Ctx = createContext(OFF)
export const useCloud = () => useContext(Ctx)

export function CloudProvider({ children }) {
  if (!CLOUD_ENABLED) return <Ctx.Provider value={OFF}>{children}</Ctx.Provider>
  return <CloudOn>{children}</CloudOn>
}

// ---------- the dialog for the first sign-in on a device that already has progress ----------
const CHOICES = [
  { id: 'merge', name: 'Merge both (recommended)', note: 'Keeps the families, words, notes and bookmarks of both. Where both have the same word, the more recently studied copy is kept.', action: 'Merge both' },
  { id: 'local', name: 'Keep this device’s progress', note: 'The copy in your account is replaced with what is on this device. The account’s current progress is deleted.', action: 'Replace the account’s copy' },
  { id: 'remote', name: 'Keep the account’s progress', note: 'What is on this device is replaced with the copy from your account. This device’s current progress is deleted.', action: 'Replace this device’s data' },
]
// The account is still empty and the device holds data that was synced with another account.
const CHOICES_EMPTY = [
  { id: 'local', name: 'Copy this device’s data into this account', note: 'The account you are signed in to now starts with everything that is on this device.', action: 'Copy into this account' },
  { id: 'remote', name: 'Start this account empty', note: 'Everything on this device is erased and this account starts with nothing. Download a backup first if the data matters.', action: 'Erase this device’s data' },
]

function ChoiceDialog({ choice, busy, error, onChoose, onLater, onBackup }) {
  const emptyAccount = !choice.remote.hasData
  const options = emptyAccount ? CHOICES_EMPTY : CHOICES
  const [pick, setPick] = useState(options[0].id)
  const [saved, setSaved] = useState('')
  const row = (label, a, b) => <tr><th scope="row">{label}</th><td className="n">{a}</td><td className="n">{b}</td></tr>
  const when = (t) => (t ? fmtDate(t) : 'No activity yet')
  const current = options.find((c) => c.id === pick) || options[0]
  const extra = [['Bookmarks', 'bookmarks'], ['Notes', 'notes'], ['Your own words', 'custom']].filter(([, k]) => choice.local[k] > 0 || choice.remote[k] > 0)
  return (
    <Modal title={emptyAccount ? 'This device holds data from another account' : 'This device and your account both have progress'} onClose={onLater} foot={<>
      <button className="btn" onClick={onLater} disabled={!!busy}>Decide later</button>
      <button className={`btn ${current.id === options[0].id ? 'primary' : 'danger'}`} onClick={() => onChoose(current.id)} disabled={!!busy}>{busy ? 'Working…' : current.action}</button>
    </>}>
      <p>Lexivane will not guess which one you want. Nothing changes until you choose, and learning on this device keeps working in the meantime.</p>
      <div className="card pad0 table-wrap">
        <table>
          <thead><tr><th /><th className="n">This device</th><th className="n">Your account</th></tr></thead>
          <tbody>
            {row('Word families started', choice.local.families, choice.remote.families)}
            {row('Words studied', choice.local.words, choice.remote.words)}
            {extra.map(([label, k]) => <React.Fragment key={k}>{row(label, choice.local[k], choice.remote[k])}</React.Fragment>)}
            {row('Last activity', when(choice.local.lastActive), when(choice.remote.lastActive))}
          </tbody>
        </table>
      </div>
      {choice.foreign ? <div className="note warn">{emptyAccount
        ? 'What is on this device was last synced with a different account, and the account you are signed in to now is empty.'
        : 'The progress on this device was last synced with a different account. Merging will copy it into the account you are signed in to now.'}</div> : null}
      {choice.remoteDevice ? <p className="small muted">The account’s copy was last saved from {choice.remoteDevice}{choice.remoteAt ? ` on ${fmtDate(new Date(choice.remoteAt).getTime())}` : ''}.</p> : null}
      <fieldset style={{ border: 0, padding: 0, margin: 0 }} className="stack">
        <legend className="label" style={{ padding: 0, marginBottom: 8 }}>What should be kept?</legend>
        {options.map((c) => (
          <label key={c.id} className="row nowrap" style={{ alignItems: 'flex-start', cursor: 'pointer' }}>
            <input type="radio" name="sync-choice" value={c.id} checked={current.id === c.id} onChange={() => setPick(c.id)} disabled={!!busy} style={{ marginTop: 4 }} />
            <span><strong>{c.name}</strong><br /><span className="small muted">{c.note}</span></span>
          </label>
        ))}
      </fieldset>
      <div className="row">
        <button className="btn sm" onClick={async () => setSaved((await onBackup()) ? 'A backup file of this device was downloaded.' : 'The download was blocked here. Use Settings, Backup and restore, to copy a backup.')}><Icon name="download" size={15} />Download a backup of this device first</button>
        {saved ? <span className="small muted" role="status">{saved}</span> : null}
      </div>
      {error ? <div className="note bad" role="alert">{error}</div> : null}
    </Modal>
  )
}

// ---------- the provider used when the site is configured ----------
function CloudOn({ children }) {
  const store = useStore()
  const storeRef = useRef(store)
  storeRef.current = store

  const [client, setClient] = useState(null)
  const [loadTry, setLoadTry] = useState(0)
  const [ready, setReady] = useState(false)
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [profileStatus, setProfileStatus] = useState('idle') // idle | loading | ready | error
  const [status, setStatus] = useState('signed-out')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState(AUTH_RETURN.error)
  const [lastSync, setLastSync] = useState(() => num(readMeta().at))
  const [first, setFirst] = useState({ id: '', value: 'idle' }) // the first sync of this page load, per account
  const [sizeWarning, setSizeWarning] = useState('')
  const [choice, setChoice] = useState(null) // { local, remote, remoteDevice, remoteAt, open }
  const [choiceBusy, setChoiceBusy] = useState('')
  const [choiceError, setChoiceError] = useState('')
  const [patches, setPatches] = useState([])
  const [patchesStatus, setPatchesStatus] = useState('loading')

  const clientRef = useRef(null)
  const userRef = useRef(null)
  const tokenRef = useRef('')
  const metaRef = useRef(null)
  if (metaRef.current === null) metaRef.current = readMeta()
  const busyRef = useRef(false)
  const againRef = useRef(false)
  const choiceRef = useRef(null)
  const pushTimer = useRef(null)
  const lastPull = useRef(0)
  const runRef = useRef(() => {})
  const suspendedRef = useRef(false)
  const profileSent = useRef('')
  const beat = useRef({ interval: BEAT_DEFAULT, lastSent: 0, fails: 0, timer: null, busy: false, reported: false, kick: null })
  const activityRef = useRef(Date.now())
  userRef.current = user

  const suspended = !!profile && profile.status === 'suspended'
  suspendedRef.current = suspended

  const local = () => storeRef.current.s
  const setMeta = (m) => { metaRef.current = m; writeMeta(m); setLastSync(num(m.at)) }
  const dirty = () => num(local().updated) !== num(metaRef.current.pushedUpdated)
  const linked = (u) => !!u && metaRef.current.userId === u.id
  const markFirst = (id, value) => setFirst((f) => (f.id === id && (f.value === value || f.value === 'done') ? f : { id, value }))

  // ----- load the library, restore the session, follow sign-in and sign-out -----
  useEffect(() => {
    let gone = false
    let sub = null
    const apply = (session) => {
      const su = session && session.user
      tokenRef.current = session && session.access_token ? session.access_token : ''
      const next = su ? userFrom(su) : null
      setUser((prev) => (sameUser(prev, next) ? prev : next))
    }
    loadClient().then(async (c) => {
      if (gone) return
      clientRef.current = c
      setClient(c)
      const res = c.auth.onAuthStateChange((event, session) => {
        // Only record what happened here; Supabase asks not to call it back from this handler.
        if (gone) return
        apply(session)
        if (event === 'INITIAL_SESSION') setReady(true)
      })
      sub = res && res.data ? res.data.subscription : null
      // initialize() is where the library exchanges a "?code=" from the provider for a session.
      let initError = null
      try { const r = await c.auth.initialize(); initError = (r && r.error) || null } catch (e) { initError = e }
      let session = null
      try { const { data } = await c.auth.getSession(); session = data ? data.session : null } catch (e) { /* treated as signed out */ }
      if (gone) return
      apply(session)
      setReady(true)
      if (AUTH_RETURN.code && !returnSettled) {
        returnSettled = true
        cleanAddress() // the library removes a code it used; this also removes one it could not use
        if (!session) setNotice(initError && !isNetworkError(initError) ? explainError(initError) : initError ? 'The sign-in could not be completed because the server was not reached. Try again.' : AUTH_MESSAGES.bad_code_verifier)
      }
    }).catch((e) => {
      if (gone) return
      clientPromise = null
      setReady(true)
      setStatus('offline')
      setError(isNetworkError(e) || offline() ? 'The account service could not be loaded. It will be tried again when you are back online.' : `The account service could not be started. ${explainError(e)}`)
    })
    return () => { gone = true; if (sub && sub.unsubscribe) sub.unsubscribe() }
  }, [loadTry])

  // ----- sync -----
  const adopt = (state) => storeRef.current.act.adopt(state)

  // Upload one state. On a conflict: fetch the account's copy, merge, try again.
  const push = async (c, u, state, expectedRev, depth = 0) => {
    // A suspended account can read but not write; the server would refuse, so do not ask.
    if (suspendedRef.current) throw new CloudError(SUSPENDED_TEXT, { suspended: true })
    const stamp = num(state.updated)
    const size = storedSize(JSON.stringify(state))
    if (size > STATE_REFUSE_BYTES) {
      throw new CloudError(`Your saved data is ${mb(size)} MB and an account can hold 4 MB, so it was not uploaded. It is still safe on this device. Remove imported vocabulary you no longer need, then sync again.`, { code: 'state_too_large' })
    }
    setSizeWarning(size > STATE_WARN_BYTES ? `Your saved data is ${mb(size)} MB. An account can hold 4 MB; above that, sync stops until you remove some imported vocabulary.` : '')
    const row = await api.saveState(c, state, expectedRev, deviceLabel())
    if (!row) throw new CloudError('The server did not confirm the save. Sync will try again.')
    if (row.conflict) {
      if (depth >= 3) throw new CloudError('Another device kept saving while this one was syncing. Sync will try again shortly.')
      const remote = await api.state(c, u.id)
      if (!remote) return push(c, u, local(), null, depth + 1)
      const merged = mergeStates(local(), remote.state)
      adopt(merged)
      return push(c, u, merged, num(remote.rev), depth + 1)
    }
    setMeta({ userId: u.id, rev: num(row.rev), at: Date.now(), pushedUpdated: stamp })
    return row
  }

  const takeRemote = (u, remote) => {
    adopt(remote.state)
    setMeta({ userId: u.id, rev: num(remote.rev), at: Date.now(), pushedUpdated: num(remote.state && remote.state.updated) })
  }

  // First sign-in of this account on this device.
  const linkDevice = async (c, u) => {
    const remote = await api.state(c, u.id)
    const hasRemote = !!remote && !!remote.state && typeof remote.state === 'object'
    const mine = summarize(local())
    const theirs = summarize(hasRemote ? remote.state : null)
    // The data on this device was last synced with another account: never move it into
    // this one without asking, even when this account is still empty.
    // A name, goals or a country in the settings describe the other person and would be
    // copied to this account's profile, so they count as data when this account is empty.
    // (When this account has data of its own, its copy replaces them without a question.)
    const foreign = !!metaRef.current.userId && metaRef.current.userId !== u.id && (mine.hasData || (!theirs.hasData && hasPersonalSettings(local())))
    if (!foreign) {
      if (!hasRemote) { await push(c, u, local(), null); return }
      if (!mine.hasData) { takeRemote(u, remote); return }
      if (!theirs.hasData) { await push(c, u, local(), num(remote.rev)); return }
    }
    // Every answer to the question below ends in a write, which a suspended account is
    // refused. Do not ask: the device stays as it is until the account is active again.
    if (suspendedRef.current) throw new CloudError(SUSPENDED_TEXT, { suspended: true })
    const next = { local: mine, remote: theirs, foreign, remoteDevice: hasRemote ? remote.device || '' : '', remoteAt: hasRemote ? remote.updated_at || '' : '', open: true }
    choiceRef.current = next
    setChoiceError('')
    setChoice(next)
  }

  const syncOnce = async (c, u) => {
    if (!linked(u)) return linkDevice(c, u)
    const head = await api.stateHead(c, u.id)
    lastPull.current = Date.now()
    if (!head) return push(c, u, local(), null) // the account has no copy (yet, or any more)
    if (num(head.rev) === num(metaRef.current.rev)) {
      if (dirty()) return push(c, u, local(), num(head.rev))
      setMeta({ ...metaRef.current, at: Date.now() })
      return null
    }
    // Another device saved since this one last synced.
    const remote = await api.state(c, u.id)
    if (!remote || !remote.state || typeof remote.state !== 'object') return push(c, u, local(), null)
    if (!dirty()) { takeRemote(u, remote); return null }
    const merged = mergeStates(local(), remote.state)
    adopt(merged)
    return push(c, u, merged, num(remote.rev))
  }

  const reloadProfile = async (c, id) => {
    try {
      const p = await api.profile(c, id)
      if (userRef.current && userRef.current.id === id) { setProfile(p || null); setProfileStatus('ready') }
    } catch (e) { /* the page keeps what it has */ }
  }

  const runSync = useCallback(async () => {
    const c = clientRef.current
    const u = userRef.current
    if (!c || !u) return { ok: false, error: 'You are not signed in.' }
    if (choiceRef.current) return { ok: false, error: 'Sync is waiting for you to choose which progress to keep.' }
    if (busyRef.current) { againRef.current = true; return { ok: true, queued: true } }
    clearTimeout(pushTimer.current)
    pushTimer.current = null
    if (offline()) {
      setStatus('offline')
      markFirst(u.id, 'error')
      return { ok: false, error: 'You are offline. Your progress is saved on this device and will sync when you are back online.' }
    }
    busyRef.current = true
    setStatus('syncing')
    let result = { ok: true }
    try {
      await syncOnce(c, u)
      if (userRef.current && userRef.current.id === u.id) {
        if (choiceRef.current) setStatus('syncing')
        else { setStatus('synced'); setError('') }
        markFirst(u.id, 'done')
      }
    } catch (e) {
      const err = toCloudError(e)
      result = { ok: false, error: err.message }
      if (userRef.current && userRef.current.id === u.id) {
        if (err.network) { setStatus('offline'); setError('') } else { setStatus('error'); setError(err.message) }
        // A suspended account has nothing more to wait for: reading worked, writing is refused.
        markFirst(u.id, err.suspended ? 'done' : 'error')
        if (err.suspended && !suspendedRef.current) reloadProfile(c, u.id)
      }
    } finally {
      busyRef.current = false
      if (againRef.current) {
        againRef.current = false
        clearTimeout(pushTimer.current)
        pushTimer.current = setTimeout(() => runRef.current(), 1000)
      }
    }
    return result
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  runRef.current = runSync

  // After sign-in (and after a reload with a stored session): profile, then the first sync.
  const userId = user ? user.id : ''
  useEffect(() => {
    if (!client) return undefined
    if (!userId) {
      setProfile(null)
      setProfileStatus('idle')
      choiceRef.current = null
      setChoice(null)
      setSizeWarning('')
      profileSent.current = ''
      if (ready) { setStatus('signed-out'); setError('') }
      return undefined
    }
    let gone = false
    setStatus('syncing')
    setProfileStatus('loading')
    api.profile(client, userId).then((p) => { if (!gone) { setProfile(p || null); setProfileStatus('ready') } })
      .catch(() => { if (!gone) setProfileStatus('error') }) // the role stays "learner" until it can be read
    runRef.current()
    return () => { gone = true }
  }, [client, userId, ready])

  // The profile can arrive after the first sync has already asked its question. A suspended
  // account cannot act on it (every answer writes), so the question is taken back.
  useEffect(() => {
    if (!suspended || !choiceRef.current) return
    choiceRef.current = null
    setChoice(null)
    setStatus('error')
    setError(SUSPENDED_TEXT)
  }, [suspended, choice])

  // Push a few seconds after the last change.
  useEffect(() => {
    if (!userId || !linked(userRef.current) || choiceRef.current || busyRef.current || suspendedRef.current) return
    clearTimeout(pushTimer.current)
    pushTimer.current = dirty() ? setTimeout(() => runRef.current(), PUSH_DELAY) : null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.tick, userId, lastSync, suspended])
  useEffect(() => () => clearTimeout(pushTimer.current), [])

  // Pull when the window comes back, when the network comes back, and every few minutes.
  useEffect(() => {
    if (!client) return undefined
    const pull = () => { if (userRef.current && Date.now() - lastPull.current > PULL_MIN_GAP) runRef.current() }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') { if (pushTimer.current && userRef.current) runRef.current() } else pull()
    }
    const onOnline = () => { if (userRef.current) runRef.current() }
    const onOffline = () => { if (userRef.current) setStatus('offline') }
    const every = setInterval(() => { if (document.visibilityState === 'visible' && userRef.current && !offline()) runRef.current() }, PULL_EVERY)
    window.addEventListener('focus', pull)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      clearInterval(every)
      window.removeEventListener('focus', pull)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [client])

  // The library failed to load (offline at start): try again when the network returns.
  useEffect(() => {
    if (client) return undefined
    const retry = () => setLoadTry((n) => n + 1)
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [client])

  // ----- the profile follows the learner's settings -----
  // Goals, set-up time, country, language, name and the statistics choice live in the
  // synced settings; their copies in the profile are what the administrators' totals are
  // built from. Runs only after the first sync, so an empty device never overwrites them.
  const firstSync = !user ? 'idle' : first.id === user.id ? first.value : 'pending'
  useEffect(() => {
    if (!client || !userId || !profile || profile.id !== userId || suspended || firstSync !== 'done' || choice) return undefined
    const patch = profileDiff(profile, profileFromSettings(local().settings))
    if (!patch) return undefined
    const key = `${userId}:${JSON.stringify(patch)}`
    if (profileSent.current === key) return undefined // already asked for exactly this; do not loop
    const timer = setTimeout(async () => {
      const u = userRef.current
      if (!u || u.id !== userId || offline()) return
      profileSent.current = key
      try {
        const p = await api.updateProfile(client, userId, patch)
        if (p && userRef.current && userRef.current.id === userId) setProfile(p)
      } catch (e) {
        if (toCloudError(e).network) profileSent.current = '' // not received: the next change, or the next visit, sends it
      }
    }, PROFILE_DELAY)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, userId, profile, suspended, firstSync, choice, store.tick])

  // ----- presence: an anonymous "someone has the workspace open" signal -----
  // Sent only while the page is visible, the learner did something in the last five
  // minutes, and the statistics choice is on. One timer per tab, so at most one request
  // per interval; the interval is the one the server answers with; errors double the wait.
  const analyticsOn = analyticsAllowed(store.s.settings)
  // What the server holds for this account. While it still says "opted out", it answers
  // every heartbeat with "skipped"; the effect below starts afresh when it changes.
  const serverOptOut = !!(profile && profile.analytics_opt_out)
  const endPresence = (how) => {
    const st = beat.current
    if (!st.reported) return
    st.reported = false
    const id = presenceSession()
    if (how === 'leaving') {
      // The page is going away: an ordinary request would be cancelled, a keepalive one is not.
      try {
        fetch(`${SUPABASE_URL}/rest/v1/rpc/end_session`, {
          method: 'POST', keepalive: true,
          headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${tokenRef.current || SUPABASE_ANON_KEY}` },
          body: JSON.stringify({ p_session: id }),
        }).catch(() => {})
      } catch (e) { /* best effort */ }
      return undefined
    }
    const c = clientRef.current
    return c ? api.endSession(c, id).catch(() => {}) : undefined
  }
  useEffect(() => {
    if (!client) return undefined
    const st = beat.current
    if (!analyticsOn) { endPresence('off'); return undefined }
    // Another person, a changed choice or a fresh client: waits earned by earlier refusals
    // and errors no longer apply. lastSent is kept, so the one-per-interval rule still holds.
    st.fails = 0
    let gone = false
    const wait = () => Math.min(st.interval * 2 ** st.fails, BEAT_MAX) * 1000
    const later = (ms) => { clearTimeout(st.timer); st.timer = gone ? null : setTimeout(tick, Math.max(250, ms)) }
    async function tick() {
      st.timer = null
      if (gone || st.busy) return
      const now = Date.now()
      const due = st.lastSent + wait() - now
      if (due > 0) { later(due); return }
      // Hidden, idle or offline: no timer is kept. The next key press, pointer move or
      // return to the tab calls tick() again.
      if (document.visibilityState !== 'visible' || now - activityRef.current > ACTIVE_WITHIN || offline()) return
      st.lastSent = now // counted even if the request fails
      st.busy = true
      try {
        const r = await api.heartbeat(client, presenceSession())
        st.reported = true
        st.fails = isObj(r) && r.skipped ? 4 : 0 // the account is opted out on the server: ask again much later
        const n = Number(isObj(r) ? r.interval : 0)
        if (Number.isFinite(n) && n > 0) st.interval = Math.max(BEAT_MIN, Math.min(BEAT_MAX, Math.round(n)))
      } catch (e) {
        st.fails = Math.min(st.fails + 1, 5)
      } finally {
        st.busy = false
      }
      // This effect was replaced while the request was in flight: hand over to the new one.
      if (gone) { if (st.kick && st.kick !== tick) st.kick(); return }
      later(wait())
    }
    st.kick = tick
    const active = () => { activityRef.current = Date.now(); if (!st.timer && !st.busy) tick() }
    const onVisibility = () => { if (document.visibilityState === 'visible') active() }
    const onLeave = () => endPresence('leaving')
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart']
    events.forEach((ev) => window.addEventListener(ev, active, { passive: true, capture: true }))
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('online', active)
    window.addEventListener('pagehide', onLeave)
    tick()
    return () => {
      gone = true
      clearTimeout(st.timer)
      st.timer = null
      events.forEach((ev) => window.removeEventListener(ev, active, { capture: true }))
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('online', active)
      window.removeEventListener('pagehide', onLeave)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, analyticsOn, userId, serverOptOut])

  // ----- published corrections: kept in memory, never written into the learner's state -----
  const reloadPatches = useCallback(async () => {
    const c = clientRef.current
    if (!c) return { ok: false, error: 'The account service is not loaded yet.' }
    try {
      const rows = await api.publishedPatches(c)
      setPatches(Array.isArray(rows) ? rows : [])
      setPatchesStatus('loaded')
      return { ok: true }
    } catch (e) {
      setPatchesStatus('error')
      return { ok: false, error: toCloudError(e).message }
    }
  }, [])
  useEffect(() => { if (client) reloadPatches() }, [client, reloadPatches])

  const overlay = useMemo(() => {
    const words = new Map()
    const families = new Map()
    for (const p of patches) { // newest first: the first value seen for a field is the current one
      if (!p || (p.kind !== 'edit' && p.kind !== 'translation')) continue
      const fields = p.patch && typeof p.patch === 'object' ? p.patch.fields : null
      if (!fields || typeof fields !== 'object' || Array.isArray(fields)) continue
      const map = p.word_key ? words : families
      const key = p.word_key || p.family_id
      if (!key) continue
      const cur = map.get(key) || {}
      for (const [f, v] of Object.entries(fields)) {
        const group = v && typeof v === 'object' && !Array.isArray(v)
        // a group such as "ex" is merged key by key, so two patches can each correct one example
        if (group && (!(f in cur) || (cur[f] && typeof cur[f] === 'object' && !Array.isArray(cur[f])))) cur[f] = { ...v, ...(cur[f] || {}) }
        else if (!(f in cur)) cur[f] = v
      }
      map.set(key, cur)
    }
    return { words, families }
  }, [patches])
  const patchFor = useCallback((wordKey) => overlay.words.get(wordKey) || null, [overlay])
  const familyPatchFor = useCallback((famId) => overlay.families.get(famId) || null, [overlay])

  // ----- authentication -----
  const withClient = async (fn) => {
    const c = clientRef.current
    if (!c) return { ok: false, error: offline() ? 'You are offline. Connect to the internet and try again.' : 'The account service is still loading. Try again in a moment.' }
    try { return await fn(c) } catch (e) { return { ok: false, error: toCloudError(e).message } }
  }

  // Starts the redirect to Google or Microsoft. On success the browser leaves this page;
  // it comes back to the workspace address with a one-time code (see takeAuthReturn).
  const signInWith = useCallback(async (providerId) => {
    const p = AUTH_PROVIDERS.find((x) => x.id === providerId) ? KNOWN_PROVIDERS[providerId] : null
    if (!p) return { ok: false, error: 'This way of signing in is not offered on this site.' }
    if (offline()) return { ok: false, error: 'You are offline. Connect to the internet, then sign in.' }
    let c = clientRef.current
    try {
      if (!c) c = await loadClient()
      // Ask the sign-in service first whether this provider is switched on, so a site that
      // is not fully set up answers here instead of on a page of the sign-in service.
      const settings = await fetchAuthSettings(2500)
      if (settings && settings.external[p.id] === false) return { ok: false, error: `Signing in with ${p.name} is not switched on for this site yet. The site operator has to finish the set-up.` }
      // The learning state is written to this browser before the page is left.
      try { storeRef.current.flush() } catch (e) { /* the store also saves on page hide */ }
      const options = { redirectTo: redirectUrl() }
      if (p.scopes) options.scopes = p.scopes
      const { error: err } = await c.auth.signInWithOAuth({ provider: p.id, options })
      if (err) throw err
      setNotice('')
      return { ok: true }
    } catch (e) {
      if (!c) clientPromise = null
      return { ok: false, error: isNetworkError(e) ? 'The sign-in service could not be reached. Check your internet connection and try again.' : explainError(e) }
    }
  }, [])

  // Signs out this device only. The progress stays on the device.
  const signOut = useCallback(() => withClient(async (c) => {
    if (userRef.current && linked(userRef.current) && dirty() && !offline() && !choiceRef.current && !suspendedRef.current) await runRef.current()
    if (!offline()) await endPresence('signout') // while the session can still say whose it was
    const { error: err } = await c.auth.signOut({ scope: 'local' })
    if (err) {
      // The library removes this device's session before it tells the server, so an error here
      // usually means only that the server could not be told (offline). Fail only when the
      // session is really still present.
      let still = true
      try { const { data } = await c.auth.getSession(); still = !!(data && data.session) } catch (e) { /* keep the error */ }
      if (still) throw err
    }
    clearTimeout(pushTimer.current)
    pushTimer.current = null
    presenceSession(true) // the guest visit that follows is a new, unrelated session
    tokenRef.current = ''
    setUser(null)
    return { ok: true }
  }), []) // eslint-disable-line react-hooks/exhaustive-deps

  // ----- account -----
  const refreshProfile = useCallback(() => withClient(async (c) => {
    const u = userRef.current
    if (!u) return { ok: false, error: 'You are not signed in.' }
    try {
      const p = await api.profile(c, u.id)
      setProfile(p || null)
      setProfileStatus('ready')
      return { ok: true, profile: p || null }
    } catch (e) {
      setProfileStatus((old) => (old === 'ready' ? old : 'error'))
      throw e
    }
  }), []) // eslint-disable-line react-hooks/exhaustive-deps

  // fields: any of display_name, preferred_language, native_language, country, analytics_opt_out,
  // objectives, proficiency, prior_ielts, target_band, ielts_module, daily_minutes, deadline,
  // onboarding_completed_at. Role, status and the provider are the server's and are ignored here.
  const updateProfile = useCallback((fields) => withClient(async (c) => {
    const u = userRef.current
    if (!u) return { ok: false, error: 'You are not signed in.' }
    const clean = cleanProfilePatch(fields)
    if (!Object.keys(clean).length) return { ok: true, profile: null }
    const p = await api.updateProfile(c, u.id, clean)
    if (!p) return { ok: false, error: 'Your profile could not be found on the server. Sign out and in again; if it stays missing, contact the site operator.' }
    setProfile(p)
    setProfileStatus('ready')
    return { ok: true, profile: p }
  }), []) // eslint-disable-line react-hooks/exhaustive-deps

  // Reset on this device, mark the time so other devices cannot bring old progress back, then sync.
  const resetProgress = useCallback(async () => {
    const { act } = storeRef.current
    act.resetProgress()
    act.setSetting({ progressResetAt: Date.now() })
    if (!userRef.current) return { ok: true, synced: false }
    const r = await runRef.current()
    return { ok: true, synced: !!r.ok && !r.queued, error: r.ok ? '' : r.error }
  }, [])

  const deleteAccount = useCallback(({ eraseDevice = false } = {}) => withClient(async (c) => {
    if (!userRef.current) return { ok: false, error: 'You are not signed in.' }
    clearTimeout(pushTimer.current)
    pushTimer.current = null
    await api.deleteAccount(c) // also removes the account's presence, activity and metrics rows
    // The account is gone; closing the local session cannot fail in a way that matters.
    try { await c.auth.signOut({ scope: 'local' }) } catch (e) { /* ignore */ }
    clearMeta()
    metaRef.current = {}
    beat.current.reported = false
    presenceSession(true)
    tokenRef.current = ''
    setLastSync(0)
    setUser(null)
    setProfile(null)
    if (eraseDevice) storeRef.current.act.resetAll()
    return { ok: true }
  }), []) // eslint-disable-line react-hooks/exhaustive-deps

  // ----- error reports -----
  // r: { famId, key?, field?, message, suggestion?, contact? }. Resolves { ok, id } or { ok: false, error, rateLimited, network }.
  const submitReport = useCallback(async (r) => {
    const c = clientRef.current
    if (!c) return { ok: false, network: true, error: offline() ? 'You are offline, so the report was not sent.' : 'The report service is still loading. Try again in a moment.' }
    try {
      const id = await api.submitReport(c, {
        family_id: String(r.famId || '').slice(0, 120),
        word_key: r.key ? String(r.key).slice(0, 160) : null,
        field: r.field ? String(r.field).slice(0, 60) : null,
        message: String(r.message || '').trim().slice(0, 2000),
        suggestion: r.suggestion ? String(r.suggestion).trim().slice(0, 2000) : null,
        contact: r.contact ? String(r.contact).trim().slice(0, 200) : null,
        page: typeof window !== 'undefined' ? String(window.location.hash || '').slice(0, 300) : null,
        content_version: String((CONTENT_VERSION && CONTENT_VERSION.version) || '').slice(0, 60) || null,
      })
      return { ok: true, id: id === null || id === undefined ? null : id }
    } catch (e) {
      const err = toCloudError(e)
      return { ok: false, error: err.message, rateLimited: !!err.rateLimited, network: !!err.network }
    }
  }, [])

  // ----- the learner's answer to "which progress do you keep" -----
  const resolveChoice = async (option) => {
    const c = clientRef.current
    const u = userRef.current
    if (!c || !u || busyRef.current) return
    busyRef.current = true
    setChoiceBusy(option)
    setChoiceError('')
    try {
      const remote = await api.state(c, u.id)
      const hasRemote = !!remote && !!remote.state && typeof remote.state === 'object'
      if (option === 'remote' && !hasRemote) {
        // The account is empty and the learner wants the account's side: start this device afresh.
        storeRef.current.act.resetAll()
        setMeta({ userId: u.id, rev: 0, at: 0, pushedUpdated: -1 })
        againRef.current = true
      } else if (option === 'local' || !hasRemote) {
        await push(c, u, local(), null) // null: overwrite the account's copy on purpose
      } else if (option === 'remote') {
        takeRemote(u, remote)
      } else {
        const merged = mergeStates(local(), remote.state)
        adopt(merged)
        await push(c, u, merged, num(remote.rev))
      }
      choiceRef.current = null
      setChoice(null)
      setStatus('synced')
      setError('')
    } catch (e) {
      setChoiceError(toCloudError(e).message)
    } finally {
      busyRef.current = false
      setChoiceBusy('')
      if (againRef.current) {
        againRef.current = false
        clearTimeout(pushTimer.current)
        pushTimer.current = setTimeout(() => runRef.current(), 500)
      }
    }
  }
  const deferChoice = () => {
    if (!choiceRef.current) return
    const next = { ...choiceRef.current, open: false }
    choiceRef.current = next
    setChoice(next)
    setStatus('error')
    setError('Sync is paused until you choose which progress to keep: this device’s, the account’s, or both.')
  }
  const openChoice = useCallback(() => {
    if (!choiceRef.current) return
    const next = { ...choiceRef.current, open: true }
    choiceRef.current = next
    setChoice(next)
    setStatus('syncing')
  }, [])
  const backupDevice = async () => {
    try {
      const io = await import('./io.js')
      return io.download(`lexivane-backup-${new Date().toISOString().slice(0, 10)}.json`, io.makeBackup(local()), 'application/json')
    } catch (e) { return false }
  }

  const role = profile ? profile.role : ''
  const clearNotice = useCallback(() => setNotice(''), [])
  const value = useMemo(() => ({
    enabled: true,
    ready,
    user,
    profile,
    profileStatus,
    status: user ? status : (status === 'offline' ? 'offline' : 'signed-out'),
    // The database gives a suspended account no staff powers (is_staff() and is_admin() are false).
    isStaff: !suspended && (role === 'editor' || role === 'admin'),
    isAdmin: !suspended && role === 'admin',
    lastSync: user && metaRef.current.userId === user.id ? lastSync : 0,
    error,
    notice,
    clearNotice,
    sizeWarning,
    client,
    providers: AUTH_PROVIDERS,
    firstSync,
    suspended,
    needsChoice: !!choice,
    openChoice,
    contentPatches: patches,
    patchesStatus,
    patchFor,
    familyPatchFor,
    reloadPatches,
    signInWith, signOut,
    syncNow: runSync,
    updateProfile, refreshProfile, resetProgress, deleteAccount, submitReport,
  }), [ready, user, profile, profileStatus, status, role, lastSync, error, notice, clearNotice, sizeWarning, client, firstSync, suspended, choice, openChoice, patches, patchesStatus, patchFor, familyPatchFor, reloadPatches,
    signInWith, signOut, runSync, updateProfile, refreshProfile, resetProgress, deleteAccount, submitReport])

  return (
    <Ctx.Provider value={value}>
      {children}
      {choice && choice.open && user ? <ChoiceDialog choice={choice} busy={choiceBusy} error={choiceError} onChoose={resolveChoice} onLater={deferChoice} onBackup={backupDevice} /> : null}
    </Ctx.Provider>
  )
}
