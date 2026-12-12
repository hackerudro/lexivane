import React, { useEffect, useRef, useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { LISTS, LEVELS } from '../lib/data.js'
import { PRESETS } from '../lib/stats.js'
import { DEFAULT_INTERVALS, INTENSITY } from '../lib/srs.js'
import { voices, speak, ttsSupported } from '../lib/tts.js'
import { makeBackup, isBackup, jsonToFamilies, csvToFamilies, familiesToCSV, readFile, CSV_TEMPLATE } from '../lib/io.js'
import { fmtDate, humanInterval, MIN } from '../lib/util.js'
import { Icon, Field, Switch, Modal, ExportBox, useUI } from '../components/ui.jsx'
import { useCloud } from '../lib/cloud.jsx'
import { CONTENT_VERSION } from '../lib/data.js'
import { UI_LOCALES, NATIVE_LANGUAGES, selectableLocales, translationFor } from '../i18n/index.js'
import { OBJECTIVE, pathwayFor, deadlineTime } from '../lib/pathway.js'
import { REPO_URL, SUPPORT_LINKS } from '../lib/config.js'
import Onboarding from './Onboarding.jsx'

const NO_DEADLINE = { kind: 'none', days: null, date: '' }

const fmtIv = (m) => (m % 1440 === 0 ? `${m / 1440}d` : m % 60 === 0 ? `${m / 60}h` : `${m}m`)
function parseIv(text) {
  const out = []
  for (const tok of text.split(/[,\s]+/).filter(Boolean)) {
    const m = /^(\d+(?:\.\d+)?)(m|h|d)$/i.exec(tok)
    if (!m) return null
    out.push(Math.round(Number(m[1]) * { m: 1, h: 60, d: 1440 }[m[2].toLowerCase()]))
  }
  return out.length >= 3 && out.every((v, i) => v > 0 && (i === 0 || v > out[i - 1])) ? out : null
}

export default function Settings({ stats, param }) {
  const { s, index, act, storage } = useStore()
  const ui = useUI()
  const cloud = useCloud()
  const tr = translationFor(s.settings.nativeLang)
  const langName = (NATIVE_LANGUAGES.find((l) => l.id === s.settings.nativeLang) || {}).name
  useEffect(() => { if (param === 'data' || param === 'privacy') { const el = document.getElementById(param); if (el) el.scrollIntoView({ block: 'start' }) } }, [param])
  const goals = s.settings.goals
  const privacy = s.settings.privacy || { analytics: true }
  const rem = s.settings.reminders || { inApp: true, browser: false, time: '19:00' }
  const canNotify = typeof Notification !== 'undefined'
  const setReminders = (patch) => act.setSetting({ reminders: { ...rem, ...patch } })
  const askNotify = async (on) => {
    if (!on) return setReminders({ browser: false })
    if (!canNotify) return ui.toast('This browser does not support notifications.')
    let perm = Notification.permission
    if (perm === 'default') { try { perm = await Notification.requestPermission() } catch (e) { perm = 'denied' } }
    if (perm === 'granted') setReminders({ browser: true })
    else ui.toast('Notifications are blocked for this site. Allow them in the browser\'s site settings, then try again.')
  }
  const plan = s.settings.plan
  const [iv, setIv] = useState(s.settings.intervals.map(fmtIv).join(', '))
  const [ivErr, setIvErr] = useState('')
  const [box, setBox] = useState(null)
  const [paste, setPaste] = useState(null) // { kind: 'restore' | 'import', text }
  const [msg, setMsg] = useState(null)
  const fileRestore = useRef(null)
  const fileImport = useRef(null)
  const vlist = voices()
  const c = stats.completion

  const doRestore = (text) => {
    try {
      const data = JSON.parse(text)
      if (!isBackup(data)) throw new Error('This is not a Lexivane backup file.')
      ui.confirm({
        title: 'Restore this backup?', danger: true, yes: 'Replace my data',
        body: `Backup from ${fmtDate(new Date(data.exported).getTime())} with ${Object.keys(data.state.words || {}).length} studied words. Everything currently on this device will be replaced.`,
        onYes: () => { act.restore(data.state); setMsg({ tone: 'good', text: 'Backup restored.' }); setPaste(null) },
      })
    } catch (e) {
      setMsg({ tone: 'bad', text: `Restore failed. ${e.message}` })
    }
  }
  const doImport = (text, name = '') => {
    try {
      const trimmed = text.trim()
      const isJson = name.toLowerCase().endsWith('.json') || trimmed.startsWith('[') || trimmed.startsWith('{')
      if (isJson && isBackup(JSON.parse(trimmed))) return doRestore(trimmed)
      const { families, skipped } = isJson ? jsonToFamilies(trimmed) : csvToFamilies(trimmed)
      if (!families.length) throw new Error('No word families were found in the file.')
      const words = families.reduce((a, f) => a + f.members.length, 0)
      const { added, updated } = act.importFamilies(families)
      setMsg({ tone: 'good', text: `Imported ${words} words in ${families.length} families (${added} new, ${updated} updated${skipped ? `, ${skipped} rows skipped` : ''}). They are in “My vocabulary”.` })
      setPaste(null)
    } catch (e) {
      setMsg({ tone: 'bad', text: `Import failed. ${e.message}` })
    }
  }
  const onFile = async (e, fn) => {
    const file = e.target.files && e.target.files[0]
    e.target.value = ''
    if (!file) return
    try { fn(await readFile(file), file.name) } catch (err) { setMsg({ tone: 'bad', text: err.message }) }
  }

  // #prefs-goals opens the goal questions again, with the current answers filled in.
  if (param === 'goals') return <Onboarding edit onClose={(saved) => { if (saved) ui.toast('Your goals and plan were updated.'); ui.go('prefs') }} />

  return (
    <div className="page">
      <div className="page-head"><div><h1>Settings</h1><p>Your profile, goals, daily plan, reminders, privacy and data.</p></div></div>
      {msg ? <div className={`note ${msg.tone}`} role="status">{msg.text}</div> : null}

      <div className="card stack">
        <h2>Profile and language</h2>
        <div className="grid g3">
          <Field label="Name (optional)" id="pf-name" help="Used for the greeting on your home page."><input id="pf-name" className="input" maxLength={40} value={s.settings.name || ''} onChange={(e) => act.setSetting({ name: e.target.value })} autoComplete="given-name" /></Field>
          <Field label="Interface language" id="pf-ui" help={`Planned, not yet available: ${UI_LOCALES.filter((l) => l.status === 'planned').map((l) => l.name).join(', ')}. A language is offered only when its translation is complete.`}>
            <select id="pf-ui" className="select" value={s.settings.uiLocale || 'en'} onChange={(e) => act.setSetting({ uiLocale: e.target.value })}>{selectableLocales().map((l) => <option key={l.id} value={l.id}>{l.native}</option>)}</select>
          </Field>
          <Field label="Your first language (optional)" id="pf-lang" help={!s.settings.nativeLang ? 'Meanings in your own language are shown when they exist.' : tr ? `${langName} meanings are available. They are machine-checked and not yet verified by a human editor.` : 'No meanings in this language yet. Your choice is kept for when they are published.'}>
            <select id="pf-lang" className="select" value={s.settings.nativeLang || ''} onChange={(e) => act.setSetting({ nativeLang: e.target.value, showBengali: !!translationFor(e.target.value) })}><option value="">Not set</option>{NATIVE_LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.name}{l.native ? ` · ${l.native}` : ''}</option>)}</select>
          </Field>
        </div>
        <div className="grid g3">
          <Field label="Country or region (optional)" id="pf-country" help={cloud.user ? 'Saved with your profile. It is never shown to other learners.' : 'Stays on this device.'}><input id="pf-country" className="input" maxLength={56} value={s.settings.country || ''} onChange={(e) => act.setSetting({ country: e.target.value })} autoComplete="country-name" /></Field>
        </div>
        {cloud.enabled ? <div className="row"><button className="btn sm" onClick={() => ui.go('account')}><Icon name="user" size={15} />{cloud.user ? 'Account and sync' : 'Sign in to sync between devices'}</button></div> : null}
      </div>

      <div className="card stack" id="goals">
        <h2>Learning goals</h2>
        {goals ? (
          <>
            {goals.derived ? <div className="note">These goals were worked out from the plan you already had. Check that they still describe what you want.</div> : null}
            <dl className="kv">
              <dt>Goals</dt><dd>{goals.objectives.length ? goals.objectives.map((id) => (OBJECTIVE[id] || {}).name || id).join(', ') : 'Not chosen'}</dd>
              <dt>Pathway</dt><dd>{pathwayFor(goals).label}</dd>
              <dt>Current level</dt><dd>{goals.proficiency === 'unsure' ? 'Not sure' : goals.proficiency === 'beginner' ? 'Complete beginner' : goals.proficiency} <span className="muted">(your own estimate)</span></dd>
              <dt>Each day</dt><dd>{goals.dailyMinutes} minutes</dd>
              <dt>Target date</dt><dd>{deadlineTime(goals) ? fmtDate(deadlineTime(goals)) : 'No deadline'}</dd>
            </dl>
            <div className="row"><button className="btn primary" onClick={() => ui.go('prefs', 'goals')}>Change my goals</button><button className="btn" onClick={() => ui.go('roadmap')}>Open my roadmap</button></div>
          </>
        ) : (
          <>
            <p className="muted small">You have not set learning goals. A few questions about your purpose, level, time and date produce a pathway and a dated roadmap. Everything stays open without them.</p>
            <div className="row"><button className="btn primary" onClick={() => ui.go('prefs', 'goals')}>Set my goals</button></div>
          </>
        )}
      </div>

      <div className="card stack">
        <h2>Daily plan</h2>
        <p className="muted small">The numbers behind your day. They are set from your goals, and you can adjust each one here.</p>
        <div className="grid g3">
          <Field label="Current level (start from)" id="p-prof" help="Your own estimate. The placement test can suggest one."><select id="p-prof" className="select" value={plan.proficiency} onChange={(e) => { act.setPlan({ proficiency: e.target.value }); if (goals) act.setGoals({ proficiency: e.target.value }) }}>{LEVELS.map((l) => <option key={l} value={l}>{l}{l === 'B1' ? ' intermediate' : l === 'B2' ? ' upper-intermediate' : l === 'C1' ? ' advanced' : ''}</option>)}</select></Field>
          <Field label="Daily study time (minutes)" id="p-min"><input id="p-min" className="input" type="number" min="5" max="300" value={plan.dailyMinutes} onChange={(e) => { const v = Math.max(5, Math.min(300, Number(e.target.value) || 5)); act.setPlan({ dailyMinutes: v }); if (goals) act.setGoals({ dailyMinutes: v }) }} /></Field>
          <Field label="Target number of word families" id="p-target" help={`The library has ${index.families.length} families now. Import more to raise the ceiling.`}><input id="p-target" className="input" type="number" min="10" max="5000" value={plan.targetFamilies} onChange={(e) => act.setPlan({ targetFamilies: Math.max(1, Math.min(5000, Number(e.target.value) || 1)) })} /></Field>
          <Field label="Deadline (optional)" id="p-dead"><input id="p-dead" className="input" type="date" value={plan.deadline} onChange={(e) => { act.setPlan({ deadline: e.target.value }); if (goals) act.setGoals({ deadline: e.target.value ? { kind: 'date', days: null, date: e.target.value } : NO_DEADLINE }) }} /></Field>
          <Field label="Review intensity" id="p-int" help={INTENSITY[plan.intensity].note}><select id="p-int" className="select" value={plan.intensity} onChange={(e) => act.setPlan({ intensity: e.target.value })}>{Object.entries(INTENSITY).map(([k, v]) => <option key={k} value={k}>{v.name}</option>)}</select></Field>
        </div>
        <div className="stack-s">
          <span className="label">New word families per day</span>
          <div className="row" style={{ gap: 6 }}>
            {PRESETS.map((p) => <button key={p.id} className={`chip${plan.preset === p.id ? ' on' : ''}`} aria-pressed={plan.preset === p.id} onClick={() => act.setPlan({ preset: p.id, newPerDay: p.families || plan.newPerDay })}>{p.name}{p.families ? `: ${p.families}` : ''}</button>)}
            {plan.preset === 'custom' ? <input className="input" id="p-custom" type="number" min="1" max="100" style={{ width: 90 }} value={plan.newPerDay} onChange={(e) => act.setPlan({ newPerDay: Math.max(1, Math.min(100, Number(e.target.value) || 1)) })} aria-label="Custom families per day" /> : null}
          </div>
          <span className="help tiny faint">Each family has about 4 words, so {plan.newPerDay} families is roughly {plan.newPerDay * 4} new words and about {plan.newPerDay * 4} minutes of lessons a day, plus reviews. The daily number is lowered automatically when reviews pile up or accuracy drops.</span>
        </div>
        <div className="stack-s">
          <span className="label">Pathways to learn first</span>
          <div className="row" style={{ gap: 6 }}>
            {LISTS.map((l) => { const on = plan.lists.includes(l.id); return <button key={l.id} className={`chip${on ? ' on' : ''}`} aria-pressed={on} title={l.note} onClick={() => act.setPlan({ lists: on ? plan.lists.filter((x) => x !== l.id) : [...plan.lists, l.id] })}>{l.name}</button> })}
          </div>
          <span className="tiny faint">{plan.lists.length ? 'Families from these pathways are taught first.' : 'Nothing selected: all pathways are mixed, most useful first.'}</span>
        </div>
        <div className={`note ${c.deadline && !c.deadline.onTrack ? 'warn' : 'accent'}`}>
          <strong>Estimate.</strong> {c.remaining ? `${c.remaining} families left to introduce. At ${c.pace.toFixed(1)} per day${c.measured ? ' (your measured pace)' : ''} you finish on ${fmtDate(c.finish)}.` : 'You have introduced every family in your target.'}
          {c.deadline ? (c.deadline.onTrack ? ` That is before your deadline of ${fmtDate(c.deadline.t)}.` : ` Your deadline is ${fmtDate(c.deadline.t)}: you would need ${c.deadline.needPerDay} families per day.`) : ''}
          {' '}Mastering them takes about one more month of reviews.
        </div>
        <div className="row"><button className="btn" onClick={() => ui.go('assessment')}>Take the placement test</button></div>
      </div>

      <div className="card stack">
        <h2>Review schedule</h2>
        <Field label="Intervals after the first lesson" id="s-iv" help="Use m (minutes), h (hours) or d (days), separated by commas. Each step must be longer than the one before.">
          <input id="s-iv" className="input" value={iv} onChange={(e) => { setIv(e.target.value); setIvErr('') }} />
        </Field>
        {ivErr ? <div className="note bad">{ivErr}</div> : null}
        <div className="row">
          <button className="btn primary" onClick={() => { const p = parseIv(iv); if (!p) return setIvErr('Could not read these intervals. Example: 10m, 1d, 3d, 7d, 14d, 30d, 60d, 90d'); act.setSetting({ intervals: p }); ui.toast('Revision intervals saved.') }}>Save intervals</button>
          <button className="btn" onClick={() => { act.setSetting({ intervals: DEFAULT_INTERVALS.slice() }); setIv(DEFAULT_INTERVALS.map(fmtIv).join(', ')); ui.toast('Default intervals restored.') }}>Use the defaults</button>
        </div>
        <p className="small muted">Now: {s.settings.intervals.map((m) => humanInterval(m * MIN)).join(' → ')}. Changes apply from each word's next review.</p>
      </div>

      <div className="card stack">
        <h2>Appearance and sound</h2>
        <div className="grid g3">
          <Field label="Theme" id="a-theme"><select id="a-theme" className="select" value={s.settings.theme} onChange={(e) => act.setSetting({ theme: e.target.value })}><option value="system">Follow my device</option><option value="light">Light</option><option value="dark">Dark</option></select></Field>
          <Field label="Pronunciation voice" id="a-voice" help={ttsSupported ? 'Voices come from your browser and device.' : 'This browser does not support speech.'}>
            <select id="a-voice" className="select" value={s.settings.ttsVoice} onChange={(e) => act.setSetting({ ttsVoice: e.target.value })} disabled={!ttsSupported}><option value="">Default English voice</option>{vlist.map((v) => <option key={v.voiceURI} value={v.voiceURI}>{v.name} ({v.lang})</option>)}</select>
          </Field>
          <Field label={`Speaking speed: ${s.settings.ttsRate.toFixed(2)}×`} id="a-rate"><input id="a-rate" type="range" min="0.5" max="1.2" step="0.05" value={s.settings.ttsRate} onChange={(e) => act.setSetting({ ttsRate: Number(e.target.value) })} /></Field>
        </div>
        <div className="row">
          {tr ? <Switch id="a-bn" checked={s.settings.showBengali} onChange={(v) => act.setSetting({ showBengali: v })} label={`Show ${tr.name} meanings`} /> : null}
          <button className="btn sm" onClick={() => { if (!speak('Vocabulary grows one family at a time.', { rate: s.settings.ttsRate, voiceURI: s.settings.ttsVoice })) ui.toast('Speech is not available in this browser.') }}><Icon name="volume" size={15} />Test the voice</button>
        </div>
        {tr ? <p className="tiny faint">Turn the meanings off when you are ready to think in English only. You can switch them back at any time from the top bar.</p> : null}
      </div>

      <div className="card stack">
        <h2>Reminders</h2>
        <p className="muted small">Lexivane never sends email. A reminder appears inside the app, and if you allow it, as a notification from your browser while Lexivane is open in a tab. A closed browser cannot be reached: that would need a notification server, which Lexivane does not run.</p>
        <div className="grid g3">
          <Field label="Remind me at" id="rm-time" help="If you have not studied by this time."><input id="rm-time" className="input" type="time" value={rem.time || '19:00'} onChange={(e) => setReminders({ time: e.target.value || '19:00' })} /></Field>
        </div>
        <div className="row" style={{ gap: 16 }}>
          <Switch id="rm-app" checked={!!rem.inApp} onChange={(v) => setReminders({ inApp: v })} label="Show a reminder in the app" />
          <Switch id="rm-browser" checked={!!rem.browser && canNotify && Notification.permission === 'granted'} onChange={askNotify} label="Also send a browser notification" />
        </div>
        {!canNotify ? <p className="tiny faint">This browser does not support notifications.</p> : null}
      </div>

      <div className="card stack" id="privacy">
        <h2>Privacy</h2>
        <Switch id="pv-analytics" checked={!!privacy.analytics} onChange={(v) => act.setSetting({ privacy: { ...privacy, analytics: v } })} label="Share anonymous usage statistics" />
        <p className="muted small">{cloud.enabled
          ? 'When this is on, the app tells the Lexivane server about once a minute that a study session is active, and adds your daily totals (study minutes, answers, new words) to the project\'s statistics. It is used to see whether the platform is working for learners. There is no advertising tracker, no cross-site tracking and no browser fingerprinting, and nothing is sold. Turn it off and none of this is sent; every feature keeps working.'
          : 'This copy of Lexivane is not connected to a server, so nothing is sent anywhere whatever this switch says. Your data stays in this browser.'} The switch starts off when your browser sends a “Do Not Track” or “Global Privacy Control” signal.</p>
        <div className="row">
          <button className="btn" onClick={() => setBox({ title: 'Everything Lexivane stores about you', filename: `lexivane-export-${new Date().toISOString().slice(0, 10)}.json`, mime: 'application/json', text: makeBackup(s) })}><Icon name="download" />Export my data</button>
          {cloud.user ? <button className="btn" onClick={() => ui.go('account')}><Icon name="user" size={15} />Account: sign out or delete</button> : null}
        </div>
        <p className="tiny faint">{cloud.user ? 'Deleting your account removes your profile and your saved progress from the server. It is on the Account page.' : 'As a guest you have no account: “Delete all data” below removes everything from this browser.'}</p>
      </div>

      <div className="card stack" id="data">
        <h2>Your data: backup and restore</h2>
        <p className="muted small">{cloud.user ? 'Your progress is saved in this browser and synced to your account.' : `Your progress is stored only in this browser on this device (${storage === 'unavailable' ? 'storage is blocked here, so nothing can be saved' : 'saved automatically'}).`} A backup file contains everything: progress, notes, bookmarks, your own words and settings. Make one regularly, and use it to move to another device.</p>
        <div className="row">
          <button className="btn primary" onClick={() => setBox({ title: 'Full backup', filename: `lexivane-backup-${new Date().toISOString().slice(0, 10)}.json`, mime: 'application/json', text: makeBackup(s) })}><Icon name="download" />Create backup</button>
          <button className="btn" onClick={() => fileRestore.current.click()}><Icon name="upload" />Restore from file</button>
          <button className="btn" onClick={() => setPaste({ kind: 'restore', text: '' })}>Restore from pasted text</button>
          <input ref={fileRestore} type="file" accept=".json,application/json" hidden onChange={(e) => onFile(e, doRestore)} />
        </div>
      </div>

      <div className="card stack">
        <h2>Import and export vocabulary</h2>
        <p className="muted small">Add your own word families in bulk. JSON uses the same structure as the built-in library; CSV has one row per word, and rows with the same “family” value are grouped. Only the “word” column is required. Importing a family with an existing name updates it.</p>
        <div className="row">
          <button className="btn primary" onClick={() => fileImport.current.click()}><Icon name="upload" />Import JSON or CSV file</button>
          <button className="btn" onClick={() => setPaste({ kind: 'import', text: '' })}>Import pasted text</button>
          <button className="btn" onClick={() => setBox({ title: 'CSV template', filename: 'lexivane-template.csv', mime: 'text/csv', text: CSV_TEMPLATE })}>CSV template</button>
          <input ref={fileImport} type="file" accept=".json,.csv,text/csv,application/json" hidden onChange={(e) => onFile(e, doImport)} />
        </div>
        <div className="row">
          <button className="btn" onClick={() => setBox({ title: 'Whole library (JSON)', filename: 'lexivane-library.json', mime: 'application/json', text: JSON.stringify(index.families.map(({ keys, custom, ...f }) => ({ ...f, members: f.members.map(({ key, famId, edited, ...m }) => m) })), null, 1) })}><Icon name="download" />Export library as JSON</button>
          <button className="btn" onClick={() => setBox({ title: 'Whole library (CSV)', filename: 'lexivane-library.csv', mime: 'text/csv', text: familiesToCSV(index.families) })}><Icon name="download" />Export library as CSV</button>
        </div>
        <p className="tiny faint">Library now: {index.families.length} families, {index.words.length} unique words ({s.custom.length} families are your own). Content version {CONTENT_VERSION.version}{CONTENT_VERSION.date ? ` (${CONTENT_VERSION.date})` : ''}. The data format is documented in docs/SCHEMA.md.</p>
      </div>

      <div className="card stack">
        <h2>Reset</h2>
        <div className="row">
          <button className="btn danger" onClick={() => ui.confirm({ title: 'Reset learning progress?', danger: true, yes: 'Reset progress', body: 'All review history, streaks and results are deleted. Your own words, notes, bookmarks and settings are kept. This cannot be undone, so make a backup first.', onYes: () => { act.resetProgress(); setMsg({ tone: 'good', text: 'Learning progress was reset.' }) } })}>Reset learning progress</button>
          <button className="btn danger" onClick={() => ui.confirm({ title: 'Delete everything?', danger: true, yes: 'Delete everything', body: 'Progress, notes, bookmarks, your own and imported vocabulary, and settings are all deleted from this device. This cannot be undone.', onYes: () => { act.resetAll(); setMsg({ tone: 'good', text: 'Everything was deleted. The app is as new.' }) } })}>Delete all data</button>
        </div>
      </div>

      <div className="card stack">
        <h2>Free and open</h2>
        <p className="muted small">Lexivane is free, has no advertisements and locks nothing. If it has helped you, you may choose to support the project; support is voluntary and unlocks nothing.</p>
        <div className="row">
          <button className="btn" onClick={() => ui.go('support')}><Icon name="heart" size={15} />Support Lexivane{SUPPORT_LINKS.length ? '' : ' (how to help)'}</button>
          {REPO_URL ? <a className="btn" href={REPO_URL} target="_blank" rel="noopener noreferrer"><Icon name="code" size={15} />Source code</a> : null}
        </div>
      </div>

      {box ? <ExportBox {...box} onClose={() => setBox(null)} /> : null}
      {paste ? (
        <Modal title={paste.kind === 'restore' ? 'Restore from pasted backup' : 'Import pasted vocabulary'} onClose={() => setPaste(null)} foot={<>
          <button className="btn" onClick={() => setPaste(null)}>Cancel</button>
          <button className="btn primary" disabled={!paste.text.trim()} onClick={() => (paste.kind === 'restore' ? doRestore(paste.text) : doImport(paste.text))}>{paste.kind === 'restore' ? 'Restore' : 'Import'}</button>
        </>}>
          <p className="small muted">{paste.kind === 'restore' ? 'Paste the full text of a Lexivane backup file.' : 'Paste JSON (a list of families) or CSV text with a header row.'}</p>
          {msg && msg.tone === 'bad' ? <div className="note bad">{msg.text}</div> : null}
          <textarea className="textarea" id="paste-box" style={{ minHeight: 220, fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12 }} value={paste.text} onChange={(e) => setPaste({ ...paste, text: e.target.value })} aria-label="Pasted text" />
        </Modal>
      ) : null}
    </div>
  )
}
