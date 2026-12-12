// Localization. Two separate things live here:
//   1. interface locales (the app's own text)        -> UI_LOCALES, t()
//   2. vocabulary translations (meanings of entries) -> VOCAB_TRANSLATIONS
// A language is offered to learners only when its `status` says it is usable.
import en from './en.js'

export const UI_LOCALES = [
  { id: 'en', name: 'English', native: 'English', dir: 'ltr', status: 'complete' },
  { id: 'bn', name: 'Bengali', native: 'বাংলা', dir: 'ltr', status: 'planned' },
  { id: 'hi', name: 'Hindi', native: 'हिन्दी', dir: 'ltr', status: 'planned' },
  { id: 'ar', name: 'Arabic', native: 'العربية', dir: 'rtl', status: 'planned' },
  { id: 'es', name: 'Spanish', native: 'Español', dir: 'ltr', status: 'planned' },
  { id: 'fr', name: 'French', native: 'Français', dir: 'ltr', status: 'planned' },
  { id: 'pt', name: 'Portuguese', native: 'Português', dir: 'ltr', status: 'planned' },
  { id: 'zh', name: 'Mandarin Chinese', native: '中文', dir: 'ltr', status: 'planned' },
  { id: 'ja', name: 'Japanese', native: '日本語', dir: 'ltr', status: 'planned' },
  { id: 'ko', name: 'Korean', native: '한국어', dir: 'ltr', status: 'planned' },
  { id: 'de', name: 'German', native: 'Deutsch', dir: 'ltr', status: 'planned' },
]
// Catalog loaders for locales other than English. Add `xx: () => import('./locales/xx.js')`
// and set the locale's status to 'complete' (or 'partial') to make it selectable.
const LOADERS = {}

// Translations of the vocabulary itself. `field` is the property on each word entry.
// 'unreviewed' = drafted and machine-checked, not yet verified by a human editor.
export const VOCAB_TRANSLATIONS = [
  { id: 'bn', name: 'Bengali', native: 'বাংলা', field: 'bn', dir: 'ltr', status: 'unreviewed' },
]
export const NATIVE_LANGUAGES = [
  ...UI_LOCALES.filter((l) => l.id !== 'en').map(({ id, name, native }) => ({ id, name, native })),
  { id: 'other', name: 'Another language', native: '' },
]
export const selectableLocales = () => UI_LOCALES.filter((l) => l.status === 'complete' || l.status === 'partial')
export const translationFor = (lang) => VOCAB_TRANSLATIONS.find((v) => v.id === lang) || null

const catalogs = { en }
let current = 'en'
const listeners = new Set()

export const locale = () => current
export const dirOf = (id) => (UI_LOCALES.find((l) => l.id === id) || {}).dir || 'ltr'
export const onLocaleChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }

export async function setLocale(id) {
  const ok = selectableLocales().some((l) => l.id === id)
  const next = ok ? id : 'en'
  if (!catalogs[next] && LOADERS[next]) catalogs[next] = (await LOADERS[next]()).default
  current = catalogs[next] ? next : 'en'
  if (typeof document !== 'undefined') {
    document.documentElement.lang = current
    document.documentElement.dir = dirOf(current)
  }
  listeners.forEach((fn) => fn(current))
  return current
}

const plural = (n) => { try { return new Intl.PluralRules(current).select(n) } catch (e) { return n === 1 ? 'one' : 'other' } }

// t('key', { n: 3 }) -> text. A key with plural forms is stored as key_one / key_other.
// Missing keys fall back to English, then to the key itself, so nothing renders blank.
export function t(key, vars) {
  const cat = catalogs[current] || en
  let s = cat[key] ?? en[key]
  if (s === undefined && vars && typeof vars.n === 'number') {
    const form = `${key}_${plural(vars.n)}`
    s = cat[form] ?? en[form] ?? cat[`${key}_other`] ?? en[`${key}_other`]
  }
  if (s === undefined) return key
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? String(vars[k]) : m)) : s
}
export const fmtNumber = (n) => { try { return new Intl.NumberFormat(current).format(n) } catch (e) { return String(n) } }
