// Looks for things that must never be published with the repository.
//
//   node scripts/check-secrets.mjs              scan the repository; exit 1 if anything is found
//   node scripts/check-secrets.mjs --verbose    also list every allowed mention and every skipped file
//   node scripts/check-secrets.mjs --json       machine-readable result
//   node scripts/check-secrets.mjs --root <dir> --allow <file>     (used by the tests)
//
// What it scans: every file under the root that .gitignore does not exclude, plus, when the
// folder is a git repository, every tracked file (so a file added with `git add -f` is seen).
//
// What it reports:
//   private-key           a PEM private key block
//   jwt                   a JWT-shaped string (decoded to say whether it is a Supabase secret key)
//   supabase-secret       a Supabase secret key or personal access token
//   google-oauth-secret   a Google OAuth client secret
//   google-api-key        a Google API key
//   secret-assignment     NAME=value where NAME contains SECRET, PASSWORD, PRIVATE_KEY or the
//                         secret Supabase role, and the value is not a placeholder
//   connection-string     a database address that contains a password
//   secret-role           the secret Supabase role named in code that ships to, or builds, the
//                         frontend, or anywhere together with a key-like value
//   email                 an email address that is not a documentation placeholder
//   env-file              an environment file other than .env.example
//   key-file              a key or credential file
//   dump-file             a database dump, backup or archive
//   large-file            a file over 5 MB
//
// The secret Supabase role is named on purpose in three kinds of place, and those are allowed
// by rule, line by line, never by skipping a file: documentation that warns against the key,
// SQL that grants or revokes on the database role, and the database tests that act as that
// role inside a local test database. They are counted in the output.
//
// Reviewed false positives go in scripts/check-secrets.allow.json. An entry names the rule,
// the file and the exact text that was matched, and gives a reason. There is no way to allow
// a whole file.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const DEFAULT_ALLOW = path.join(ROOT, 'scripts', 'check-secrets.allow.json')
export const LARGE_FILE_BYTES = 5 * 1024 * 1024
const MAX_SCAN_BYTES = 32 * 1024 * 1024

// The role name is assembled here so this file does not contain the text it searches for.
const ROLE = ['service', 'role']
const ROLE_RE = new RegExp(`${ROLE[0]}[_-]?${ROLE[1]}`, 'i')
const ROLE_VALUE_RE = new RegExp(`${ROLE[0]}[_-]?${ROLE[1]}[A-Za-z_]*["']?\\s*[:=]\\s*["']?[A-Za-z0-9._-]{20,}`, 'i')

const toPosix = (p) => p.split(path.sep).join('/')
const redact = (s) => (s.length <= 12 ? s : `${s.slice(0, 6)}…(${s.length} characters)`)

// ---------------------------------------------------------------------------------------------
// .gitignore
// ---------------------------------------------------------------------------------------------

export function parseIgnore(text) {
  const rules = []
  for (const line of String(text || '').split(/\r?\n/)) {
    let p = line.trim()
    if (!p || p.startsWith('#')) continue
    let negate = false
    let dirOnly = false
    if (p.startsWith('!')) { negate = true; p = p.slice(1) }
    if (p.endsWith('/')) { dirOnly = true; p = p.slice(0, -1) }
    const anchored = p.includes('/')
    if (p.startsWith('/')) p = p.slice(1)
    let re = ''
    for (let i = 0; i < p.length; i++) {
      const c = p[i]
      if (c === '*' && p[i + 1] === '*') {
        if (p[i + 2] === '/') { re += '(?:.*/)?'; i += 2 } else { re += '.*'; i += 1 }
      } else if (c === '*') re += '[^/]*'
      else if (c === '?') re += '[^/]'
      else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&')
    }
    rules.push({ negate, dirOnly, re: new RegExp(anchored ? `^${re}$` : `(?:^|/)${re}$`) })
  }
  return rules
}

export function isIgnored(rules, rel, isDir) {
  let ignored = false
  for (const r of rules) {
    if (r.dirOnly && !isDir) continue
    if (r.re.test(rel)) ignored = !r.negate
  }
  return ignored
}

// Every file that would be published: not ignored, or tracked by git in spite of being ignored.
export function listFiles(root) {
  const rules = parseIgnore(fs.existsSync(path.join(root, '.gitignore')) ? fs.readFileSync(path.join(root, '.gitignore'), 'utf8') : '')
  const files = []
  const ignored = []
  const walk = (dir, rel) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      if (ent.name === '.git') continue
      const r = rel ? `${rel}/${ent.name}` : ent.name
      if (ent.isSymbolicLink()) continue
      if (ent.isDirectory()) {
        if (isIgnored(rules, r, true)) { ignored.push(`${r}/`); continue }
        walk(path.join(dir, ent.name), r)
      } else if (ent.isFile()) {
        if (isIgnored(rules, r, false)) { ignored.push(r); continue }
        files.push(r)
      }
    }
  }
  walk(root, '')
  let forced = []
  if (fs.existsSync(path.join(root, '.git'))) {
    const run = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
    if (run.status === 0) {
      const seen = new Set(files)
      forced = run.stdout.split('\0').filter((f) => f && !seen.has(f) && fs.existsSync(path.join(root, f)))
    }
  }
  return { files: [...files, ...forced], ignored, forced, hasIgnoreFile: fs.existsSync(path.join(root, '.gitignore')) }
}

// ---------------------------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------------------------

const BINARY_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'icns', 'bmp', 'woff', 'woff2', 'ttf', 'otf', 'eot', 'pdf', 'mp3', 'mp4', 'wav', 'ogg', 'webm', 'wasm'])
const DUMP_RE = /\.(dump|pgdump|sql\.gz|sqlite3?|db|bak|backup|tar|tgz|tar\.gz|zip|7z|rar|gz)$/i
const KEY_FILE_RE = /(^|\/)(id_rsa|id_dsa|id_ecdsa|id_ed25519|credentials\.json|client_secret[^/]*\.json|service[-_]?account[^/]*\.json)$|\.(pem|key|p12|pfx|keystore|jks)$/i
const ENV_FILE_RE = /(^|\/)\.env(\.[^/]*)?$/
const NOT_TLD = new Set(['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'ico', 'css', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'json', 'md', 'html', 'map', 'woff', 'woff2', 'txt', 'sql'])
const PLACEHOLDER_DOMAINS = /(^|\.)(example\.(com|org|net)|example|test|invalid|localhost)$/i

const isPlaceholderValue = (v) => /^[<[{$(]/.test(v) || /^(x{3,}|\*{3,}|\.{3,}|…|your[-_a-z]*|changeme|change-me|redacted|placeholder|example|secret|password|none|null|undefined|true|false)$/i.test(v) || /^process\.env|^import\.meta/.test(v)

function decodeJwtPayload(token) {
  try {
    const part = token.split('.')[1]
    return JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'))
  } catch (e) { return null }
}

// Each rule: { id, re (global) or find(line), check(match, ctx) -> message | null }. `match[0]`, or the
// group named by `secret`, is what gets reported and what an allow-list entry must quote.
// Every pattern starts from a fixed piece of text, so scanning stays linear on very long lines.
const LINE_RULES = [
  { id: 'private-key', re: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/g, check: () => 'A private key.' },
  {
    id: 'jwt', re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
    check: (m) => {
      const payload = decodeJwtPayload(m[0])
      const role = payload && typeof payload.role === 'string' ? payload.role : ''
      if (ROLE_RE.test(role)) return 'A Supabase secret key (a JWT for the role that bypasses row-level security). Revoke it in the Supabase dashboard now.'
      if (role === 'anon') return 'A Supabase anon key. It is public by design, but it belongs in the build environment, not in the repository.'
      return 'A JWT-shaped string. If it is a real token, revoke it.'
    },
  },
  { id: 'supabase-secret', re: /\b(?:sb_secret_[A-Za-z0-9_-]{16,}|sbp_[a-f0-9]{32,})/g, check: () => 'A Supabase secret key or personal access token.' },
  { id: 'google-oauth-secret', re: /\bGOCSPX-[A-Za-z0-9_-]{16,}/g, check: () => 'A Google OAuth client secret.' },
  { id: 'google-oauth-secret', re: /["']?client_secret["']?\s*[:=]\s*["']([^"']{8,})["']/gi, secret: 1, check: (m) => (isPlaceholderValue(m[1]) ? null : 'An OAuth client secret.') },
  { id: 'google-api-key', re: /\bAIza[0-9A-Za-z_-]{35}\b/g, check: () => 'A Google API key.' },
  {
    id: 'secret-assignment', secret: 2,
    re: new RegExp(`(?:^|[\\s;])(?:export\\s+)?([A-Z][A-Z0-9_]*(?:SECRET|PASSWORD|PASSWD|PRIVATE_KEY|${ROLE[0].toUpperCase()}_${ROLE[1].toUpperCase()})[A-Z0-9_]*)\\s*=\\s*["']?([^\\s"'#;]{6,})`, 'g'),
    check: (m) => (isPlaceholderValue(m[2]) ? null : `A value is assigned to ${m[1]}.`),
  },
  { id: 'connection-string', secret: 1, re: /\bpostgres(?:ql)?:\/\/[^\s:@/]+:([^\s@/]{3,})@[^\s/"'`]+/g, check: (m) => (isPlaceholderValue(m[1]) ? null : 'A database address with a password in it.') },
  {
    id: 'email',
    // Found from each "@" outwards, not with one regular expression over the line: a single
    // pattern takes quadratic time on a long line without an "@" (a minified file, for example).
    find: (line) => {
      const out = []
      const LOCAL = /[A-Za-z0-9._%+-]/
      const DOMAIN = /[A-Za-z0-9.-]/
      for (let at = line.indexOf('@'); at !== -1; at = line.indexOf('@', at + 1)) {
        let a = at
        while (a > 0 && at - a < 64 && LOCAL.test(line[a - 1])) a--
        let b = at + 1
        while (b < line.length && b - at <= 253 && DOMAIN.test(line[b])) b++
        // "scheme://user:password@host" is a connection string, reported by its own rule
        if (/:\/\/[^\s/@]*$/.test(line.slice(Math.max(0, a - 200), a))) continue
        const hit = /^[A-Za-z0-9][A-Za-z0-9._%+-]*@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/.exec(line.slice(a, b).replace(/^[._%+-]+/, ''))
        if (hit) out.push([hit[0]])
      }
      return out
    },
    check: (m) => {
      const [local, domain] = [m[0].slice(0, m[0].lastIndexOf('@')), m[0].slice(m[0].lastIndexOf('@') + 1)]
      if (PLACEHOLDER_DOMAINS.test(domain)) return null
      if (NOT_TLD.has(domain.split('.').pop().toLowerCase())) return null // name@2x.png and similar
      if (local === 'git') return null // git@host:owner/repository
      if (/(^|\.)users\.noreply\.github\.com$/i.test(domain)) return null
      return 'An email address that is not a documentation placeholder (use an address at example.com or example.test).'
    },
  },
]

// Where the secret role may be named. Returns a reason, or null when the mention is a finding.
function allowedRoleMention(rel, line) {
  if (ROLE_VALUE_RE.test(line)) return null
  if (/\.(md|markdown|txt)$/i.test(rel)) return 'documentation'
  if (/(^|\/)\.env\.example$/.test(rel) && /^\s*#/.test(line)) return 'documentation'
  if (/^supabase\/.*\.sql$/.test(rel)) return 'database role name in SQL'
  if (/^supabase\/tests\//.test(rel)) return 'database role name in the database tests'
  return null
}

// ---------------------------------------------------------------------------------------------
// Scan
// ---------------------------------------------------------------------------------------------

export function loadAllowList(file) {
  if (!file || !fs.existsSync(file)) return []
  const data = JSON.parse(fs.readFileSync(file, 'utf8'))
  const entries = Array.isArray(data) ? data : data.allow
  if (!Array.isArray(entries)) throw new Error(`${file}: expected { "allow": [ … ] }`)
  entries.forEach((e, i) => {
    for (const k of ['rule', 'file', 'match', 'reason']) if (typeof e[k] !== 'string' || !e[k].trim()) throw new Error(`${file}: entry ${i + 1} needs "${k}"`)
    if (e.reason.trim().length < 10) throw new Error(`${file}: entry ${i + 1} needs a real reason`)
  })
  return entries
}

export function scan({ root = ROOT, allowFile = DEFAULT_ALLOW } = {}) {
  const allow = loadAllowList(allowFile).map((e) => ({ ...e, used: 0 }))
  const allowRel = allowFile ? toPosix(path.relative(root, allowFile)) : ''
  const { files, ignored, forced, hasIgnoreFile } = listFiles(root)
  const findings = []
  const allowed = []
  const roleMentions = []
  let binary = 0
  const report = (f) => {
    const hit = allow.find((a) => a.rule === f.rule && a.file === f.file && a.match === f.match)
    if (hit) { hit.used++; allowed.push({ ...f, reason: hit.reason }) } else findings.push(f)
  }

  for (const rel of files) {
    const abs = path.join(root, rel)
    let size = 0
    try { size = fs.statSync(abs).size } catch (e) { continue }
    const base = { file: rel, line: 0 }
    if (ENV_FILE_RE.test(rel) && !/(^|\/)\.env\.example$/.test(rel)) report({ ...base, rule: 'env-file', match: rel, message: 'An environment file. Only .env.example belongs in the repository.' })
    if (KEY_FILE_RE.test(rel)) report({ ...base, rule: 'key-file', match: rel, message: 'A key or credential file.' })
    if (DUMP_RE.test(rel)) report({ ...base, rule: 'dump-file', match: rel, message: 'A database dump, backup or archive.' })
    if (size > LARGE_FILE_BYTES) report({ ...base, rule: 'large-file', match: rel, message: `A file of ${(size / 1024 / 1024).toFixed(1)} MB. Check that it is not a data dump or a build product.` })

    const ext = (rel.split('.').pop() || '').toLowerCase()
    if (BINARY_EXT.has(ext) || size > MAX_SCAN_BYTES) { binary++; continue }
    const buf = fs.readFileSync(abs)
    if (buf.subarray(0, 8192).includes(0)) { binary++; continue }
    let text = buf.toString('utf8')
    // The allow-list has to quote the texts it allows. Those quotations, and nothing else in
    // that file, are left out of the scan.
    if (rel === allowRel) for (const a of allow) text = text.split(JSON.stringify(a.match)).join('""')
    if (/\.sql$/i.test(rel) && (/^-- PostgreSQL database (cluster )?dump/m.test(text) || /^COPY .+ FROM stdin;/m.test(text))) {
      report({ ...base, rule: 'dump-file', match: rel, message: 'This SQL file is a database dump (it contains exported rows).' })
    }
    const lines = text.split(/\r?\n/)
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      if (line.length < 6) continue
      for (const rule of LINE_RULES) {
        for (const m of rule.find ? rule.find(line) : line.matchAll(rule.re)) {
          if (!m[0]) continue
          const message = rule.check(m, { rel, line })
          if (message) report({ file: rel, line: i + 1, rule: rule.id, match: rule.secret ? m[rule.secret] : m[0], message })
        }
      }
      const role = ROLE_RE.exec(line)
      if (role) {
        const why = allowedRoleMention(rel, line)
        if (why) roleMentions.push({ file: rel, line: i + 1, why })
        else {
          report({
            file: rel, line: i + 1, rule: 'secret-role', match: line.trim().slice(0, 200),
            message: ROLE_VALUE_RE.test(line)
              ? 'The secret Supabase role is named together with a key-like value.'
              : 'The secret Supabase role is named in code. Nothing that ships to, or builds, the frontend may refer to it.',
          })
        }
      }
    }
  }
  return {
    root, scanned: files.length, binary, ignored, forced, hasIgnoreFile, findings, allowed, roleMentions,
    staleAllow: allow.filter((a) => !a.used).map(({ used, ...a }) => a),
  }
}

// ---------------------------------------------------------------------------------------------
// Command line
// ---------------------------------------------------------------------------------------------

const SECRET_RULES = new Set(['jwt', 'supabase-secret', 'google-oauth-secret', 'google-api-key', 'secret-assignment', 'connection-string'])

export function render(r, { verbose = false } = {}) {
  const out = []
  out.push(`check-secrets: ${r.scanned} files scanned (${r.binary} binary files checked by name and size only), ${r.ignored.length} ignored paths skipped.`)
  if (!r.hasIgnoreFile) out.push('warning: there is no .gitignore here, so nothing was skipped.')
  if (r.forced.length) out.push(`warning: ${r.forced.length} file(s) are tracked by git although .gitignore excludes them: ${r.forced.join(', ')}`)
  out.push('')
  if (!r.findings.length) out.push('No findings.')
  else {
    out.push(`${r.findings.length} finding(s):`, '')
    const byRule = {}
    for (const f of r.findings) (byRule[f.rule] = byRule[f.rule] || []).push(f)
    for (const rule of Object.keys(byRule).sort()) {
      out.push(`[${rule}] ${byRule[rule].length}`)
      for (const f of byRule[rule]) {
        const where = f.line ? `${f.file}:${f.line}` : f.file
        const shown = f.match === f.file ? '' : `  ->  ${SECRET_RULES.has(f.rule) ? redact(f.match) : f.match}`
        out.push(`  ${where}  ${f.message}${shown}`)
      }
      out.push('')
    }
    out.push('If a finding is a reviewed false positive, add it to scripts/check-secrets.allow.json with the rule, the file, the exact text and a reason.')
    out.push('If it is a real secret: remove it, and revoke or rotate it. Deleting the line does not un-publish a secret that was already pushed.')
  }
  out.push('')
  const why = {}
  for (const m of r.roleMentions) why[m.why] = (why[m.why] || 0) + 1
  const total = r.roleMentions.length
  out.push(`Allowed by rule: ${total} mention(s) of the secret Supabase role${total ? ` (${Object.entries(why).map(([k, v]) => `${v} ${k}`).join(', ')})` : ''}. None carries a key.`)
  if (verbose) for (const m of r.roleMentions) out.push(`  ${m.file}:${m.line}  ${m.why}`)
  out.push(`Allow-list: ${r.allowed.length} finding(s) accepted by ${path.basename(DEFAULT_ALLOW)}.`)
  for (const a of r.allowed) out.push(`  ${a.file}${a.line ? `:${a.line}` : ''}  [${a.rule}]  ${a.reason}`)
  for (const a of r.staleAllow) out.push(`  stale entry (matched nothing, remove it): [${a.rule}] ${a.file}`)
  if (verbose) { out.push('', 'Ignored paths:'); for (const p of r.ignored) out.push(`  ${p}`) }
  return out.join('\n')
}

function main(argv) {
  const opts = { root: ROOT, allowFile: DEFAULT_ALLOW }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--root') opts.root = path.resolve(argv[++i])
    else if (argv[i] === '--allow') opts.allowFile = path.resolve(argv[++i])
    else if (argv[i] === '--verbose') opts.verbose = true
    else if (argv[i] === '--json') opts.json = true
    else { console.error(`Unknown option ${argv[i]}`); return 2 }
  }
  let result
  try { result = scan(opts) } catch (e) { console.error(e.message); return 2 }
  if (opts.json) console.log(JSON.stringify({ ...result, root: toPosix(result.root) }, null, 2))
  else console.log(render(result, opts))
  return result.findings.length ? 1 : 0
}

const sameFile = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b)
if (process.argv[1] && sameFile(import.meta.url, pathToFileURL(path.resolve(process.argv[1])).href)) {
  process.exit(main(process.argv.slice(2)))
}
