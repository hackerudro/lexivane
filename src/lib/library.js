// The built-in content, in its own chunk so the app shell can load first.
const famFiles = import.meta.glob('../data/families/*.json', { eager: true, import: 'default' })
const extra = import.meta.glob('../data/*.json', { eager: true, import: 'default' })
const meta = import.meta.glob('../data/meta/*.json', { eager: true, import: 'default' })
const get = (name) => extra[`../data/${name}.json`]
const getMeta = (name) => meta[`../data/meta/${name}.json`]

export const BUILTIN = Object.keys(famFiles).sort().flatMap((k) => famFiles[k])
export const AFFIXES = get('affixes') || { prefixes: [], suffixes: [], roots: [] }
export const CONFUSED = get('confused') || []
export const CONVERTER = get('converter') || []
export const IELTS = get('ielts') || { topics: [] }
export const READINGS = get('readings') || []
export const BANDS = get('bands') || { note: '', bands: [] }
export const ROADMAP = get('roadmap') || { note: '', stages: [] }
export const FUNCTIONS = get('functions') || []
export const REVIEW = getMeta('review') || {}
export const HISTORY = getMeta('history') || []
export const CONTENT_VERSION = getMeta('content-version') || { version: '0', date: '' }
