// Account: optional sign-in with Google or Microsoft, sync status, export, and the two
// destructive actions. An account adds one thing, sync between devices; every learning
// feature works without one. Without a configured server this page only explains that
// everything stays on this device.
import React, { useEffect, useMemo, useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { useCloud, providerName, analyticsAllowed } from '../lib/cloud.jsx'
import { summarize } from '../lib/merge.js'
import { makeBackup } from '../lib/io.js'
import { NATIVE_LANGUAGES } from '../i18n/index.js'
import { fmtDate } from '../lib/util.js'
import { Icon, Field, Modal, Skeleton, Switch, ExportBox, useUI } from '../components/ui.jsx'
import { SignInOptions } from '../components/SignIn.jsx'

const dateTime = (t) => { try { return new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) } catch (e) { return fmtDate(t) } }
const CONFIRM_DELETE = 'delete my account'

// ISO 3166-1 alpha-2 codes. Names come from the browser, so no country list is shipped.
const COUNTRY_CODES = ('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ ' +
  'DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP ' +
  'KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ ' +
  'OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ ' +
  'UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW').split(' ')
function countryOptions() {
  let names = null
  try { names = new Intl.DisplayNames(undefined, { type: 'region' }) } catch (e) { /* codes only */ }
  return COUNTRY_CODES.map((code) => { let name = code; try { name = (names && names.of(code)) || code } catch (e) { /* keep the code */ } return { code, name } })
    .sort((a, b) => a.name.localeCompare(b.name))
}

function DeviceSummary() {
  const { s } = useStore()
  const c = summarize(s)
  return (
    <dl className="kv">
      <dt>Word families started</dt><dd className="mono">{c.families}</dd>
      <dt>Words studied</dt><dd className="mono">{c.words}</dd>
      <dt>Last activity</dt><dd>{c.lastActive ? fmtDate(c.lastActive) : 'None yet'}</dd>
    </dl>
  )
}

// ---------- not configured ----------
function DeviceOnly() {
  const ui = useUI()
  const { storage } = useStore()
  return (
    <div className="page narrow">
      <div className="page-head"><div><h1>Account</h1><p>This copy of Lexivane has no accounts. Everything you do is kept on this device.</p></div></div>
      <div className="card stack">
        <h2>Your progress stays in this browser</h2>
        <p className="muted">Nothing is sent to a server and there is nothing to sign in to. Your progress, notes, bookmarks and own words are saved automatically in this browser{storage === 'unavailable' ? ', but storage is blocked here, so nothing can be kept after you close the page' : ''}. Clearing the browser’s site data removes them.</p>
        <DeviceSummary />
        <p className="muted">To move to another device, or to be safe, make a backup file in Settings and restore it where you need it.</p>
        <div className="row">
          <button className="btn primary" onClick={() => ui.go('prefs', 'data')}><Icon name="download" />Back up or restore my data</button>
        </div>
      </div>
    </div>
  )
}

// ---------- signed out ----------
function SignedOut() {
  const cloud = useCloud()
  const ui = useUI()
  const { storage } = useStore()
  const names = cloud.providers.map((p) => p.name)
  const which = names.length === 2 ? `${names[0]} or ${names[1]}` : names[0] || ''
  return (
    <div className="page narrow">
      <div className="page-head"><div><h1>Account</h1><p>You are learning as a guest. An account is optional.</p></div></div>
      {cloud.status === 'offline' && cloud.error ? <div className="note warn" role="status">{cloud.error}</div> : null}

      <div className="card stack">
        <h2>What an account adds</h2>
        <p className="muted">One thing: sync between your devices. Your progress, notes, bookmarks and own words are kept in step on every device where you sign in. Nothing else changes. Every lesson, review, test and pathway works the same for guests, and nothing is locked.</p>
        {cloud.providers.length ? (
          <div style={{ maxWidth: 360 }}>
            <SignInOptions note="No password to choose and no email to confirm." />
          </div>
        ) : (
          <div className="note warn">No sign-in provider is switched on for this site, so signing in is not available. You can keep learning as a guest.</div>
        )}
        {which ? (
          <p className="small muted">
            Signing in with {which} gives Lexivane your name, your email address and your profile picture, and nothing more: no access to your mailbox, contacts, calendar or files. Lexivane never sends you email. <a href="../privacy/">Privacy policy</a>
          </p>
        ) : null}
      </div>

      <div className="card stack">
        <h2>As a guest</h2>
        <p className="muted">Your progress stays in this browser on this device{storage === 'unavailable' ? ', but storage is blocked here, so nothing can be kept after you close the page' : ''}. It is not sent anywhere, and clearing the browser’s site data removes it. If you sign in later, what you have done here comes with you.</p>
        <DeviceSummary />
        <div className="row">
          <button className="btn" onClick={() => ui.go('prefs', 'data')}><Icon name="download" size={15} />Back up or restore my data</button>
        </div>
      </div>
    </div>
  )
}

// ---------- signed in ----------
const STATUS_TEXT = {
  syncing: { cls: '', text: 'Syncing…' },
  synced: { cls: 'good', text: 'Up to date' },
  offline: { cls: 'warn', text: 'Offline' },
  error: { cls: 'bad', text: 'Sync problem' },
}

function DeleteAccountDialog({ onClose, onDeleted }) {
  const cloud = useCloud()
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const match = typed.trim().toLowerCase() === CONFIRM_DELETE
  const provider = providerName(cloud.user && cloud.user.provider) || 'your sign-in provider'
  const submit = async (e) => {
    if (e) e.preventDefault()
    if (!match || busy) return
    setBusy(true)
    setErr('')
    const r = await cloud.deleteAccount()
    setBusy(false)
    if (!r.ok) setErr(r.error || 'The account could not be deleted.')
    else onDeleted()
  }
  return (
    <Modal narrow title="Delete your account" onClose={onClose} foot={<>
      <button className="btn" onClick={onClose} disabled={busy}>Cancel</button>
      <button className="btn danger" onClick={submit} disabled={!match || busy}>{busy ? 'Deleting…' : 'Delete my account'}</button>
    </>}>
      <form className="stack" onSubmit={submit}>
        <p>This permanently deletes, on the server:</p>
        <ul className="small" style={{ margin: 0, paddingInlineStart: 18 }}>
          <li>your Lexivane account and its link to {provider};</li>
          <li>your profile (display name, picture address, language, country, goals, role);</li>
          <li>the synced copy of your learning progress, and the activity counts kept for your account.</li>
        </ul>
        <p className="small muted">Your {provider} account itself is not touched. Error reports you sent stay with the editors, without your account attached; a reply address you typed into a report stays with that report. The progress on this device is not touched: you can keep learning as a guest, and you will be asked separately whether to erase it.</p>
        <div className="field">
          <label htmlFor="da-confirm">Type “{CONFIRM_DELETE}” to confirm</label>
          <input id="da-confirm" className="input" autoComplete="off" autoCapitalize="none" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />
        </div>
        {err ? <div className="note bad" role="alert">{err}</div> : null}
      </form>
    </Modal>
  )
}

function Avatar({ url, name }) {
  const [broken, setBroken] = useState(false)
  const size = 48
  const box = { width: size, height: size, borderRadius: '50%', flex: 'none', background: 'var(--surface-2)', border: '1px solid var(--line)', display: 'grid', placeItems: 'center', overflow: 'hidden', color: 'var(--ink-2)', fontWeight: 600 }
  if (url && !broken) {
    // The picture is loaded from the provider's own address, without a referrer.
    return <span style={box}><img src={url} alt="" width={size} height={size} referrerPolicy="no-referrer" loading="lazy" onError={() => setBroken(true)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /></span>
  }
  const letter = String(name || '').trim().charAt(0).toUpperCase()
  return <span style={box} aria-hidden="true">{letter || <Icon name="user" size={20} />}</span>
}

function SignedIn({ onDeleted }) {
  const cloud = useCloud()
  const { s, act } = useStore()
  const ui = useUI()
  const p = cloud.profile
  const u = cloud.user
  const has = (col) => !!p && col in p // columns of the second migration may be missing on an older database
  const savedName = (p && p.display_name) || s.settings.name || ''
  const savedLang = s.settings.nativeLang || (p && (p.preferred_language || p.native_language)) || ''
  const savedCountry = String(s.settings.country || (p && p.country) || '').toUpperCase()
  const [name, setName] = useState(savedName)
  const [lang, setLang] = useState(savedLang)
  const [country, setCountry] = useState(savedCountry)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState(null)
  const [box, setBox] = useState(null)
  const [del, setDel] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const countries = useMemo(countryOptions, [])

  // The profile arrives a moment after sign-in: fill the form once it is there.
  const profileId = p ? p.id : ''
  useEffect(() => {
    setName(savedName)
    setLang(savedLang)
    setCountry(savedCountry)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId])

  const suspended = cloud.suspended
  const changed = !!p && (name.trim() !== savedName || lang !== savedLang || country !== savedCountry)
  const save = async (e) => {
    e.preventDefault()
    if (!changed || saving) return
    setSaving(true)
    // The settings are the source: they sync between devices, and the profile mirrors them.
    const next = { nativeLang: lang, country }
    if (name.trim()) next.name = name.trim().slice(0, 80)
    else if (s.settings.name) next.name = ''
    act.setSetting(next)
    const fields = { display_name: name, native_language: lang }
    if (has('preferred_language')) fields.preferred_language = lang
    if (has('country')) fields.country = country
    const r = await cloud.updateProfile(fields)
    setSaving(false)
    setMsg(r.ok ? { tone: 'good', text: 'Profile saved.' } : { tone: 'bad', text: `Saved on this device, but not in your account. ${r.error}` })
  }
  const syncNow = async () => {
    setSyncing(true)
    const r = await cloud.syncNow()
    setSyncing(false)
    if (!r.ok) ui.toast(r.error || 'Sync did not finish.')
    else if (!r.queued) ui.toast('Synced.')
  }
  const copyId = async () => {
    try { await navigator.clipboard.writeText(u.id); ui.toast('Account ID copied.') } catch (e) { ui.toast('Copy was blocked. Select the ID and copy it by hand.') }
  }
  const signOut = async () => {
    const r = await cloud.signOut()
    if (!r.ok) setMsg({ tone: 'bad', text: `You are still signed in. ${r.error}` })
    else ui.toast('Signed out. Your progress is still on this device.')
  }
  const reset = () => ui.confirm({
    title: 'Reset learning progress?', danger: true, yes: 'Reset progress',
    body: suspended
      ? 'This deletes your revision schedule, daily activity history, streaks, the mistake list and the assessment result on this device. The account is suspended, so the copy in the account does not change. Your own words, notes, bookmarks and settings are kept. It cannot be undone, so export your data first if you may want it back.'
      : 'This deletes your revision schedule, daily activity history, streaks, the mistake list and the assessment result, on this device and in your account. Your other signed-in devices follow the next time they sync. Your own words, notes, bookmarks and settings are kept. It cannot be undone, so export your data first if you may want it back.',
    onYes: async () => {
      const r = await cloud.resetProgress()
      setMsg(r.synced ? { tone: 'good', text: 'Learning progress was reset here and in your account.' }
        : { tone: 'warn', text: `Learning progress was reset on this device. ${suspended ? 'The account’s copy was not changed.' : `The account will follow at the next sync.${r.error ? ` ${r.error}` : ''}`}` })
    },
  })
  const setAnalytics = (on) => act.setSetting({ privacy: { ...(s.settings.privacy || {}), analytics: on } })

  const st = suspended ? { cls: 'warn', text: 'Paused: account suspended' }
    : cloud.needsChoice ? { cls: 'warn', text: 'Waiting for your choice' } : (STATUS_TEXT[cloud.status] || STATUS_TEXT.synced)
  const role = p && p.role !== 'learner' ? p.role : ''
  const provider = providerName((p && p.auth_provider) || u.provider)
  const shownName = savedName || u.name || 'No name set'
  return (
    <div className="page narrow">
      <div className="page-head"><div><h1>Account</h1><p>Your sign-in, sync between devices, and your data.</p></div></div>
      {suspended ? (
        <div className="note warn stack-s" role="alert">
          <strong>This account is suspended.</strong>
          <span>{p.status_reason ? `Reason given: ${p.status_reason}` : 'No reason was recorded.'}{p.status_changed_at ? ` (${fmtDate(new Date(p.status_changed_at).getTime())})` : ''}</span>
          <span>What still works: learning on this device, reading what the account holds, exporting your data, and deleting the account. What does not: changes are not saved to the account, so they do not reach your other devices, and reports cannot be sent while signed in. To ask about the suspension, contact the site operator and give the account ID below.</span>
        </div>
      ) : null}
      {cloud.notice ? (
        <div className="note bad row between" role="alert">
          <span className="grow">{cloud.notice} You are still signed in on this device.</span>
          <button className="btn sm ghost" onClick={cloud.clearNotice}>Dismiss</button>
        </div>
      ) : null}
      {msg ? <div className={`note ${msg.tone}`} role="status">{msg.text}</div> : null}

      <form className="card stack" onSubmit={save}>
        <div className="row nowrap" style={{ gap: 12 }}>
          <Avatar url={(p && p.avatar_url) || u.avatarUrl} name={shownName} />
          <div className="grow">
            <h2>{shownName}</h2>
            <div className="small muted">{provider ? `Signed in with ${provider}` : 'Signed in'}{role ? <> · <span className="pill accent">{role === 'admin' ? 'Administrator' : 'Editor'}</span></> : null}</div>
          </div>
        </div>
        <dl className="kv">
          <dt>Email</dt>
          <dd>{u.email || 'Not supplied by the provider'}<div className="tiny faint">Only you see this. It is kept by the sign-in service and is never shown to editors or administrators.</div></dd>
          <dt>Sign-in provider</dt><dd>{provider || 'Unknown'}</dd>
          <dt>Member since</dt><dd>{p && p.created_at ? fmtDate(new Date(p.created_at).getTime()) : p ? 'Unknown' : <Skeleton w={90} h={14} />}</dd>
          <dt>Last sync</dt><dd>{cloud.lastSync ? dateTime(cloud.lastSync) : 'Not yet on this device'}</dd>
          <dt>Account ID</dt>
          <dd className="row" style={{ gap: 6 }}><span className="mono small" style={{ wordBreak: 'break-all' }}>{u.id}</span><button type="button" className="btn sm ghost icon" onClick={copyId} aria-label="Copy the account ID"><Icon name="copy" size={14} /></button></dd>
        </dl>
        {p ? (
          <>
            <div className="grid g2">
              <Field label="Display name" id="pf-name" help="Optional. Up to 80 characters. Used to greet you; administrators see it in the account list.">
                <input id="pf-name" className="input" value={name} maxLength={80} autoComplete="nickname" onChange={(e) => { setName(e.target.value); setMsg(null) }} />
              </Field>
              <Field label="Preferred language" id="pf-lang" help="Optional. Your first language. Meanings are shown in it where a translation exists.">
                <select id="pf-lang" className="select" value={lang} onChange={(e) => { setLang(e.target.value); setMsg(null) }}>
                  <option value="">Not set</option>
                  {NATIVE_LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.name}{l.native ? ` (${l.native})` : ''}</option>)}
                  {lang && !NATIVE_LANGUAGES.some((l) => l.id === lang) ? <option value={lang}>{lang}</option> : null}
                </select>
              </Field>
              <Field label="Country (optional)" id="pf-country" help="Optional. Administrators can see it on your account record. Leave it empty if you prefer.">
                <select id="pf-country" className="select" value={country} onChange={(e) => { setCountry(e.target.value); setMsg(null) }}>
                  <option value="">Not given</option>
                  {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                  {country && !COUNTRY_CODES.includes(country) ? <option value={country}>{country}</option> : null}
                </select>
              </Field>
            </div>
            <div className="row">
              <button className="btn primary" type="submit" disabled={!changed || saving}>{saving ? 'Saving…' : 'Save profile'}</button>
              {suspended ? <span className="small muted">While the account is suspended, changes may be kept on this device only.</span> : null}
            </div>
          </>
        ) : (
          <div className="stack-s" aria-busy="true"><Skeleton h={32} /><span className="small muted">{cloud.profileStatus === 'error' ? 'Your profile could not be loaded. Check your connection and press Sync now.' : 'Loading your profile.'}</span></div>
        )}
      </form>

      <div className="card stack">
        <div className="row between">
          <h2>Sync</h2>
          <span className={`pill ${st.cls}`} role="status">{st.text}</span>
        </div>
        <dl className="kv">
          <dt>Last sync</dt><dd>{cloud.lastSync ? dateTime(cloud.lastSync) : 'Not yet on this device'}</dd>
          <dt>On this device</dt><dd><DeviceLine /></dd>
        </dl>
        {cloud.needsChoice ? (
          <div className="note warn row between">
            <span className="grow">This device already holds progress of its own. Sync is paused until you choose what to keep.</span>
            <button className="btn sm" onClick={cloud.openChoice}>Choose now</button>
          </div>
        ) : null}
        {!cloud.needsChoice && !suspended && cloud.status === 'error' && cloud.error ? <div className="note bad" role="alert">{cloud.error}</div> : null}
        {cloud.status === 'offline' ? <div className="note warn">You are offline, or the server cannot be reached. Everything is saved on this device and is sent when the connection returns.</div> : null}
        {cloud.sizeWarning ? <div className="note warn">{cloud.sizeWarning}</div> : null}
        <div className="row">
          <button className="btn" onClick={syncNow} disabled={syncing || cloud.needsChoice}><Icon name="review" size={15} />{syncing ? 'Syncing…' : 'Sync now'}</button>
          <span className="small muted">{suspended ? 'Sync can still read what the account holds. It cannot save to it.' : 'Changes are sent a few seconds after you make them. Learning never waits for the network.'}</span>
        </div>
      </div>

      <div className="card stack">
        <h2>Your data</h2>
        <p className="small muted">The export is one file with everything Lexivane keeps for you: progress, notes, bookmarks, your own words and settings. It is the same backup file that Settings makes and restores.</p>
        <div className="row">
          <button className="btn" onClick={() => setBox({ title: 'Export my data', filename: `lexivane-backup-${new Date().toISOString().slice(0, 10)}.json`, mime: 'application/json', text: makeBackup(s) })}><Icon name="download" />Export my data</button>
          <button className="btn" onClick={signOut}><Icon name="logout" size={15} />Sign out</button>
        </div>
        <p className="tiny faint">Signing out keeps your progress on this device. It signs out this browser only.</p>
        <div style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }} className="stack-s">
          <Switch id="pf-analytics" checked={analyticsAllowed(s.settings)} onChange={setAnalytics} label="Count my activity in the site’s usage statistics" />
          <p className="small muted">When this is on, the workspace tells the server about once a minute that it is open, and your goals and activity totals are included in the site’s overall figures. No page addresses, no notes and nothing you type are part of it. When it is off, none of that is sent or counted, and what the server had already counted for this account (its open-workspace records, active days and learning totals) is deleted.</p>
        </div>
      </div>

      <div className="card stack">
        <h2>Danger zone</h2>
        <div className="row between">
          <div className="grow"><strong>Reset learning progress</strong><div className="small muted">Start the revision schedule from zero, here and in your account. Your own words, notes and bookmarks are kept.</div></div>
          <button className="btn danger" onClick={reset}>Reset progress</button>
        </div>
        <div className="row between" style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
          <div className="grow"><strong>Delete account</strong><div className="small muted">Remove your account and the synced copy of your progress from the server. This device keeps its copy.</div></div>
          <button className="btn danger" onClick={() => setDel(true)}>Delete account</button>
        </div>
      </div>

      {box ? <ExportBox {...box} onClose={() => setBox(null)} /> : null}
      {del ? <DeleteAccountDialog onClose={() => setDel(false)} onDeleted={() => { setDel(false); onDeleted() }} /> : null}
    </div>
  )
}

function DeviceLine() {
  const { s } = useStore()
  const c = summarize(s)
  return <>{c.families} families started, {c.words} words studied{c.lastActive ? `, last activity ${fmtDate(c.lastActive)}` : ''}</>
}

// Shown once, right after the account was deleted: the device still has its copy.
function AfterDelete({ onDone }) {
  const { act } = useStore()
  const ui = useUI()
  const erase = () => ui.confirm({
    title: 'Erase this device too?', danger: true, yes: 'Erase this device',
    body: 'This deletes everything Lexivane stores in this browser: learning progress, notes, bookmarks, your own and imported words, writing drafts, saved reports and settings. The account is already gone, so there will be no copy anywhere. It cannot be undone.',
    onYes: () => { act.resetAll(); onDone() },
  })
  return (
    <div className="card stack" role="status">
      <h2>Your account was deleted</h2>
      <p className="muted">The server no longer has your account or your synced progress. This device still has its own copy, so you can keep learning as a guest.</p>
      <DeviceSummary />
      <div className="row">
        <button className="btn" onClick={onDone}>Keep learning on this device</button>
        <button className="btn danger" onClick={erase}>Erase this device too</button>
      </div>
    </div>
  )
}

export default function Account() {
  const cloud = useCloud()
  const [deleted, setDeleted] = useState(false)

  if (!cloud.enabled) return <DeviceOnly />
  if (!cloud.ready) {
    return <div className="page narrow" aria-busy="true"><Skeleton w={180} h={24} /><Skeleton h={220} /></div>
  }
  if (cloud.user) return <SignedIn onDeleted={() => setDeleted(true)} />
  if (deleted) {
    return (
      <div className="page narrow">
        <div className="page-head"><div><h1>Account</h1></div></div>
        <AfterDelete onDone={() => setDeleted(false)} />
      </div>
    )
  }
  return <SignedOut />
}
