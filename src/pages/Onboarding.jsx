// The way in, and the set-up that follows it.
//   1. Access: Google, Microsoft or guest. Nothing else, and no account is required.
//   2. Eight short steps that turn goals into a study pathway and a dated roadmap.
// Every answer can be changed later in Settings, where this same component runs in
// "edit" mode. The plan is calculated by fixed rules (src/lib/pathway.js); it is a
// study plan and never a promise of a result.
import React, { useMemo, useState } from 'react'
import { useStore, defaultGoals } from '../lib/store.jsx'
import { useCloud } from '../lib/cloud.jsx'
import { BANDS } from '../lib/data.js'
import { OBJECTIVES, OBJECTIVE, PROFICIENCY, MINUTE_OPTIONS, DEADLINE_OPTIONS, BAND_VALUES, bandLabel, bandOf, pathwayFor, curriculum, libraryFor, planFromGoals, planSettings, toDateInput, listName } from '../lib/pathway.js'
import { buildRoadmap } from '../lib/roadmap.js'
import { VOCAB_TRANSLATIONS, NATIVE_LANGUAGES, translationFor, t } from '../i18n/index.js'
import { DAY, fmtDate, startOfDay } from '../lib/util.js'
import { Icon, Logo, Wordmark, Field } from '../components/ui.jsx'
import { SignInOptions } from '../components/SignIn.jsx'

const SKILLS = [['listening', 'Listening'], ['reading', 'Reading'], ['writing', 'Writing'], ['speaking', 'Speaking']]
const PRIOR = [4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9]
const num = (n) => Number(n).toLocaleString('en')
const short = (ts) => fmtDate(ts, { day: 'numeric', month: 'short', year: 'numeric' })
const dayLabel = (n) => (n === 180 ? '6 months' : n === 365 ? '1 year' : `${n} days`)

function Choice({ items, value, onPick, cols }) {
  return (
    <div className={`choice${cols ? ' c2' : ''}`}>
      {items.map((it) => (
        <button key={it.id} type="button" aria-pressed={Array.isArray(value) ? value.includes(it.id) : value === it.id} onClick={() => onPick(it.id)}>
          <strong>{it.name}</strong>{it.note ? <span>{it.note}</span> : null}
        </button>
      ))}
    </div>
  )
}

// What a band stands for, in plain words, with the library's real size beside the planning target.
export function BandCard({ band, index }) {
  const b = bandOf(band)
  if (!b) return null
  const lib = libraryFor(index, band)
  return (
    <div className="card flat stack" aria-live="polite">
      <div className="stack-s"><h3>Band {b.id}</h3><p>{b.represents}</p></div>
      <div className="stack-s"><span className="label">Skills to develop</span><ul className="plain">{b.skills.map((x) => <li key={x}>{x}</li>)}</ul></div>
      <div className="stack-s"><span className="label">Vocabulary to learn</span><ul className="plain">{b.vocabulary.map((x) => <li key={x}>{x}</li>)}</ul></div>
      <div className="stack-s"><span className="label">Study intensity</span><p className="small">{b.intensity}</p></div>
      <div className="stack-s"><span className="label">Recommended activities</span><p className="small">{b.activities.join(' · ')}</p></div>
      <p className="small muted">Lexivane has {num(lib.entries)} words in {num(lib.families)} word families up to this level today. Our own study plan for this band aims at about {num(b.target)}. That figure is our planning number, not an IELTS requirement.</p>
    </div>
  )
}

export default function Onboarding({ edit = false, onClose }) {
  const { s, index, act } = useStore()
  const cloud = useCloud()
  const old = s.settings.goals
  const [now] = useState(() => Date.now())
  const [guest, setGuest] = useState(false)
  const [i, setI] = useState(0)
  const [d, setD] = useState(() => {
    const g = edit && old ? old : null
    const profileName = (cloud.profile && cloud.profile.display_name) || ''
    return {
      name: s.settings.name || profileName.split(' ')[0] || '',
      objectives: g ? g.objectives.slice() : [],
      proficiency: g ? g.proficiency : 'B1',
      test: false,
      priorIelts: g && g.priorIelts ? String(g.priorIelts) : '',
      module: (g && g.ielts && g.ielts.module) || 'academic',
      band: (g && g.ielts && g.ielts.band) || 6.5,
      skills: { listening: null, reading: null, writing: null, speaking: null, ...((g && g.ielts && g.ielts.skills) || {}) },
      lang: s.settings.nativeLang || '',
      meanings: edit ? !!s.settings.showBengali : true,
      minutes: g ? g.dailyMinutes : 30,
      deadline: g ? { kind: 'none', days: null, date: '', ...g.deadline } : { kind: 'none', days: null, date: '' },
      restart: !edit,
      keep: false,
    }
  })
  const set = (patch) => setD((x) => ({ ...x, ...patch }))

  const hasAc = d.objectives.includes('ielts-academic')
  const hasGen = d.objectives.includes('ielts-general')
  const ielts = hasAc || hasGen
  const module = hasAc && hasGen ? d.module : hasGen ? 'general' : 'academic'
  const steps = [...(edit ? [] : ['welcome']), 'objectives', 'level', ...(ielts ? ['band'] : []), 'language', 'time', 'deadline', 'summary']
  const step = steps[Math.min(i, steps.length - 1)]
  const startedAt = edit && !d.restart && old ? old.startedAt : now
  const minutes = Math.max(5, Math.min(240, Number(d.minutes) || 30))

  const goals = useMemo(() => ({
    ...defaultGoals(startedAt),
    objectives: d.objectives,
    proficiency: d.proficiency,
    priorIelts: ielts && d.priorIelts !== '' ? Number(d.priorIelts) : null,
    ielts: ielts ? { module, band: Number(d.band), skills: d.skills } : null,
    dailyMinutes: minutes,
    deadline: d.deadline,
    startedAt,
  }), [d.objectives, d.proficiency, d.priorIelts, d.band, d.skills, d.deadline, ielts, module, minutes, startedAt])
  const pathway = useMemo(() => pathwayFor(goals), [goals])
  const started = useMemo(() => curriculum(index, pathway).filter((f) => s.families[f.id] || f.keys.some((k) => s.words[k])).length, [index, pathway, s.families, s.words])
  const plan = useMemo(() => planFromGoals(goals, index, { started, now }), [goals, index, started, now])
  const road = useMemo(() => (step === 'summary' ? buildRoadmap({ ...s, settings: { ...s.settings, goals } }, index, now) : null), [step, goals, index, now]) // eslint-disable-line react-hooks/exhaustive-deps
  const tr = translationFor(d.lang)
  const langName = (NATIVE_LANGUAGES.find((l) => l.id === d.lang) || {}).name
  const deadlineInvalid = d.deadline.kind === 'date' && (!d.deadline.date || new Date(d.deadline.date + 'T00:00:00').getTime() <= startOfDay(now))
  const blocked = (step === 'objectives' && !d.objectives.length) || (step === 'deadline' && deadlineInvalid)

  const finish = () => {
    act.setGoals(goals)
    const ps = planSettings(goals, index, { started, now })
    if (ps.band === undefined) delete ps.band
    act.setPlan(edit ? ps : { ...ps, lists: [], intensity: 'normal' })
    const settings = { nativeLang: d.lang, showBengali: !!tr && d.meanings }
    if (!edit) Object.assign(settings, { name: d.name.trim(), onboarded: true, onboardedAt: now, welcomed: true, goal: ielts ? 'exam' : 'general' })
    act.setSetting(settings)
    if (d.test) window.location.hash = 'assessment'
    else if (!edit) window.location.hash = 'overview'
    if (onClose) onClose(true)
  }
  const skip = () => { act.setSetting({ onboarded: true, onboardedAt: now, welcomed: true }) }
  const apply = (o) => {
    if (o.keep) return set({ keep: true })
    const p = o.patch || {}
    const next = {}
    if (p.dailyMinutes) next.minutes = p.dailyMinutes
    if (p.deadline) next.deadline = { kind: 'none', days: null, date: '', ...p.deadline }
    if (p.ielts && p.ielts.band) next.band = p.ielts.band
    set(next)
  }

  // ---------- 1. access ----------
  if (!edit && !cloud.user && !guest) {
    const accounts = cloud.enabled && (cloud.providers || []).length > 0
    return (
      <div className="onb">
        <div className="onb-card">
          <span className="row" style={{ gap: 8 }}><Logo size={24} /><Wordmark height={15} /></span>
          <div className="stack-s">
            <h1>Learn beyond words.</h1>
            <p className="muted">Lexivane teaches English vocabulary in word families: one base word and every form built from it. It is free, has no advertisements, and nothing is locked.</p>
          </div>
          <SignInOptions onGuest={() => setGuest(true)} />
          {accounts ? (
            <div className="stack-s">
              <p className="small muted">Signing in keeps your progress in your account, so it follows you to another phone or computer. Lexivane asks only for your name, picture and email address, and never reads your mailbox.</p>
              <p className="small muted"><strong>As a guest</strong> you get every feature. Your progress is saved in this browser on this device only, so clearing the browser's data removes it. You can sign in later and your progress moves to your account.</p>
            </div>
          ) : (
            <p className="small muted">Your progress is saved in this browser on this device only. Clearing the browser's data removes it, so make a backup file from Settings from time to time.</p>
          )}
        </div>
      </div>
    )
  }

  // ---------- 2. the steps ----------
  const last = i >= steps.length - 1
  const feasibility = (
    <>
      {!plan.feasible && !d.keep ? <div className="note warn"><strong>This target is ambitious.</strong> You can keep it, or choose one of the changes below.</div> : null}
      {plan.issues.map((x) => <div className="note" key={x}>{x}</div>)}
      {!plan.feasible && !d.keep && plan.options.length ? (
        <div className="stack-s">
          <span className="label">A more realistic plan</span>
          {plan.options.map((o) => <button type="button" key={o.id} className="btn" style={{ justifyContent: 'flex-start', height: 'auto', minHeight: 32, padding: '6px 12px', textAlign: 'start', whiteSpace: 'normal' }} onClick={() => apply(o)}>{o.label}</button>)}
        </div>
      ) : null}
      {d.keep ? <div className="note">You kept your target and your time. Lexivane will teach the most useful families first and show on your roadmap how far you are.</div> : null}
    </>
  )

  return (
    <div className="onb">
      <form className="onb-card" onSubmit={(e) => { e.preventDefault(); if (blocked) return; if (!last) setI(i + 1); else finish() }}>
        <div className="row between">
          <span className="row" style={{ gap: 8 }}><Logo size={24} />{edit ? <strong style={{ fontFamily: 'var(--font-brand)' }}>Learning goals</strong> : <Wordmark height={15} />}</span>
          {edit ? <button type="button" className="btn sm ghost" onClick={() => onClose && onClose(false)}>Cancel</button> : <button type="button" className="btn sm ghost" onClick={skip}>Skip set-up</button>}
        </div>
        <div className="steps" aria-hidden="true">{steps.map((x, k) => <span key={x} className={k <= i ? 'done' : ''} />)}</div>
        <p className="sr-only" role="status">Step {i + 1} of {steps.length}</p>

        {step === 'welcome' ? (
          <div className="stack">
            <div className="stack-s"><h1>Welcome to Lexivane.</h1><p className="muted" style={{ fontSize: '1.0625rem' }}>Let's build your personal learning journey.</p></div>
            <p className="muted">A few questions about your goals, your level and your time. From your answers Lexivane works out what to teach first and how much each day. It takes about two minutes, and you can change every answer later.</p>
            <Field label="What should we call you? (optional)" id="onb-name" help="Used only for the greeting on your home page."><input id="onb-name" className="input" value={d.name} onChange={(e) => set({ name: e.target.value })} maxLength={40} autoComplete="given-name" /></Field>
            {cloud.user ? <p className="small muted">You are signed in{cloud.user.email ? ` as ${cloud.user.email}` : ''}. Your progress is saved to your account.</p> : <p className="small muted">You are learning as a guest. Your progress is saved in this browser on this device only{cloud.enabled ? '; you can sign in later from Settings and keep it' : ''}.</p>}
          </div>
        ) : null}

        {step === 'objectives' ? (
          <div className="stack">
            <div className="stack-s"><h1>What are you learning English for?</h1><p className="muted">Choose everything that applies. Your choices decide which vocabulary comes first; nothing else is ever locked.</p></div>
            <Choice cols items={OBJECTIVES} value={d.objectives} onPick={(id) => set({ objectives: d.objectives.includes(id) ? d.objectives.filter((x) => x !== id) : [...d.objectives, id] })} />
            {!d.objectives.length ? <p className="small muted">Choose at least one to continue.</p> : null}
            <p className="tiny muted">Lexivane is an independent project and is not affiliated with IELTS, TOEFL or any examination board.</p>
          </div>
        ) : null}

        {step === 'level' ? (
          <div className="stack">
            <div className="stack-s"><h1>How is your English today?</h1><p className="muted">Choose the closest description. Your first word families start at this level.</p></div>
            <Choice items={PROFICIENCY.map((p) => ({ ...p, name: p.code ? `${p.name} (${p.code})` : p.name }))} value={d.proficiency} onPick={(id) => set({ proficiency: id, test: id === 'unsure' ? true : d.test })} />
            <label className="row small" style={{ gap: 8, flexWrap: 'nowrap', alignItems: 'flex-start' }}><input type="checkbox" checked={d.test} onChange={(e) => set({ test: e.target.checked })} style={{ marginTop: 3 }} /><span>Open the 24-question placement test after set-up. It is optional and suggests a starting level.</span></label>
            {ielts ? (
              <Field label="Have you taken IELTS before? (optional)" id="onb-prior" help="Your most recent overall band, if you have one. It is used only to check whether your target and date are realistic.">
                <select id="onb-prior" className="select" value={d.priorIelts} onChange={(e) => set({ priorIelts: e.target.value })}><option value="">I have not taken it</option>{PRIOR.map((b) => <option key={b} value={b}>{bandLabel(b)}</option>)}</select>
              </Field>
            ) : null}
            <p className="tiny muted">The letters A1 to C2 describe general language levels. They are not IELTS scores, and the two cannot be converted exactly, so Lexivane asks for them separately.</p>
          </div>
        ) : null}

        {step === 'band' ? (
          <div className="stack">
            <div className="stack-s"><h1>Which IELTS band are you aiming for?</h1><p className="muted">Each band changes what you study: how hard the words are, which exercises you get and how much you are asked to produce yourself.</p></div>
            {hasAc && hasGen ? (
              <div className="stack-s"><span className="label">Which test are you preparing for first?</span><div className="seg" role="group" aria-label="Test module">{[['academic', 'Academic'], ['general', 'General Training']].map(([id, name]) => <button type="button" key={id} aria-pressed={d.module === id} onClick={() => set({ module: id })}>{name}</button>)}</div></div>
            ) : null}
            <div className="stack-s">
              <span className="label">Target overall band</span>
              <div className="row" style={{ gap: 6 }} role="group" aria-label="Target overall band">{BAND_VALUES.map((b) => <button type="button" key={b} className={`chip${Number(d.band) === b ? ' on' : ''}`} aria-pressed={Number(d.band) === b} onClick={() => set({ band: b })}>{bandLabel(b)}</button>)}</div>
            </div>
            <BandCard band={d.band} index={index} />
            <details>
              <summary className="small" style={{ cursor: 'pointer' }}>Set a different target for each skill (optional)</summary>
              <div className="grid g2" style={{ marginTop: 10 }}>
                {SKILLS.map(([id, name]) => (
                  <Field key={id} label={name} id={`onb-sk-${id}`}>
                    <select id={`onb-sk-${id}`} className="select" value={d.skills[id] === null ? '' : d.skills[id]} onChange={(e) => set({ skills: { ...d.skills, [id]: e.target.value === '' ? null : Number(e.target.value) } })}><option value="">Same as overall</option>{BAND_VALUES.map((b) => <option key={b} value={b}>{bandLabel(b)}</option>)}</select>
                  </Field>
                ))}
              </div>
            </details>
            <div className="note">{BANDS.note}</div>
          </div>
        ) : null}

        {step === 'language' ? (
          <div className="stack">
            <div className="stack-s"><h1>Meanings in your own language</h1><p className="muted">Lexivane teaches in English, with simple definitions. Where a translation of the vocabulary exists, a meaning in that language can be shown next to each word.</p></div>
            <Choice items={[
              { id: '', name: 'English only', note: 'Definitions and examples in simple English.' },
              ...VOCAB_TRANSLATIONS.map((v) => ({ id: v.id, name: `English with ${v.name} meanings${v.native ? ` · ${v.native}` : ''}`, note: v.status === 'unreviewed' ? 'Drafted and machine-checked, not yet verified by a human editor. Treat them as a hint.' : 'Reviewed translation.' })),
            ]} value={tr && d.meanings ? d.lang : ''} onPick={(id) => set(id ? { lang: id, meanings: true } : { meanings: false, lang: tr ? '' : d.lang })} />
            <Field label="Is your first language another one? (optional)" id="onb-lang" help="Only the languages above have meanings today. Your choice is kept with your settings so meanings can appear when that translation is published.">
              <select id="onb-lang" className="select" value={tr ? '' : d.lang} onChange={(e) => set({ lang: e.target.value, meanings: false })}>
                <option value="">Not set</option>
                {NATIVE_LANGUAGES.filter((l) => !translationFor(l.id)).map((l) => <option key={l.id} value={l.id}>{l.name}{l.native ? ` · ${l.native}` : ''}</option>)}
              </select>
            </Field>
            {d.lang && !tr ? <div className="note">{d.lang === 'other' ? 'Meanings in your language' : `${langName} meanings`} are not available yet, so everything is shown in English.</div> : null}
          </div>
        ) : null}

        {step === 'time' ? (
          <div className="stack">
            <div className="stack-s"><h1>How much time each day?</h1><p className="muted">Be realistic. A short session every day works better than a long one at the weekend.</p></div>
            <div className="stack-s">
              <span className="label">Minutes per day</span>
              <div className="row" style={{ gap: 6 }} role="group" aria-label="Minutes per day">
                {MINUTE_OPTIONS.map((m) => <button type="button" key={m} className={`chip${minutes === m ? ' on' : ''}`} aria-pressed={minutes === m} onClick={() => set({ minutes: m, keep: false })}>{m}</button>)}
                <label className="row small" style={{ gap: 6, flexWrap: 'nowrap' }}>Custom<input className="input" type="number" min="5" max="240" style={{ width: 84 }} value={d.minutes} onChange={(e) => set({ minutes: e.target.value, keep: false })} aria-label="Custom minutes per day" /></label>
              </div>
            </div>
            <dl className="kv">
              <dt>New words</dt><dd>About {plan.capacity} new word {plan.capacity === 1 ? 'family' : 'families'} a day, roughly {Math.min(minutes, plan.capacity * 4)} minutes</dd>
              <dt>Revision</dt><dd>About {Math.max(0, minutes - plan.capacity * 4)} minutes for reviews and practice</dd>
            </dl>
            <div className="note"><strong>New words or revision?</strong> Every word you learn comes back for review about eight times before it counts as mastered. More new words today means more reviews in the coming weeks, so the day is divided between the two. When reviews pile up or your accuracy drops, Lexivane lowers the number of new families by itself and tells you why.</div>
          </div>
        ) : null}

        {step === 'deadline' ? (
          <div className="stack">
            <div className="stack-s"><h1>When do you want to get there?</h1><p className="muted">A date lets the roadmap be spread over the time you have. You can also study without one.</p></div>
            <Choice cols items={[
              ...DEADLINE_OPTIONS.map((n) => ({ id: `d${n}`, name: dayLabel(n), note: `By ${short(startOfDay(startedAt) + n * DAY)}` })),
              { id: 'date', name: 'A date I choose', note: 'For example the day of my exam.' },
              { id: 'none', name: 'No deadline', note: 'Steady progress at my own pace.' },
            ]} value={d.deadline.kind === 'days' ? `d${d.deadline.days}` : d.deadline.kind} onPick={(id) => set({ keep: false, deadline: id === 'none' ? { kind: 'none', days: null, date: '' } : id === 'date' ? { kind: 'date', days: null, date: d.deadline.date || '' } : { kind: 'days', days: Number(id.slice(1)), date: '' } })} />
            {d.deadline.kind === 'date' ? (
              <Field label="Target date" id="onb-date" help={deadlineInvalid ? 'Choose a date after today.' : ''}><input id="onb-date" className="input" type="date" min={toDateInput(startOfDay(now) + DAY)} value={d.deadline.date} onChange={(e) => set({ keep: false, deadline: { kind: 'date', days: null, date: e.target.value } })} aria-invalid={deadlineInvalid && !!d.deadline.date} /></Field>
            ) : null}
            {!deadlineInvalid ? feasibility : null}
            {edit && old ? <label className="row small" style={{ gap: 8, flexWrap: 'nowrap', alignItems: 'flex-start' }}><input type="checkbox" checked={d.restart} onChange={(e) => set({ restart: e.target.checked })} style={{ marginTop: 3 }} /><span>Start the roadmap's dates again from today. Your learning progress is kept either way.</span></label> : null}
            <p className="tiny muted">The dates are estimates from your own answers. Lexivane cannot promise any examination result.</p>
          </div>
        ) : null}

        {step === 'summary' ? (
          <div className="stack">
            <div className="stack-s"><h1>{edit ? 'Your updated plan' : 'Your learning journey is ready.'}</h1><p className="muted">Worked out from your answers by fixed rules. It adapts every day to your accuracy and to the reviews that are waiting.</p></div>
            <dl className="kv">
              <dt>Goals</dt><dd>{d.objectives.map((id) => OBJECTIVE[id].name).join(', ')}</dd>
              <dt>Pathway</dt><dd>{pathway.label}</dd>
              <dt>Starting level</dt><dd>{pathway.start} <span className="muted">(your own estimate{d.test ? '; the placement test can change it' : ''})</span></dd>
              <dt>Each day</dt><dd>{minutes} minutes: about {plan.newPerDay} new word {plan.newPerDay === 1 ? 'family' : 'families'}, then reviews and practice</dd>
              <dt>Comes first</dt><dd>{pathway.lists.map(listName).join(', ')}</dd>
              <dt>Pathway size</dt><dd>{num(plan.families)} word families ({num(plan.entries)} entries) in the library today{started ? `; ${num(started)} already started` : ''}</dd>
              <dt>{plan.deadline ? 'Target date' : 'Estimated finish'}</dt><dd>{plan.deadline ? short(plan.deadline) : plan.remaining ? `${short(plan.finish)}, if you study every day` : 'Every family in this pathway is already started'}</dd>
              <dt>Meanings</dt><dd>{tr && d.meanings ? `${tr.name} meanings shown (not yet verified by an editor)` : 'English only'}</dd>
            </dl>
            {road ? (
              <div className="stack-s">
                <span className="label">Your roadmap</span>
                <ol className="road-mini">
                  {road.stages.map((st, k) => <li key={st.id}><span className="num">{k + 1}</span><span className="grow">{st.title}</span><span className="small muted">{fmtDate(st.from, { day: 'numeric', month: 'short' })} – {fmtDate(st.to, { day: 'numeric', month: 'short' })}</span></li>)}
                </ol>
              </div>
            ) : null}
            {pathway.notes.map((x) => <div className="note" key={x}>{x}</div>)}
            {feasibility}
            <p className="small muted">This is a study plan, not a prediction. Vocabulary helps in every part of an exam, but no plan can guarantee a score. The whole library stays open to you, whatever pathway you follow.</p>
            {d.test ? <div className="note">The placement test opens next. Its result can replace the starting level above.</div> : null}
          </div>
        ) : null}

        <div className="row between">
          {i > 0 ? <button type="button" className="btn" onClick={() => setI(i - 1)}><Icon name="left" size={14} />Back</button> : !edit && !cloud.user ? <button type="button" className="btn" onClick={() => setGuest(false)}><Icon name="left" size={14} />Back</button> : <span />}
          <button type="submit" className="btn primary" disabled={blocked}>{!last ? 'Continue' : edit ? 'Save changes' : 'Start Learning'}{!last ? <Icon name="right" size={14} /> : null}</button>
        </div>
      </form>
    </div>
  )
}
