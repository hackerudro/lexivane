// Writes compact, readable review sheets for editorial review of the vocabulary.
// usage: node scripts/review-view.mjs <outDir> [familiesPerBatch]
import fs from 'node:fs'
import path from 'node:path'

const out = process.argv[2]
const per = Number(process.argv[3] || 42)
if (!out) { console.error('usage: node scripts/review-view.mjs <outDir> [familiesPerBatch]'); process.exit(1) }
fs.mkdirSync(out, { recursive: true })
const dir = 'src/data/families'
const fams = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().flatMap((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).map((x) => ({ ...x, file: f })))
const line = (k, v) => (v && String(v).length ? `  ${k}: ${Array.isArray(v) ? v.join('; ') : v}\n` : '')
const sheet = (f) => {
  let t = `## ${f.base}  [family=${f.id}] file=${f.file} level=${f.level} lists=${(f.lists || []).join(',')} topics=${(f.topics || []).join(',')}\n`
  t += line('relation', f.relation)
  if (f.root) t += line('root', `${f.root.form} (${f.root.origin || '?'}): ${f.root.meaning}`)
  if (f.usage) for (const k of ['basic', 'improved', 'target', 'why', 'avoid']) t += line(`usage.${k}`, f.usage[k])
  for (const r of f.related || []) t += line('related', `${r.word} — ${r.note}`)
  for (const r of f.lookalikes || []) t += line('lookalike', `${r.word} — ${r.note}`)
  for (const m of f.members) {
    t += `- ${m.word} | ${m.pos} | ${m.role || 'derived'} | level ${m.cefr || '-'} | freq ${m.freq || '-'}\n`
    t += line('def', m.def) + line('bn', m.bn) + line('ipa', `${m.ipa || ''}  say: ${m.say || ''}`)
    t += line('forms', m.forms) + line('alt', m.alt)
    for (const k of ['everyday', 'professional', 'speaking', 'writing']) t += line(`ex.${k}`, m.ex && m.ex[k])
    t += line('syn', m.syn) + line('ant', m.ant) + line('col', m.col) + line('grammar', m.grammar) + line('mistakes', m.mistakes) + line('memory', m.memory) + line('formation', m.formation) + line('affixes', m.affixes)
  }
  return t
}
let n = 0
for (let i = 0; i < fams.length; i += per) {
  n++
  const name = `batch-${String(n).padStart(2, '0')}.txt`
  fs.writeFileSync(path.join(out, name), fams.slice(i, i + per).map(sheet).join('\n'))
}
console.log(`${fams.length} families in ${n} sheets -> ${out}`)
