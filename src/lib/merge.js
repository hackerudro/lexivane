// Combining two copies of the learning state (this device and the account).
// Pure functions: no React, no browser APIs, no imports. Safe to run in Node.
//
// The merge never throws on odd input: anything that is not the expected shape
// is treated as empty, so a damaged copy on one side cannot destroy the other.

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const obj = (v) => (isObj(v) ? v : {})
const arr = (v) => (Array.isArray(v) ? v : [])
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)))

export const MAX_MISTAKES = 400
export const MAX_REPORTS = 200

// The server refuses a state above 4 MB, measured on the text Postgres stores.
export const STATE_LIMIT_BYTES = 4194304
// Stop uploading a little below the limit, and tell the learner well before it.
export const STATE_REFUSE_BYTES = 3900000
export const STATE_WARN_BYTES = 3000000

function localDayKey(t) {
  const d = new Date(t)
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

// ---------- pieces ----------

// Later `last` wins; on a tie, the card with more answers.
function pickCard(a, b) {
  if (!isObj(a)) return isObj(b) ? b : null
  if (!isObj(b)) return a
  const la = num(a.last)
  const lb = num(b.last)
  if (la !== lb) return la > lb ? a : b
  return num(a.ok) + num(a.bad) >= num(b.ok) + num(b.bad) ? a : b
}

function mergeWords(a, b) {
  const out = {}
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const card = pickCard(a[k], b[k])
    if (card) out[k] = card
  }
  return out
}

// Union; the earliest introduction is the true one.
function mergeFamilies(a, b) {
  const out = {}
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = isObj(a[k]) ? a[k] : null
    const y = isObj(b[k]) ? b[k] : null
    if (!x || !y) { if (x || y) out[k] = x || y; continue }
    const ix = num(x.introduced) || Infinity
    const iy = num(y.introduced) || Infinity
    const first = ix <= iy ? x : y
    const other = first === x ? y : x
    out[k] = { ...other, ...first }
    const t = Math.min(ix, iy)
    if (Number.isFinite(t)) out[k].introduced = t
  }
  return out
}

// A day's counters only ever grow on one device, so the larger value is the better estimate.
function mergeLog(a, b) {
  const out = {}
  for (const day of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = obj(a[day])
    const y = obj(b[day])
    const rec = {}
    for (const f of new Set([...Object.keys(x), ...Object.keys(y)])) {
      const vx = x[f]
      const vy = y[f]
      rec[f] = typeof vx === 'number' || typeof vy === 'number' ? Math.max(num(vx), num(vy)) : (vx !== undefined ? vx : vy)
    }
    out[day] = rec
  }
  return out
}

// Practice counters only ever grow, so the larger count of each kind is the true one.
function mergePractice(a, b) {
  const out = {}
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = isObj(a[k]) ? a[k] : null
    const y = isObj(b[k]) ? b[k] : null
    if (!x || !y) { if (x || y) out[k] = x || y; continue }
    const big = num(y.n) > num(x.n) ? y : x
    out[k] = { n: num(big.n), ok: Math.min(num(big.n), num(big.ok)), last: Math.max(num(x.last), num(y.last)) }
  }
  return out
}

function mergeBookmarks(a, b) {
  const out = {}
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[k]
    const y = b[k]
    // keep the moment it was first bookmarked
    if (x && y) out[k] = num(x) && num(y) ? Math.min(x, y) : x
    else if (x || y) out[k] = x || y
  }
  return out
}

const longer = (x, y) => {
  const sx = typeof x === 'string' ? x : ''
  const sy = typeof y === 'string' ? y : ''
  return sy.length > sx.length ? sy : sx
}

function mergeNotes(a, b) {
  const out = {}
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = isObj(a[k]) ? a[k] : null
    const y = isObj(b[k]) ? b[k] : null
    if (!x || !y) { if (x || y) out[k] = x || y; continue }
    const seen = new Set()
    const sentences = []
    for (const s of [...arr(x.sentences), ...arr(y.sentences)]) {
      if (typeof s !== 'string') continue
      const id = s.trim()
      if (!id || seen.has(id)) continue
      seen.add(id)
      sentences.push(s)
    }
    out[k] = { ...y, ...x, note: longer(x.note, y.note), memory: longer(x.memory, y.memory), sentences }
  }
  return out
}

function mergeMistakes(a, b) {
  const byT = new Map()
  for (const m of [...a, ...b]) {
    if (!isObj(m)) continue
    const t = num(m.t)
    if (!byT.has(t)) byT.set(t, m)
  }
  return [...byT.values()].sort((x, y) => num(y.t) - num(x.t)).slice(0, MAX_MISTAKES)
}

function mergeReports(a, b) {
  const byId = new Map()
  for (const r of [...a, ...b]) {
    if (!isObj(r) || r.id === undefined || r.id === null) continue
    const prev = byId.get(r.id)
    // the same report on both sides: once one side has sent it, it is sent
    byId.set(r.id, prev ? { ...r, ...prev, sent: !!(prev.sent || r.sent) } : r)
  }
  return [...byId.values()].sort((x, y) => num(y.t) - num(x.t)).slice(0, MAX_REPORTS)
}

// Keyed records that carry their own time `t`: the later one wins.
function mergeByTime(a, b) {
  const out = {}
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[k]
    const y = b[k]
    if (x === undefined || x === null) { if (y !== undefined && y !== null) out[k] = y; continue }
    if (y === undefined || y === null) { out[k] = x; continue }
    out[k] = num(obj(y).t) > num(obj(x).t) ? y : x
  }
  return out
}

// Union by id; when both sides have the item, the side that changed later wins.
// An item's own `updated` time is used when both carry one.
function mergeCustom(a, b, aNewer) {
  const out = []
  const at = new Map()
  const put = (f, fromA) => {
    if (!isObj(f) || !f.id) return
    if (!at.has(f.id)) { at.set(f.id, out.length); out.push({ f, fromA }); return }
    const i = at.get(f.id)
    const cur = out[i]
    const tu = num(f.updated)
    const cu = num(cur.f.updated)
    const replace = tu && cu && tu !== cu ? tu > cu : (fromA ? aNewer : !aNewer)
    if (replace) out[i] = { f, fromA }
  }
  a.forEach((f) => put(f, true))
  b.forEach((f) => put(f, false))
  return out.map((x) => x.f)
}

function mergeOverrides(a, b, aNewer) {
  const out = {}
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = isObj(a[k]) ? a[k] : null
    const y = isObj(b[k]) ? b[k] : null
    if (!x || !y) { if (x || y) out[k] = x || y; continue }
    const xu = num(x.updated)
    const yu = num(y.updated)
    const preferA = xu && yu && xu !== yu ? xu > yu : aNewer
    out[k] = preferA ? x : y
  }
  return out
}

// A progress reset on one device must not be undone by an older copy on another.
// The reset time travels in settings.progressResetAt; anything older is dropped.
function dropBeforeReset(s, resetAt) {
  if (!resetAt) return s
  // A copy that carries the same reset time has already applied it: its counters for
  // the day of the reset are from after the reset. Any other copy loses that day too.
  const applied = num(s.settings.progressResetAt) === resetAt
  const words = {}
  for (const [k, c] of Object.entries(s.words)) {
    if (isObj(c) && num(c.introduced) >= resetAt) words[k] = c
  }
  const families = {}
  for (const [k, f] of Object.entries(s.families)) {
    if (isObj(f) && num(f.introduced) >= resetAt) families[k] = f
  }
  const firstDay = localDayKey(resetAt)
  const log = {}
  for (const [day, rec] of Object.entries(s.log)) if (day > firstDay || (applied && day === firstDay)) log[day] = rec
  const mistakes = s.mistakes.filter((m) => isObj(m) && num(m.t) >= resetAt)
  const assessment = isObj(s.assessment) && num(s.assessment.date) >= resetAt ? s.assessment : null
  // practice counters carry no dates: a copy that has not applied the reset loses them
  const practice = applied ? s.practice : {}
  return { ...s, words, families, log, mistakes, assessment, practice }
}

function shape(raw) {
  const s = clone(obj(raw))
  for (const k of ['words', 'families', 'log', 'bookmarks', 'notes', 'overrides', 'drafts', 'reading', 'settings', 'practice', 'roadmap']) s[k] = obj(s[k])
  s.roadmap = { ...s.roadmap, checks: obj(s.roadmap.checks) }
  for (const k of ['mistakes', 'custom', 'reports']) s[k] = arr(s[k])
  if (!isObj(s.assessment)) s.assessment = null
  return s
}

// ---------- public ----------

// Returns a new state that contains the progress of both copies.
// `local` is this device, `remote` is the account; neither is modified.
export function mergeStates(local, remote, now = Date.now()) {
  let a = shape(local)
  let b = shape(remote)
  const aNewer = num(a.updated) >= num(b.updated)
  const newer = aNewer ? a : b
  const older = aNewer ? b : a

  const resetAt = Math.max(num(a.settings.progressResetAt), num(b.settings.progressResetAt))
  a = dropBeforeReset(a, resetAt)
  b = dropBeforeReset(b, resetAt)

  const settings = { ...newer.settings }
  if (resetAt) settings.progressResetAt = resetAt
  // The set-up is done once per learner, not once per device: a fresh browser that signs
  // in must never ask the questions again, whichever copy happens to be newer.
  const os = older.settings
  if (os.onboarded) settings.onboarded = true
  if (!settings.goals && os.goals) settings.goals = os.goals
  const firstOnboard = [num(settings.onboardedAt), num(os.onboardedAt)].filter(Boolean)
  if (firstOnboard.length) settings.onboardedAt = Math.min(...firstOnboard)

  const assessment = !a.assessment ? b.assessment : !b.assessment ? a.assessment : (num(b.assessment.date) > num(a.assessment.date) ? b.assessment : a.assessment)
  const created = Math.min(num(a.created) || Infinity, num(b.created) || Infinity)

  return {
    // fields this version does not know about: keep them, the newer copy first
    ...older,
    ...newer,
    version: Math.max(num(a.version), num(b.version)) || 1,
    created: Number.isFinite(created) ? created : now,
    settings,
    words: mergeWords(a.words, b.words),
    families: mergeFamilies(a.families, b.families),
    log: mergeLog(a.log, b.log),
    mistakes: mergeMistakes(a.mistakes, b.mistakes),
    bookmarks: mergeBookmarks(a.bookmarks, b.bookmarks),
    notes: mergeNotes(a.notes, b.notes),
    overrides: mergeOverrides(a.overrides, b.overrides, aNewer),
    custom: mergeCustom(a.custom, b.custom, aNewer),
    drafts: mergeByTime(a.drafts, b.drafts),
    assessment,
    reports: mergeReports(a.reports, b.reports),
    reading: mergeByTime(a.reading, b.reading),
    practice: mergePractice(a.practice, b.practice),
    roadmap: { ...older.roadmap, ...newer.roadmap, checks: { ...older.roadmap.checks, ...newer.roadmap.checks } },
    lastActive: Math.max(num(a.lastActive), num(b.lastActive)),
    updated: now,
  }
}

// Plain counts for the "which copy do you want to keep" dialog and the account page.
export function summarize(state) {
  const s = obj(state)
  const words = obj(s.words)
  const families = obj(s.families)
  const log = obj(s.log)
  let lastActive = 0
  let mastered = 0
  for (const c of Object.values(words)) {
    if (!isObj(c)) continue
    if (num(c.last) > lastActive) lastActive = num(c.last)
    if (c.masteredAt) mastered += 1
  }
  for (const f of Object.values(families)) if (isObj(f) && num(f.introduced) > lastActive) lastActive = num(f.introduced)
  if (!lastActive) {
    const days = Object.keys(log).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort()
    if (days.length) lastActive = new Date(`${days[days.length - 1]}T12:00:00`).getTime() || 0
  }
  const counts = {
    families: Object.keys(families).length,
    words: Object.keys(words).length,
    mastered,
    activeDays: Object.keys(log).length,
    bookmarks: Object.keys(obj(s.bookmarks)).length,
    notes: Object.keys(obj(s.notes)).length,
    custom: arr(s.custom).length,
    lastActive,
    updated: num(s.updated),
  }
  counts.hasProgress = counts.families > 0 || counts.words > 0 || counts.activeDays > 0
  counts.hasData = counts.hasProgress || counts.bookmarks > 0 || counts.notes > 0 || counts.custom > 0 ||
    Object.keys(obj(s.overrides)).length > 0 || Object.keys(obj(s.drafts)).length > 0 ||
    Object.keys(obj(s.reading)).length > 0 || arr(s.mistakes).length > 0 || arr(s.reports).length > 0 || isObj(s.assessment)
  return counts
}

// Size of a JSON text as Postgres stores a jsonb value: UTF-8 bytes, plus one space
// after every ":" and "," that is not inside a string. Used to stay under the server limit.
export function storedSize(json) {
  const text = typeof json === 'string' ? json : JSON.stringify(json === undefined ? null : json)
  let bytes = 0
  let extra = 0
  let inString = false
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c < 0x80) bytes += 1
    else if (c < 0x800) bytes += 2
    else if (c >= 0xd800 && c <= 0xdbff) { bytes += 4; i++ } else bytes += 3
    if (inString) {
      // after a backslash JSON always writes one plain character: count it and move on
      if (c === 92) { bytes += 1; i++ } else if (c === 34) inString = false
    } else if (c === 34) inString = true
    else if (c === 58 || c === 44) extra += 1
  }
  return bytes + extra
}
