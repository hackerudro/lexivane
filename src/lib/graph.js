// Layout for the word-family graph. Pure functions with no DOM access, so the
// learning workspace (React) and the prerendered public pages draw the same picture.

const NEG = ['un', 'in', 'im', 'ir', 'il', 'dis', 'non', 'mis', 'de', 're', 'over', 'under', 'co', 'inter', 'self-', 'anti', 'pre', 'out', 'sub', 'up']
const stem = (w) => w.toLowerCase().replace(/(e|y|le)$/, '')
const POS_ABBR = { noun: 'noun', verb: 'verb', adjective: 'adj.', adverb: 'adv.' }

// Which member each word is most directly built on. A heuristic over spellings:
// "uncreative" hangs off "creative", "creatively" off "creative", "creation" off "create".
// It only decides where a node is drawn; every node is a member of the same family either way.
export function parentOf(m, members, base) {
  const w = m.word.toLowerCase()
  let best = null
  for (const p of members) {
    if (p === m || p === base) continue
    const pw = p.word.toLowerCase()
    if (pw === w || pw.length >= w.length) continue
    const direct = NEG.some((pre) => w === pre + pw) || w.startsWith(pw) || (stem(pw).length >= 4 && w.includes(stem(pw)) && w.length > pw.length)
    if (direct && (!best || pw.length > best.word.length)) best = p
  }
  return best || base
}

const nodeWidth = (word, isBase) => Math.max(isBase ? 96 : 76, Math.round(word.length * (isBase ? 9.4 : 7.6)) + 30)

// Returns { width, height, nodes, edges, related }.
// nodes: { id, key, word, pos, posLabel, kind: 'base' | 'member', role, x, y, w, h, parent }
// edges: { from, to } between node ids. related: nodes of kind 'related' in a separate band.
export function layoutFamily(fam, { width = 680, height = 440, showRelated = true } = {}) {
  const members = fam.members
  const base = members.find((m) => m.role === 'base') || members[0]
  const idOf = (m) => m.key || `${m.word}|${m.pos}`
  const kids = new Map(members.map((m) => [m, []]))
  const parent = new Map()
  for (const m of members) {
    if (m === base) continue
    let p = parentOf(m, members, base)
    // never deeper than two rings: a grandchild of a grandchild attaches to the first ring
    if (p !== base && parent.get(p) && parent.get(p) !== base) p = parent.get(p)
    parent.set(m, p)
  }
  // a second pass, because parents may have been assigned after their children were visited
  for (const m of members) {
    if (m === base) continue
    let p = parent.get(m)
    while (p !== base && parent.get(p) && parent.get(p) !== base) p = parent.get(p)
    parent.set(m, p)
    kids.get(p).push(m)
  }

  const related = showRelated ? (fam.related || []).slice(0, 5) : []
  const bandH = related.length ? 64 : 0
  const cx = width / 2
  const cy = (height - bandH) / 2
  const ring1 = kids.get(base)
  const hasRing2 = ring1.some((m) => kids.get(m).length)
  const a1 = width * (hasRing2 ? 0.24 : 0.33)
  const b1 = (height - bandH) * (hasRing2 ? 0.24 : 0.34)
  const a2 = width * 0.41
  const b2 = (height - bandH) * 0.41

  const nodes = []
  const edges = []
  const put = (m, x, y, kind, p) => {
    const isBase = kind === 'base'
    nodes.push({ id: idOf(m), key: m.key || idOf(m), word: m.word, pos: m.pos, posLabel: POS_ABBR[m.pos] || m.pos, kind, role: m.role || 'derived', x: Math.round(x), y: Math.round(y), w: nodeWidth(m.word, isBase), h: isBase ? 46 : 40, parent: p ? idOf(p) : null })
    if (p) edges.push({ from: idOf(p), to: idOf(m) })
  }
  put(base, cx, cy, 'base', null)

  const weight = (m) => 1 + kids.get(m).length * 0.9
  const total = ring1.reduce((a, m) => a + weight(m), 0) || 1
  let angle = -Math.PI / 2 - (ring1.length ? (weight(ring1[0]) / total) * Math.PI : 0)
  for (const m of ring1) {
    const span = (weight(m) / total) * Math.PI * 2
    const mid = angle + span / 2
    put(m, cx + a1 * Math.cos(mid), cy + b1 * Math.sin(mid), 'member', base)
    const ch = kids.get(m)
    ch.forEach((c, i) => {
      const t = ch.length === 1 ? mid : angle + span * 0.12 + (span * 0.76 * i) / (ch.length - 1)
      put(c, cx + a2 * Math.cos(t), cy + b2 * Math.sin(t), 'member', m)
    })
    angle += span
  }

  // keep every node inside the canvas
  for (const n of nodes) {
    n.x = Math.max(n.w / 2 + 6, Math.min(width - n.w / 2 - 6, n.x))
    n.y = Math.max(n.h / 2 + 6, Math.min(height - bandH - n.h / 2 - 6, n.y))
  }
  // nudge apart nodes that still overlap (a few passes are enough for a dozen nodes)
  for (let pass = 0; pass < 24; pass++) {
    let moved = false
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const p = nodes[i]
        const q = nodes[j]
        const ox = (p.w + q.w) / 2 + 8 - Math.abs(p.x - q.x)
        const oy = (p.h + q.h) / 2 + 6 - Math.abs(p.y - q.y)
        if (ox > 0 && oy > 0) {
          moved = true
          const dir = q.y >= p.y ? 1 : -1
          if (p.kind !== 'base') p.y -= (dir * oy) / 2
          if (q.kind !== 'base') q.y += (dir * oy) / (p.kind === 'base' ? 1 : 2)
        }
      }
    }
    for (const n of nodes) n.y = Math.max(n.h / 2 + 6, Math.min(height - bandH - n.h / 2 - 6, n.y))
    if (!moved) break
  }

  const rel = related.map((r, i) => {
    const w = nodeWidth(r.word, false)
    return { id: `rel:${r.word}`, word: r.word, note: r.note, kind: 'related', w, h: 32, x: Math.round(((i + 0.5) * width) / related.length), y: height - 26 }
  })
  return { width, height, nodes, edges, related: rel, bandY: height - bandH }
}

// A gently curved connector between two nodes.
export function edgePath(a, b) {
  const mx = (a.x + b.x) / 2
  const my = (a.y + b.y) / 2
  const dx = b.x - a.x
  const dy = b.y - a.y
  const k = 0.12
  return `M${a.x} ${a.y} Q${Math.round(mx - dy * k)} ${Math.round(my + dx * k)} ${b.x} ${b.y}`
}

// Order for keyboard navigation and for the list view: base first, then by ring and angle.
export function readingOrder(layout) {
  return [...layout.nodes].sort((p, q) => (p.kind === 'base' ? -1 : q.kind === 'base' ? 1 : 0))
}
