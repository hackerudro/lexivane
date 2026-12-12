// Lexivane static site generator.
//
//   node site/build.mjs
//
// Writes the public website into dist/ and leaves dist/app/ (the Vite build of the
// learning workspace) untouched. Configuration: site/site.config.json, overridden by
// the environment variables SITE_URL, SITE_OPERATOR, SITE_CONTACT_EMAIL and SITE_REPO_URL.
// For a trial build, SITE_DIST names another output folder and SITE_CONFIG another
// configuration file (site/check.mjs honours SITE_DIST too).
import fs from 'node:fs'
import path from 'node:path'
import { ROOT, SITE, DIST, Output, fromRoot, hash, loadConfig, num, readText, walk } from './lib/core.mjs'
import { loadData } from './lib/data.mjs'
import { makeLayout } from './lib/layout.mjs'
import { loadContent, buildPages } from './lib/pages.mjs'
import { buildVocab } from './lib/vocab.mjs'
import { buildIelts } from './lib/ielts.mjs'

const t0 = Date.now()
const warnings = []
const warn = (msg) => { warnings.push(msg); console.warn(`  warning: ${msg}`) }

const cfg = loadConfig()
console.log('Lexivane site build')
if (!cfg.siteUrl) warn('siteUrl is empty: canonical links, og:url, og:image and sitemap.xml are left out. Set "siteUrl" in site/site.config.json or SITE_URL before publishing.')
if (!cfg.operator) warn('operator is empty: pages show "[operator not configured]".')
if (!cfg.contactEmail) warn('contactEmail is empty: pages show "[contact address not configured]".')
for (const note of cfg.notes) warn(note)
if (!cfg.repoUrl) console.log('  note: repoUrl is empty, so no repository link is shown and /open-source/ says the address is not configured yet.')
if (!cfg.supportLinks.length) console.log('  note: no support provider is configured, so /support/ says that no support channel has been set up yet.')
if (!cfg.legalReviewed) console.log('  note: legalReviewed is false, so legal pages carry the draft banner and noindex.')

// ----- 1. what this build owns in dist/ (never dist/app/). Stale files are removed in step 10. -----
const PUBLIC = fromRoot('public')
const OWNED = new Set([
  'index.html', '404.html', 'robots.txt', 'sw.js', 'manifest.webmanifest',
  'assets', 'fonts', 'data', 'brand',
  'words', 'families', 'compare', 'prefixes', 'suffixes', 'roots', 'topics', 'explorer', 'vocabulary', 'ielts',
  'pathways', 'word-of-the-day', 'offline',
  ...fs.readdirSync(path.join(SITE, 'content')).filter((f) => f.endsWith('.md')).map((f) => f.replace(/\.md$/, '')),
  ...(fs.existsSync(PUBLIC) ? fs.readdirSync(PUBLIC) : []),
])
OWNED.delete('app')
const isOwned = (name) => OWNED.has(name) || /^sitemap[-\w]*\.xml$/.test(name)
fs.mkdirSync(DIST, { recursive: true })
const hasApp = fs.existsSync(path.join(DIST, 'app', 'index.html'))
if (!hasApp) console.log('  note: dist/app/ is not built yet. The site is built anyway; links to /app/ stay.')

const out = new Output()

// ----- 2. public/ (brand assets, manifest); sw.js is templated in step 8 -----
const tokensCss = readText('src', 'styles', 'tokens.css')
const tokenIn = (block, name) => (new RegExp(`--${name}:\\s*([^;]+);`).exec(block) || [])[1]?.trim()
const lightBlock = tokensCss.slice(tokensCss.indexOf(':root {'), tokensCss.indexOf('@media'))
const darkBlock = tokensCss.slice(tokensCss.lastIndexOf(":root[data-theme='dark']"))
const themeColors = { light: tokenIn(lightBlock, 'bg') || '#ffffff', dark: tokenIn(darkBlock, 'bg') || '#000000' }
let publicFiles = 0
if (fs.existsSync(PUBLIC)) {
  for (const rel of walk(PUBLIC)) {
    if (rel === 'sw.js' || rel === 'manifest.webmanifest') continue
    out.copyFile(rel, path.join(PUBLIC, rel))
    publicFiles++
  }
  const manifestFile = path.join(PUBLIC, 'manifest.webmanifest')
  if (fs.existsSync(manifestFile)) {
    // the colours always follow the design tokens
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'))
    manifest.theme_color = themeColors.light
    manifest.background_color = themeColors.light
    out.writeFile('manifest.webmanifest', JSON.stringify(manifest, null, 2) + '\n')
    publicFiles++
  }
}
for (const icon of ['brand/icon-192.png', 'brand/icon-512.png', 'brand/icon-maskable-512.png', 'brand/apple-touch-icon.png', 'brand/og.png', 'brand/favicon.svg']) {
  if (!fs.existsSync(path.join(DIST, icon))) warn(`public/${icon} is missing. Copy the brand files into public/brand/.`)
}

// ----- 3. fonts: the woff2 files named in src/styles/fonts.css -----
const fontsSrc = readText('src', 'styles', 'fonts.css')
const fontFiles = []
const fontLicences = new Set()
const fontsCss = fontsSrc.replace(/url\('(@fontsource-variable\/[^']+\.woff2)'\)/g, (all, spec) => {
  const name = path.basename(spec)
  const from = fromRoot('node_modules', ...spec.split('/'))
  if (!fs.existsSync(from)) throw new Error(`Font file not found: ${from}. Run npm install.`)
  if (!fontFiles.includes(name)) {
    out.copyFile(`fonts/${name}`, from)
    fontFiles.push(name)
    // the SIL Open Font License asks that its text travels with the font files
    const pkg = spec.split('/')[1]
    const licence = fromRoot('node_modules', '@fontsource-variable', pkg, 'LICENSE')
    if (fs.existsSync(licence) && !fontLicences.has(pkg)) { out.copyFile(`fonts/LICENSE-${pkg}.txt`, licence); fontLicences.add(pkg) }
  }
  return `url('/fonts/${name}')`
})
if (/@fontsource-variable/.test(fontsCss)) warn('src/styles/fonts.css has a font source the build did not recognise.')
// only the two faces used above the fold are preloaded
const preload = ['space-grotesk-latin-wght-normal.woff2', 'geist-latin-wght-normal.woff2'].filter((f) => fontFiles.includes(f)).map((f) => `/fonts/${f}`)

// ----- 4. stylesheet and script -----
const siteCss = `${tokensCss}\n${readText('site', 'site.css')}`
const siteJs = readText('site', 'site.js')
const assetV = hash(fontsCss + siteCss + siteJs)
out.writeFile('assets/fonts.css', fontsCss)
out.writeFile('assets/site.css', siteCss)
out.writeFile('assets/site.js', siteJs)

// ----- 5. data -----
const data = await loadData(warn)
if (data.skippedNoDef) console.log(`  note: ${data.skippedNoDef} entries without a definition got no page.`)
const today = new Date()
const layout = makeLayout({ cfg, assetV, contentVersion: data.contentVersion, themeColors, preload })
const content = loadContent({ cfg, data, warn })

// ----- 6. pages -----
const { wotdJson } = buildPages({ data, out, layout, cfg, content, warn, today })
buildVocab({ data, out, layout, cfg })
buildIelts({ data, out, layout, cfg })

// ----- 7. data files for the page script, sitemap, robots -----
const POS_CODE = { noun: 'n', verb: 'v', adjective: 'j', adverb: 'r' }
const search = data.wordPages.flatMap((p) => p.entries.map((m) => [m.word, POS_CODE[m.pos] || m.pos, m.def.length > 90 ? m.def.slice(0, 88).replace(/\s+\S*$/, '') + '…' : m.def]))
out.writeFile('data/search.json', JSON.stringify(search))
out.writeFile('data/wotd.json', JSON.stringify(wotdJson))

const indexable = out.pages.filter((p) => !p.noindex && p.path !== '/404.html')
let sitemaps = 0
if (cfg.siteUrl) {
  const entry = (p) => `<url><loc>${cfg.siteUrl}${p.path}</loc>${p.lastmod ? `<lastmod>${p.lastmod}</lastmod>` : ''}</url>`
  const wrap = (urls) => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(entry).join('\n')}\n</urlset>\n`
  const LIMIT = 5000
  if (indexable.length <= LIMIT) {
    out.writeFile('sitemap.xml', wrap(indexable))
    sitemaps = 1
  } else {
    const parts = []
    for (let i = 0; i < indexable.length; i += LIMIT) parts.push(indexable.slice(i, i + LIMIT))
    parts.forEach((urls, i) => out.writeFile(`sitemap-${i + 1}.xml`, wrap(urls)))
    out.writeFile('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${parts.map((_, i) => `<sitemap><loc>${cfg.siteUrl}/sitemap-${i + 1}.xml</loc><lastmod>${data.contentVersion.date}</lastmod></sitemap>`).join('\n')}\n</sitemapindex>\n`)
    sitemaps = parts.length + 1
  }
}
out.writeFile('robots.txt', `User-agent: *\nAllow: /\nDisallow: /app/\n${cfg.siteUrl ? `\nSitemap: ${cfg.siteUrl}/sitemap.xml\n` : ''}`)

// ----- 8. service worker: versioned cache name and a precache list of real files -----
const swTemplate = path.join(PUBLIC, 'sw.js')
let precacheCount = 0
if (fs.existsSync(swTemplate)) {
  const shell = [
    '/', '/offline/',
    `/assets/fonts.css?v=${assetV}`, `/assets/site.css?v=${assetV}`, `/assets/site.js?v=${assetV}`,
    ...fontFiles.map((f) => `/fonts/${f}`),
    '/manifest.webmanifest', '/brand/favicon.svg', '/brand/icon-192.png',
  ].filter((u) => {
    const p = u.split('?')[0]
    return fs.existsSync(path.join(DIST, p.endsWith('/') ? `${p}index.html` : p))
  })
  const appDir = path.join(DIST, 'app')
  const appFiles = hasApp ? walk(appDir).filter((f) => !f.endsWith('.map') && fs.statSync(path.join(appDir, f)).size < 8 * 1024 * 1024) : []
  const appUrls = appFiles.map((f) => (f === 'index.html' ? '/app/' : `/app/${f}`))
  const precache = [...new Set([...shell, ...appUrls])]
  const fingerprint = [
    assetV,
    fs.readFileSync(path.join(DIST, 'index.html'), 'utf8'),
    fs.readFileSync(swTemplate, 'utf8'),
    ...appFiles.map((f) => `${f}:${fs.statSync(path.join(appDir, f)).size}`),
    hasApp ? fs.readFileSync(path.join(appDir, 'index.html'), 'utf8') : '',
  ].join('\n')
  const version = `${data.contentVersion.version}-${hash(fingerprint)}`
  const sw = fs.readFileSync(swTemplate, 'utf8')
    .replace("'__CACHE_VERSION__'", JSON.stringify(version))
    .replace('__PRECACHE__', JSON.stringify(precache, null, 2))
    .replace('__HAS_APP__', String(hasApp))
  if (/__[A-Z_]+__/.test(sw.replace(/\/\/.*$/gm, ''))) warn('public/sw.js still contains a placeholder after templating.')
  out.writeFile('sw.js', sw)
  precacheCount = precache.length
} else {
  warn('public/sw.js is missing; no service worker was written.')
}

// ----- 9. build record (read by site/check.mjs) -----
const counts = Object.fromEntries([...out.counts.entries()].sort())
out.writeFile('data/build.json', JSON.stringify({
  builtAt: today.toISOString(), siteUrl: cfg.siteUrl, hasApp, legalReviewed: cfg.legalReviewed,
  operatorSet: !!cfg.operator, contactEmailSet: !!cfg.contactEmail, repoUrl: cfg.repoUrl, supportLinks: cfg.supportLinks.map((l) => ({ id: l.id, url: l.url })),
  bands: data.bands.map((b) => ({ slug: b.slug, target: b.target, library: b.library })), roadmapStages: (data.roadmap.stages || []).length,
  contentVersion: data.contentVersion, stats: data.stats, pages: out.pages.length, counts, indexable: indexable.length, warnings,
}, null, 2))

// ----- 10. remove files left over from earlier builds -----
const removed = out.prune(isOwned)

// ----- summary -----
const LABEL = {
  home: 'home', content: 'content pages (Markdown)', pathways: 'pathways', 'word-of-the-day': 'word of the day', system: '404 and offline',
  words: 'word pages', families: 'family pages', 'families-index': 'family index pages', compare: 'comparison pages', 'compare-index': 'comparison index',
  prefixes: 'prefix pages', 'prefixes-index': 'prefix index', suffixes: 'suffix pages', 'suffixes-index': 'suffix index', roots: 'root pages', 'roots-index': 'root index',
  topics: 'pathway pages (paginated)', 'exam-topics': 'exam topic pages', vocabulary: 'vocabulary explorer pages',
  redirects: 'redirects from /explorer/ (noindex)', ielts: 'IELTS overview and roadmap', bands: 'band pathway pages',
}
console.log('\nPages by type')
for (const [type, n] of Object.entries(counts)) console.log(`  ${String(n).padStart(5)}  ${LABEL[type] || type}`)
console.log(`  ${String(out.pages.length).padStart(5)}  total (${num(indexable.length)} indexable)`)
console.log(`\nLibrary: ${num(data.stats.families)} families, ${num(data.stats.words)} words, ${num(data.stats.examples)} example sentences, ${num(data.stats.collocations)} collocations`)
console.log(`Files: ${num(out.files)} (${(out.bytes / 1048576).toFixed(1)} MB), of which ${num(out.changed)} new or changed; ${num(removed)} stale removed; ${fontFiles.length} fonts, ${publicFiles} from public/`)
console.log(`Sitemap: ${cfg.siteUrl ? `${sitemaps} file${sitemaps === 1 ? '' : 's'}, ${num(indexable.length)} addresses` : 'not written (siteUrl is empty)'}`)
console.log(`Service worker: ${precacheCount} files precached${hasApp ? ', including the workspace' : ' (site shell only; dist/app/ is missing)'}`)
console.log(`Word of the day: ${wotdJson.length} candidates`)
if (warnings.length) console.log(`\n${warnings.length} warning${warnings.length === 1 ? '' : 's'} (see above).`)
console.log(`Done in ${((Date.now() - t0) / 1000).toFixed(1)} s -> ${path.relative(ROOT, DIST)}${path.sep}`)
