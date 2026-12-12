// Project links that the owner configures in site/site.config.json. An empty value
// means "not set up", and the app then shows nothing for it: no placeholder links.
import site from '../../site/site.config.json'

const clean = (u) => (typeof u === 'string' && /^https:\/\//i.test(u.trim()) ? u.trim() : '')
const sup = site.support || {}

export const REPO_URL = clean(site.repoUrl)
export const SUPPORT_LINKS = [
  { id: 'buyMeACoffee', label: 'Buy Me a Coffee', url: clean(sup.buyMeACoffee) },
  { id: 'kofi', label: 'Ko-fi', url: clean(sup.kofi) },
  { id: 'patreon', label: 'Patreon', url: clean(sup.patreon) },
  { id: 'githubSponsors', label: 'GitHub Sponsors', url: clean(sup.githubSponsors) },
  ...(Array.isArray(sup.other) ? sup.other.map((o, i) => ({ id: `other-${i}`, label: String((o && o.label) || '').slice(0, 40), url: clean(o && o.url) })) : []),
].filter((l) => l.url && l.label)
// Places where the owner can be followed. Shown on the support page; empty means nothing is shown.
export const SOCIAL_LINKS = (Array.isArray(site.social) ? site.social : [])
  .map((o, i) => ({ id: `social-${i}`, label: String((o && o.label) || '').slice(0, 40), url: clean(o && o.url) }))
  .filter((l) => l.url && l.label)
export const CONTACT_EMAIL = typeof site.contactEmail === 'string' ? site.contactEmail.trim() : ''
// The public website sits one folder above the hosted workspace. The single-file edition,
// which people download and open offline, links to the website's own address instead.
export const SITE_HOME = !import.meta.env.PROD ? null : import.meta.env.MODE === 'single' ? clean(site.siteUrl) || null : '../'
