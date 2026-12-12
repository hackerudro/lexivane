export const MIN = 60000
export const DAY = 86400000

export function dayKey(t = Date.now()) {
  const d = new Date(t)
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

export function startOfDay(t = Date.now()) {
  const d = new Date(t)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export function shuffle(arr) {
  const a = arr.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export const sample = (arr, n) => shuffle(arr).slice(0, n)
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)]

export const norm = (s) =>
  String(s || '')
    .trim()
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[.!?,;:]+$/g, '')
    .replace(/\s+/g, ' ')

export const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)
export const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0)
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

export function fmtDate(t, opts = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!t) return '—'
  return new Date(t).toLocaleDateString(undefined, opts)
}

export function humanInterval(ms) {
  const m = Math.round(ms / MIN)
  if (m < 60) return `${Math.max(1, m)} min`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h`
  const d = Math.round(h / 24)
  if (d < 30) return `${d} day${d === 1 ? '' : 's'}`
  const mo = Math.round(d / 30)
  if (mo < 12) return `${mo} month${mo === 1 ? '' : 's'}`
  return `${(d / 365).toFixed(1)} years`
}

export function relDue(due, now = Date.now()) {
  const diff = due - now
  if (diff <= 0) {
    const late = -diff
    if (late < DAY) return 'due now'
    return `${Math.floor(late / DAY)} day${Math.floor(late / DAY) === 1 ? '' : 's'} overdue`
  }
  return `in ${humanInterval(diff)}`
}

export const articleFor = (w) => (/^[aeiou]/i.test(w) ? 'an' : 'a')

export function uid(prefix = 'id') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

export const slug = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
