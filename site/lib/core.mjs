// Shared helpers for the site build: paths, configuration, escaping, text utilities.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
export const SITE = path.join(ROOT, 'site')
// SITE_DIST and SITE_CONFIG exist for trial builds: another output folder and another
// configuration file, so that a test never touches dist/ or site/site.config.json.
export const DIST = process.env.SITE_DIST ? path.resolve(process.env.SITE_DIST) : path.join(ROOT, 'dist')
export const fromRoot = (...p) => path.join(ROOT, ...p)
export const readText = (...p) => fs.readFileSync(fromRoot(...p), 'utf8')
export const readJson = (...p) => JSON.parse(readText(...p))

// ----- configuration -----
// A link the site may show: a filled-in, well-formed https:// address. Anything else is ''.
export function httpsUrl(value) {
  const v = String(value ?? '').trim()
  if (!v) return ''
  try {
    const u = new URL(v)
    return u.protocol === 'https:' && u.hostname.includes('.') && !u.username && !u.password ? u.href : ''
  } catch { return '' }
}

// The four named providers, in the order and with the labels the pages use.
// "kind" only decides which heading a link is listed under on /support/.
export const SUPPORT_PROVIDERS = [
  { id: 'buyMeACoffee', label: 'Buy Me a Coffee', kind: 'once', host: 'buymeacoffee.com' },
  { id: 'kofi', label: 'Support on Ko-fi', kind: 'once', host: 'ko-fi.com' },
  { id: 'patreon', label: 'Support on Patreon', kind: 'recurring', host: 'patreon.com' },
  { id: 'githubSponsors', label: 'Sponsor on GitHub', kind: 'recurring', host: 'github.com' },
]

export function loadConfig() {
  const env = process.env
  const file = env.SITE_CONFIG ? JSON.parse(fs.readFileSync(path.resolve(env.SITE_CONFIG), 'utf8')) : readJson('site', 'site.config.json')
  const notes = [] // problems found in the configuration; the build prints them as warnings
  const link = (name, raw) => {
    const url = httpsUrl(raw)
    if (String(raw ?? '').trim() && !url) notes.push(`${name} is not a valid https:// address ("${String(raw).trim()}"), so it is not shown anywhere.`)
    return url
  }
  const fileSupport = file.support && typeof file.support === 'object' ? file.support : {}
  const supportLinks = []
  for (const p of SUPPORT_PROVIDERS) {
    const url = link(`support.${p.id}`, fileSupport[p.id])
    if (!url) continue
    const host = new URL(url).hostname.replace(/^www\./, '')
    if (host !== p.host && !host.endsWith(`.${p.host}`)) notes.push(`support.${p.id} points to ${host}, not ${p.host}. It is shown as "${p.label}"; check the address.`)
    supportLinks.push({ id: p.id, label: p.label, kind: p.kind, url, host })
  }
  for (const [i, o] of (Array.isArray(fileSupport.other) ? fileSupport.other : []).entries()) {
    const label = String(o?.label ?? '').trim()
    const url = link(`support.other[${i}].url`, o?.url)
    if (url && !label) notes.push(`support.other[${i}] has an address but no label, so it is not shown.`)
    if (url && label) supportLinks.push({ id: `other-${i}`, label, kind: 'other', url, host: new URL(url).hostname.replace(/^www\./, '') })
  }
  const cfg = {
    name: file.name || 'Lexivane',
    siteUrl: String(env.SITE_URL ?? file.siteUrl ?? '').trim().replace(/\/+$/, ''),
    operator: String(env.SITE_OPERATOR ?? file.operator ?? '').trim(),
    contactEmail: String(env.SITE_CONTACT_EMAIL ?? file.contactEmail ?? '').trim(),
    legalReviewed: file.legalReviewed === true,
    // the public source repository; every "repository" link uses it and is left out while it is empty
    repoUrl: link('repoUrl', env.SITE_REPO_URL ?? file.repoUrl).replace(/(?:\.git)?\/*$/, ''),
    supportLinks,
    notes,
  }
  if (cfg.siteUrl && !/^https?:\/\/[^/\s]+/i.test(cfg.siteUrl)) {
    throw new Error(`siteUrl must be an absolute http(s) address, got "${cfg.siteUrl}"`)
  }
  return cfg
}

// An external link. Every one carries rel="noopener".
export const extLink = (url, html, cls = '') => `<a${cls ? ` class="${cls}"` : ''} href="${esc(url)}" rel="noopener">${html}</a>`

export const NOT_SET = {
  operator: '[operator not configured]',
  contactEmail: '[contact address not configured]',
  siteUrl: '[site address not configured]',
}

// ----- text -----
export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
export const slugify = (w) => String(w).toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')
export const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)
export const num = (n) => Number(n).toLocaleString('en-US')
export const plural = (n, one, many = one + 's') => `${num(n)} ${n === 1 ? one : many}`

// Shorten to at most `max` characters on a word boundary; adds an ellipsis when cut.
export function clip(text, max) {
  const t = String(text || '').replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max - 1)
  const at = cut.lastIndexOf(' ')
  return (at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,;:.(–—-]+$/, '') + '…'
}

// The longest of several candidate titles that still fits; the last one is the fallback.
export function fitTitle(candidates, max = 60) {
  return candidates.find((t) => t.length <= max) || candidates[candidates.length - 1]
}

export const list = (items, word = 'and') => {
  const a = items.filter(Boolean)
  if (a.length <= 1) return a.join('')
  if (a.length === 2) return `${a[0]} ${word} ${a[1]}`
  return `${a.slice(0, -1).join(', ')} ${word} ${a[a.length - 1]}`
}

// tiny stable hash (FNV-1a) for deterministic ordering and cache versions
export function hash(str) {
  let h = 0x811c9dc5
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

// ----- output -----
export class Output {
  constructor() {
    this.pages = [] // { path, type, noindex, lastmod }
    this.counts = new Map()
    this.bytes = 0
    this.files = 0
    this.changed = 0
    this.written = new Set() // every file this build produced, relative to dist/
    this.dirs = new Set()
  }
  // Writes only when the content differs, so a rebuild touches few files.
  writeFile(rel, content) {
    const file = path.join(DIST, rel)
    const buf = typeof content === 'string' ? Buffer.from(content) : content
    const dir = path.dirname(file)
    if (!this.dirs.has(dir)) { fs.mkdirSync(dir, { recursive: true }); this.dirs.add(dir) }
    let same = false
    try { same = fs.statSync(file).size === buf.length && fs.readFileSync(file).equals(buf) } catch { /* new file */ }
    if (!same) { fs.writeFileSync(file, buf); this.changed++ }
    this.written.add(rel.split(path.sep).join('/'))
    this.files++
    this.bytes += buf.length
  }
  copyFile(rel, from) {
    this.writeFile(rel, fs.readFileSync(from))
  }
  // Removes files from earlier builds that this build did not produce. Only the
  // top-level names in `owned` are looked at, so dist/app/ is never touched.
  prune(owned) {
    let removed = 0
    const visit = (dir, rel) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        const r = rel ? `${rel}/${entry.name}` : entry.name
        if (entry.isDirectory()) {
          visit(full, r)
          if (!fs.readdirSync(full).length) fs.rmdirSync(full)
        } else if (!this.written.has(r)) {
          fs.rmSync(full, { force: true })
          removed++
        }
      }
    }
    for (const name of fs.readdirSync(DIST)) {
      if (name === 'app' || !owned(name)) continue
      const full = path.join(DIST, name)
      if (fs.statSync(full).isDirectory()) {
        visit(full, name)
        if (!fs.readdirSync(full).length) fs.rmdirSync(full)
      } else if (!this.written.has(name)) {
        fs.rmSync(full, { force: true })
        removed++
      }
    }
    return removed
  }
  // urlPath: '/', '/words/create/', or '/404.html'
  page(type, urlPath, html, meta = {}) {
    const rel = urlPath.endsWith('/') ? `${urlPath.slice(1)}index.html` : urlPath.slice(1)
    this.writeFile(rel, html)
    this.pages.push({ path: urlPath, type, ...meta })
    this.counts.set(type, (this.counts.get(type) || 0) + 1)
  }
}

export function walk(dir, base = dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, base, out)
    else out.push(path.relative(base, full).split(path.sep).join('/'))
  }
  return out
}
