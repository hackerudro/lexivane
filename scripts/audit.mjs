// Content audit of the built-in vocabulary, using the same checks as the editor
// workspace (src/lib/audit.js). `validate` checks that files are well-formed; this
// lists what an editor still has to look at.
//
// Usage:
//   node scripts/audit.mjs            summary by kind of finding
//   node scripts/audit.mjs --list     every finding, one per line
//   node scripts/audit.mjs --json     machine-readable output
//   node scripts/audit.mjs --strict   exit with code 1 when there are errors
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { auditFamilies, countByCode } from '../src/lib/audit.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = path.join(root, 'src', 'data', 'families')
const flags = new Set(process.argv.slice(2))

const families = []
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
  const data = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))
  if (Array.isArray(data)) families.push(...data)
}
const words = families.reduce((n, f) => n + (Array.isArray(f.members) ? f.members.length : 0), 0)
const { errors, warnings } = auditFamilies(families)

let review = {}
try { review = JSON.parse(fs.readFileSync(path.join(root, 'src', 'data', 'meta', 'review.json'), 'utf8')) } catch (e) { /* no review file yet */ }
const byStatus = {}
for (const f of families) { const st = (review[f.id] || {}).status || 'unreviewed'; byStatus[st] = (byStatus[st] || 0) + 1 }

if (flags.has('--json')) {
  console.log(JSON.stringify({ families: families.length, words, review: byStatus, errors, warnings }, null, 2))
} else {
  console.log(`${families.length} families, ${words} entries`)
  console.log(`Review status: ${Object.entries(byStatus).map(([k, v]) => `${v} ${k}`).join(', ')}`)
  const show = (title, items) => {
    console.log(`\n${title}: ${items.length}`)
    for (const c of countByCode(items)) console.log(`  ${String(c.count).padStart(5)}  ${c.title}`)
    if (flags.has('--list')) for (const it of items) console.log(`    ${it.family}${it.word ? ` / ${it.word}` : ''}: ${it.message}`)
  }
  show('Errors (fix before publishing)', errors)
  show('Warnings (an editor should look)', warnings)
  if (!flags.has('--list') && (errors.length || warnings.length)) console.log('\nRun with --list to see every finding.')
}
if (flags.has('--strict') && errors.length) process.exit(1)
