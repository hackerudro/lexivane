// Checks the built site in dist/. Exits with code 1 when something is wrong.
//
//   node site/check.mjs
//
// Fails on: duplicate titles or meta descriptions, a missing or wrong canonical link
// when siteUrl is set, pages without exactly one <h1>, broken internal links (pages,
// files and #fragments), HTML files over 200 KB, images without alt, missing lang,
// invalid JSON-LD, sitemap entries without a page, a missing required page (/vocabulary/,
// /ielts/, every band pathway in src/data/bands.json, /ielts/roadmap/, /support/,
// /open-source/), a home page whose "Explore N Words" number is not the number of
// entries in the library, a redirect page that is indexable or points nowhere, an
// external link without rel="noopener", and a repository or support link that the
// configuration does not hold. Long titles and descriptions are reported as notes only.
import fs from 'node:fs'
import path from 'node:path'
import { DIST, walk, readJson, num } from './lib/core.mjs'
import { loadData } from './lib/data.mjs'

const MAX_BYTES = 200 * 1024
const SHOW = 12

if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html not found. Run the build first: node site/build.mjs')
  process.exit(1)
}
const buildFile = path.join(DIST, 'data', 'build.json')
const build = fs.existsSync(buildFile) ? JSON.parse(fs.readFileSync(buildFile, 'utf8')) : { siteUrl: '', hasApp: false }
const siteUrl = build.siteUrl || ''
const hasApp = fs.existsSync(path.join(DIST, 'app', 'index.html'))

const files = walk(DIST).filter((f) => f.endsWith('.html') && !f.startsWith('app/'))
const urlOf = (rel) => (rel === 'index.html' ? '/' : rel.endsWith('/index.html') ? `/${rel.slice(0, -'index.html'.length)}` : `/${rel}`)
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&amp;/g, '&')

const errors = new Map() // kind -> [message]
const fail = (kind, msg) => { if (!errors.has(kind)) errors.set(kind, []); errors.get(kind).push(msg) }
const notes = []

const titles = new Map()
const descriptions = new Map()
const idCache = new Map()
const htmlCache = new Map()
const read = (rel) => {
  if (!htmlCache.has(rel)) htmlCache.set(rel, fs.readFileSync(path.join(DIST, rel), 'utf8'))
  return htmlCache.get(rel)
}
const idsOf = (rel) => {
  if (!idCache.has(rel)) {
    const ids = new Set()
    for (const m of read(rel).matchAll(/\sid="([^"]+)"/g)) ids.add(decode(m[1]))
    idCache.set(rel, ids)
  }
  return idCache.get(rel)
}
// an address inside the site -> the file that serves it (or null)
const existsCache = new Map()
function resolve(pathname) {
  if (existsCache.has(pathname)) return existsCache.get(pathname)
  let rel = decodeURIComponent(pathname).replace(/^\//, '')
  let found = null
  if (rel === '' || rel.endsWith('/')) {
    if (fs.existsSync(path.join(DIST, rel, 'index.html'))) found = `${rel}index.html`
  } else if (fs.existsSync(path.join(DIST, rel)) && fs.statSync(path.join(DIST, rel)).isFile()) {
    found = rel
  }
  existsCache.set(pathname, found)
  return found
}

let links = 0
let appLinks = 0
let longTitles = 0
let longDescriptions = 0
let maxBytes = 0
let maxFile = ''
let noindex = 0
let jsonld = 0
let redirects = 0
let external = 0
const externalHosts = new Set()

// The links the build took from the configuration. Any other external address in a page is
// an error, which is how an invented repository or support link would be caught.
const allowedExternal = new Set([build.repoUrl, ...(build.supportLinks || []).map((l) => l.url)].filter(Boolean))
const allowed = (href) => [...allowedExternal].some((a) => href === a || href.startsWith(a.endsWith('/') ? a : `${a}/`))

for (const rel of files) {
  const html = fs.readFileSync(path.join(DIST, rel), 'utf8')
  const url = urlOf(rel)
  const bytes = Buffer.byteLength(html)
  if (bytes > maxBytes) { maxBytes = bytes; maxFile = url }
  if (bytes > MAX_BYTES) fail('Pages over 200 KB', `${url} is ${(bytes / 1024).toFixed(0)} KB`)

  // A redirect page (an address that has moved) is not a real page: it must be noindex,
  // point at a page that exists, and carry that page's address as its canonical link.
  const refresh = /<meta http-equiv="refresh" content="0; url=([^"]+)">/.exec(html)
  if (refresh) {
    redirects++
    noindex++
    const to = decode(refresh[1])
    const target = resolve(to)
    if (!/<html lang="en">/.test(html)) fail('Missing lang="en"', url)
    if (!/<meta name="robots" content="[^"]*noindex/.test(html)) fail('Redirect page', `${url} is not marked noindex`)
    if (!target) fail('Redirect page', `${url} points to ${to}, which has no page`)
    else if (/<meta http-equiv="refresh"/.test(read(target))) fail('Redirect page', `${url} points to another redirect (${to})`)
    const canon = (/<link rel="canonical" href="([^"]*)"/.exec(html) || [])[1]
    if (siteUrl && decode(canon || '') !== siteUrl + to) fail('Redirect page', `${url} has no canonical link to ${siteUrl + to}`)
    if (!siteUrl && canon) fail('Canonical without siteUrl', url)
    if (!html.includes(`<a href="${refresh[1]}"`)) fail('Redirect page', `${url} has no plain link to ${to}`)
    if ((html.match(/<h1[\s>]/g) || []).length !== 1) fail('Not exactly one <h1>', `${url} (redirect page)`)
    continue
  }

  if (!/<html lang="en">/.test(html)) fail('Missing lang="en"', url)
  for (const tag of ['<header', '<nav', '<main', '<footer']) if (!html.includes(tag)) fail('Missing landmark', `${url} has no ${tag}>`)

  const title = decode((/<title>([\s\S]*?)<\/title>/.exec(html) || [])[1] || '').trim()
  const description = decode((/<meta name="description" content="([^"]*)"/.exec(html) || [])[1] || '').trim()
  if (!title) fail('Missing title', url)
  else { if (!titles.has(title)) titles.set(title, []); titles.get(title).push(url) }
  if (!description) fail('Missing meta description', url)
  else { if (!descriptions.has(description)) descriptions.set(description, []); descriptions.get(description).push(url) }
  if (title.length > 60) longTitles++
  if (description.length > 160) { longDescriptions++; notes.push(`description over 160 characters (${description.length}): ${url}`) }

  const isNoindex = /<meta name="robots" content="[^"]*noindex/.test(html)
  if (isNoindex) noindex++
  const canonical = (/<link rel="canonical" href="([^"]*)"/.exec(html) || [])[1]
  if (siteUrl && rel !== '404.html') {
    if (!canonical) fail('Missing canonical', url)
    else if (decode(canonical) !== siteUrl + url) fail('Wrong canonical', `${url} -> ${canonical}`)
  }
  if (!siteUrl && canonical) fail('Canonical without siteUrl', url)
  if (!siteUrl && /property="og:url"|property="og:image"/.test(html)) fail('og:url or og:image without siteUrl', url)

  const h1 = (html.match(/<h1[\s>]/g) || []).length
  if (h1 !== 1) fail('Not exactly one <h1>', `${url} has ${h1}`)

  for (const m of html.matchAll(/<img\b[^>]*>/g)) if (!/\salt="/.test(m[0])) fail('Image without alt', `${url}: ${m[0].slice(0, 80)}`)

  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    jsonld++
    try { JSON.parse(m[1]) } catch (err) { fail('Invalid JSON-LD', `${url}: ${err.message}`) }
  }

  const ownIds = new Set()
  for (const m of html.matchAll(/\sid="([^"]+)"/g)) {
    const id = decode(m[1])
    if (ownIds.has(id)) fail('Duplicate id', `${url}: #${id}`)
    ownIds.add(id)
  }
  idCache.set(rel, ownIds)

  // external links: only addresses from the configuration, always https and rel="noopener"
  for (const m of html.matchAll(/<a\b[^>]*\shref="((?:https?:)?\/\/[^"]*)"[^>]*>/g)) {
    const href = decode(m[1])
    if (siteUrl && (href === siteUrl || href.startsWith(`${siteUrl}/`))) continue // the site's own address, as on the legal pages
    external++
    try { externalHosts.add(new URL(href).hostname) } catch { /* reported below */ }
    if (!href.startsWith('https://')) fail('External link', `${url} -> ${href} is not an https:// address`)
    if (!/\srel="[^"]*\bnoopener\b/.test(m[0])) fail('External link', `${url} -> ${href} has no rel="noopener"`)
    if (!allowed(href)) fail('External link', `${url} -> ${href} is not the repository or a support link from site/site.config.json`)
  }

  for (const m of html.matchAll(/\s(?:href|src)="([^"]*)"/g)) {
    const raw = decode(m[1])
    if (!raw || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(raw)) continue // external (checked above), mailto:, data:
    links++
    let target
    try { target = new URL(raw, `http://site.invalid${url}`) } catch { fail('Broken internal link', `${url} -> ${raw}`); continue }
    if (target.pathname === '/app' || target.pathname.startsWith('/app/')) {
      appLinks++
      if (hasApp && !resolve(target.pathname)) fail('Broken internal link', `${url} -> ${raw}`)
      continue
    }
    const file = target.pathname === url ? rel : resolve(target.pathname)
    if (!file) { fail('Broken internal link', `${url} -> ${raw}`); continue }
    if (target.hash.length > 1 && file.endsWith('.html')) {
      const id = decodeURIComponent(target.hash.slice(1))
      if (!idsOf(file).has(id)) fail('Broken fragment', `${url} -> ${raw}`)
    }
  }
}

for (const [title, urls] of titles) if (urls.length > 1) fail('Duplicate title', `"${title}" on ${urls.slice(0, 4).join(', ')}${urls.length > 4 ? ` and ${urls.length - 4} more` : ''}`)
for (const [d, urls] of descriptions) if (urls.length > 1) fail('Duplicate meta description', `"${d.slice(0, 70)}…" on ${urls.slice(0, 4).join(', ')}${urls.length > 4 ? ` and ${urls.length - 4} more` : ''}`)

// ----- pages that must exist, and numbers that must be the real ones -----
const library = await loadData(() => {})
const bandSlugs = (readJson('src', 'data', 'bands.json').bands || []).map((b) => b.slug)
const required = ['/vocabulary/', '/ielts/', '/ielts/roadmap/', '/support/', '/open-source/', ...bandSlugs.map((s) => `/ielts/${s}/`)]
const isRedirect = (file) => /<meta http-equiv="refresh"/.test(read(file))
const isNoindex = (file) => /<meta name="robots" content="[^"]*noindex/.test(read(file))
for (const p of required) {
  const file = resolve(p)
  if (!file) fail('Missing required page', p)
  else if (isRedirect(file)) fail('Missing required page', `${p} is only a redirect`)
  else if (isNoindex(file)) fail('Missing required page', `${p} is marked noindex`)
}
if (!bandSlugs.length) fail('Missing required page', 'src/data/bands.json lists no band pathway')
{
  const home = read('index.html')
  const m = /<a\b[^>]*href="([^"]*)"[^>]*>Explore ([\d,]+) Words<\/a>/.exec(home)
  if (!m) fail('Home page', 'the "Explore N Words" button is missing')
  else {
    if (Number(m[2].replace(/,/g, '')) !== library.stats.words) fail('Home page', `the button says "Explore ${m[2]} Words" but the library has ${num(library.stats.words)} entries`)
    if (m[1] !== '/vocabulary/') fail('Home page', `the "Explore N Words" button leads to ${m[1]}, not /vocabulary/`)
  }
  if (build.stats && build.stats.words !== library.stats.words) fail('Home page', `the site was built from ${num(build.stats.words)} entries but the library now has ${num(library.stats.words)}; build again`)
  for (const b of library.bands) {
    const file = resolve(b.href)
    if (!file) continue
    const page = read(file)
    if (!page.includes(`Planning target ${num(b.target)} entries`)) fail('Band pathway', `${b.href} does not show its planning target (${num(b.target)})`)
    if (b.library == null) continue
    if (!page.includes(`<dd>${num(b.library)}<small>`)) fail('Band pathway', `${b.href} does not show the real number of entries in the library (${num(b.library)})`)
    if (b.library < b.target && !page.includes('The library does not yet cover this pathway')) fail('Band pathway', `${b.href} does not say that the library is below the planning target`)
  }
  const support = resolve('/support/')
  if (support && !(build.supportLinks || []).length && !read(support).includes('No support channel has been set up')) fail('Support page', 'no provider is configured, but the page does not say so')
  const open = resolve('/open-source/')
  if (open && !build.repoUrl && !read(open).includes('repository address has not been configured')) fail('Open source page', 'repoUrl is empty, but the page does not say so')
}

// sitemap and robots
let sitemapUrls = 0
const sitemapLocs = new Set()
const robots = fs.existsSync(path.join(DIST, 'robots.txt')) ? fs.readFileSync(path.join(DIST, 'robots.txt'), 'utf8') : ''
if (!/Disallow: \/app\//.test(robots)) fail('robots.txt', 'does not disallow /app/')
if (siteUrl) {
  if (!robots.includes(`Sitemap: ${siteUrl}/sitemap.xml`)) fail('robots.txt', 'has no Sitemap line')
  const sitemapFiles = fs.readdirSync(DIST).filter((f) => /^sitemap.*\.xml$/.test(f))
  if (!sitemapFiles.includes('sitemap.xml')) fail('Sitemap', 'sitemap.xml is missing although siteUrl is set')
  for (const f of sitemapFiles) {
    const xml = fs.readFileSync(path.join(DIST, f), 'utf8')
    if (xml.includes('<sitemapindex')) continue
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
    if (locs.length > 5000) fail('Sitemap', `${f} has ${locs.length} addresses (limit 5,000 per file)`)
    for (const loc of locs) {
      sitemapUrls++
      sitemapLocs.add(loc)
      if (!loc.startsWith(siteUrl + '/')) { fail('Sitemap', `${loc} is outside ${siteUrl}`); continue }
      const file = resolve(loc.slice(siteUrl.length))
      if (!file) fail('Sitemap', `${loc} has no page`)
      else if (/<meta name="robots" content="[^"]*noindex/.test(read(file))) fail('Sitemap', `${loc} is noindex but listed`)
    }
  }
  for (const p of required) if (resolve(p) && !sitemapLocs.has(siteUrl + p)) fail('Sitemap', `${p} is not listed`)
  for (const loc of sitemapLocs) if (loc.startsWith(`${siteUrl}/explorer/`)) fail('Sitemap', `${loc} is a moved address and must not be listed`)
} else {
  if (fs.readdirSync(DIST).some((f) => /^sitemap.*\.xml$/.test(f))) fail('Sitemap', 'a sitemap exists although siteUrl is empty')
  if (/Sitemap:/.test(robots)) fail('robots.txt', 'has a Sitemap line although siteUrl is empty')
}

// service worker and manifest
const sw = fs.existsSync(path.join(DIST, 'sw.js')) ? fs.readFileSync(path.join(DIST, 'sw.js'), 'utf8') : ''
if (!sw) fail('Service worker', 'dist/sw.js is missing')
else {
  if (/__CACHE_VERSION__'|= __PRECACHE__|= __HAS_APP__/.test(sw)) fail('Service worker', 'placeholders were not replaced')
  const list = /const PRECACHE = (\[[\s\S]*?\])\n/.exec(sw)
  try {
    for (const u of JSON.parse(list[1])) if (!resolve(u.split('?')[0])) fail('Service worker', `precache entry ${u} has no file`)
  } catch { fail('Service worker', 'the precache list could not be read') }
}
try {
  const manifest = JSON.parse(fs.readFileSync(path.join(DIST, 'manifest.webmanifest'), 'utf8'))
  for (const icon of manifest.icons || []) if (!resolve(icon.src)) fail('Manifest', `icon ${icon.src} has no file`)
  if (manifest.start_url !== '/app/' || manifest.scope !== '/') fail('Manifest', 'start_url must be /app/ and scope /')
} catch (err) { fail('Manifest', `manifest.webmanifest: ${err.message}`) }

// ----- report -----
console.log(`Lexivane site check: ${files.length} HTML pages in dist/ (${siteUrl ? `siteUrl ${siteUrl}` : 'siteUrl not set'}; dist/app/ ${hasApp ? 'present' : 'not built'})`)
console.log(`  titles: ${titles.size} unique, ${longTitles} over 60 characters`)
console.log(`  descriptions: ${descriptions.size} unique, ${longDescriptions} over 160 characters`)
console.log(`  internal links checked: ${links.toLocaleString('en-US')}${appLinks ? ` (${appLinks.toLocaleString('en-US')} point to /app/${hasApp ? '' : ', not checked because dist/app/ is not built'})` : ''}`)
console.log(`  largest page: ${maxFile} at ${(maxBytes / 1024).toFixed(0)} KB (limit 200 KB)`)
console.log(`  JSON-LD blocks parsed: ${jsonld.toLocaleString('en-US')}; noindex pages: ${noindex}; sitemap addresses: ${siteUrl ? sitemapUrls.toLocaleString('en-US') : 'none (siteUrl not set)'}`)
console.log(`  required pages: ${required.length} checked (${bandSlugs.length} band pathways); redirect pages: ${redirects}; home button: Explore ${num(library.stats.words)} Words`)
console.log(`  external links: ${external}${externalHosts.size ? ` to ${[...externalHosts].sort().join(', ')}` : ''} (repository ${build.repoUrl ? 'configured' : 'not configured'}; support providers: ${(build.supportLinks || []).length})`)
for (const n of notes.slice(0, SHOW)) console.log(`  note: ${n}`)

if (!errors.size) {
  console.log('PASS: no duplicate titles or descriptions, one <h1> per page, no broken internal links, no page over 200 KB, no image without alt.')
  process.exit(0)
}
let total = 0
for (const [kind, list] of errors) {
  total += list.length
  console.log(`\nFAIL ${kind} (${list.length})`)
  for (const msg of list.slice(0, SHOW)) console.log(`  ${msg}`)
  if (list.length > SHOW) console.log(`  … and ${list.length - SHOW} more`)
}
console.log(`\n${total} problem${total === 1 ? '' : 's'} found.`)
process.exit(1)
