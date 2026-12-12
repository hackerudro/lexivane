// 0002: the read-only administration functions on seeded data:
// admin_overview, admin_users, admin_user, admin_analytics, admin_word_stats.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { anon, createDb, pgError, user } from './helpers/harness.mjs'

const INVALID = '22023'
const TODAY = `(now() at time zone 'utc')::date`

const call = async (db, id, sql, params = []) => (await db.request(user(id), `select ${sql} as r`, params)).rows[0].r
const save = (db, id, state) =>
  db.request(user(id), `select * from public.save_state($1::jsonb, null, 1, 'test')`, [JSON.stringify(state)])
const dayKey = (n) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)
const utcDay = async (db, offset = 0) =>
  (await db.asSuperuser(`select (${TODAY} - $1::int)::text as d`, [offset])).rows[0].d

describe('an empty project', () => {
  let h
  let boss

  beforeAll(async () => {
    h = await createDb()
    boss = await h.signUp('boss@example.test')
    await h.setRole(boss, 'admin')
  })
  afterAll(async () => {
    await h?.close()
  })

  it('reports null, not zero, for what has never been measured', async () => {
    const o = await call(h, boss, 'public.admin_overview()')
    expect(o).toMatchObject({
      users_total: 1,
      users_new_today: 1,
      users_suspended: 0,
      active_now: { sessions: 0, users: 0, guest_sessions: 0, window_seconds: 300 },
      dau: null,
      wau: null,
      mau: null,
      guest_sessions_today: null,
      returning_users_7d: null,
      onboarding_completed: 0,
      onboarding_rate: 0,
      learning: {
        accounts_counted: 0,
        sessions: null,
        minutes: null,
        avg_session_minutes: null,
        exercises: null,
        exercises_ok: null,
        reviews: null,
        reviews_ok: null,
        recall_accuracy: null,
      },
      reports_new: 0,
      patches_in_review: 0,
      measured_since: null,
    })
    expect(Object.keys(o).sort()).toEqual([
      'active_now', 'dau', 'generated_at', 'guest_sessions_today', 'learning', 'mau', 'measured_since',
      'onboarding_completed', 'onboarding_rate', 'patches_in_review', 'reports_new', 'returning_users_7d',
      'users_new_30d', 'users_new_7d', 'users_new_today', 'users_suspended', 'users_total', 'wau',
    ])

    const a = await call(h, boss, 'public.admin_analytics(7)')
    expect(a.active.every((d) => d.users === null && d.guest_sessions === null)).toBe(true)
    expect(a.retention.every((r) => r.w1 === null && r.w4 === null)).toBe(true)
    expect(a.hourly).toHaveLength(24)
    expect(a.hourly.every((x) => x.sessions === null)).toBe(true)
    expect(a.objectives).toEqual([])
    expect(a.bands).toEqual([])

    const w = await call(h, boss, 'public.admin_word_stats(10)')
    expect(w).toMatchObject({ accounts_counted: 0, capped: false, most_studied: [], most_missed: [], hardest_families: [] })
  })

  it('starts measuring with the first heartbeat, and then zero means zero', async () => {
    await h.request(anon, 'select public.heartbeat($1)', ['eeeeeeee-0000-4000-8000-000000000001'])
    const o = await call(h, boss, 'public.admin_overview()')
    expect(o).toMatchObject({ dau: 0, wau: 0, mau: 0, guest_sessions_today: 1, returning_users_7d: 0 })
    expect(o.measured_since).toBe(await utcDay(h))
    // An account with no study sessions on record: totals are zero, the average is unknown.
    await save(h, boss, { log: { [dayKey(1)]: { reviews: 0, minutes: 15 } }, words: {}, families: {} })
    const learning = (await call(h, boss, 'public.admin_overview()')).learning
    expect(learning).toEqual({
      accounts_counted: 1,
      sessions: 0,
      minutes: 15,
      avg_session_minutes: null,
      exercises: 0,
      exercises_ok: 0,
      reviews: 0,
      reviews_ok: 0,
      recall_accuracy: null,
    })
  })

  it('validates admin_analytics and admin_user arguments', async () => {
    for (const days of [6, 366, 0, -1, null]) {
      const error = await pgError(h.request(user(boss), 'select public.admin_analytics($1)', [days]))
      expect(`${days}: ${error.code} ${error.message}`).toBe(`${days}: ${INVALID} invalid_input: days`)
    }
    expect((await call(h, boss, 'public.admin_analytics(7)')).growth).toHaveLength(7)
    expect((await call(h, boss, 'public.admin_analytics(365)')).growth).toHaveLength(365)
    expect((await call(h, boss, 'public.admin_analytics()')).days).toBe(30)
    const noUser = await pgError(h.request(user(boss), 'select public.admin_user(null)'))
    expect(noUser.message).toBe('invalid_input: user')
    expect(await call(h, boss, 'public.admin_user($1)', ['00000000-0000-4000-8000-00000000dead'])).toBeNull()
  })
})

describe('a seeded project', () => {
  let h
  let boss
  let u1
  let u2
  let u3
  let u4
  let u5

  beforeAll(async () => {
    h = await createDb()
    boss = await h.signUp('boss@example.test')
    u1 = await h.signUp('u1.secret@example.test', { full_name: 'Rahim Uddin' }, { provider: 'google' })
    u2 = await h.signUp('u2.secret@example.test', { full_name: 'Karim Rahim' }, { provider: 'google' })
    u3 = await h.signUp('u3.secret@example.test', { name: 'Fatema' }, { provider: 'azure' })
    u4 = await h.signUp('u4.secret@example.test', { name: '100% real_name' }, { provider: 'azure' })
    u5 = await h.signUp('u5.secret@example.test', { name: 'Opted Out' }, { provider: 'google' })
    await h.setRole(boss, 'admin')

    // The SQL editor path: no JWT, so every column is taken as written.
    await h.asOwner(`update public.profiles set created_at = now() - interval '60 days' where id = $1`, [boss])
    await h.asOwner(
      `update public.profiles set onboarding_completed_at = now(), objectives = '{ielts-academic,speaking}',
         target_band = 7.5, proficiency = 'B2', country = 'BD', preferred_language = 'bn', daily_minutes = 30,
         deadline = '2027-06-01' where id = $1`,
      [u1],
    )
    await h.asOwner(
      `update public.profiles set created_at = now() - interval '3 days', onboarding_completed_at = now(),
         objectives = '{ielts-academic}', target_band = 7.5 where id = $1`,
      [u2],
    )
    await h.asOwner(
      `update public.profiles set created_at = now() - interval '10 days', target_band = 6.5, proficiency = 'B1' where id = $1`,
      [u3],
    )
    await h.asOwner(`update public.profiles set created_at = now() - interval '40 days' where id = $1`, [u4])
    await h.asOwner(
      `update public.profiles set created_at = now() - interval '20 days', analytics_opt_out = true,
         objectives = '{toefl}', target_band = 9, proficiency = 'C1' where id = $1`,
      [u5],
    )
    await h.request(user(boss), 'select public.admin_set_status($1, $2, $3)', [u4, 'suspended', 'Spam reports'])

    // Synced states. The note must never come back out of an admin function.
    const day = dayKey(1)
    await save(h, u1, {
      log: { [day]: { sessions: 2, minutes: 30, reviews: 10, correct: 8, ex: 4, exOk: 3 } },
      words: { 'establish|verb': { stage: 5, ok: 4, bad: 0, prod: 60 } },
      families: { establish: { introduced: 1 } },
      notes: { 'establish|verb': { note: 'SECRET-NOTE-u1' } },
    })
    await save(h, u2, { log: { [day]: { sessions: 1, minutes: 10, reviews: 10, correct: 5 } }, words: {}, families: {} })
    await save(h, u3, { log: { [day]: { minutes: 50, reviews: 5, correct: 5 } }, words: {}, families: {} })
    await save(h, u5, { log: { [day]: { sessions: 9, minutes: 900, reviews: 900, correct: 0 } }, words: {}, families: {} })

    // Live sessions: two tabs of u1 and one guest. Then the aggregates are
    // replaced with known history.
    await h.request(user(u1), 'select public.heartbeat($1)', ['ffffffff-0000-4000-8000-000000000001'])
    await h.request(user(u1), 'select public.heartbeat($1)', ['ffffffff-0000-4000-8000-000000000002'])
    await h.request(anon, 'select public.heartbeat($1)', ['ffffffff-0000-4000-8000-000000000003'])
    await h.asSuperuser(`update public.profiles set last_seen_at = now() - interval '2 days' where id = $1`, [u2])
    await h.db.exec(`
      delete from public.user_activity_days; delete from public.activity_daily; delete from public.activity_hourly;
      insert into public.activity_daily (day, guest_sessions, user_sessions) values
        (${TODAY}, 5, 3), (${TODAY} - 1, 2, 1), (${TODAY} - 9, 1, 1), (${TODAY} - 35, 0, 1);
      insert into public.activity_hourly (day, hour, sessions) values
        (${TODAY}, 9, 4), (${TODAY} - 1, 9, 2), (${TODAY}, 14, 1), (${TODAY} - 40, 9, 100);
    `)
    await h.asSuperuser(
      `insert into public.user_activity_days (user_id, day) values
         ($1, ${TODAY}),
         ($2, ${TODAY}), ($2, ${TODAY} - 1), ($2, ${TODAY} - 2),
         ($3, ${TODAY} - 8), ($3, ${TODAY} - 9),
         ($4, ${TODAY} - 35)`,
      [u1, u2, u3, u4],
    )

    // Two reports (one resolved) and one patch waiting for review.
    await h.request(anon, `select public.submit_report(p_family_id => 'establish', p_message => 'One', p_contact => 'reporter.secret@example.test')`)
    await h.request(anon, `select public.submit_report(p_family_id => 'derive', p_message => 'Two')`)
    await h.request(user(boss), `update public.error_reports set status = 'fixed' where message = 'One'`)
    await h.asSuperuser(`update public.error_reports set created_at = now() - interval '8 days' where message = 'One'`)
    await h.request(user(boss), `insert into public.content_patches (family_id, kind, patch, status, note) values ('derive', 'edit', '{}', 'in_review', 'SECRET-PATCH-NOTE')`)
  })

  afterAll(async () => {
    await h?.close()
  })

  const expectNoPrivateData = (value) => {
    const text = JSON.stringify(value)
    expect(text).not.toContain('@')
    expect(text).not.toContain('example.test')
    expect(text).not.toContain('SECRET')
    expect(text).not.toContain('private')
  }

  describe('admin_overview', () => {
    it('returns the counts the contract lists', async () => {
      const o = await call(h, boss, 'public.admin_overview()')
      const { generated_at: generatedAt, ...rest } = o
      expect(typeof generatedAt).toBe('string')
      expect(rest).toEqual({
        users_total: 6,
        users_new_today: 1,
        users_new_7d: 2,
        users_new_30d: 4,
        users_suspended: 1,
        active_now: { sessions: 3, users: 1, guest_sessions: 1, window_seconds: 300 },
        dau: 2,
        wau: 2,
        mau: 3,
        guest_sessions_today: 5,
        returning_users_7d: 1,
        onboarding_completed: 2,
        onboarding_rate: 0.3333,
        learning: {
          accounts_counted: 3,
          sessions: 3,
          minutes: 90,
          avg_session_minutes: 13.3,
          exercises: 4,
          exercises_ok: 3,
          reviews: 25,
          reviews_ok: 18,
          recall_accuracy: 0.72,
        },
        reports_new: 1,
        patches_in_review: 1,
        measured_since: await utcDay(h, 35),
      })
      expectNoPrivateData(o)
    })
  })

  describe('admin_users', () => {
    const ids = (result) => result.rows.map((r) => r.id)
    const list = (args = {}) => {
      const a = { search: null, status: null, role: null, provider: null, sort: null, dir: null, limit: null, offset: null, ...args }
      return call(h, boss, 'public.admin_users($1, $2, $3, $4, $5, $6, $7, $8)', [
        a.search, a.status, a.role, a.provider, a.sort, a.dir, a.limit, a.offset,
      ])
    }

    it('lists every account, newest first, with the contract\'s columns and no email', async () => {
      const result = await list()
      expect(result.total).toBe(6)
      expect(ids(result)).toEqual([u1, u2, u3, u5, u4, boss])
      expect(Object.keys(result.rows[0]).sort()).toEqual([
        'auth_provider', 'created_at', 'display_name', 'id', 'last_seen_at', 'objectives', 'onboarded',
        'proficiency', 'role', 'sessions', 'status', 'target_band',
      ])
      expect(result.rows[0]).toMatchObject({
        id: u1,
        display_name: 'Rahim Uddin',
        auth_provider: 'google',
        status: 'active',
        role: 'learner',
        objectives: ['ielts-academic', 'speaking'],
        target_band: 7.5,
        proficiency: 'B2',
        sessions: 2,
        onboarded: true,
      })
      expect(result.rows[4]).toMatchObject({ id: u4, status: 'suspended', sessions: null, onboarded: false })
      // Opted out: no metrics are kept, so the session count is unknown.
      expect(result.rows[3]).toMatchObject({ id: u5, sessions: null })
      expectNoPrivateData(result)
      // Calling it with no arguments at all works too.
      expect((await call(h, boss, 'public.admin_users()')).total).toBe(6)
    })

    it('searches the display name, or an exact id, and nothing else', async () => {
      expect(ids(await list({ search: 'rahim', sort: 'display_name', dir: 'asc' }))).toEqual([u2, u1])
      expect(ids(await list({ search: '  FATEMA ' }))).toEqual([u3])
      expect(ids(await list({ search: u4 }))).toEqual([u4])
      expect(ids(await list({ search: u4.toUpperCase() }))).toEqual([u4])
      // % and _ are ordinary characters, not wildcards.
      expect(ids(await list({ search: '%' }))).toEqual([u4])
      expect(ids(await list({ search: '_' }))).toEqual([u4])
      expect(ids(await list({ search: '0% real_' }))).toEqual([u4])
      // Email addresses are not searchable: they are not in the table.
      for (const term of ['u1.secret@example.test', 'u1.secret', 'example.test', u4.slice(0, 8)]) {
        expect(await list({ search: term })).toEqual({ total: 0, rows: [] })
      }
      expect((await list({ search: '   ' })).total).toBe(6)
    })

    it('filters by status, role and provider', async () => {
      expect(ids(await list({ status: 'suspended' }))).toEqual([u4])
      expect((await list({ status: 'active' })).total).toBe(5)
      expect(ids(await list({ role: 'admin' }))).toEqual([boss])
      expect((await list({ role: 'learner' })).total).toBe(5)
      expect((await list({ role: 'editor' })).total).toBe(0)
      expect(ids(await list({ provider: 'azure' }))).toEqual([u3, u4])
      expect(ids(await list({ provider: 'AZURE', status: 'active' }))).toEqual([u3])
      expect(ids(await list({ provider: 'google', search: 'rahim', status: 'active', role: 'learner' }))).toEqual([u1, u2])
      expect((await list({ provider: 'github' })).total).toBe(0)
    })

    it('sorts by each allowed column in both directions, nulls last', async () => {
      expect(ids(await list({ sort: 'created_at', dir: 'asc' }))).toEqual([boss, u4, u5, u3, u2, u1])
      expect(ids(await list({ sort: 'display_name', dir: 'asc' }))).toEqual([u4, u3, u2, u5, u1, boss])
      expect(ids(await list({ sort: 'display_name', dir: 'desc' }))).toEqual([u1, u5, u2, u3, u4, boss])
      // sessions: u1 = 2, u2 = 1, u3 = 0, the rest unknown.
      expect(ids(await list({ sort: 'sessions', dir: 'desc' })).slice(0, 3)).toEqual([u1, u2, u3])
      expect(ids(await list({ sort: 'sessions', dir: 'asc' })).slice(0, 3)).toEqual([u3, u2, u1])
      // last_seen_at: u1 just now, u2 two days ago, nobody else.
      expect(ids(await list({ sort: 'last_seen_at', dir: 'desc' })).slice(0, 2)).toEqual([u1, u2])
      expect(ids(await list({ sort: 'last_seen_at', dir: 'asc' })).slice(0, 2)).toEqual([u2, u1])
      expect(ids(await list({ sort: 'LAST_SEEN_AT', dir: 'DESC' })).slice(0, 2)).toEqual([u1, u2])
    })

    it('pages with limit and offset and keeps the total', async () => {
      const pages = []
      for (const offset of [0, 2, 4, 6]) pages.push(await list({ limit: 2, offset }))
      expect(pages.map((p) => p.total)).toEqual([6, 6, 6, 6])
      expect(pages.map((p) => p.rows.length)).toEqual([2, 2, 2, 0])
      expect(pages.flatMap(ids)).toEqual([u1, u2, u3, u5, u4, boss])
      // Out-of-range values are brought into range rather than refused.
      expect((await list({ limit: 0 })).rows).toHaveLength(1)
      expect((await list({ limit: -5 })).rows).toHaveLength(1)
      expect((await list({ limit: 100000 })).rows).toHaveLength(6)
      expect(ids(await list({ limit: 1, offset: -3 }))).toEqual([u1])
    })

    it('never returns more than 100 rows', async () => {
      const big = await createDb()
      try {
        const admin = await big.signUp('boss@example.test')
        await big.setRole(admin, 'admin')
        await big.asSuperuser(`insert into auth.users (email) select 'bulk' || g || '@example.test' from generate_series(1, 150) g`)
        const all = await call(big, admin, 'public.admin_users(p_limit => 5000)')
        expect(all.total).toBe(151)
        expect(all.rows).toHaveLength(100)
        const rest = await call(big, admin, 'public.admin_users(p_limit => 100, p_offset => 100)')
        expect(rest.rows).toHaveLength(51)
        const seen = new Set([...all.rows, ...rest.rows].map((r) => r.id))
        expect(seen.size).toBe(151)
      } finally {
        await big.close()
      }
    })

    it('rejects unknown filters and sort keys', async () => {
      const cases = [
        [{ status: 'banned' }, 'invalid_input: status'],
        [{ role: 'owner' }, 'invalid_input: role'],
        [{ sort: 'email' }, 'invalid_input: sort'],
        [{ sort: 'created_at; drop table profiles' }, 'invalid_input: sort'],
        [{ dir: 'sideways' }, 'invalid_input: dir'],
        [{ provider: 'p'.repeat(41) }, 'invalid_input: provider'],
      ]
      for (const [args, message] of cases) {
        const error = await pgError(list(args))
        expect(`${error.code} ${error.message}`).toBe(`${INVALID} ${message}`)
      }
    })
  })

  describe('admin_user', () => {
    it('returns the list row plus goals, status details and metrics', async () => {
      const row = await call(h, boss, 'public.admin_user($1)', [u1])
      expect(Object.keys(row).sort()).toEqual([
        'auth_provider', 'country', 'created_at', 'daily_minutes', 'deadline', 'display_name', 'id',
        'last_seen_at', 'metrics', 'objectives', 'onboarded', 'preferred_language', 'proficiency', 'role',
        'sessions', 'status', 'status_changed_at', 'status_reason', 'target_band',
      ])
      expect(row).toMatchObject({
        id: u1,
        display_name: 'Rahim Uddin',
        country: 'BD',
        preferred_language: 'bn',
        daily_minutes: 30,
        deadline: '2027-06-01',
        status: 'active',
        status_reason: null,
        status_changed_at: null,
        sessions: 2,
        onboarded: true,
      })
      const { updated_at: updatedAt, ...metrics } = row.metrics
      expect(typeof updatedAt).toBe('string')
      expect(metrics).toEqual({
        sessions: 2,
        minutes: 30,
        exercises: 4,
        exercises_ok: 3,
        reviews: 10,
        reviews_ok: 8,
        families_started: 1,
        words_started: 1,
        words_mastered: 1,
        active_days: 1,
        last_activity: dayKey(1),
      })
      expectNoPrivateData(row)
    })

    it('shows why an account is suspended, and no metrics for one that opted out', async () => {
      const suspended = await call(h, boss, 'public.admin_user($1)', [u4])
      expect(suspended).toMatchObject({ status: 'suspended', status_reason: 'Spam reports', metrics: null, sessions: null })
      expect(typeof suspended.status_changed_at).toBe('string')
      const optedOut = await call(h, boss, 'public.admin_user($1)', [u5])
      expect(optedOut).toMatchObject({ id: u5, metrics: null, sessions: null })
      expectNoPrivateData(suspended)
      expectNoPrivateData(optedOut)
    })
  })

  describe('admin_analytics', () => {
    let a
    let today

    beforeAll(async () => {
      a = await call(h, boss, 'public.admin_analytics(30)')
      today = await utcDay(h)
    })

    it('has the shape the contract lists and nothing private', () => {
      expect(Object.keys(a).sort()).toEqual([
        'active', 'bands', 'corrections', 'days', 'funnel', 'generated_at', 'growth', 'hourly', 'objectives',
        'proficiency', 'providers', 'retention',
      ])
      expect(a.days).toBe(30)
      expectNoPrivateData(a)
    })

    it('shows growth day by day with a running total', async () => {
      expect(a.growth).toHaveLength(30)
      expect(a.growth[29]).toEqual({ day: today, new_users: 1, total_users: 6 })
      // Before the window: boss (60 days ago) and u4 (40 days ago).
      expect(a.growth[0]).toEqual({ day: await utcDay(h, 29), new_users: 0, total_users: 2 })
      expect(a.growth[29 - 20]).toMatchObject({ new_users: 1, total_users: 3 }) // u5
      expect(a.growth[29 - 10]).toMatchObject({ new_users: 1, total_users: 4 }) // u3
      expect(a.growth[29 - 3]).toMatchObject({ new_users: 1, total_users: 5 }) // u2
      expect(a.growth.reduce((sum, d) => sum + d.new_users, 0)).toBe(4)
    })

    it('shows active accounts and guest sessions per day, null before measuring began', async () => {
      expect(a.active).toHaveLength(30)
      expect(a.active[29]).toEqual({ day: today, users: 2, guest_sessions: 5 })
      expect(a.active[28]).toEqual({ day: await utcDay(h, 1), users: 1, guest_sessions: 2 })
      expect(a.active[27]).toMatchObject({ users: 1, guest_sessions: 0 })
      expect(a.active[29 - 9]).toMatchObject({ users: 1, guest_sessions: 1 })
      expect(a.active[29 - 15]).toMatchObject({ users: 0, guest_sessions: 0 })

      const longer = await call(h, boss, 'public.admin_analytics(60)')
      expect(longer.active).toHaveLength(60)
      expect(longer.active[59 - 35]).toMatchObject({ users: 1, guest_sessions: 0 })
      // The day before the first recorded day cannot be known.
      expect(longer.active[59 - 36]).toMatchObject({ users: null, guest_sessions: null })
      expect(longer.active[0]).toMatchObject({ users: null, guest_sessions: null })
    })

    it('sums sessions by UTC hour over the period', async () => {
      expect(a.hourly).toHaveLength(24)
      expect(a.hourly.map((x) => x.hour)).toEqual([...Array(24).keys()])
      expect(a.hourly[9].sessions).toBe(6)
      expect(a.hourly[14].sessions).toBe(1)
      expect(a.hourly.reduce((sum, x) => sum + x.sessions, 0)).toBe(7)
      const longer = await call(h, boss, 'public.admin_analytics(60)')
      expect(longer.hourly[9].sessions).toBe(106)
    })

    it('counts goals without the accounts that opted out, and providers for everyone', () => {
      expect(a.objectives).toEqual([
        { id: 'ielts-academic', users: 2 },
        { id: 'speaking', users: 1 },
      ])
      expect(a.bands).toEqual([
        { band: 6.5, users: 1 },
        { band: 7.5, users: 2 },
      ])
      expect(a.proficiency).toEqual([
        { id: 'B1', users: 1 },
        { id: 'B2', users: 1 },
      ])
      expect(a.providers).toEqual([
        { id: 'google', users: 3 },
        { id: 'azure', users: 2 },
        { id: 'unknown', users: 1 },
      ])
    })

    it('builds the funnel over every account', () => {
      // first_session: u1, u2, u3 and u4 have a recorded day; active_7d: u1 and u2.
      expect(a.funnel).toEqual({ registered: 6, onboarded: 2, first_session: 4, active_7d: 2 })
    })

    it('counts reports and patches by the week they were created', async () => {
      const weeks = await h.asSuperuser(
        `select date_trunc('week', ${TODAY}::timestamp)::date::text as this_week,
                date_trunc('week', (${TODAY} - 8)::timestamp)::date::text as report_week`,
      )
      const { this_week: thisWeek, report_week: reportWeek } = weeks.rows[0]
      const byWeek = Object.fromEntries(a.corrections.map((c) => [c.week, c]))
      expect(a.corrections.at(-1).week).toBe(thisWeek)
      expect(byWeek[thisWeek]).toEqual({ week: thisWeek, reports: 1, patches: 1 })
      expect(byWeek[reportWeek]).toEqual({ week: reportWeek, reports: 1, patches: 0 })
      expect(a.corrections.reduce((sum, c) => sum + c.reports, 0)).toBe(2)
      expect(a.corrections.reduce((sum, c) => sum + c.patches, 0)).toBe(1)
      // One row per week, a week apart, oldest first.
      const times = a.corrections.map((c) => Date.parse(c.week))
      for (let i = 1; i < times.length; i += 1) expect(times[i] - times[i - 1]).toBe(7 * 86_400_000)
    })
  })
})

describe('admin_analytics retention', () => {
  let h
  let boss

  // Monday of the current UTC week, as days before today.
  let w0

  beforeAll(async () => {
    h = await createDb()
    boss = await h.signUp('boss@example.test')
    await h.setRole(boss, 'admin')
    await h.asOwner(`update public.profiles set created_at = now() - interval '300 days' where id = $1`, [boss])
    w0 = (await h.asSuperuser(`select (${TODAY} - date_trunc('week', ${TODAY}::timestamp)::date)::int as n`)).rows[0].n

    const WEEK0 = `date_trunc('week', ${TODAY}::timestamp)::date`
    const account = async (email, weeksAgo, { optOut = false } = {}) => {
      const id = await h.signUp(email)
      // Tuesday noon of the cohort week, so the UTC day is never in doubt.
      await h.asOwner(
        `update public.profiles
         set created_at = ((${WEEK0} - $2::int * 7 + 1)::timestamp + interval '12 hours') at time zone 'utc',
             analytics_opt_out = $3
         where id = $1`,
        [id, weeksAgo, optOut],
      )
      return id
    }
    const active = (id, weeksAgo, dayOfWeek) =>
      h.asSuperuser(`insert into public.user_activity_days (user_id, day) values ($1, ${WEEK0} - $2::int * 7 + $3::int)`, [
        id, weeksAgo, dayOfWeek,
      ])

    // Cohort of four weeks ago: three counted accounts and one that opted out.
    const a1 = await account('a1@example.test', 4)
    const a2 = await account('a2@example.test', 4)
    await account('a3@example.test', 4)
    const a4 = await account('a4@example.test', 4, { optOut: true })
    await active(a1, 4, 2) // sign-up week itself: not retention
    await active(a1, 3, 0)
    await active(a1, 3, 6)
    await active(a1, 2, 3)
    await active(a1, 1, 5)
    await active(a2, 3, 4)
    await active(a4, 3, 1) // opted out: not in the cohort
    // Cohort of last week and of this week.
    const b1 = await account('b1@example.test', 1)
    await account('b2@example.test', 1)
    await active(b1, 1, 3)
    await account('c1@example.test', 0)
    // Cohort of eight weeks ago, before anything was measured.
    const z1 = await account('z1@example.test', 8)
    await active(z1, 4, 0)

    await h.asSuperuser(`insert into public.activity_daily (day, guest_sessions, user_sessions) values (${WEEK0} - 28, 0, 1)`)
  })

  afterAll(async () => {
    await h?.close()
  })

  it('gives each sign-up week its size and the share seen in each of the next four weeks', async () => {
    const a = await call(h, boss, 'public.admin_analytics(90)')
    const weekStart = async (weeksAgo) => utcDay(h, w0 + weeksAgo * 7)
    const byWeek = Object.fromEntries(a.retention.map((r) => [r.cohort_week, r]))

    // Four weeks ago: 3 accounts (the opted-out one is left out). Weeks 1 to 3
    // have passed; week 4 is the current week and is not finished.
    expect(byWeek[await weekStart(4)]).toEqual({
      cohort_week: await weekStart(4),
      size: 3,
      w1: 0.6667,
      w2: 0.3333,
      w3: 0.3333,
      w4: null,
    })
    // Last week: its first following week is the current one.
    expect(byWeek[await weekStart(1)]).toEqual({ cohort_week: await weekStart(1), size: 2, w1: null, w2: null, w3: null, w4: null })
    expect(byWeek[await weekStart(0)]).toEqual({ cohort_week: await weekStart(0), size: 1, w1: null, w2: null, w3: null, w4: null })
    // An empty week has a size of zero and no shares.
    expect(byWeek[await weekStart(2)]).toEqual({ cohort_week: await weekStart(2), size: 0, w1: null, w2: null, w3: null, w4: null })
    // Eight weeks ago: weeks 1 to 3 ended before measuring began (null);
    // week 4 was measured, and the account was seen in it.
    expect(byWeek[await weekStart(8)]).toEqual({ cohort_week: await weekStart(8), size: 1, w1: null, w2: null, w3: null, w4: 1 })

    // One row per week, oldest first, ending with the current week.
    expect(a.retention.at(-1).cohort_week).toBe(await weekStart(0))
    const times = a.retention.map((r) => Date.parse(r.cohort_week))
    for (let i = 1; i < times.length; i += 1) expect(times[i] - times[i - 1]).toBe(7 * 86_400_000)
    for (const r of a.retention) {
      for (const k of ['w1', 'w2', 'w3', 'w4']) {
        if (r[k] !== null) {
          expect(r[k]).toBeGreaterThanOrEqual(0)
          expect(r[k]).toBeLessThanOrEqual(1)
        }
      }
    }
  })
})

describe('admin_word_stats', () => {
  let h
  let boss
  let l1
  let l2
  let l3
  let l4

  beforeAll(async () => {
    h = await createDb()
    boss = await h.signUp('boss@example.test')
    await h.setRole(boss, 'admin')
    l1 = await h.signUp('l1@example.test')
    l2 = await h.signUp('l2@example.test')
    l3 = await h.signUp('l3@example.test')
    l4 = await h.signUp('l4@example.test')
    await h.request(user(l4), 'update public.profiles set analytics_opt_out = true where id = $1', [l4])

    await save(h, l1, {
      words: {
        'establish|verb': { ok: 8, bad: 2, introduced: 1000 },
        'establishment|noun': { ok: 1, bad: 4, introduced: 1000 },
        'derive|verb': { ok: 3, bad: 0, introduced: 2000 },
        'unanswered|noun': { ok: 0, bad: 0, introduced: 2000 },
      },
      families: { establish: { introduced: 1000 }, derive: { introduced: 2000 } },
      notes: { 'establish|verb': { note: 'SECRET-NOTE' } },
    })
    await save(h, l2, {
      words: {
        'establish|verb': { ok: 2, bad: 3, introduced: 5000 },
        'derive|verb': { ok: 5, bad: 1, introduced: 6000 },
      },
      families: { establish: { introduced: 5000 }, derive: { introduced: 6000 } },
    })
    await save(h, l3, {
      words: {
        // Two families started in the same millisecond: the word cannot be placed.
        'establish|verb': { ok: 1, bad: 0, introduced: 7000 },
        'solo|noun': { ok: 0, bad: 2, introduced: 7000 },
        // The learner's own family.
        'ownword|noun': { ok: 0, bad: 9, introduced: 8000 },
        'broken|noun': 'not a card',
      },
      families: { establish: { introduced: 7000 }, analyse: { introduced: 7000 }, 'my-own-list': { introduced: 8000 } },
    })
    // Opted out: must not be counted anywhere.
    await save(h, l4, {
      words: { 'establish|verb': { ok: 0, bad: 100, introduced: 1 }, 'optedout|noun': { ok: 50, bad: 50, introduced: 1 } },
      families: { establish: { introduced: 1 } },
    })
    // A state with no words at all still counts as an account read.
    await save(h, boss, { words: 'nonsense', families: [] })
  })

  afterAll(async () => {
    await h?.close()
  })

  it('ranks the most studied and most missed words and the hardest families', async () => {
    const w = await call(h, boss, 'public.admin_word_stats(10)')
    const { generated_at: generatedAt, ...rest } = w
    expect(typeof generatedAt).toBe('string')
    expect(rest).toEqual({
      accounts_counted: 4,
      capped: false,
      most_studied: [
        { key: 'establish|verb', learners: 3, answers: 16 },
        { key: 'derive|verb', learners: 2, answers: 9 },
        { key: 'ownword|noun', learners: 1, answers: 9 },
        { key: 'establishment|noun', learners: 1, answers: 5 },
        { key: 'solo|noun', learners: 1, answers: 2 },
      ],
      most_missed: [
        { key: 'ownword|noun', learners: 1, ok: 0, bad: 9, accuracy: 0 },
        { key: 'establish|verb', learners: 3, ok: 11, bad: 5, accuracy: 0.6875 },
        { key: 'establishment|noun', learners: 1, ok: 1, bad: 4, accuracy: 0.2 },
        { key: 'solo|noun', learners: 1, ok: 0, bad: 2, accuracy: 0 },
        { key: 'derive|verb', learners: 2, ok: 8, bad: 1, accuracy: 0.8889 },
      ],
      // establish: l1 (9 right, 6 wrong) and l2 (2 right, 3 wrong). l3's words
      // could not be placed, and the learner's own family is left out.
      hardest_families: [
        { family_id: 'establish', learners: 2, accuracy: 0.55 },
        { family_id: 'derive', learners: 2, accuracy: 0.8889 },
      ],
    })
    const text = JSON.stringify(w)
    expect(text).not.toContain('SECRET')
    expect(text).not.toContain('optedout')
    expect(text).not.toContain('my-own-list')
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/)
  })

  it('honours p_limit between 1 and 100', async () => {
    const two = await call(h, boss, 'public.admin_word_stats(2)')
    expect(two.most_studied.map((x) => x.key)).toEqual(['establish|verb', 'derive|verb'])
    expect(two.most_missed.map((x) => x.key)).toEqual(['ownword|noun', 'establish|verb'])
    expect(two.hardest_families).toHaveLength(2)
    expect((await call(h, boss, 'public.admin_word_stats(1)')).hardest_families).toEqual([
      { family_id: 'establish', learners: 2, accuracy: 0.55 },
    ])
    expect((await call(h, boss, 'public.admin_word_stats(0)')).most_studied).toHaveLength(1)
    expect((await call(h, boss, 'public.admin_word_stats(100000)')).most_studied).toHaveLength(5)
    expect((await call(h, boss, 'public.admin_word_stats()')).most_studied).toHaveLength(5)
    expect((await call(h, boss, 'public.admin_word_stats(null)')).most_studied).toHaveLength(5)
  })

  it('reads only the 500 most recently synced states and says when it stopped there', async () => {
    // 501 more accounts, each with one answer on the same word.
    await h.asSuperuser(`insert into auth.users (email) select 'bulk' || g || '@example.test' from generate_series(1, 501) g`)
    await h.asSuperuser(
      `insert into public.user_state (user_id, state)
       select u.id, '{"words":{"bulk|noun":{"ok":1,"bad":0,"introduced":5}},"families":{"bulk":{"introduced":5}}}'::jsonb
       from auth.users u where u.email like 'bulk%'`,
    )
    // The five earlier states are older than all of those.
    await h.asSuperuser(
      `update public.user_state set updated_at = now() - interval '10 days'
       where user_id in (select id from auth.users where email not like 'bulk%')`,
    )
    const w = await call(h, boss, 'public.admin_word_stats(10)')
    expect(w.accounts_counted).toBe(500)
    expect(w.capped).toBe(true)
    expect(w.most_studied).toEqual([{ key: 'bulk|noun', learners: 500, answers: 500 }])
    expect(w.most_missed).toEqual([])
    expect(w.hardest_families).toEqual([{ family_id: 'bulk', learners: 500, accuracy: 1 }])
  })
})
