// Pieces of the Support and Open source pages that depend on site/site.config.json:
// the repository link, the repository documents and the support providers. A link is
// produced only for an address the configuration really holds; nothing is invented.
import fs from 'node:fs'
import { ROOT, esc, extLink } from './core.mjs'
import { ICON } from './layout.mjs'

// The documents kept in the root of the repository. Their text is not copied here;
// the pages link to them by path when the repository address is configured.
const DOCS = [
  { base: 'README', fallback: 'README.md', role: 'What the project is, how it is organised and how to run it.' },
  { base: 'CONTRIBUTING', fallback: 'CONTRIBUTING.md', role: 'How to propose a change, from a one-word correction to new code.' },
  { base: 'LICENSE', fallback: 'LICENSE', role: 'The MIT licence that covers the application code.' },
  { base: 'CONTENT_LICENSE', fallback: 'CONTENT_LICENSE', role: 'The Creative Commons Attribution 4.0 terms for the original educational content.' },
  { base: 'SECURITY', fallback: 'SECURITY.md', role: 'How to report a security problem privately.' },
  { base: 'ROADMAP', fallback: 'ROADMAP.md', role: 'What is planned next.' },
]

export function repoDocs(cfg, warn) {
  let rootFiles = []
  try { rootFiles = fs.readdirSync(ROOT, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name) } catch { /* no listing: the default names are used */ }
  const host = cfg.repoUrl ? new URL(cfg.repoUrl).hostname.replace(/^www\./, '') : ''
  // how a file is addressed differs between hosts; unknown hosts get no per-file link
  const fileUrl = (name) => (host === 'github.com' ? `${cfg.repoUrl}/blob/HEAD/${name}` : host === 'gitlab.com' ? `${cfg.repoUrl}/-/blob/HEAD/${name}` : '')
  const missing = []
  const docs = DOCS.map((d) => {
    const found = rootFiles.find((f) => f.toUpperCase() === d.base || f.toUpperCase().startsWith(`${d.base}.`))
    if (!found) missing.push(d.fallback)
    return { ...d, name: found || d.fallback, exists: !!found, url: found && cfg.repoUrl ? fileUrl(found) : '' }
  })
  if (missing.length && cfg.repoUrl) warn(`repoUrl is set, but ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} not in the repository root yet; /open-source/ names ${missing.length === 1 ? 'it' : 'them'} without a link.`)
  return { docs, missing, perFileLinks: !!fileUrl('x') }
}

const shortUrl = (url) => url.replace(/^https:\/\//, '').replace(/\/$/, '')

export function projectTokens({ cfg, warn }) {
  const repo = cfg.repoUrl
  const { docs, perFileLinks } = repoDocs(cfg, warn)

  const repoStatus = repo
    ? `<p class="notice notice-ok"><span class="notice-label">Repository</span>The source code is public at ${extLink(repo, `${esc(shortUrl(repo))}${ICON.external}`, 'ext')}.</p>`
    : '<p class="notice"><span class="notice-label">Repository</span>The public repository address has not been configured for this site yet. When the operator sets it, the link appears here, in the footer of every page and beside each document below.</p>'

  const repoFiles = `<ul class="doc-files">${docs.map((d) => `<li><span class="doc-file">${d.url ? extLink(d.url, `<code>${esc(d.name)}</code>`) : `<code>${esc(d.name)}</code>`}</span><span class="doc-role">${esc(d.role)}</span></li>`).join('')}</ul>${
    repo
      ? perFileLinks
        ? ''
        : `<p>All of these are in the root of the ${extLink(repo, 'repository')}.</p>`
      : '<p>These are named here without links because the repository address has not been configured yet.</p>'
  }`

  // /support/: the configured providers, or a plain statement that there are none
  const links = cfg.supportLinks
  const group = (kind, title, note) => {
    const items = links.filter((l) => l.kind === kind)
    if (!items.length) return ''
    return `<div class="give-group"><h3>${title}</h3><p class="give-note">${note}</p><ul class="give-list">${items.map((l) => `<li>${extLink(l.url, `<span class="give-name">${esc(l.label)}</span><span class="give-host">${esc(l.host)}${ICON.external}</span>`, 'give')}</li>`).join('')}</ul></div>`
  }
  const supportOptions = links.length
    ? `<div class="give">${group('once', 'One-time support', 'A single contribution of an amount you choose on the provider\'s page.')}${group('recurring', 'Recurring support', 'A regular contribution that you can stop at any time on the provider\'s page.')}${group('other', 'Other channels', 'Further ways to contribute that the operator has listed.')}<p class="give-foot">Each link opens the provider's own website. The payment is made there, under that provider's terms and privacy policy.</p></div>`
    : '<p class="notice"><span class="notice-label">Not set up yet</span>No support channel has been set up for this site yet, so there is nowhere to send money today. The most useful help right now is a contribution of another kind: <a href="/corrections/">report a wrong entry</a>, or see <a href="/open-source/#how-to-contribute">how to contribute</a>.</p>'

  return {
    block: { repoStatus, repoFiles, supportOptions },
    inline: {
      repoSentence: repo ? `The source code is in the ${extLink(repo, 'public repository')}.` : 'The public repository address has not been configured for this site yet.',
    },
    hasSupport: links.length > 0,
  }
}
