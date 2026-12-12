// 0002 as a migration: it applies on top of a 0001 database that already has
// data, runs twice without losing anything, and its undo script puts the
// database back exactly as 0001 made it.
import { describe, expect, it } from 'vitest'
import { anon, createDb, pgError, user } from './helpers/harness.mjs'

// Everything the catalog knows about schemas public and private, in a form
// that can be compared between two databases.
async function snapshot(db) {
  const q = async (sql) => (await db.asSuperuser(sql)).rows
  const scope = `('public', 'private')`
  return {
    tables: await q(`
      select n.nspname as schema, c.relname as name, c.relrowsecurity as rls,
             obj_description(c.oid, 'pg_class') as comment
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind = 'r' and n.nspname in ${scope} order by 1, 2`),
    columns: await q(`
      select table_schema, table_name, column_name, data_type, is_nullable, column_default,
             numeric_precision, numeric_scale
      from information_schema.columns where table_schema in ${scope} order by 1, 2, 3`),
    constraints: await q(`
      select k.conrelid::regclass::text as tbl, k.conname, pg_get_constraintdef(k.oid) as def
      from pg_constraint k join pg_namespace n on n.oid = k.connamespace
      where n.nspname in ${scope} order by 1, 2`),
    indexes: await q(`
      select schemaname, tablename, indexname, indexdef
      from pg_indexes where schemaname in ${scope} order by 1, 2, 3`),
    functions: await q(`
      select n.nspname as schema, p.proname as name, pg_get_function_identity_arguments(p.oid) as args,
             pg_get_function_result(p.oid) as result, l.lanname as language, p.prosecdef as definer,
             p.provolatile as volatility, p.proconfig::text as config, md5(p.prosrc) as body,
             has_function_privilege('anon', p.oid, 'execute') as anon,
             has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
             has_function_privilege('service_role', p.oid, 'execute') as service_role
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      join pg_language l on l.oid = p.prolang
      where n.nspname in ${scope} order by 1, 2, 3`),
    triggers: await q(`
      select n.nspname as schema, c.relname as tbl, t.tgname as name, pg_get_triggerdef(t.oid) as def
      from pg_trigger t
      join pg_class c on c.oid = t.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
      where not t.tgisinternal order by 1, 2, 3`),
    policies: await q(`
      select schemaname, tablename, policyname, permissive, roles::text as roles, cmd, qual, with_check
      from pg_policies where schemaname in ${scope} order by 1, 2, 3`),
    grants: await q(`
      select grantee, table_schema, table_name, privilege_type
      from information_schema.role_table_grants
      where table_schema in ${scope} and grantee in ('anon', 'authenticated', 'service_role', 'PUBLIC')
      order by 1, 2, 3, 4`),
  }
}

const save = (db, id, state) =>
  db.request(user(id), `select * from public.save_state($1::jsonb, null, 1, 'test')`, [JSON.stringify(state)])

const YESTERDAY = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)

const STATE = {
  log: { [YESTERDAY]: { reviews: 4, correct: 3, sessions: 1, minutes: 9 } },
  words: { 'establish|verb': { stage: 5, ok: 4, bad: 0, prod: 60 }, 'derive|verb': { stage: 1, ok: 1, bad: 1 } },
  families: { establish: { introduced: 1 } },
}

describe('0002 on top of an existing 0001 database', () => {
  it('keeps every account, role and state, and fills in what it can', async () => {
    const h = await createDb({ migrate: false })
    try {
      await h.applyMigrations(['0001'])
      const before = await snapshot(h)
      expect(before.tables.map((t) => t.name)).not.toContain('presence')

      const google = await h.signUp('g@example.test', { full_name: 'Not read by 0001', display_name: 'Gina' }, { provider: 'google' })
      const azure = await h.signUp('a@example.test', null, { provider: 'azure' })
      const email = await h.signUp('e@example.test', { display_name: 'Emil' }, { provider: 'email' })
      const none = await h.signUp('n@example.test')
      const boss = await h.signUp('boss@example.test')
      await h.setRole(boss, 'admin')
      await h.setRole(email, 'editor')
      await save(h, google, STATE)
      await save(h, google, STATE)
      await save(h, azure, { not: 'a learning state', log: 'broken' })
      await h.request(anon, `select public.submit_report(p_family_id => 'establish', p_message => 'From before.')`)
      const audit = (await h.asSuperuser('select count(*)::int as n from public.audit_log')).rows[0].n

      await h.applyMigrations(['0002'])

      const profiles = await h.asSuperuser(
        `select id, display_name, role, status, auth_provider, analytics_opt_out, onboarding_completed_at, avatar_url
         from public.profiles`,
      )
      const byId = Object.fromEntries(profiles.rows.map(({ id, ...rest }) => [id, rest]))
      const added = { status: 'active', analytics_opt_out: false, onboarding_completed_at: null, avatar_url: null }
      expect(byId).toEqual({
        // Names stay as 0001 wrote them; only the provider is filled in.
        [google]: { display_name: 'Gina', role: 'learner', auth_provider: 'google', ...added },
        [azure]: { display_name: null, role: 'learner', auth_provider: 'azure', ...added },
        [email]: { display_name: 'Emil', role: 'editor', auth_provider: 'email', ...added },
        [none]: { display_name: null, role: 'learner', auth_provider: null, ...added },
        [boss]: { display_name: null, role: 'admin', auth_provider: null, ...added },
      })

      // States are untouched; metrics were worked out for the readable one.
      const states = await h.asSuperuser('select user_id, rev, state from public.user_state order by rev desc')
      expect(states.rows).toEqual([
        { user_id: google, rev: 2, state: STATE },
        { user_id: azure, rev: 1, state: { not: 'a learning state', log: 'broken' } },
      ])
      const metrics = await h.asSuperuser('select user_id, sessions, reviews, words_started, words_mastered from public.user_metrics')
      expect(metrics.rows).toEqual([{ user_id: google, sessions: 1, reviews: 4, words_started: 2, words_mastered: 1 }])

      // Reports and the audit trail are as they were (the seeded settings are not audited).
      expect((await h.asSuperuser('select count(*)::int as n from public.error_reports')).rows[0].n).toBe(1)
      expect((await h.asSuperuser('select count(*)::int as n from public.audit_log')).rows[0].n).toBe(audit)

      // And the new functions work for the old accounts.
      const beat = await h.request(user(google), 'select public.heartbeat($1) as r', ['abababab-0000-4000-8000-000000000001'])
      expect(beat.rows[0].r.ok).toBe(true)
      const overview = await h.request(user(boss), 'select public.admin_overview() as r')
      expect(overview.rows[0].r).toMatchObject({ users_total: 5, users_suspended: 0 })
    } finally {
      await h.close()
    }
  })
})

describe('0002 run twice', () => {
  it('changes nothing and loses nothing on the second run', async () => {
    const h = await createDb()
    try {
      const boss = await h.signUp('boss@example.test')
      await h.setRole(boss, 'admin')
      const learner = await h.signUp('learner@example.test', { full_name: 'Lina' }, { provider: 'google' })
      const suspended = await h.signUp('suspended@example.test')
      await h.request(
        user(learner),
        `update public.profiles set objectives = '{speaking}', target_band = 7, country = 'BD',
           onboarding_completed_at = now(), analytics_opt_out = false where id = $1`,
        [learner],
      )
      await save(h, learner, STATE)
      await h.request(user(learner), 'select public.heartbeat($1)', ['abababab-0000-4000-8000-000000000002'])
      await h.request(anon, 'select public.heartbeat($1)', ['abababab-0000-4000-8000-000000000003'])
      await h.request(user(boss), 'select public.admin_set_status($1, $2, $3)', [suspended, 'suspended', 'Kept across runs'])
      await h.request(user(boss), `update public.app_settings set value = '90' where key = 'presence_interval_seconds'`)
      await h.request(user(boss), `insert into public.app_settings (key, value, public) values ('custom', '"kept"', true)`)

      const data = async () =>
        (
          await h.asSuperuser(`
            select
              (select jsonb_agg(to_jsonb(p) order by p.id) from public.profiles p) as profiles,
              (select jsonb_agg(to_jsonb(s) order by s.user_id) from public.user_state s) as states,
              (select jsonb_agg(to_jsonb(m) order by m.user_id) from public.user_metrics m) as metrics,
              (select jsonb_agg(to_jsonb(x) order by x.session_id) from public.presence x) as presence,
              (select jsonb_agg(to_jsonb(d) order by d.day) from public.activity_daily d) as daily,
              (select jsonb_agg(to_jsonb(d) order by d.day, d.hour) from public.activity_hourly d) as hourly,
              (select jsonb_agg(to_jsonb(d) order by d.user_id, d.day) from public.user_activity_days d) as days,
              (select jsonb_agg(to_jsonb(a) order by a.key) from public.app_settings a) as settings,
              (select jsonb_agg(to_jsonb(a) order by a.id) from public.audit_log a) as audit,
              (select value from private.settings where key = 'reporter_salt') as salt`)
        ).rows[0]

      const catalogBefore = await snapshot(h)
      const dataBefore = await data()
      expect(dataBefore.presence).toHaveLength(2)
      expect(dataBefore.settings.find((s) => s.key === 'presence_interval_seconds').value).toBe(90)

      await h.applyMigrations()
      await h.applyMigrations(['0002'])

      expect(await snapshot(h)).toEqual(catalogBefore)
      expect(await data()).toEqual(dataBefore)

      // Still working, with the administrator's setting.
      const beat = await h.request(anon, 'select public.heartbeat($1) as r', ['abababab-0000-4000-8000-000000000004'])
      expect(beat.rows[0].r).toEqual({ ok: true, interval: 90, window: 300 })
      const blocked = await pgError(save(h, suspended, STATE))
      expect(blocked.message).toBe('forbidden: suspended')
    } finally {
      await h.close()
    }
  })
})

describe('rolling 0002 back', () => {
  it('leaves the database exactly as 0001 made it, with 0001 working, and 0002 applies again', async () => {
    const baseline = await createDb({ migrate: false })
    const h = await createDb()
    try {
      await baseline.applyMigrations(['0001'])
      const expected = await snapshot(baseline)

      // Use the 0002 features first, so that there is something to undo.
      const boss = await h.signUp('boss@example.test', { full_name: 'Boss' }, { provider: 'google' })
      await h.setRole(boss, 'admin')
      const learner = await h.signUp('learner@example.test', { full_name: 'Lina' }, { provider: 'azure' })
      const suspended = await h.signUp('suspended@example.test')
      await save(h, learner, STATE)
      await save(h, suspended, { words: {}, log: {}, families: {} })
      await h.request(user(learner), `update public.profiles set objectives = '{speaking}', target_band = 7 where id = $1`, [learner])
      await h.request(user(learner), 'select public.heartbeat($1)', ['abababab-0000-4000-8000-000000000005'])
      await h.request(anon, 'select public.heartbeat($1)', ['abababab-0000-4000-8000-000000000006'])
      await h.request(user(boss), 'select public.admin_set_status($1, $2, $3)', [suspended, 'suspended', 'Before rollback'])
      await h.request(user(boss), 'select public.admin_set_role($1, $2)', [learner, 'editor'])
      await h.request(user(boss), `update public.app_settings set value = '90' where key = 'presence_interval_seconds'`)
      await h.request(user(learner), `select public.submit_report(p_family_id => 'derive', p_message => 'Kept.')`)
      const auditBefore = (await h.asSuperuser('select count(*)::int as n from public.audit_log')).rows[0].n
      expect(auditBefore).toBeGreaterThanOrEqual(4)

      await h.applyRollback(['0002'])

      expect(await snapshot(h)).toEqual(expected)

      // 0001's data is all still there.
      const kept = await h.asSuperuser(`
        select (select count(*)::int from public.profiles) as profiles,
               (select count(*)::int from public.user_state) as states,
               (select count(*)::int from public.error_reports) as reports,
               (select count(*)::int from public.audit_log) as audit,
               (select count(*)::int from public.rate_limits where action = 'presence') as presence_limits,
               (select count(*)::int from public.rate_limits where action = 'report') as report_limits,
               (select count(*)::int from private.settings) as salt`)
      expect(kept.rows[0]).toEqual({
        profiles: 3, states: 2, reports: 1, audit: auditBefore, presence_limits: 0, report_limits: 1, salt: 1,
      })
      const roles = await h.asSuperuser('select id, display_name, role from public.profiles order by role, display_name')
      expect(roles.rows).toEqual([
        { id: boss, display_name: 'Boss', role: 'admin' },
        { id: learner, display_name: 'Lina', role: 'editor' },
        { id: suspended, display_name: null, role: 'learner' },
      ])

      // 0001 behaves as 0001: no suspension, no presence, profiles from display_name only.
      const saved = await save(h, suspended, { free: 'again' })
      expect(saved.rows[0]).toMatchObject({ rev: 2, conflict: false })
      const report = await h.request(user(suspended), `select public.submit_report(p_family_id => 'derive', p_message => 'Allowed again.') as id`)
      expect(Number(report.rows[0].id)).toBeGreaterThan(0)
      expect((await pgError(h.request(anon, 'select public.heartbeat($1)', ['abababab-0000-4000-8000-000000000007']))).code).toBe('42883')
      expect((await pgError(h.request(user(boss), 'select public.admin_overview()'))).code).toBe('42883')
      const stats = await h.request(user(boss), 'select public.admin_stats() as r')
      expect(stats.rows[0].r.accounts).toBe(3)
      const later = await h.signUp('later@example.test', { full_name: 'Ignored by 0001', display_name: 'Later' }, { provider: 'google' })
      expect((await h.asSuperuser('select display_name, role from public.profiles where id = $1', [later])).rows).toEqual([
        { display_name: 'Later', role: 'learner' },
      ])
      await h.request(user(boss), `update public.profiles set role = 'learner' where id = $1`, [learner])
      const denied = await pgError(h.request(user(learner), `update public.profiles set role = 'admin' where id = $1`, [learner]))
      expect(denied.code).toBe('42501')
      // The audit log is append-only again without exception.
      const flagged = h.db.transaction(async (tx) => {
        await tx.exec('set local role sb_postgres')
        await tx.query(`select set_config('lexivane.audit_retention', 'on', true)`)
        return tx.query(`delete from public.audit_log`)
      })
      expect((await pgError(flagged)).code).toBe('42501')

      // Applying 0002 again brings everything back, from the data that was kept.
      await h.applyMigrations(['0002'])
      const again = await h.asSuperuser(
        'select id, status, auth_provider, objectives, analytics_opt_out from public.profiles order by auth_provider nulls last, id',
      )
      expect(again.rows.filter((r) => r.auth_provider === 'azure')).toEqual([
        { id: learner, status: 'active', auth_provider: 'azure', objectives: null, analytics_opt_out: false },
      ])
      expect(again.rows.every((r) => r.status === 'active')).toBe(true)
      expect(again.rows.filter((r) => r.auth_provider === 'google').map((r) => r.id).sort()).toEqual([boss, later].sort())
      const settings = await h.asSuperuser(`select value from public.app_settings where key = 'presence_interval_seconds'`)
      expect(settings.rows).toEqual([{ value: 60 }])
      const metrics = await h.asSuperuser('select user_id, words_mastered from public.user_metrics order by words_mastered desc')
      expect(metrics.rows).toEqual([
        { user_id: learner, words_mastered: 1 },
        { user_id: suspended, words_mastered: 0 },
      ])
      const beat = await h.request(user(learner), 'select public.heartbeat($1) as r', ['abababab-0000-4000-8000-000000000008'])
      expect(beat.rows[0].r).toEqual({ ok: true, interval: 60, window: 300 })
      const overview = await h.request(user(boss), 'select public.admin_overview() as r')
      expect(overview.rows[0].r.users_total).toBe(4)

      // And the whole schema can still be removed: 0002 first, then 0001.
      await h.applyRollback()
      const left = await h.asSuperuser(`
        select (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
                 where n.nspname = 'public' and c.relkind in ('r', 'S', 'v')) as relations,
               (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'public') as functions,
               (select count(*)::int from pg_namespace where nspname = 'private') as private_schema,
               (select count(*)::int from auth.users) as accounts`)
      expect(left.rows[0]).toEqual({ relations: 0, functions: 0, private_schema: 0, accounts: 4 })
    } finally {
      await baseline.close()
      await h.close()
    }
  })

  it('refuses to undo 0001 while 0002 is still in place, and changes nothing', async () => {
    const h = await createDb()
    try {
      const id = await h.signUp('still-here@example.test')
      const error = await pgError(h.applyRollback(['0001']))
      expect(error).toBeTruthy()
      const profile = await h.asSuperuser('select count(*)::int as n from public.profiles where id = $1', [id])
      expect(profile.rows[0].n).toBe(1)
    } finally {
      await h.close()
    }
  })
})
