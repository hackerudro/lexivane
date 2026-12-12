// 0002: heartbeat, end_session, presence, the activity aggregates and
// admin_live. Time is moved by editing timestamps as a superuser.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { anon, createDb, pgError, serviceRole, user } from './helpers/harness.mjs'

let h
let alice
let bob
let admin

const DENIED = '42501'
const RATE_LIMITED = 'PT429'

// Session ids. The last byte decides whether a new session also runs the
// clean-up (value % 50 = 0), so most ids here end in 01..09.
const sid = (n, last = '01') => `aaaaaaaa-0000-4000-8000-${String(n).padStart(10, '0')}${last}`

const beat = (identity, session, options) =>
  h.request(identity, 'select public.heartbeat($1) as r', [session], options).then((r) => r.rows[0].r)
const end = (identity, session) => h.request(identity, 'select public.end_session($1)', [session])
const from = (ip) => ({ headers: { 'x-forwarded-for': ip } })
const presenceOf = async (session) =>
  (await h.asSuperuser('select * from public.presence where session_id = $1', [session])).rows[0]
const age = (session, interval) =>
  h.asSuperuser(
    `update public.presence set last_seen_at = last_seen_at - $2::interval, started_at = started_at - $2::interval
     where session_id = $1`,
    [session, interval],
  )
const today = async () =>
  (
    await h.asSuperuser(
      `select coalesce(d.guest_sessions, 0) as guests, coalesce(d.user_sessions, 0) as users,
              coalesce((select h.sessions from public.activity_hourly h
                         where h.day = t.day and h.hour = extract(hour from (now() at time zone 'utc'))), 0) as this_hour,
              (select coalesce(sum(h.sessions), 0)::int from public.activity_hourly h where h.day = t.day) as hours_total
       from (select (now() at time zone 'utc')::date as day) t
       left join public.activity_daily d on d.day = t.day`,
    )
  ).rows[0]
const live = async () => (await h.request(user(admin), 'select public.admin_live() as r')).rows[0].r
const overview = async () => (await h.request(user(admin), 'select public.admin_overview() as r')).rows[0].r
// Whether a moment that far back is still the same UTC day (it is not, for a
// few minutes after midnight).
const sameUtcDay = async (interval) =>
  (
    await h.asSuperuser(
      `select ((now() - $1::interval) at time zone 'utc')::date = (now() at time zone 'utc')::date as same`,
      [interval],
    )
  ).rows[0].same

beforeAll(async () => {
  h = await createDb()
  alice = await h.signUp('alice@example.test')
  bob = await h.signUp('bob@example.test')
  admin = await h.signUp('admin@example.test')
  await h.setRole(admin, 'admin')
})

beforeEach(async () => {
  await h.db.exec(
    `delete from public.presence; delete from public.activity_daily; delete from public.activity_hourly;
     delete from public.user_activity_days; delete from public.rate_limits;
     update public.profiles set last_seen_at = null, analytics_opt_out = false;`,
  )
})

afterAll(async () => {
  await h?.close()
})

describe('heartbeat', () => {
  it('opens a guest session: no account, no address, counted as a session', async () => {
    const result = await beat(anon, sid(1), from('203.0.113.7'))
    expect(result).toEqual({ ok: true, interval: 60, window: 300 })

    const row = await presenceOf(sid(1))
    expect(row.user_id).toBeNull()
    expect(row.ended_at).toBeNull()
    expect(row.started_at).toBeInstanceOf(Date)
    expect(Object.keys(row).sort()).toEqual(['ended_at', 'last_seen_at', 'session_id', 'started_at', 'user_id'])

    expect(await today()).toMatchObject({ guests: 1, users: 0, this_hour: 1 })
    expect((await h.asSuperuser('select count(*)::int as n from public.user_activity_days')).rows[0].n).toBe(0)

    // Nothing anywhere holds the address.
    const dump = await h.asSuperuser(
      `select (select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.presence p)::text
           || (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from public.rate_limits r)::text as everything`,
    )
    expect(dump.rows[0].everything).not.toContain('203.0.113.7')
    const bucket = await h.asSuperuser(`select bucket from public.rate_limits where action = 'presence'`)
    expect(bucket.rows).toHaveLength(1)
    expect(bucket.rows[0].bucket).toMatch(/^[0-9a-f]{64}$/)
  })

  it('opens a user session with the account taken from the token only', async () => {
    const result = await beat(user(alice), sid(2))
    expect(result).toEqual({ ok: true, interval: 60, window: 300 })
    expect((await presenceOf(sid(2))).user_id).toBe(alice)
    expect(await today()).toMatchObject({ guests: 0, users: 1, this_hour: 1 })

    const days = await h.asSuperuser(`select user_id, day::text from public.user_activity_days`)
    const utcToday = (await h.asSuperuser(`select (now() at time zone 'utc')::date::text as d`)).rows[0].d
    expect(days.rows).toEqual([{ user_id: alice, day: utcToday }])
    const seen = await h.asSuperuser('select id, last_seen_at from public.profiles where last_seen_at is not null')
    expect(seen.rows.map((r) => r.id)).toEqual([alice])

    // There is no argument through which a client could name another account.
    const twoArgs = await pgError(h.request(user(alice), 'select public.heartbeat($1, $2)', [sid(3), bob]))
    expect(twoArgs.code).toBe('42883')
    const named = await pgError(
      h.request(user(alice), 'select public.heartbeat(p_session => $1, p_user => $2)', [sid(3), bob]),
    )
    expect(named.code).toBe('42883')
    // A guest cannot pass one either, and a guest heartbeat never gets a user id.
    await beat(anon, sid(4))
    expect((await presenceOf(sid(4))).user_id).toBeNull()
    expect((await h.asSuperuser('select count(*)::int as n from public.presence where user_id = $1', [bob])).rows[0].n).toBe(0)
  })

  it('requires a session id and nothing else', async () => {
    const error = await pgError(h.request(anon, 'select public.heartbeat(null)'))
    expect(error.code).toBe('22023')
    expect(error.message).toBe('invalid_input: session')
    expect((await pgError(h.request(anon, `select public.heartbeat('not-a-uuid')`))).code).toBe('22P02')
  })

  it('ignores calls that come sooner than about 45 seconds after the last one', async () => {
    await beat(user(alice), sid(5))
    await age(sid(5), '30 seconds')
    const before = await presenceOf(sid(5))
    const counters = await today()
    await h.asSuperuser(`update public.profiles set last_seen_at = now() - interval '10 minutes' where id = $1`, [alice])
    const seenBefore = (await h.asSuperuser('select last_seen_at from public.profiles where id = $1', [alice])).rows[0]

    // Still answers, so the client keeps its timer, but writes nothing.
    expect(await beat(user(alice), sid(5))).toEqual({ ok: true, interval: 60, window: 300 })
    expect(await presenceOf(sid(5))).toEqual(before)
    expect(await today()).toEqual(counters)
    expect((await h.asSuperuser('select last_seen_at from public.profiles where id = $1', [alice])).rows[0]).toEqual(seenBefore)

    // After 45 seconds the row moves on.
    await age(sid(5), '20 seconds')
    const aged = await presenceOf(sid(5))
    await beat(user(alice), sid(5))
    const after = await presenceOf(sid(5))
    expect(after.last_seen_at.getTime()).toBeGreaterThan(before.last_seen_at.getTime())
    expect(after.started_at).toEqual(aged.started_at)
    const seenAfter = (await h.asSuperuser('select last_seen_at from public.profiles where id = $1', [alice])).rows[0]
    expect(seenAfter.last_seen_at.getTime()).toBeGreaterThan(seenBefore.last_seen_at.getTime())
  })

  it('follows the interval and window from app_settings', async () => {
    await h.request(user(admin), `update public.app_settings set value = '20' where key = 'presence_interval_seconds'`)
    await h.request(user(admin), `update public.app_settings set value = '120' where key = 'presence_window_seconds'`)
    try {
      expect(await beat(anon, sid(6))).toEqual({ ok: true, interval: 20, window: 120 })
      // The throttle shrinks with the interval (three quarters of it: 15 seconds).
      await age(sid(6), '16 seconds')
      const before = await presenceOf(sid(6))
      await beat(anon, sid(6))
      expect((await presenceOf(sid(6))).last_seen_at.getTime()).toBeGreaterThan(before.last_seen_at.getTime())
      // A session silent for longer than the 120-second window is no longer live.
      await age(sid(6), '121 seconds')
      expect((await live()).sessions).toBe(0)
      expect((await live()).window_seconds).toBe(120)
      expect((await live()).interval_seconds).toBe(20)
    } finally {
      await h.request(user(admin), `update public.app_settings set value = '60' where key = 'presence_interval_seconds'`)
      await h.request(user(admin), `update public.app_settings set value = '300' where key = 'presence_window_seconds'`)
    }
  })

  it('does nothing for an account that opted out, and forgets what it had', async () => {
    await beat(user(bob), sid(7))
    expect(await presenceOf(sid(7))).toBeTruthy()
    await h.request(user(bob), 'update public.profiles set analytics_opt_out = true where id = $1', [bob])
    // Opting out removed the account's presence and activity days at once.
    expect(await presenceOf(sid(7))).toBeUndefined()
    expect((await h.asSuperuser('select count(*)::int as n from public.user_activity_days where user_id = $1', [bob])).rows[0].n).toBe(0)

    const counters = await today()
    await h.asSuperuser('update public.profiles set last_seen_at = null where id = $1', [bob])
    expect(await beat(user(bob), sid(7))).toEqual({ ok: true, skipped: 'opt_out' })
    expect(await beat(user(bob), sid(8))).toEqual({ ok: true, skipped: 'opt_out' })
    expect((await h.asSuperuser('select count(*)::int as n from public.presence')).rows[0].n).toBe(0)
    expect(await today()).toEqual(counters)
    expect((await h.asSuperuser('select last_seen_at from public.profiles where id = $1', [bob])).rows[0].last_seen_at).toBeNull()
    expect((await live()).sessions).toBe(0)

    // Opting back in starts counting again.
    await h.request(user(bob), 'update public.profiles set analytics_opt_out = false where id = $1', [bob])
    expect(await beat(user(bob), sid(8))).toEqual({ ok: true, interval: 60, window: 300 })
    expect((await presenceOf(sid(8))).user_id).toBe(bob)
  })

  it('counts a token that outlived its account as a guest session', async () => {
    const gone = await h.signUp('gone@example.test')
    await h.request(user(gone), 'select public.delete_my_account()')
    expect(await beat(user(gone), sid(9))).toEqual({ ok: true, interval: 60, window: 300 })
    expect((await presenceOf(sid(9))).user_id).toBeNull()
    expect(await today()).toMatchObject({ guests: 1, users: 0 })
  })

  it('turns a guest session into a user session when the visitor signs in', async () => {
    await beat(anon, sid(10))
    expect(await today()).toMatchObject({ guests: 1, users: 0, this_hour: 1 })
    // No waiting needed: a change of owner is never throttled.
    await beat(user(alice), sid(10))
    const row = await presenceOf(sid(10))
    expect(row.user_id).toBe(alice)
    expect(await today()).toMatchObject({ guests: 0, users: 1, this_hour: 1 })
    expect((await h.asSuperuser('select count(*)::int as n from public.user_activity_days where user_id = $1', [alice])).rows[0].n).toBe(1)
    expect((await h.asSuperuser('select count(*)::int as n from public.presence')).rows[0].n).toBe(1)
  })

  it('starts a new session under the same id when the account changes or signs out', async () => {
    await beat(user(alice), sid(11))
    await age(sid(11), '10 minutes')
    const first = await presenceOf(sid(11))
    await beat(user(bob), sid(11))
    const second = await presenceOf(sid(11))
    expect(second.user_id).toBe(bob)
    expect(second.started_at.getTime()).toBeGreaterThan(first.started_at.getTime())
    await beat(anon, sid(11))
    expect((await presenceOf(sid(11))).user_id).toBeNull()
    // Three sessions were counted: Alice's, Bob's and the guest's.
    expect(await today()).toMatchObject({ guests: 1, users: 2 })
    expect((await h.asSuperuser(`select count(*)::int as n from public.rate_limits where action = 'presence'`)).rows[0].n).toBe(3)
  })
})

describe('sessions over time', () => {
  it('does not count a session that has been silent for longer than the window', async () => {
    await beat(anon, sid(20))
    await beat(user(alice), sid(21))
    await beat(user(bob), sid(22))
    expect(await live()).toMatchObject({ sessions: 3, users: 2, guest_sessions: 1, window_seconds: 300, interval_seconds: 60 })
    expect((await overview()).active_now).toEqual({ sessions: 3, users: 2, guest_sessions: 1, window_seconds: 300 })

    await age(sid(20), '290 seconds')
    await age(sid(21), '301 seconds')
    expect(await live()).toMatchObject({ sessions: 2, users: 1, guest_sessions: 1 })
    await age(sid(20), '12 seconds')
    expect(await live()).toMatchObject({ sessions: 1, users: 1, guest_sessions: 0 })
    expect((await overview()).active_now).toEqual({ sessions: 1, users: 1, guest_sessions: 0, window_seconds: 300 })

    // The rows are still there; they are only no longer "active".
    expect((await h.asSuperuser('select count(*)::int as n from public.presence')).rows[0].n).toBe(3)
    // A late heartbeat brings a session back without counting it again today.
    const counters = await today()
    const sameDay = await sameUtcDay('301 seconds')
    await beat(user(alice), sid(21))
    expect(await live()).toMatchObject({ sessions: 2, users: 2 })
    expect((await today()).users).toBe(counters.users + (sameDay ? 0 : 1))
    expect((await today()).guests).toBe(counters.guests)
  })

  it('counts several sessions of one account as sessions, but as one user', async () => {
    await beat(user(alice), sid(30))
    await beat(user(alice), sid(31))
    await beat(user(alice), sid(32))
    await beat(user(bob), sid(33))
    await beat(anon, sid(34))
    await beat(anon, sid(35))
    expect(await live()).toMatchObject({ sessions: 6, users: 2, guest_sessions: 2 })
    const o = await overview()
    expect(o.active_now).toMatchObject({ sessions: 6, users: 2, guest_sessions: 2 })
    expect(o).toMatchObject({ dau: 2, wau: 2, mau: 2, guest_sessions_today: 2 })
    expect(await today()).toMatchObject({ guests: 2, users: 4, this_hour: 6 })
    // One activity day per account, however many tabs.
    expect((await h.asSuperuser('select count(*)::int as n from public.user_activity_days')).rows[0].n).toBe(2)
  })

  it('end_session takes the session out of the live count and a later heartbeat resumes it', async () => {
    await beat(user(alice), sid(40))
    await beat(anon, sid(41))
    const counters = await today()

    await end(user(alice), sid(40))
    await end(anon, sid(41))
    expect((await presenceOf(sid(40))).ended_at).toBeInstanceOf(Date)
    expect(await live()).toMatchObject({ sessions: 0, users: 0, guest_sessions: 0 })

    // Coming back to the tab is the same session: not throttled, not counted twice.
    await beat(user(alice), sid(40))
    expect((await presenceOf(sid(40))).ended_at).toBeNull()
    expect(await live()).toMatchObject({ sessions: 1, users: 1 })
    expect(await today()).toEqual(counters)
    expect((await h.asSuperuser(`select count(*)::int as n from public.rate_limits where action = 'presence'`)).rows[0].n).toBe(2)

    // Unknown or missing ids are simply ignored.
    await end(anon, sid(999))
    await h.request(anon, 'select public.end_session(null)')
    expect((await h.asSuperuser('select count(*)::int as n from public.presence')).rows[0].n).toBe(2)
  })

  it('reports the last 30 minutes minute by minute', async () => {
    await beat(anon, sid(50))
    await beat(user(alice), sid(51))
    await beat(anon, sid(52))
    // sid 51 started 20 minutes ago and is still alive; sid 52 started 25
    // minutes ago and was last heard 15 minutes ago; sid 50 is new.
    await h.asSuperuser(`update public.presence set started_at = now() - interval '20 minutes' where session_id = $1`, [sid(51)])
    await h.asSuperuser(
      `update public.presence set started_at = now() - interval '25 minutes', last_seen_at = now() - interval '15 minutes'
       where session_id = $1`,
      [sid(52)],
    )
    const result = await live()
    expect(result.by_minute).toHaveLength(30)
    const minutes = result.by_minute.map((m) => new Date(m.minute).getTime())
    for (let i = 1; i < minutes.length; i += 1) expect(minutes[i] - minutes[i - 1]).toBe(60_000)
    expect(Date.now() - minutes[29]).toBeLessThan(120_000)
    const counts = result.by_minute.map((m) => m.sessions)
    expect(counts[0]).toBe(0) // 29 minutes ago: nothing had started
    expect(counts[29]).toBe(2) // now: 50 and 51
    expect(Math.max(...counts)).toBeGreaterThanOrEqual(2)
    // 52 counted from 25 minutes ago until its window ran out, 10 minutes ago.
    expect(counts[29 - 22]).toBe(1)
    expect(counts[29 - 17]).toBe(2)
    expect(counts[29 - 7]).toBe(1)
    expect(result.sessions).toBe(2)
    expect(typeof result.generated_at).toBe('string')
  })
})

describe('daily and hourly aggregates', () => {
  it('counts a session once per day however long it lasts', async () => {
    await beat(anon, sid(60))
    await beat(user(alice), sid(61))
    // Many more heartbeats in the same hour: resume after end_session so that
    // none of them is throttled and none crosses an hour boundary.
    for (let i = 0; i < 5; i += 1) {
      await end(anon, sid(60))
      await beat(anon, sid(60))
      await end(user(alice), sid(61))
      await beat(user(alice), sid(61))
    }
    expect(await today()).toMatchObject({ guests: 1, users: 1, this_hour: 2, hours_total: 2 })
    expect((await h.asSuperuser('select count(*)::int as n from public.user_activity_days')).rows[0].n).toBe(1)
  })

  it('counts the session again in a new hour and on a new day', async () => {
    await beat(anon, sid(62))
    await beat(user(alice), sid(63))
    const start = await today()
    expect(start).toMatchObject({ guests: 1, users: 1, this_hour: 2 })

    // Last heard an hour ago: a new hour for certain.
    await h.asSuperuser(`update public.presence set last_seen_at = now() - interval '1 hour' where session_id = $1`, [sid(62)])
    await beat(anon, sid(62))
    expect((await today()).this_hour).toBe(3)

    // Last heard yesterday: a new day and a new hour.
    await h.asSuperuser(`update public.presence set last_seen_at = now() - interval '1 day' where session_id = $1`, [sid(63)])
    await beat(user(alice), sid(63))
    const after = await today()
    expect(after.users).toBe(2)
    expect(after.this_hour).toBe(4)
    // The account still has one row for today.
    expect((await h.asSuperuser('select count(*)::int as n from public.user_activity_days where user_id = $1', [alice])).rows[0].n).toBe(1)
  })

  it('stores hours in UTC and one row per hour', async () => {
    await beat(anon, sid(64))
    const { rows } = await h.asSuperuser(
      `select day::text, hour, sessions,
              (now() at time zone 'utc')::date::text as utc_day,
              extract(hour from (now() at time zone 'utc'))::int as utc_hour
       from public.activity_hourly`,
    )
    expect(rows).toHaveLength(1)
    expect(rows[0].day).toBe(rows[0].utc_day)
    expect(rows[0].hour).toBe(rows[0].utc_hour)
    expect(rows[0].sessions).toBe(1)
  })
})

describe('new-session rate limit', () => {
  it('allows 60 new sessions an hour from one address and refuses the 61st', async () => {
    for (let i = 0; i < 60; i += 1) await beat(anon, sid(1000 + i), from('198.51.100.20'))
    const error = await pgError(beat(anon, sid(1060), from('198.51.100.20')))
    expect(error.code).toBe(RATE_LIMITED)
    expect(error.message).toBe('rate_limited')
    expect(await presenceOf(sid(1060))).toBeUndefined()
    expect((await today()).guests).toBe(60)

    // Existing sessions keep beating; another address and a signed-in user have their own allowance.
    await age(sid(1000), '2 minutes')
    expect((await beat(anon, sid(1000), from('198.51.100.20'))).ok).toBe(true)
    expect((await beat(anon, sid(1061), from('198.51.100.21'))).ok).toBe(true)
    expect((await beat(user(alice), sid(1062), from('198.51.100.20'))).ok).toBe(true)

    // The window slides.
    await h.asSuperuser(
      `update public.rate_limits set at = at - interval '61 minutes'
       where id = (select min(id) from public.rate_limits where action = 'presence')`,
    )
    expect((await beat(anon, sid(1060), from('198.51.100.20'))).ok).toBe(true)
  })

  it('has a ceiling of 2000 new sessions an hour for the whole project', async () => {
    await h.asSuperuser(
      `insert into public.rate_limits (action, bucket, at)
       select 'presence', 'bucket-' || g, now() - interval '5 minutes' from generate_series(1, 2000) g`,
    )
    const error = await pgError(beat(anon, sid(1100), from('198.51.100.30')))
    expect(error.code).toBe(RATE_LIMITED)
    // Reports have their own counters and are not affected.
    const report = await h.request(anon, `select public.submit_report(p_family_id => 'derive', p_message => 'Still open.') as id`)
    expect(Number(report.rows[0].id)).toBeGreaterThan(0)
  })

  it('puts every guest in one bucket when no address reaches the database', async () => {
    await beat(anon, sid(1200))
    await beat(anon, sid(1201), { headers: { 'user-agent': 'x' } })
    const { rows } = await h.asSuperuser(`select count(distinct bucket)::int as n from public.rate_limits where action = 'presence'`)
    expect(rows[0].n).toBe(1)
  })
})

describe('clean-up and direct access', () => {
  it('clears expired presence rows on roughly one new session in fifty', async () => {
    await beat(anon, sid(70))
    await beat(anon, sid(71))
    await h.asSuperuser(`update public.presence set last_seen_at = now() - interval '3 days' where session_id = $1`, [sid(70)])
    await h.asSuperuser(`update public.presence set last_seen_at = now() - interval '1 day' where session_id = $1`, [sid(71)])

    // Last byte 0x01: no clean-up.
    await beat(anon, sid(72, '01'))
    expect(await presenceOf(sid(70))).toBeTruthy()
    // Last byte 0x32 = 50: clean-up runs. Two days is the default retention.
    await beat(anon, sid(73, '32'))
    expect(await presenceOf(sid(70))).toBeUndefined()
    expect(await presenceOf(sid(71))).toBeTruthy()
    expect(await presenceOf(sid(73, '32'))).toBeTruthy()
  })

  it('gives no API role any direct access to presence or the aggregates', async () => {
    await beat(user(alice), sid(80))
    const tables = ['presence', 'user_activity_days', 'activity_daily', 'activity_hourly']
    for (const identity of [anon, user(alice), user(admin)]) {
      for (const table of tables) {
        expect((await pgError(h.request(identity, `select * from public.${table}`))).code).toBe(DENIED)
        expect((await pgError(h.request(identity, `delete from public.${table}`))).code).toBe(DENIED)
      }
      expect(
        (await pgError(h.request(identity, `insert into public.presence (session_id, user_id) values ($1, $2)`, [sid(81), bob]))).code,
      ).toBe(DENIED)
      expect(
        (await pgError(h.request(identity, `insert into public.activity_daily (day, guest_sessions) values (current_date, 999)`))).code,
      ).toBe(DENIED)
      expect(
        (await pgError(h.request(identity, `update public.presence set user_id = $1`, [bob]))).code,
      ).toBe(DENIED)
    }
    // service_role (operator scripts) can read them.
    const asService = await h.request(serviceRole, 'select count(*)::int as n from public.presence')
    expect(asService.rows[0].n).toBe(1)
  })

  it('does not let a learner see anybody\'s presence through any function', async () => {
    await beat(user(bob), sid(82))
    for (const sql of ['select public.admin_live()', 'select public.admin_overview()']) {
      const error = await pgError(h.request(user(alice), sql))
      expect(error.message).toBe('forbidden: administrators only')
    }
    // heartbeat itself returns nothing about anyone.
    expect(Object.keys(await beat(user(alice), sid(83))).sort()).toEqual(['interval', 'ok', 'window'])
  })

  it('removes the account\'s presence and activity days when the account is deleted', async () => {
    const leaving = await h.signUp('leaving@example.test')
    await beat(user(leaving), sid(90))
    await beat(user(leaving), sid(91))
    await beat(user(alice), sid(92))
    const counters = await today()
    await h.request(user(leaving), 'select public.delete_my_account()')
    const left = await h.asSuperuser(
      `select (select count(*)::int from public.presence where user_id = $1) as presence,
              (select count(*)::int from public.user_activity_days where user_id = $1) as days,
              (select count(*)::int from public.presence) as all_presence,
              (select count(*)::int from public.user_activity_days) as all_days`,
      [leaving],
    )
    expect(left.rows[0]).toEqual({ presence: 0, days: 0, all_presence: 1, all_days: 1 })
    // The anonymous counters are history and stay as they were.
    expect(await today()).toEqual(counters)
  })
})
