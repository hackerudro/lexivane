// Prerenders the word-family graph as inline SVG. The geometry comes from the same
// functions the learning workspace uses (src/lib/graph.js), so both draw one picture:
// the base word as a filled node in the centre, family members as outlined nodes joined
// by solid lines, and words that are only related by meaning in a dashed band below.
import { layoutFamily, edgePath } from '../../src/lib/graph.js'
import { esc } from './core.mjs'

const ROLE_NOTE = { base: 'base word', negative: 'negative form' }
const REL_ROW = 46
const REL_GAP = 10
const REL_PAD = 12
const HIT = 44 // smallest touch target; a transparent rectangle enlarges smaller nodes

// Places the related words in the band. One row when they fit; more rows (and a taller
// drawing) when they do not, so labels never overlap on a narrow screen.
function packRelated(related, width, bandY) {
  const rows = [[]]
  let used = 0
  for (const r of related) {
    const row = rows[rows.length - 1]
    const w = Math.min(r.w, width - REL_PAD * 2)
    if (row.length && used + REL_GAP + w > width - REL_PAD * 2) {
      rows.push([{ ...r, w }])
      used = w
    } else {
      used += (row.length ? REL_GAP : 0) + w
      row.push({ ...r, w })
    }
  }
  const out = []
  rows.forEach((row, i) => {
    const total = row.reduce((n, r) => n + r.w, 0)
    const gap = (width - total) / (row.length + 1)
    let x = gap
    for (const r of row) {
      out.push({ ...r, x: Math.round(x + r.w / 2), y: bandY + 40 + i * REL_ROW })
      x += r.w + gap
    }
  })
  return { nodes: out, rows: rows.length }
}

// options: width, height (of the drawing with a one-row band), hrefOf(node) -> address or null,
// relatedHref(word) -> address or null, selected (node id), className
export function familySvg(fam, { width = 680, height = 440, hrefOf, relatedHref = () => null, selected = null, className = '' } = {}) {
  const lay = layoutFamily(fam, { width, height, showRelated: true })
  const byId = new Map(lay.nodes.map((n) => [n.id, n]))
  const band = lay.related.length ? packRelated(lay.related, width, lay.bandY) : { nodes: [], rows: 0 }
  const fullHeight = height + Math.max(0, band.rows - 1) * REL_ROW

  const edges = lay.edges
    .map((e) => (byId.get(e.from) && byId.get(e.to) ? `<path class="edge" d="${edgePath(byId.get(e.from), byId.get(e.to))}"/>` : ''))
    .join('')

  const nodes = lay.nodes
    .map((n) => {
      const isBase = n.kind === 'base'
      const href = hrefOf ? hrefOf(n) : null
      const cls = ['node', isBase ? 'base' : '', n.id === selected ? 'sel' : ''].filter(Boolean).join(' ')
      const label = [n.word, n.pos, ROLE_NOTE[n.role]].filter(Boolean).join(', ')
      const shape =
        (href && n.h < HIT ? `<rect class="hit" x="${n.x - n.w / 2}" y="${n.y - HIT / 2}" width="${n.w}" height="${HIT}"/>` : "") +
        `<rect x="${n.x - n.w / 2}" y="${n.y - n.h / 2}" width="${n.w}" height="${n.h}" rx="${isBase ? 8 : 7}"/>` +
        `<text class="w" x="${n.x}" y="${n.y - 1}" text-anchor="middle">${esc(n.word)}</text>` +
        `<text class="pos" x="${n.x}" y="${n.y + (isBase ? 14 : 13)}" text-anchor="middle">${esc(n.posLabel)}</text>`
      return href
        ? `<a class="${cls}" href="${esc(href)}" data-key="${esc(n.id)}" aria-label="${esc(label)}">${shape}</a>`
        : `<g class="${cls}" data-key="${esc(n.id)}" role="img" aria-label="${esc(label)}">${shape}</g>`
    })
    .join('')

  let related = ''
  if (band.nodes.length) {
    related =
      `<line class="band-line" x1="${REL_PAD}" y1="${lay.bandY + 2}" x2="${width - REL_PAD}" y2="${lay.bandY + 2}"/>` +
      `<text class="band-label" x="${REL_PAD + 2}" y="${lay.bandY + 17}">Related by meaning, not family</text>` +
      band.nodes
        .map((r) => {
          const href = relatedHref(r.word)
          const shape =
            (href ? `<rect class="hit" x="${r.x - r.w / 2}" y="${r.y - HIT / 2}" width="${r.w}" height="${HIT}"/>` : "") +
            `<rect x="${r.x - r.w / 2}" y="${r.y - 15}" width="${r.w}" height="30" rx="7"/>` +
            `<text class="w" x="${r.x}" y="${r.y + 4.5}" text-anchor="middle">${esc(r.word)}</text>`
          const label = `${r.word}, related by meaning`
          return href
            ? `<a class="node rel" href="${esc(href)}" aria-label="${esc(label)}">${shape}</a>`
            : `<g class="node rel" role="img" aria-label="${esc(label)}">${shape}</g>`
        })
        .join('')
  }

  const members = lay.nodes.length
  const summary = `Word-family graph for ${fam.base}: ${members} family ${members === 1 ? 'member' : 'members'}` + (band.nodes.length ? ` and ${band.nodes.length} ${band.nodes.length === 1 ? 'word' : 'words'} related by meaning` : '')
  return `<svg class="fg ${className}" viewBox="0 0 ${width} ${fullHeight}" width="${width}" height="${fullHeight}" role="group" aria-label="${esc(summary)}" xmlns="http://www.w3.org/2000/svg"><g aria-hidden="true">${edges}</g>${related}${nodes}</svg>`
}

// The graph at two sizes: a wide drawing for desktop and a tall narrow one for phones.
// CSS shows one of them; the hidden one is display:none, so it is not read twice.
export function familyGraph(fam, opts = {}) {
  const n = fam.members.length
  const wide = familySvg(fam, { width: opts.width || 680, height: opts.height || (n > 6 ? 460 : 420), ...opts, className: 'fg-wide' })
  const narrow = familySvg(fam, { ...opts, width: 348, height: n > 6 ? 560 : n > 4 ? 500 : 440, className: 'fg-narrow' })
  return wide + narrow
}
