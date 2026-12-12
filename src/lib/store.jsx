// Application state: one object, saved to IndexedDB (with a localStorage fallback).
import React, { createContext, useContext, useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { buildIndex, wordKey, normalizeFamily, loadLibrary } from './data.js'
import { DEFAULT_INTERVALS, newCard, knownCard, nextState, isMastered, bump } from './srs.js'
import { dayKey, MIN, slug } from './util.js'

const DB_NAME = 'wordfamily'
const STORE = 'kv'
const KEY = 'state'
const LS_KEY = 'wordfamily-state'

// Optional anonymous usage statistics are on by default, except when the browser asks not to be tracked.
export function defaultAnalytics() {
  try {
    if (typeof navigator === 'undefined') return true
    return !(navigator.globalPrivacyControl === true || navigator.doNotTrack === '1' || (typeof window !== 'undefined' && window.doNotTrack === '1'))
  } catch (e) { return true }
}

// Learning goals as collected by the set-up.
export function defaultGoals(now = Date.now()) {
  return { objectives: [], proficiency: 'B1', priorIelts: null, ielts: null, dailyMinutes: 30, deadline: { kind: 'none', days: null, date: '' }, startedAt: now, updatedAt: now }
}

export function defaultState() {
  return {
    version: 1,
    created: Date.now(),
    settings: {
      theme: 'system',
      uiLocale: 'en',
      nativeLang: '', // the learner's first language, if they chose one
      showBengali: false, // show native-language meanings (the name is kept from version 1)
      onboarded: false,
      onboardedAt: 0,
      goals: null, // filled by the set-up; null means the learner has not set goals
      privacy: { analytics: defaultAnalytics() },
      reminders: { inApp: true, browser: false, time: '19:00' },
      country: '',
      name: '',
      goal: '',
      ttsRate: 0.9,
      ttsVoice: '',
      intervals: DEFAULT_INTERVALS.slice(),
      welcomed: false,
      plan: {
        band: 7.5,
        proficiency: 'B2',
        targetFamilies: 150,
        dailyMinutes: 30,
        preset: 'light',
        newPerDay: 5,
        lists: [],
        deadline: '',
        intensity: 'normal',
      },
    },
    words: {}, // key -> card
    families: {}, // id -> { introduced, known }
    log: {}, // 'YYYY-MM-DD' -> { reviews, correct, newFam, newWords, ex, exOk, mastered }
    mistakes: [],
    bookmarks: {},
    notes: {}, // key -> { note, memory, sentences: [] }
    overrides: {}, // key -> edited fields of a built-in word
    custom: [], // the learner's own / imported families
    drafts: {}, // IELTS writing drafts
    assessment: null,
    reports: [], // problems the learner reported on entries: { id, t, famId, key, field, message, suggestion, sent }
    reading: {}, // passage id -> { t, score, total }
    practice: {}, // exercise type -> { n, ok, last }: how much of each kind of practice was done
    roadmap: { checks: {} }, // self-ticked roadmap checklist items: id -> time
    lastActive: 0, // time of the last activity, used to tell one study session from the next
    updated: 0, // time of the last change, used when syncing between devices
  }
}

export function migrate(raw) {
  const d = defaultState()
  if (!raw || typeof raw !== 'object') return d
  const s = { ...d, ...raw }
  s.settings = { ...d.settings, ...(raw.settings || {}) }
  s.settings.plan = { ...d.settings.plan, ...((raw.settings && raw.settings.plan) || {}) }
  if (!Array.isArray(s.settings.intervals) || !s.settings.intervals.length) s.settings.intervals = DEFAULT_INTERVALS.slice()
  for (const k of ['words', 'families', 'log', 'bookmarks', 'notes', 'overrides', 'drafts']) if (!s[k] || typeof s[k] !== 'object') s[k] = {}
  for (const k of ['mistakes', 'custom', 'reports']) if (!Array.isArray(s[k])) s[k] = []
  if (!s.reading || typeof s.reading !== 'object') s.reading = {}
  if (!s.practice || typeof s.practice !== 'object') s.practice = {}
  if (!s.roadmap || typeof s.roadmap !== 'object') s.roadmap = { checks: {} }
  if (!s.roadmap.checks || typeof s.roadmap.checks !== 'object') s.roadmap.checks = {}
  s.settings.privacy = { ...d.settings.privacy, ...((raw.settings && raw.settings.privacy) || {}) }
  s.settings.reminders = { ...d.settings.reminders, ...((raw.settings && raw.settings.reminders) || {}) }
  // A state saved by version 1 has no language choice: that learner studied with Bengali meanings.
  const old = raw.settings || {}
  if (old.nativeLang === undefined) {
    s.settings.nativeLang = 'bn'
    s.settings.showBengali = old.showBengali !== false
  }
  if (old.onboarded === undefined) s.settings.onboarded = !!old.welcomed || Object.keys(s.families).length > 0
  // Learners from before goals existed keep the plan they had: their goals are derived from it once.
  if (!s.settings.goals && s.settings.onboarded && (Object.keys(s.families).length > 0 || old.goal || old.plan)) {
    const p = s.settings.plan
    const v1 = old.nativeLang === undefined
    const exam = v1 || old.goal === 'exam'
    const band = Math.min(9, Math.max(5, Math.round((Number(p.band) || 7) * 2) / 2))
    s.settings.goals = {
      ...defaultGoals(s.created || Date.now()),
      objectives: exam ? ['ielts-academic'] : old.goal === 'academic' ? ['academic-writing'] : old.goal === 'work' ? ['professional'] : ['general'],
      proficiency: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].includes(p.proficiency) ? p.proficiency : 'B1',
      ielts: exam ? { module: 'academic', band, skills: { listening: null, reading: null, writing: null, speaking: null } } : null,
      dailyMinutes: Number(p.dailyMinutes) || 30,
      derived: true,
    }
  } else if (s.settings.goals) {
    const g = { ...defaultGoals(s.created || Date.now()), ...s.settings.goals }
    g.deadline = { kind: 'none', days: null, date: '', ...(s.settings.goals.deadline || {}) }
    if (!Array.isArray(g.objectives)) g.objectives = []
    s.settings.goals = g
  }
  return s
}

// ---------- persistence ----------
function openDb() {
  return new Promise((resolve, reject) => {
    try {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => req.result.createObjectStore(STORE)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    } catch (e) {
      reject(e)
    }
  })
}
let dbPromise = null
const db = () => (dbPromise ||= openDb())

async function loadState() {
  try {
    const d = await db()
    const val = await new Promise((resolve, reject) => {
      const r = d.transaction(STORE).objectStore(STORE).get(KEY)
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => reject(r.error)
    })
    if (val) return { state: migrate(val), where: 'IndexedDB' }
  } catch (e) { /* fall through */ }
  try {
    const txt = localStorage.getItem(LS_KEY)
    if (txt) return { state: migrate(JSON.parse(txt)), where: 'localStorage' }
  } catch (e) { /* ignore */ }
  return { state: defaultState(), where: 'new' }
}

async function saveState(state) {
  let ok = false
  try {
    const d = await db()
    await new Promise((resolve, reject) => {
      const tx = d.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(state, KEY)
      tx.oncomplete = resolve
      tx.onerror = () => reject(tx.error)
    })
    ok = true
  } catch (e) { /* try localStorage */ }
  if (!ok) {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(state))
      ok = true
    } catch (e) { /* storage unavailable */ }
  }
  return ok
}

// ---------- context ----------
const Ctx = createContext(null)
export const useStore = () => useContext(Ctx)

export function StoreProvider({ children }) {
  const ref = useRef(null)
  const [ready, setReady] = useState(false)
  const [tick, setTick] = useState(0)
  const [dataVersion, setDataVersion] = useState(0)
  const [storage, setStorage] = useState('…')
  const [published, setPublished] = useState(null) // corrections published after this build
  const timer = useRef(null)
  const activeMs = useRef(0)
  const touchTimer = useRef(null)

  useEffect(() => {
    Promise.all([loadState(), loadLibrary()]).then(([{ state, where }]) => {
      ref.current = state
      setStorage(where)
      setReady(true)
    })
  }, [])

  const flush = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = null
    if (ref.current) saveState(ref.current).then((ok) => setStorage(ok ? 'saved' : 'unavailable'))
  }, [])

  const commit = useCallback((dataChanged) => {
    if (ref.current) ref.current.updated = Date.now()
    setTick((t) => t + 1)
    if (dataChanged) setDataVersion((v) => v + 1)
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, 250)
  }, [flush])

  useEffect(() => {
    const onHide = () => { if (timer.current) flush() }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onHide)
    }
  }, [flush])

  const index = useMemo(
    () => (ready ? buildIndex(ref.current.custom, ref.current.overrides, published || undefined) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready, dataVersion, published],
  )

  const act = useMemo(() => {
    const S = () => ref.current
    const cfg = () => ({ intervals: S().settings.intervals, intensity: S().settings.plan.intensity })
    const day = (now = Date.now()) => {
      const k = dayKey(now)
      return (S().log[k] ||= { reviews: 0, correct: 0, newFam: 0, newWords: 0, ex: 0, exOk: 0, mastered: 0 })
    }
    const afterChange = (card, wasMastered, now) => {
      if (!wasMastered && isMastered(card)) {
        card.masteredAt = now
        day(now).mastered += 1
      } else if (wasMastered && !isMastered(card)) {
        delete card.masteredAt
      }
    }
    return {
      setSetting(patch) { Object.assign(S().settings, patch); commit() },
      setPlan(patch) { Object.assign(S().settings.plan, patch); commit() },
      setGoals(patch) {
        const st = S().settings
        const now = Date.now()
        st.goals = { ...(st.goals || defaultGoals(now)), ...patch, updatedAt: now }
        delete st.goals.derived
        commit()
      },
      // Called on real activity (a key press, a tap). Counts study sessions and active minutes:
      // a gap of 30 minutes starts a new session, and time counts only between actions
      // that are less than a minute apart, so an open but idle tab adds nothing.
      touch(now = Date.now()) {
        const s = S()
        if (!s) return
        const gap = now - (s.lastActive || 0)
        if (gap < 5000) return // at most one update every five seconds
        const d = day(now)
        if (!d.sessions || gap > 30 * MIN) d.sessions = (d.sessions || 0) + 1
        if (gap < MIN) {
          activeMs.current += gap
          if (activeMs.current >= MIN) { const add = Math.floor(activeMs.current / MIN); d.minutes = (d.minutes || 0) + add; activeMs.current -= add * MIN }
        }
        s.lastActive = now
        // saved on this device within a minute; it reaches the account with the next real change, so reading never causes a sync
        if (!touchTimer.current) touchTimer.current = setTimeout(() => { touchTimer.current = null; flush() }, 60000)
      },
      // Practice that is not a graded vocabulary answer (a pronunciation attempt, a timed test, a language set).
      notePractice(mode, ok = true, count = 1) {
        const p = (S().practice[mode] ||= { n: 0, ok: 0, last: 0 })
        p.n += count
        if (ok) p.ok += count
        p.last = Date.now()
        commit()
      },
      toggleCheck(id) {
        const c = S().roadmap.checks
        if (c[id]) delete c[id]
        else c[id] = Date.now()
        commit()
      },

      // Add every word of a family to the revision schedule.
      introduceFamily(fam, { known = false } = {}) {
        const s = S()
        const now = Date.now()
        const d = day(now)
        if (!s.families[fam.id]) {
          s.families[fam.id] = { introduced: now, known }
          d.newFam += 1
        }
        for (const m of fam.members) {
          if (!s.words[m.key]) {
            s.words[m.key] = known ? knownCard(now, cfg()) : newCard(now, cfg())
            d.newWords += 1
          }
        }
        commit()
      },

      // A flashcard review with a self-rating. skill = 'recog' | 'prod'.
      gradeWord(key, grade, skill = 'recog') {
        const s = S()
        const now = Date.now()
        const card = s.words[key]
        if (!card) return null
        const was = isMastered(card)
        const { card: next, interval } = nextState(card, grade, now, cfg())
        const correct = grade !== 'forgot'
        next[skill] = bump(next[skill] || 0, correct)
        s.words[key] = next
        afterChange(next, was, now)
        const d = day(now)
        d.reviews += 1
        if (correct) d.correct += 1
        commit()
        return interval
      },

      // The result of one exercise question.
      recordAnswer({ keys = [], parts = null, skill = 'recog', correct: overall, type, mode, prompt, given, answer }) {
        const s = S()
        const now = Date.now()
        const d = day(now)
        d.ex += 1
        if (overall) d.exOk += 1
        if (mode) {
          const p = (s.practice[mode] ||= { n: 0, ok: 0, last: 0 })
          p.n += 1
          if (overall) p.ok += 1
          p.last = now
        }
        // a question with several answers (a whole family) scores each word on its own
        const verdict = {}
        if (parts) for (const p of parts) for (const k of p.keys) verdict[k] = verdict[k] || p.correct
        for (const key of keys) {
          const card = s.words[key]
          if (!card) continue
          const correct = parts ? !!verdict[key] : overall
          const was = isMastered(card)
          card[skill] = bump(card[skill] || 0, correct)
          if (correct) {
            card.ok += 1
          } else {
            // a wrong answer brings the word back soon
            card.bad += 1
            card.lapses += 1
            card.stage = Math.max(0, card.stage - 2)
            card.due = Math.min(card.due, now + (s.settings.intervals[0] || 10) * MIN)
          }
          card.last = now
          afterChange(card, was, now)
        }
        if (!overall) {
          s.mistakes.unshift({ t: now, keys, type, prompt: String(prompt || '').slice(0, 300), given: String(given || '').slice(0, 200), answer: String(answer || '').slice(0, 200) })
          if (s.mistakes.length > 400) s.mistakes.length = 400
        }
        commit()
      },
      clearMistakes() { S().mistakes = []; commit() },
      removeMistake(t) { S().mistakes = S().mistakes.filter((m) => m.t !== t); commit() },

      toggleBookmark(key) {
        const b = S().bookmarks
        if (b[key]) delete b[key]
        else b[key] = Date.now()
        commit()
      },
      setNote(key, patch) {
        const n = (S().notes[key] ||= { note: '', memory: '', sentences: [] })
        Object.assign(n, patch)
        if (!n.note && !n.memory && !(n.sentences || []).length) delete S().notes[key]
        commit()
      },

      // ----- the learner's own vocabulary -----
      saveCustomFamily(fam) {
        const s = S()
        const clean = normalizeFamily({ ...fam, id: fam.id || `my-${slug(fam.base || (fam.members[0] && fam.members[0].word))}` })
        const i = s.custom.findIndex((f) => f.id === clean.id)
        if (i >= 0) s.custom[i] = clean
        else s.custom.push(clean)
        commit(true)
        return clean.id
      },
      deleteCustomFamily(id) { S().custom = S().custom.filter((f) => f.id !== id); commit(true) },
      importFamilies(list) {
        const s = S()
        let added = 0
        let updated = 0
        for (const raw of list) {
          const fam = normalizeFamily({ ...raw, id: raw.id || `my-${slug(raw.base || (raw.members && raw.members[0] && raw.members[0].word))}` })
          if (!fam.id || !fam.members.length) continue
          const i = s.custom.findIndex((f) => f.id === fam.id)
          if (i >= 0) { s.custom[i] = fam; updated++ } else { s.custom.push(fam); added++ }
        }
        commit(true)
        return { added, updated }
      },
      saveOverride(key, patch) { S().overrides[key] = { ...(S().overrides[key] || {}), ...patch }; commit(true) },
      clearOverride(key) { delete S().overrides[key]; commit(true) },
      // Corrections the editors published after this build. Not saved with the learner's data.
      setPublished(p) {
        const empty = !p || (!Object.keys(p.words || {}).length && !Object.keys(p.families || {}).length)
        setPublished((cur) => (empty ? (cur ? null : cur) : p))
      },

      saveDraft(id, text) {
        if (text) S().drafts[id] = { text, t: Date.now() }
        else delete S().drafts[id]
        commit()
      },
      setAssessment(result) { S().assessment = result; commit() },
      setReading(id, result) { S().reading[id] = { t: Date.now(), ...result }; commit() },
      addReport(r) {
        const rec = { id: `r${Date.now().toString(36)}`, t: Date.now(), sent: false, ...r }
        S().reports.unshift(rec)
        if (S().reports.length > 200) S().reports.length = 200
        commit()
        return rec
      },
      updateReport(id, patch) { const r = S().reports.find((x) => x.id === id); if (r) { Object.assign(r, patch); commit() } },
      removeReport(id) { S().reports = S().reports.filter((x) => x.id !== id); commit() },
      // Replace the local state with one that came from the account (already merged by the caller).
      adopt(raw) { ref.current = migrate(raw); setTick((n) => n + 1); setDataVersion((v) => v + 1); clearTimeout(timer.current); timer.current = setTimeout(flush, 250) },

      restore(raw) { ref.current = migrate(raw); commit(true) },
      resetProgress() {
        const s = S()
        Object.assign(s, { words: {}, families: {}, log: {}, mistakes: [], assessment: null, practice: {}, reading: {}, roadmap: { checks: {} } })
        // The time of the reset travels with the settings, so another signed-in device
        // cannot bring the old progress back at its next sync.
        s.settings.progressResetAt = Date.now()
        commit()
      },
      resetAll() { ref.current = defaultState(); ref.current.settings.progressResetAt = Date.now(); commit(true) },
    }
  }, [commit])

  const value = useMemo(
    () => (ready ? { s: ref.current, tick, index, act, storage, wordKey, flush } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready, tick, index, act, storage, flush],
  )

  if (!ready) {
    return (
      <div className="boot" role="status" aria-label="Loading your vocabulary">
        <div className="boot-side">{[120, 150, 110, 140, 130, 100, 150, 120].map((w, i) => <span key={i} className="sk" style={{ width: w, height: 16 }} />)}</div>
        <div className="boot-main"><span className="sk" style={{ width: 240, height: 26 }} /><span className="sk" style={{ height: 140 }} /><span className="sk" style={{ height: 240 }} /></div>
      </div>
    )
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
