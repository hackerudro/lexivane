// The migration itself: applies as a non-superuser owner, is idempotent,
// can be rolled back, and leaves exactly the intended privileges behind.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createDb, user } from './helpers/harness.mjs'

let h

beforeAll(async () => {
  h = await createDb()
})

afterAll(async () => {
  await h?.close()
})

const TABLES = [
  'activity_daily',
  'activity_hourly',
  'app_settings',
  'audit_log',
  'contact_messages',
  'content_patches',
  'error_reports',
  'feature_flags',
  'presence',
  'profiles',
  'rate_limits',
  'user_activity_days',
  'user_metrics',
  'user_state',
]

describe('migration', () => {
  it('creates every table with row-level security switched on', async () => {
    const { rows } = await h.asSuperuser(`
      select n.nspname as schema, c.relname as name, c.relrowsecurity as rls
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind = 'r' and n.nspname in ('public', 'private')
      order by 1, 2`)
    expect(rows.filter((r) => r.schema === 'public').map((r) => r.name)).toEqual(TABLES)
    expect(rows.filter((r) => r.schema === 'private').map((r) => r.name)).toEqual(['settings'])
    expect(rows.every((r) => r.rls === true)).toBe(true)
  })

  it('grants the API roles exactly the table privileges the policies need', async () => {
    const { rows } = await h.asSuperuser(`
      select grantee, table_schema || '.' || table_name as tbl,
             string_agg(privilege_type, ',' order by privilege_type) as privs
      from information_schema.role_table_grants
      where grantee in ('anon', 'authenticated', 'PUBLIC')
        and table_schema in ('public', 'private')
      group by 1, 2
      order by 1, 2`)
    expect(rows).toEqual([
      { grantee: 'anon', tbl: 'public.app_settings', privs: 'SELECT' },
      { grantee: 'anon', tbl: 'public.content_patches', privs: 'SELECT' },
      { grantee: 'anon', tbl: 'public.feature_flags', privs: 'SELECT' },
      { grantee: 'authenticated', tbl: 'public.app_settings', privs: 'DELETE,INSERT,SELECT,UPDATE' },
      { grantee: 'authenticated', tbl: 'public.audit_log', privs: 'SELECT' },
      { grantee: 'authenticated', tbl: 'public.contact_messages', privs: 'SELECT,UPDATE' },
      { grantee: 'authenticated', tbl: 'public.content_patches', privs: 'DELETE,INSERT,SELECT,UPDATE' },
      { grantee: 'authenticated', tbl: 'public.error_reports', privs: 'SELECT,UPDATE' },
      { grantee: 'authenticated', tbl: 'public.feature_flags', privs: 'DELETE,INSERT,SELECT,UPDATE' },
      { grantee: 'authenticated', tbl: 'public.profiles', privs: 'SELECT,UPDATE' },
      { grantee: 'authenticated', tbl: 'public.user_metrics', privs: 'SELECT' },
      { grantee: 'authenticated', tbl: 'public.user_state', privs: 'DELETE,INSERT,SELECT,UPDATE' },
    ])
  })

  it('grants no column-level privileges that would widen the table grants', async () => {
    const { rows } = await h.asSuperuser(`
      select count(*)::int as n
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('public', 'private') and a.attacl is not null`)
    expect(rows[0].n).toBe(0)
  })

  it('lets the API roles execute only the intended functions', async () => {
    const { rows } = await h.asSuperuser(`
      select n.nspname || '.' || p.proname as fn,
             has_function_privilege('anon', p.oid, 'execute') as anon,
             has_function_privilege('authenticated', p.oid, 'execute') as authenticated
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private')
      order by 1`)
    const callable = (role) => rows.filter((r) => r[role]).map((r) => r.fn)
    expect(callable('anon')).toEqual([
      'public.end_session',
      'public.heartbeat',
      'public.submit_contact',
      'public.submit_report',
    ])
    expect(callable('authenticated')).toEqual([
      'public.admin_analytics',
      'public.admin_live',
      'public.admin_overview',
      'public.admin_run_retention',
      'public.admin_set_role',
      'public.admin_set_status',
      'public.admin_stats',
      'public.admin_user',
      'public.admin_users',
      'public.admin_word_stats',
      'public.delete_my_account',
      'public.end_session',
      'public.heartbeat',
      'public.is_admin',
      'public.is_staff',
      'public.is_suspended',
      'public.save_state',
      'public.submit_contact',
      'public.submit_report',
      'public.touch_last_seen',
    ])
    // Everything else lives in `private`, which the API roles cannot even enter.
    expect(rows.filter((r) => r.fn.startsWith('private.')).length).toBeGreaterThan(10)
    const usage = await h.asSuperuser(`
      select has_schema_privilege('anon', 'private', 'usage') as anon,
             has_schema_privilege('authenticated', 'private', 'usage') as authenticated`)
    expect(usage.rows[0]).toEqual({ anon: false, authenticated: false })
  })

  it('pins search_path on every function it creates', async () => {
    const { rows } = await h.asSuperuser(`
      select n.nspname || '.' || p.proname as fn
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private')
        and not exists (
          select 1 from unnest(coalesce(p.proconfig, '{}')) as c (setting)
          where c.setting like 'search_path=%')`)
    expect(rows).toEqual([])
  })

  it('has a policy-free rate_limits table and no write policy on audit_log', async () => {
    const { rows } = await h.asSuperuser(`
      select tablename, cmd from pg_policies
      where schemaname = 'public' and tablename in ('rate_limits', 'audit_log')
      order by 1, 2`)
    expect(rows).toEqual([{ tablename: 'audit_log', cmd: 'SELECT' }])
  })

  it('has no policy at all on presence and the activity aggregates, and read-only access to user_metrics', async () => {
    const { rows } = await h.asSuperuser(`
      select tablename, cmd, roles::text as roles from pg_policies
      where schemaname = 'public'
        and tablename in ('presence', 'user_activity_days', 'activity_daily', 'activity_hourly', 'user_metrics')
      order by 1, 2`)
    expect(rows).toEqual([{ tablename: 'user_metrics', cmd: 'SELECT', roles: '{authenticated}' }])
  })

  it('has the indexes the admin lists paginate on', async () => {
    const { rows } = await h.asSuperuser(`
      select indexname from pg_indexes where schemaname = 'public' order by 1`)
    const names = rows.map((r) => r.indexname)
    for (const expected of [
      'profiles_created_at_idx',
      'profiles_last_seen_at_idx',
      'profiles_status_idx',
      'presence_last_seen_at_idx',
      'user_activity_days_day_idx',
      'error_reports_status_created_idx',
      'content_patches_status_created_idx',
      'content_patches_family_idx',
      'audit_log_at_idx',
    ]) {
      expect(names).toContain(expected)
    }
  })

  it('is idempotent: a second run keeps data, salt, grants and policies', async () => {
    const id = await h.signUp('idempotent@example.test')
    await h.request(user(id), `select * from public.save_state($1::jsonb, null, 1, 'laptop')`, [
      { words: { 'establish|verb': { due: 3 } } },
    ])
    const before = await h.asSuperuser(`
      select (select value from private.settings where key = 'reporter_salt') as salt,
             (select count(*)::int from pg_policies where schemaname = 'public') as policies,
             (select count(*)::int from pg_trigger where not tgisinternal) as triggers,
             (select count(*)::int from information_schema.role_table_grants
               where grantee in ('anon', 'authenticated') and table_schema = 'public') as grants`)

    await h.applyMigrations()

    const after = await h.asSuperuser(`
      select (select value from private.settings where key = 'reporter_salt') as salt,
             (select count(*)::int from pg_policies where schemaname = 'public') as policies,
             (select count(*)::int from pg_trigger where not tgisinternal) as triggers,
             (select count(*)::int from information_schema.role_table_grants
               where grantee in ('anon', 'authenticated') and table_schema = 'public') as grants`)
    expect(after.rows[0]).toEqual(before.rows[0])
    expect(before.rows[0].salt).toMatch(/^[0-9a-f]{64}$/)

    const state = await h.request(user(id), 'select rev, state from public.user_state')
    expect(state.rows).toEqual([{ rev: 1, state: { words: { 'establish|verb': { due: 3 } } } }])
    const profile = await h.asSuperuser('select count(*)::int as n from public.profiles where id = $1', [id])
    expect(profile.rows[0].n).toBe(1)
  })

  it('backfills a profile for accounts that existed before the migration', async () => {
    const fresh = await createDb({ migrate: false })
    try {
      const id = await fresh.signUp('early@example.test')
      await fresh.applyMigrations()
      const { rows } = await fresh.asSuperuser('select role from public.profiles where id = $1', [id])
      expect(rows).toEqual([{ role: 'learner' }])
    } finally {
      await fresh.close()
    }
  })

  it('rolls back cleanly and can be applied again', async () => {
    const fresh = await createDb()
    try {
      const id = await fresh.signUp('rollback@example.test')
      await fresh.applyRollback()

      const left = await fresh.asSuperuser(`
        select
          (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind in ('r', 'S', 'v')) as relations,
          (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public') as functions,
          (select count(*)::int from pg_namespace where nspname = 'private') as private_schema,
          (select count(*)::int from pg_trigger t where t.tgrelid = 'auth.users'::regclass and not t.tgisinternal) as auth_triggers,
          (select count(*)::int from auth.users where id = $1) as account`, [id])
      expect(left.rows[0]).toEqual({
        relations: 0,
        functions: 0,
        private_schema: 0,
        auth_triggers: 0,
        account: 1,
      })

      // Sign-up keeps working with the schema gone, and re-applying backfills.
      const later = await fresh.signUp('after-rollback@example.test')
      await fresh.applyMigrations()
      const profiles = await fresh.asSuperuser('select id from public.profiles order by id')
      expect(profiles.rows.map((r) => r.id).sort()).toEqual([id, later].sort())
    } finally {
      await fresh.close()
    }
  })
})
