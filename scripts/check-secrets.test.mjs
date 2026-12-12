// Tests for the secrets check. The fixtures are assembled at run time from harmless pieces, so
// this file itself contains nothing the check would report.
import { describe, it, expect, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { scan, parseIgnore, isIgnored, render } from './check-secrets.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const temps = []
afterAll(() => { for (const d of temps) fs.rmSync(d, { recursive: true, force: true }) })

const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')
const ROLE = ['service', 'role'].join('_')
const jwt = (role) => [b64({ alg: 'HS256', typ: 'JWT' }), b64({ iss: 'supabase', role, iat: 1700000000 }), 'k'.repeat(43)].join('.')
const AT = '@'
const pem = ['-----BEGIN', 'PRIVATE KEY-----'].join(' ')

function repo(files, ignore = 'node_modules/\ndist/\n.env\n.env.*\n!.env.example\n') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lexivane-secrets-test-'))
  temps.push(dir)
  fs.writeFileSync(path.join(dir, '.gitignore'), ignore)
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    fs.writeFileSync(path.join(dir, rel), content)
  }
  return dir
}
const run = (files, opts = {}) => scan({ root: repo(files, opts.ignore), allowFile: opts.allowFile || path.join(os.tmpdir(), 'no-such-allow-list.json') })
const rules = (r) => r.findings.map((f) => `${f.rule} ${f.file}`).sort()

describe('check-secrets: .gitignore patterns', () => {
  const rulesOf = parseIgnore('node_modules/\n/Lexivane.html\n.env\n.env.*\n!.env.example\n*.dump\n/coverage/\nsupabase/.temp/\n# a comment\n')
  it('matches folders, anchored files, globs and negations', () => {
    expect(isIgnored(rulesOf, 'node_modules', true)).toBe(true)
    expect(isIgnored(rulesOf, 'packages/x/node_modules', true)).toBe(true)
    expect(isIgnored(rulesOf, 'node_modules', false)).toBe(false) // a folder pattern does not match a file
    expect(isIgnored(rulesOf, 'Lexivane.html', false)).toBe(true)
    expect(isIgnored(rulesOf, 'docs/Lexivane.html', false)).toBe(false)
    expect(isIgnored(rulesOf, '.env', false)).toBe(true)
    expect(isIgnored(rulesOf, '.env.local', false)).toBe(true)
    expect(isIgnored(rulesOf, '.env.example', false)).toBe(false)
    expect(isIgnored(rulesOf, 'backup/users.dump', false)).toBe(true)
    expect(isIgnored(rulesOf, 'coverage', true)).toBe(true)
    expect(isIgnored(rulesOf, 'docs/COVERAGE.md', false)).toBe(false)
    expect(isIgnored(rulesOf, 'scripts/coverage.mjs', false)).toBe(false)
    expect(isIgnored(rulesOf, 'supabase/.temp', true)).toBe(true)
  })
})

describe('check-secrets: what it finds', () => {
  it('finds nothing in a clean tree and skips ignored paths', () => {
    const r = run({
      'README.md': `Write to someone${AT}example.com or admin${AT}example.test.\n`,
      'src/app.js': 'export const url = import.meta.env.VITE_SUPABASE_URL\n',
      '.env.example': `# NEVER put the ${ROLE.replace('_', '-')} key here\nVITE_SUPABASE_ANON_KEY=\n`,
      '.env.local': `VITE_SUPABASE_ANON_KEY=${jwt('anon')}\n`,
      'node_modules/pkg/index.js': `const k = "${jwt(ROLE)}"\n`,
      'dist/app.js': `const k = "${jwt(ROLE)}"\n`,
    })
    expect(r.findings).toEqual([])
    expect(r.ignored).toEqual(expect.arrayContaining(['node_modules/', 'dist/', '.env.local']))
    expect(r.roleMentions).toEqual([{ file: '.env.example', line: 1, why: 'documentation' }])
  })

  it('finds a secret Supabase key, an anon key and any other JWT, and says which is which', () => {
    const r = run({ 'src/a.js': `const a = '${jwt(ROLE)}'\n`, 'src/b.js': `const b = '${jwt('anon')}'\n`, 'docs/c.md': `token: ${jwt('authenticated')}\n` })
    expect(rules(r)).toEqual(['jwt docs/c.md', 'jwt src/a.js', 'jwt src/b.js'])
    const by = Object.fromEntries(r.findings.map((f) => [f.file, f.message]))
    expect(by['src/a.js']).toMatch(/secret key/)
    expect(by['src/b.js']).toMatch(/anon key/)
    expect(by['docs/c.md']).toMatch(/JWT-shaped/)
    // the report never prints the whole token
    expect(render(r)).not.toContain(jwt(ROLE))
  })

  it('finds provider keys, client secrets, private keys, assigned secrets and database passwords', () => {
    const r = run({
      'a.txt': `sb_secret_${'A1b2C3d4'.repeat(3)}\n`,
      'b.txt': `GOCSPX-${'a1B2c3D4'.repeat(3)}\n`,
      'c.json': `{ "client_${'secret'}": "${'q9W8e7R6'.repeat(3)}" }\n`,
      'd.txt': `AIza${'Sy0123456789abcdefghijklmnopqrstuvw'}\n`,
      'e.txt': `${pem}\nMIIEvQIBADANBg\n`,
      'f.sh': `export AZURE_CLIENT_${'SECRET'}=${'z9Y8x7W6'.repeat(3)}\n`,
      'g.md': `Connect with postgresql://postgres:${'hunter2hunter2'}${AT}db.abcdefgh.supabase.co:5432/postgres\n`,
      'h.md': `Connect with postgresql://postgres:<password>${AT}db.<ref>.supabase.co:5432/postgres\nSUPABASE_DB_${'PASSWORD'}=<your password>\n`,
    })
    expect(rules(r)).toEqual([
      'connection-string g.md', 'google-api-key d.txt', 'google-oauth-secret b.txt', 'google-oauth-secret c.json',
      'private-key e.txt', 'secret-assignment f.sh', 'supabase-secret a.txt',
    ])
  })

  it('treats the secret role precisely: allowed in warnings, SQL and database tests, refused in code or with a value', () => {
    const r = run({
      'docs/DEPLOYMENT.md': `Never put the ${ROLE.replace('_', '-')} key in any file.\n`,
      'supabase/migrations/0001_init.sql': `grant usage on schema public to anon, authenticated, ${ROLE};\n`,
      'supabase/tests/helpers/harness.mjs': `export const admin = { role: '${ROLE}' }\n`,
      'src/lib/cloud.jsx': `const key = import.meta.env.VITE_SUPABASE_${ROLE.toUpperCase()}_KEY\n`,
      'scripts/sync.mjs': `// uses the ${ROLE} key\n`,
      'docs/NOTES.md': `${ROLE}_key: ${'abcdefghijklmnopqrstuvwxyz012345'}\n`,
    })
    expect(rules(r)).toEqual(['secret-role docs/NOTES.md', 'secret-role scripts/sync.mjs', 'secret-role src/lib/cloud.jsx'])
    expect(r.roleMentions.map((m) => `${m.file}: ${m.why}`).sort()).toEqual([
      'docs/DEPLOYMENT.md: documentation',
      'supabase/migrations/0001_init.sql: database role name in SQL',
      'supabase/tests/helpers/harness.mjs: database role name in the database tests',
    ])
  })

  it('finds environment files, key files, dumps and large files that are not ignored', () => {
    const r = run({
      '.env': 'VITE_SUPABASE_URL=https://abc.supabase.co\n',
      'config/.env.production': 'X=1\n',
      '.env.example': 'VITE_SUPABASE_URL=\n',
      'keys/server.pem': 'not really a key\n',
      'backup/users.dump': 'rows\n',
      'export.sql': '-- PostgreSQL database dump\nCOPY public.profiles (id) FROM stdin;\n',
      'supabase/migrations/0001_init.sql': 'create table t (id int);\n',
      'big.html': 'x'.repeat(5 * 1024 * 1024 + 10),
    }, { ignore: 'node_modules/\n' })
    expect(rules(r)).toEqual(['dump-file backup/users.dump', 'dump-file export.sql', 'env-file .env', 'env-file config/.env.production', 'key-file keys/server.pem', 'large-file big.html'])
  })

  it('finds real-looking email addresses and leaves placeholders alone', () => {
    const r = run({
      'CODE_OF_CONDUCT.md': `Write to owner${AT}realmail.org or to someone${AT}example.org.\n`,
      'docs/a.md': `git clone git${AT}github.com:owner/repo.git, logo${AT}2x.png, react${AT}18.3.1, 12345+name${AT}users.noreply.github.com\n`,
    })
    expect(r.findings.map((f) => `${f.rule} ${f.file}:${f.line} ${f.match}`)).toEqual([`email CODE_OF_CONDUCT.md:1 owner${AT}realmail.org`])
  })
})

describe('check-secrets: the allow-list and the command line', () => {
  it('accepts a reviewed finding only for the exact rule, file and text, and reports stale entries', () => {
    const address = `owner${AT}realmail.org`
    const files = { 'SECURITY.md': `Report to ${address}.\n`, 'README.md': `Also ${address}.\n` }
    const dir = repo(files)
    const allowFile = path.join(dir, 'allow.json')
    fs.writeFileSync(allowFile, JSON.stringify({ allow: [
      { rule: 'email', file: 'SECURITY.md', match: address, reason: 'The public security contact address.' },
      { rule: 'email', file: 'docs/GONE.md', match: address, reason: 'An entry that matches nothing.' },
    ] }))
    const r = scan({ root: dir, allowFile })
    expect(rules(r)).toEqual(['email README.md'])
    expect(r.allowed.map((a) => a.file)).toEqual(['SECURITY.md'])
    expect(r.staleAllow.map((a) => a.file)).toEqual(['docs/GONE.md'])
    fs.writeFileSync(allowFile, JSON.stringify({ allow: [{ rule: 'email', file: 'README.md', match: address, reason: 'ok' }] }))
    expect(() => scan({ root: dir, allowFile })).toThrow(/real reason/)
    fs.writeFileSync(allowFile, JSON.stringify({ allow: [{ rule: 'email', file: 'README.md', reason: 'No match text given here.' }] }))
    expect(() => scan({ root: dir, allowFile })).toThrow(/needs "match"/)
  })

  it('exits 1 with readable output when something is found, and 0 when nothing is', () => {
    const script = path.join(ROOT, 'scripts', 'check-secrets.mjs')
    const noAllow = path.join(os.tmpdir(), 'no-such-allow-list.json')
    const dirty = repo({ 'src/a.js': `const a = '${jwt(ROLE)}'\n` })
    const bad = spawnSync(process.execPath, [script, '--root', dirty, '--allow', noAllow], { encoding: 'utf8' })
    expect(bad.status).toBe(1)
    expect(bad.stdout).toContain('1 finding(s):')
    expect(bad.stdout).toContain('[jwt] 1')
    expect(bad.stdout).toContain('src/a.js:1')
    expect(bad.stdout).not.toContain(jwt(ROLE))
    const clean = repo({ 'src/a.js': 'export const a = 1\n' })
    const good = spawnSync(process.execPath, [script, '--root', clean, '--allow', noAllow], { encoding: 'utf8' })
    expect(good.status).toBe(0)
    expect(good.stdout).toContain('No findings.')
  })
})
