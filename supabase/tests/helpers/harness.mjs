// Test harness: a throwaway Postgres (PGlite, in memory) that looks enough
// like a Supabase project for the migrations to run and for requests to be
// replayed the way PostgREST makes them.
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

const here = dirname(fileURLToPath(import.meta.url))
const supabaseDir = join(here, '..', '..')

export const MIGRATIONS_DIR = join(supabaseDir, 'migrations')
export const ROLLBACK_DIR = join(supabaseDir, 'rollback')
const STUB_SQL = readFileSync(join(here, 'supabase-stub.sql'), 'utf8')

// `only` narrows the list to files whose name starts with one of the given
// prefixes, for example ['0001'].
const matches = (name, only) => !only || only.some((prefix) => name.startsWith(prefix))

export function migrationFiles(only) {
  return readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith('.sql') && matches(name, only))
    .sort()
    .map((name) => join(MIGRATIONS_DIR, name))
}

export function rollbackFiles(only) {
  return readdirSync(ROLLBACK_DIR)
    .filter((name) => name.endsWith('.sql') && matches(name, only))
    .sort()
    .reverse()
    .map((name) => join(ROLLBACK_DIR, name))
}

// Identities a request can carry.
export const anon = { role: 'anon' }
export const serviceRole = { role: 'service_role' }
export const user = (id) => ({ role: 'authenticated', sub: id })

export async function createDb({ migrate = true } = {}) {
  const db = new PGlite()
  await db.exec(STUB_SQL)

  // Run a SQL file as the role that owns the schema in production
  // (Supabase's `postgres`, here `sb_postgres`), not as a superuser.
  async function runFileAsOwner(file) {
    const sql = readFileSync(file, 'utf8')
    await db.exec('set role sb_postgres')
    try {
      await db.exec(sql)
    } finally {
      await db.exec('reset role')
    }
  }

  // Both take an optional list of file-name prefixes: applyMigrations(['0001'])
  // runs only the first migration, applyRollback(['0002']) undoes only the second.
  async function applyMigrations(only) {
    for (const file of migrationFiles(only)) await runFileAsOwner(file)
  }

  async function applyRollback(only) {
    for (const file of rollbackFiles(only)) await runFileAsOwner(file)
  }

  // One request = one transaction with a local role and local JWT claims,
  // exactly as PostgREST does it. Rejects with the Postgres error (which has
  // `.code` = SQLSTATE) and rolls back when the statement fails.
  async function request(identity, sql, params = [], { headers } = {}) {
    const claims = identity.role === 'anon'
      ? { role: 'anon' }
      : { role: identity.role, ...(identity.sub ? { sub: identity.sub } : {}) }
    return db.transaction(async (tx) => {
      await tx.query(
        `select set_config('request.jwt.claims', $1, true),
                set_config('request.headers', $2, true)`,
        [JSON.stringify(claims), headers ? JSON.stringify(headers) : ''],
      )
      await tx.exec(`set local role ${identity.role}`)
      return tx.query(sql, params)
    })
  }

  // The SQL editor: schema owner, no JWT.
  async function asOwner(sql, params = []) {
    return db.transaction(async (tx) => {
      await tx.exec('set local role sb_postgres')
      return tx.query(sql, params)
    })
  }

  // Superuser. For arranging and inspecting test data only.
  const asSuperuser = (sql, params = []) => db.query(sql, params)

  // Sign-up: Supabase Auth inserts into auth.users as supabase_auth_admin.
  // `metadata` is what the user or the OAuth provider supplied
  // (raw_user_meta_data); `appMetadata` is what Auth itself records
  // (raw_app_meta_data, for example { provider: 'google' }).
  async function signUp(email, metadata = null, appMetadata = null) {
    const result = await db.transaction(async (tx) => {
      await tx.exec('set local role supabase_auth_admin')
      return tx.query(
        'insert into auth.users (email, raw_user_meta_data, raw_app_meta_data) values ($1, $2, $3) returning id',
        [
          email,
          metadata === null ? null : JSON.stringify(metadata),
          appMetadata === null ? null : JSON.stringify(appMetadata),
        ],
      )
    })
    return result.rows[0].id
  }

  // The documented way to make an administrator or editor: SQL editor.
  async function setRole(id, role) {
    await asOwner('update public.profiles set role = $2 where id = $1', [id, role])
  }

  if (migrate) await applyMigrations()

  return {
    db,
    request,
    asOwner,
    asSuperuser,
    signUp,
    setRole,
    applyMigrations,
    applyRollback,
    close: () => db.close(),
  }
}

// Await a promise that must fail with a Postgres error; returns the error.
export async function pgError(promise) {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('expected the statement to be rejected, but it succeeded')
}
