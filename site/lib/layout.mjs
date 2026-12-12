// The page shell: <head> with SEO tags, header, breadcrumbs, footer.
import { esc, extLink, readText } from './core.mjs'

const markSrc = readText('public', 'brand', 'mark.svg')
const markInner = markSrc.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').trim()
export const mark = (cls = 'mark') => `<svg class="${cls}" viewBox="0 0 320 320" fill="none" aria-hidden="true" focusable="false">${markInner}</svg>`

const stroke = (d, extra = '') => `<svg class="ico" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"${extra}>${d}</svg>`
export const ICON = {
  arrow: stroke('<path d="M4 10h12M11 5l5 5-5 5"/>'),
  sun: stroke('<circle cx="10" cy="10" r="3.2"/><path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4"/>', ' data-ico="sun"'),
  moon: stroke('<path d="M16.5 11.6A6.8 6.8 0 0 1 8.4 3.5a6.8 6.8 0 1 0 8.1 8.1z"/>', ' data-ico="moon"'),
  menu: stroke('<path d="M3 6h14M3 10h14M3 14h14"/>'),
  search: stroke('<circle cx="9" cy="9" r="5.5"/><path d="m13.2 13.2 3.8 3.8"/>'),
  external: stroke('<path d="M8 4H4v12h12v-4M11 4h5v5M16 4l-7 7"/>'),
  chevron: stroke('<path d="m5.5 8 4.5 4.5L14.5 8"/>'),
}

// The header. Four links stay in the bar; the rest sit behind a "More" disclosure (a
// <details> element, so it opens without JavaScript). "Home" is the logo on wide screens
// and a written link in the small-screen menu.
export const NAV = [
  { href: '/', label: 'Home', home: true },
  { href: '/vocabulary/', label: 'Explore vocabulary', also: ['/words/'] },
  { href: '/families/', label: 'Word families' },
  { href: '/ielts/', label: 'IELTS roadmap' },
  { href: '/how-it-works/', label: 'How it works' },
]
export const NAV_MORE = [
  { href: '/about/', label: 'About' },
  { href: '/open-source/', label: 'Open source' },
  { href: '/support/', label: 'Support' },
]

const FOOTER = [
  { title: 'Product', links: [['/app/', 'Learning workspace'], ['/how-it-works/', 'How it works'], ['/ielts/', 'IELTS roadmap'], ['/pathways/', 'Pathways'], ['/word-of-the-day/', 'Word of the day'], ['/changelog/', 'Changelog']] },
  { title: 'Learn', links: [['/vocabulary/', 'Explore vocabulary'], ['/families/', 'Word families'], ['/compare/', 'Confusing words'], ['/prefixes/', 'Prefixes'], ['/suffixes/', 'Suffixes'], ['/roots/', 'Roots']] },
  { title: 'Project', links: [['/about/', 'About'], ['/support/', 'Support'], ['/open-source/', 'Open source'], ['REPO', 'Source repository'], ['/faq/', 'Questions and answers'], ['/contact/', 'Contact'], ['/corrections/', 'Corrections']] },
  { title: 'Legal', links: [['/privacy/', 'Privacy'], ['/terms/', 'Terms'], ['/storage/', 'Browser storage'], ['/disclaimer/', 'Disclaimer'], ['/attribution/', 'Attribution'], ['/accessibility/', 'Accessibility']] },
]

export const NON_AFFILIATION = 'Lexivane is not affiliated with or endorsed by IELTS, TOEFL, Cambridge, Oxford or any exam board. It gives no official scores.'

// Runs before first paint: applies the saved theme and the Bengali preference.
const HEAD_SCRIPT = `(function(){var d=document.documentElement;d.classList.add('js');try{var t=localStorage.getItem('lexivane-theme');if(t==='light'||t==='dark')d.setAttribute('data-theme',t);if(localStorage.getItem('lexivane-bn')==='on')d.setAttribute('data-bn','on')}catch(e){}})()`

export function makeLayout({ cfg, assetV, contentVersion, themeColors, preload }) {
  const abs = (p) => (cfg.siteUrl ? cfg.siteUrl + p : p)

  function crumbsHtml(crumbs) {
    if (!crumbs || crumbs.length < 2) return ''
    const items = crumbs
      .map((c, i) => (i === crumbs.length - 1 ? `<li aria-current="page">${esc(c.name)}</li>` : `<li><a href="${esc(c.href)}">${esc(c.name)}</a></li>`))
      .join('')
    return `<nav class="crumbs" aria-label="Breadcrumb"><ol>${items}</ol></nav>`
  }

  function crumbsLd(crumbs, path) {
    if (!crumbs || crumbs.length < 2) return null
    return {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: abs(i === crumbs.length - 1 ? path : c.href) })),
    }
  }

  const ld = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`

  // page: { path, title, description, body, crumbs, jsonld, noindex, ogType, noCanonical, current }
  function render(page) {
    const { path, title, description, body, crumbs, jsonld = [], noindex = false, ogType = 'website', noCanonical = false } = page
    const canonical = cfg.siteUrl && !noCanonical ? cfg.siteUrl + path : ''
    const ogImage = cfg.siteUrl ? `${cfg.siteUrl}/brand/og.png` : ''
    const lds = [crumbsLd(crumbs, path), ...jsonld].filter(Boolean)
    const head = [
      '<meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      `<title>${esc(title)}</title>`,
      `<meta name="description" content="${esc(description)}">`,
      noindex ? '<meta name="robots" content="noindex">' : '',
      canonical ? `<link rel="canonical" href="${esc(canonical)}">` : '',
      `<script>${HEAD_SCRIPT}</script>`,
      ...preload.map((f) => `<link rel="preload" href="${f}" as="font" type="font/woff2" crossorigin>`),
      `<link rel="stylesheet" href="/assets/fonts.css?v=${assetV}">`,
      `<link rel="stylesheet" href="/assets/site.css?v=${assetV}">`,
      '<link rel="icon" href="/brand/favicon.svg" type="image/svg+xml">',
      '<link rel="apple-touch-icon" href="/brand/apple-touch-icon.png">',
      '<link rel="manifest" href="/manifest.webmanifest">',
      `<meta name="theme-color" content="${themeColors.light}" media="(prefers-color-scheme: light)">`,
      `<meta name="theme-color" content="${themeColors.dark}" media="(prefers-color-scheme: dark)">`,
      `<meta property="og:type" content="${ogType}">`,
      `<meta property="og:site_name" content="${esc(cfg.name)}">`,
      `<meta property="og:title" content="${esc(title)}">`,
      `<meta property="og:description" content="${esc(description)}">`,
      '<meta property="og:locale" content="en_US">',
      canonical ? `<meta property="og:url" content="${esc(canonical)}">` : '',
      ogImage ? `<meta property="og:image" content="${esc(ogImage)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Lexivane: Learn beyond words.">` : '',
      `<meta name="twitter:card" content="${ogImage ? 'summary_large_image' : 'summary'}">`,
      `<meta name="twitter:title" content="${esc(title)}">`,
      `<meta name="twitter:description" content="${esc(description)}">`,
      ogImage ? `<meta name="twitter:image" content="${esc(ogImage)}">` : '',
      ...lds.map(ld),
      `<script src="/assets/site.js?v=${assetV}" defer></script>`,
    ].filter(Boolean).join('\n')

    const isCurrent = (n) => (n.home ? path === '/' : [n.href, ...(n.also || [])].some((p) => path.startsWith(p)))
    const navLink = (n) => `<a${n.home ? ' class="nav-home"' : ''} href="${n.href}"${isCurrent(n) ? ' aria-current="page"' : ''}>${n.label}</a>`
    const nav = `${NAV.map(navLink).join('')}<details class="nav-more"${NAV_MORE.some(isCurrent) ? ' data-current' : ''}><summary>More${ICON.chevron}</summary><div class="nav-pop">${NAV_MORE.map(navLink).join('')}</div></details>`
    const footLink = ([h, l]) => (h === 'REPO' ? (cfg.repoUrl ? `<li>${extLink(cfg.repoUrl, `${l}${ICON.external}`, 'ext')}</li>` : '') : `<li><a href="${h}">${l}</a></li>`)
    const footer = FOOTER.map((g) => `<div class="foot-group"><h2>${g.title}</h2><ul>${g.links.map(footLink).join('')}</ul></div>`).join('')

    return `<!doctype html>
<html lang="en">
<head>
${head}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="site-header">
<div class="wrap header-row">
<a class="brand" href="/" aria-label="Lexivane home">${mark()}<span>Lexivane</span></a>
<nav class="nav" id="site-nav" aria-label="Main">${nav}</nav>
<div class="header-actions">
<button class="icon-btn js-only" type="button" data-theme-toggle aria-label="Switch between light and dark theme">${ICON.sun}${ICON.moon}</button>
<a class="btn btn-primary btn-sm" href="/app/">Start learning</a>
<button class="icon-btn menu-btn js-only" type="button" data-menu aria-expanded="false" aria-controls="site-nav" aria-label="Menu">${ICON.menu}</button>
</div>
</div>
</header>
<main id="main" tabindex="-1">
${crumbs && crumbs.length > 1 ? `<div class="wrap">${crumbsHtml(crumbs)}</div>` : ''}
${body}
</main>
<footer class="site-footer">
<div class="wrap">
<div class="foot-top">
<div class="foot-brand"><a class="brand" href="/" aria-label="Lexivane home">${mark()}<span>Lexivane</span></a><p>Learn beyond words.</p></div>
<nav class="foot-nav" aria-label="Footer">${footer}</nav>
</div>
<div class="foot-notes">
<p>${NON_AFFILIATION}</p>
<p>Content version ${esc(contentVersion.version)} of ${esc(contentVersion.date)}. Vocabulary entries are original text written for Lexivane; no entry has been reviewed by a human lexicographer yet. Difficulty levels are editorial estimates. <a href="/corrections/">Report an error</a>.</p>
</div>
</div>
</footer>
</body>
</html>
`
  }

  // A small page left at an address that has moved: canonical link and meta refresh to the
  // new address, noindex, and a plain link for anyone who sees it. The script keeps a
  // query string or fragment (for example /explorer/?q=sustain).
  function redirect({ to, name }) {
    const canonical = cfg.siteUrl ? cfg.siteUrl + to : ''
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Moved: ${esc(name)} | ${esc(cfg.name)}</title>
<meta name="robots" content="noindex">
${canonical ? `<link rel="canonical" href="${esc(canonical)}">\n` : ''}<meta http-equiv="refresh" content="0; url=${esc(to)}">
<script>${HEAD_SCRIPT};location.replace(${JSON.stringify(to)}+location.search+location.hash)</script>
<link rel="stylesheet" href="/assets/fonts.css?v=${assetV}">
<link rel="stylesheet" href="/assets/site.css?v=${assetV}">
<link rel="icon" href="/brand/favicon.svg" type="image/svg+xml">
</head>
<body>
<main id="main" class="wrap simple">
<h1>This page has moved</h1>
<p class="lead">${esc(name)} is now at <a href="${esc(to)}">${esc(to)}</a>.</p>
</main>
</body>
</html>
`
  }

  return { render, redirect, abs, ld }
}
