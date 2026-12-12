// 0002: user_metrics worked out inside save_state, app_settings, retention
// and what delete_my_account removes.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { isMastered } from '../../src/lib/srs.js'
import { anon, createDb, pgError, user } from './helpers/harness.mjs'

let h
let alice
let bob
let editor
let admin

const DENIED = '42501'
const INVALID = '22023'

const save = (id, state, db = h) =>
  db.request(user(id), `select * from public.save_state($1::jsonb, null, 1, 'test')`, [JSON.stringify(state)])
const metricsOf = async (id, db = h) =>
  (
    await db.asSuperuser(
      `select sessions, minutes, exercises, exercises_ok, reviews, reviews_ok, families_started,
              words_started, words_mastered, active_days, last_activity::text as last_activity
       from public.user_metrics where user_id = $1`,
      [id],
    )
  ).rows[0]
const revOf = async (id) =>
  (await h.asSuperuser('select rev from public.user_state where user_id = $1', [id])).rows[0]?.rev

// 'YYYY-MM-DD' for the UTC day `n` days before today.
const dayKey = (n) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)

const sampleState = () => ({
  version: 1,
  settings: { name: 'Alice', goals: { objectives: ['ielts-academic'] } },
  log: {
    [dayKey(5)]: { reviews: 10, correct: 8, newFam: 1, newWords: 4, ex: 5, exOk: 4, mastered: 0, sessions: 2, minutes: 25 },
    // An older client: no sessions or minutes on the day.
    [dayKey(4)]: { reviews: 6, correct: 6, ex: 3, exOk: 1 },
    [dayKey(3)]: { sessions: 1, minutes: 12 },
    // Opened, nothing done: not an active day.
    [dayKey(2)]: { reviews: 0, correct: 0, newFam: 0, newWords: 0, ex: 0, exOk: 0, mastered: 0 },
    // Things that are not days are skipped.
    'not-a-date': { reviews: 100, sessions: 100 },
    '2026-13-45': { reviews: 100 },
    '2999-01-01': { reviews: 100, minutes: 100 },
    '1999-12-31': { reviews: 100 },
    [dayKey(1)]: 'garbage',
  },
  words: {
    'establish|verb': { stage: 5, ok: 4, bad: 1, prod: 50, recog: 80 }, // mastered, exactly on every threshold
    'establishment|noun': { stage: 6, ok: 10, bad: 0, prod: 75 }, // mastered
    'established|adjective': { stage: 5, ok: 4, bad: 2, prod: 90 }, // accuracy 0.67
    'derive|verb': { stage: 4, ok: 9, bad: 0, prod: 90 }, // stage too low
    'derivation|noun': { stage: 7, ok: 3, bad: 0, prod: 90 }, // too few correct answers
    'derivative|noun': { stage: 5, ok: 5, bad: 0, prod: 49 }, // production score too low
    'known|adjective': { stage: 5, ok: 8, bad: 1, known: true }, // never produced
    'broken|noun': 'not a card',
  },
  families: { establish: { introduced: 1, known: false }, derive: { introduced: 2, known: false } },
  notes: { 'establish|verb': { note: 'private note' } },
})

const SAMPLE_METRICS = {
  sessions: 3,
  minutes: 37,
  exercises: 8,
  exercises_ok: 5,
  reviews: 16,
  reviews_ok: 14,
  families_started: 2,
  words_started: 7,
  words_mastered: 2,
  active_days: 3,
  last_activity: dayKey(3),
}

beforeAll(async () => {
  h = await createDb()
  alice = await h.signUp('alice@example.test')
  bob = await h.signUp('bob@example.test')
  editor = await h.signUp('editor@example.test')
  admin = await h.signUp('admin@example.test')
  await h.setRole(editor, 'editor')
  await h.setRole(admin, 'admin')
})

afterAll(async () => {
  await h?.close()
})

describe('user_metrics', () => {
  it('is filled by save_state from the saved state', async () => {
    expect(await metricsOf(alice)).toBeUndefined()
    const saved = await save(alice, sampleState())
    expect(saved.rows[0]).toMatchObject({ rev: 1, conflict: false })
    expect(await metricsOf(alice)).toEqual(SAMPLE_METRICS)

    // It follows the state on every save.
    const next = sampleState()
    next.log[dayKey(0)] = { reviews: 4, correct: 1, sessions: 1, minutes: 3 }
    next.words['derive|verb'] = { stage: 5, ok: 9, bad: 0, prod: 90 }
    next.families.analyse = { introduced: 3 }
    await save(alice, next)
    expect(await metricsOf(alice)).toEqual({
      ...SAMPLE_METRICS,
      sessions: 4,
      minutes: 40,
      reviews: 20,
      reviews_ok: 15,
      families_started: 3,
      words_mastered: 3,
      active_days: 4,
      last_activity: dayKey(0),
    })
  })

  it('counts mastered words exactly as isMastered() in src/lib/srs.js does', async () => {
    const id = await h.signUp('mirror@example.test')
    // A deterministic spread around every threshold.
    const words = {}
    let n = 0
    for (const stage of [0, 4, 5, 6, 9]) {
      for (const ok of [0, 3, 4, 5, 8, 40]) {
        for (const bad of [0, 1, 2, 10]) {
          for (const prod of [undefined, 0, 49, 50, 51, 100]) {
            const card = { stage, ok, bad, due: 0, ease: 2.5, reps: ok + bad, lapses: bad, introduced: 1, last: 1, recog: 50 }
            if (prod !== undefined) card.prod = prod
            words[`w${(n += 1)}|noun`] = card
          }
        }
      }
    }
    const expected = Object.values(words).filter((c) => isMastered(c)).length
    expect(expected).toBeGreaterThan(20)
    expect(expected).toBeLessThan(n)
    await save(id, { words, log: {}, families: {} })
    expect(await metricsOf(id)).toMatchObject({ words_started: n, words_mastered: expected })
  })

  it('gives zeros for a state that has nothing yet', async () => {
    const id = await h.signUp('empty@example.test')
    await save(id, {})
    expect(await metricsOf(id)).toEqual({
      sessions: 0,
      minutes: 0,
      exercises: 0,
      exercises_ok: 0,
      reviews: 0,
      reviews_ok: 0,
      families_started: 0,
      words_started: 0,
      words_mastered: 0,
      active_days: 0,
      last_activity: null,
    })
  })

  it('never lets a malformed state make the save fail, and keeps the old metrics', async () => {
    const id = await h.signUp('malformed@example.test')
    await save(id, sampleState())
    expect(await metricsOf(id)).toEqual(SAMPLE_METRICS)
    const stamp = (await h.asSuperuser('select updated_at from public.user_metrics where user_id = $1', [id])).rows[0]

    const malformed = [
      { log: 'not an object', words: {}, families: {} },
      { log: {}, words: [1, 2, 3], families: {} },
      { log: {}, words: {}, families: 5 },
      [1, 2, 3],
      'just a string',
      42,
      { log: [{ reviews: 1 }] },
    ]
    let rev = await revOf(id)
    for (const state of malformed) {
      const result = await save(id, state)
      rev += 1
      expect(result.rows[0]).toMatchObject({ rev, conflict: false })
      expect(await metricsOf(id)).toEqual(SAMPLE_METRICS)
    }
    // The state itself was stored as sent.
    const stored = await h.asSuperuser('select state from public.user_state where user_id = $1', [id])
    expect(stored.rows[0].state).toEqual({ log: [{ reviews: 1 }] })
    const after = (await h.asSuperuser('select updated_at from public.user_metrics where user_id = $1', [id])).rows[0]
    expect(after).toEqual(stamp)

    // A readable state afterwards brings the metrics up to date again.
    await save(id, { log: {}, words: {}, families: { a: {} } })
    expect(await metricsOf(id)).toMatchObject({ families_started: 1, words_started: 0, sessions: 0 })
  })

  it('clamps numbers that cannot be real', async () => {
    const id = await h.signUp('hostile@example.test')
    // Sent as text: 1e400 is a valid JSON number that JavaScript cannot hold.
    const state = `{
      "log": {
        "${dayKey(1)}": { "reviews": 1e400, "correct": 5e400, "ex": 10, "exOk": 500, "sessions": 100000, "minutes": 99999 },
        "${dayKey(2)}": { "reviews": -50, "correct": 3, "sessions": -1, "minutes": "90", "ex": null },
        "${dayKey(3)}": { "sessions": 1.9, "minutes": 10.7 }
      },
      "words": { "a|noun": { "stage": 1e400, "ok": 1e400, "bad": -1e400, "prod": 1e9 }, "b|noun": { "stage": "5", "ok": "9", "prod": "90" } },
      "families": {}
    }`
    const result = await h.request(user(id), `select * from public.save_state($1::jsonb, null, 1, 'test')`, [state])
    expect(result.rows[0].conflict).toBe(false)
    expect(await metricsOf(id)).toEqual({
      sessions: 501, // 500 a day at most, and 1.9 counts as 1
      minutes: 1450, // 1440 a day at most; "90" is not a number
      exercises: 10,
      exercises_ok: 10, // never more than the exercises
      reviews: 20000,
      reviews_ok: 20000, // never more than the reviews
      families_started: 0,
      words_started: 2,
      words_mastered: 1, // strings are not numbers, so b|noun is not mastered
      active_days: 2,
      last_activity: dayKey(1),
    })
  })

  it('is also kept up to date by direct writes to user_state, and removed with the state', async () => {
    const id = await h.signUp('direct@example.test')
    await h.request(user(id), 'insert into public.user_state (user_id, state) values ($1, $2::jsonb)', [
      id,
      JSON.stringify({ words: { 'a|noun': { stage: 1, ok: 1, bad: 0 } }, families: { a: {} }, log: {} }),
    ])
    expect(await metricsOf(id)).toMatchObject({ words_started: 1, families_started: 1 })
    await h.request(user(id), `update public.user_state set state = '{"words":{}}' where user_id = $1`, [id])
    expect(await metricsOf(id)).toMatchObject({ words_started: 0, families_started: 0 })
    await h.request(user(id), 'delete from public.user_state where user_id = $1', [id])
    expect(await metricsOf(id)).toBeUndefined()
  })

  it('handles a state with every word in the library', async () => {
    const id = await h.signUp('large@example.test')
    const words = {}
    for (let i = 0; i < 3400; i += 1) {
      words[`word${i}|noun`] = { stage: i % 8, due: 1, ease: 2.5, reps: 9, lapses: 1, ok: 8, bad: 1, introduced: 1, last: 2, recog: 80, prod: i % 2 ? 80 : 20 }
    }
    const families = {}
    for (let i = 0; i < 840; i += 1) families[`family${i}`] = { introduced: i, known: false }
    const log = {}
    for (let i = 0; i < 365; i += 1) log[dayKey(i)] = { reviews: 30, correct: 25, newFam: 1, newWords: 4, ex: 10, exOk: 8, mastered: 0, sessions: 1, minutes: 20 }
    await save(id, { words, families, log })
    const expected = Object.values(words).filter((c) => isMastered(c)).length
    expect(await metricsOf(id)).toEqual({
      sessions: 365,
      minutes: 7300,
      exercises: 3650,
      exercises_ok: 2920,
      reviews: 10950,
      reviews_ok: 9125,
      families_started: 840,
      words_started: 3400,
      words_mastered: expected,
      active_days: 365,
      last_activity: dayKey(0),
    })
  })

  it('is readable by its owner only and writable by nobody', async () => {
    await save(bob, sampleState())
    const own = await h.request(user(alice), 'select user_id from public.user_metrics')
    expect(own.rows).toEqual([{ user_id: alice }])
    const other = await h.request(user(alice), 'select * from public.user_metrics where user_id = $1', [bob])
    expect(other.rows).toEqual([])
    // Staff do not read other people's rows through the table either.
    for (const id of [editor, admin]) {
      const rows = await h.request(user(id), 'select user_id from public.user_metrics where user_id = $1', [bob])
      expect(rows.rows).toEqual([])
    }
    expect((await pgError(h.request(anon, 'select * from public.user_metrics'))).code).toBe(DENIED)

    for (const id of [alice, admin]) {
      const attempts = [
        [`insert into public.user_metrics (user_id, sessions) values ($1, 9999)`, [id]],
        [`update public.user_metrics set words_mastered = 9999 where user_id = $1`, [id]],
        [`delete from public.user_metrics where user_id = $1`, [id]],
      ]
      for (const [sql, params] of attempts) {
        expect((await pgError(h.request(user(id), sql, params))).code).toBe(DENIED)
      }
    }
    expect(await metricsOf(bob)).toEqual(SAMPLE_METRICS)
  })

  it('is not kept for an account that opted out, and comes back when it opts in again', async () => {
    const id = await h.signUp('optout@example.test')
    await save(id, sampleState())
    expect(await metricsOf(id)).toEqual(SAMPLE_METRICS)

    await h.request(user(id), 'update public.profiles set analytics_opt_out = true where id = $1', [id])
    expect(await metricsOf(id)).toBeUndefined()
    const saved = await save(id, sampleState())
    expect(saved.rows[0].conflict).toBe(false)
    expect(await metricsOf(id)).toBeUndefined()

    await h.request(user(id), 'update public.profiles set analytics_opt_out = false where id = $1', [id])
    expect(await metricsOf(id)).toEqual(SAMPLE_METRICS)
  })
})

describe('app_settings', () => {
  const visible = async (identity) =>
    (await h.request(identity, 'select key, value, public from public.app_settings order by key')).rows

  it('is seeded with the presence and retention defaults', async () => {
    expect(await visible(user(admin))).toEqual([
      { key: 'activity_retention_days', value: 400, public: false },
      { key: 'audit_retention_days', value: null, public: false },
      { key: 'presence_interval_seconds', value: 60, public: true },
      { key: 'presence_retention_days', value: 2, public: false },
      { key: 'presence_window_seconds', value: 300, public: true },
    ])
    // Seeding is not an administrator's action and is not in the audit log.
    const audit = await h.asSuperuser(`select count(*)::int as n from public.audit_log where entity = 'app_settings'`)
    expect(audit.rows[0].n).toBe(0)
  })

  it('shows guests, learners and editors the public rows only', async () => {
    const publicRows = [
      { key: 'presence_interval_seconds', value: 60, public: true },
      { key: 'presence_window_seconds', value: 300, public: true },
    ]
    expect(await visible(anon)).toEqual(publicRows)
    expect(await visible(user(alice))).toEqual(publicRows)
    expect(await visible(user(editor))).toEqual(publicRows)
    const hidden = await h.request(user(alice), `select * from public.app_settings where key = 'audit_retention_days'`)
    expect(hidden.rows).toEqual([])
  })

  it('is writable by an administrator only', async () => {
    expect((await pgError(h.request(anon, `insert into public.app_settings (key, value) values ('x', '1')`))).code).toBe(DENIED)
    expect((await pgError(h.request(anon, `update public.app_settings set value = '1'`))).code).toBe(DENIED)
    expect((await pgError(h.request(anon, `delete from public.app_settings`))).code).toBe(DENIED)
    for (const id of [alice, editor]) {
      const insert = await pgError(
        h.request(user(id), `insert into public.app_settings (key, value, public) values ('mine', '1', true)`),
      )
      expect(insert.code).toBe(DENIED)
      const update = await h.request(user(id), `update public.app_settings set value = '15', public = true`)
      expect(update.affectedRows).toBe(0)
      const del = await h.request(user(id), 'delete from public.app_settings')
      expect(del.affectedRows).toBe(0)
    }
    expect(await visible(user(admin))).toHaveLength(5)
  })

  it('stamps and audits what an administrator changes', async () => {
    await h.request(user(admin), `insert into public.app_settings (key, value, public, updated_by, updated_at)
                                  values ('support_banner', '{"text":"Hello"}', true, $1, '2001-01-01')`, [alice])
    let row = (await h.asSuperuser(`select * from public.app_settings where key = 'support_banner'`)).rows[0]
    expect(row.updated_by).toBe(admin)
    expect(row.updated_at.getFullYear()).toBeGreaterThan(2001)
    expect(await visible(anon)).toContainEqual({ key: 'support_banner', value: { text: 'Hello' }, public: true })

    await h.request(user(admin), `update public.app_settings set public = false where key = 'support_banner'`)
    expect((await visible(anon)).map((r) => r.key)).not.toContain('support_banner')
    await h.request(user(admin), `delete from public.app_settings where key = 'support_banner'`)

    const audit = await h.asSuperuser(
      `select actor, action, detail from public.audit_log where entity = 'app_settings' and entity_id = 'support_banner' order by id`,
    )
    expect(audit.rows).toEqual([
      { actor: admin, action: 'setting.create', detail: { value: { text: 'Hello' }, public: true } },
      {
        actor: admin,
        action: 'setting.update',
        detail: {
          from: { key: 'support_banner', value: { text: 'Hello' }, public: true },
          to: { key: 'support_banner', value: { text: 'Hello' }, public: false },
        },
      },
      { actor: admin, action: 'setting.delete', detail: { value: { text: 'Hello' }, public: false } },
    ])
  })

  it('checks the values of the settings the server reads', async () => {
    const bad = [
      ['presence_interval_seconds', '5'],
      ['presence_interval_seconds', '4000'],
      ['presence_interval_seconds', '"60"'],
      ['presence_interval_seconds', '60.5'],
      ['presence_interval_seconds', 'null'],
      ['presence_window_seconds', '30'],
      ['presence_retention_days', '0'],
      ['presence_retention_days', '91'],
      ['activity_retention_days', '7'],
      ['audit_retention_days', '29'],
      ['audit_retention_days', '"forever"'],
    ]
    for (const [key, value] of bad) {
      const error = await pgError(
        h.request(user(admin), 'update public.app_settings set value = $2::jsonb where key = $1', [key, value]),
      )
      expect(`${key}=${value}: ${error.code} ${error.message}`).toBe(`${key}=${value}: ${INVALID} invalid_input: value`)
    }
    // The SQL editor is held to the same ranges.
    const asOwner = await pgError(h.asOwner(`update public.app_settings set value = '1' where key = 'presence_interval_seconds'`))
    expect(asOwner.code).toBe(INVALID)

    const ok = [
      ['presence_interval_seconds', '30'],
      ['presence_window_seconds', '600'],
      ['audit_retention_days', '365'],
      ['audit_retention_days', 'null'],
      ['presence_interval_seconds', '60'],
      ['presence_window_seconds', '300'],
    ]
    for (const [key, value] of ok) {
      const result = await h.request(user(admin), 'update public.app_settings set value = $2::jsonb where key = $1', [key, value])
      expect(result.affectedRows).toBe(1)
    }
    const audit = (await h.asSuperuser(`select value from public.app_settings where key = 'audit_retention_days'`)).rows[0]
    expect(audit.value).toBeNull()
    // An oversized value is refused for any key.
    const huge = await pgError(
      h.request(user(admin), `insert into public.app_settings (key, value) values ('big', $1::jsonb)`, [JSON.stringify('x'.repeat(20000))]),
    )
    expect(huge.code).toBe('23514')
  })

  it('falls back to the defaults when a setting row is missing', async () => {
    const fresh = await createDb()
    try {
      await fresh.asOwner(`delete from public.app_settings where key like 'presence_%'`)
      const beat = await fresh.request(anon, 'select public.heartbeat($1) as r', ['bbbbbbbb-0000-4000-8000-000000000001'])
      expect(beat.rows[0].r).toEqual({ ok: true, interval: 60, window: 300 })
      // Running the migration again puts the missing rows back and keeps the others.
      await fresh.asOwner(`update public.app_settings set value = '90' where key = 'activity_retention_days'`)
      await fresh.applyMigrations()
      const rows = await fresh.asSuperuser('select key, value from public.app_settings order by key')
      expect(rows.rows).toEqual([
        { key: 'activity_retention_days', value: 90 },
        { key: 'audit_retention_days', value: null },
        { key: 'presence_interval_seconds', value: 60 },
        { key: 'presence_retention_days', value: 2 },
        { key: 'presence_window_seconds', value: 300 },
      ])
    } finally {
      await fresh.close()
    }
  })
})

describe('admin_run_retention', () => {
  // The server counts days in UTC, so the seed does too.
  const TODAY = `(now() at time zone 'utc')::date`
  const seedOld = async () => {
    await h.db.exec(`
      delete from public.presence; delete from public.activity_daily; delete from public.activity_hourly;
      delete from public.user_activity_days; delete from public.rate_limits;
      insert into public.presence (session_id, user_id, started_at, last_seen_at) values
        ('cccccccc-0000-4000-8000-000000000001', null, now() - interval '5 days', now() - interval '3 days'),
        ('cccccccc-0000-4000-8000-000000000002', null, now() - interval '5 days', now() - interval '36 hours'),
        ('cccccccc-0000-4000-8000-000000000003', null, now(), now());
      insert into public.activity_daily (day, guest_sessions, user_sessions) values
        (${TODAY} - 500, 1, 1), (${TODAY} - 399, 2, 2), (${TODAY} - 40, 3, 3), (${TODAY}, 4, 4);
      insert into public.activity_hourly (day, hour, sessions) values
        (${TODAY} - 500, 3, 1), (${TODAY} - 500, 4, 1), (${TODAY} - 40, 3, 1), (${TODAY}, 3, 1);
      insert into public.rate_limits (action, bucket, at) values
        ('presence', 'old', now() - interval '26 hours'), ('presence', 'new', now() - interval '1 hour');
    `)
    await h.asSuperuser(
      `insert into public.user_activity_days (user_id, day) values ($1, ${TODAY} - 500), ($1, ${TODAY} - 40), ($1, ${TODAY})`,
      [alice],
    )
  }
  const left = async () =>
    (
      await h.asSuperuser(
        `select (select count(*)::int from public.presence) as presence,
                (select count(*)::int from public.activity_daily) as daily,
                (select count(*)::int from public.activity_hourly) as hourly,
                (select count(*)::int from public.user_activity_days) as days,
                (select count(*)::int from public.rate_limits) as rate_limits`,
      )
    ).rows[0]

  it('deletes what the default settings say and reports the counts', async () => {
    await seedOld()
    const { rows } = await h.request(user(admin), 'select public.admin_run_retention() as r')
    const { generated_at: generatedAt, ...counts } = rows[0].r
    expect(typeof generatedAt).toBe('string')
    expect(counts).toEqual({
      presence: 1,
      user_activity_days: 1,
      activity_daily: 1,
      activity_hourly: 2,
      rate_limits: 1,
      audit_log: null, // kept: audit_retention_days is null
    })
    expect(await left()).toEqual({ presence: 2, daily: 3, hourly: 2, days: 2, rate_limits: 1 })

    // A second run finds nothing more.
    const again = await h.request(user(admin), 'select public.admin_run_retention() as r')
    expect(again.rows[0].r).toMatchObject({ presence: 0, user_activity_days: 0, activity_daily: 0, activity_hourly: 0, audit_log: null })

    const audit = await h.asSuperuser(
      `select actor, entity, detail from public.audit_log where action = 'retention.run' order by id`,
    )
    expect(audit.rows).toHaveLength(2)
    expect(audit.rows[0]).toEqual({ actor: admin, entity: 'retention', detail: counts })
  })

  it('follows the settings when they change', async () => {
    await seedOld()
    await h.request(user(admin), `update public.app_settings set value = '1' where key = 'presence_retention_days'`)
    await h.request(user(admin), `update public.app_settings set value = '30' where key = 'activity_retention_days'`)
    try {
      const { rows } = await h.request(user(admin), 'select public.admin_run_retention() as r')
      expect(rows[0].r).toMatchObject({ presence: 2, user_activity_days: 2, activity_daily: 3, activity_hourly: 3 })
      expect(await left()).toMatchObject({ presence: 1, daily: 1, hourly: 1, days: 1 })
    } finally {
      await h.request(user(admin), `update public.app_settings set value = '2' where key = 'presence_retention_days'`)
      await h.request(user(admin), `update public.app_settings set value = '400' where key = 'activity_retention_days'`)
    }
  })

  it('trims the audit log only when audit_retention_days is set, and never anything newer', async () => {
    await h.asSuperuser(
      `insert into public.audit_log (at, actor, action, entity, entity_id) values
         (now() - interval '400 days', null, 'test.old', 'test', 'a'),
         (now() - interval '200 days', null, 'test.old', 'test', 'b'),
         (now() - interval '100 days', null, 'test.mid', 'test', 'c'),
         (now() - interval '10 days', null, 'test.new', 'test', 'd')`,
    )
    const count = async () =>
      (await h.asSuperuser(`select count(*)::int as n from public.audit_log where entity = 'test'`)).rows[0].n

    // Null means keep everything.
    const kept = await h.request(user(admin), 'select public.admin_run_retention() as r')
    expect(kept.rows[0].r.audit_log).toBeNull()
    expect(await count()).toBe(4)

    await h.request(user(admin), `update public.app_settings set value = '180' where key = 'audit_retention_days'`)
    const trimmed = await h.request(user(admin), 'select public.admin_run_retention() as r')
    expect(trimmed.rows[0].r.audit_log).toBe(2)
    expect(await count()).toBe(2)
    // The run itself, and the settings change before it, are in the log.
    const recent = await h.asSuperuser(`select action from public.audit_log order by id desc limit 2`)
    expect(recent.rows.map((r) => r.action)).toEqual(['retention.run', 'setting.update'])

    await h.request(user(admin), `update public.app_settings set value = 'null' where key = 'audit_retention_days'`)
  })

  it('leaves the audit log append-only for everyone else, flag or no flag', async () => {
    const target = (await h.asSuperuser(`select id from public.audit_log where entity = 'test' and entity_id = 'c'`)).rows[0].id
    const recent = (await h.asSuperuser(`select id from public.audit_log where entity = 'test' and entity_id = 'd'`)).rows[0].id

    // Plain deletes fail as before.
    expect((await pgError(h.asOwner('delete from public.audit_log where id = $1', [target]))).code).toBe(DENIED)
    expect((await pgError(h.asSuperuser('delete from public.audit_log where id = $1', [target]))).code).toBe(DENIED)

    // Setting the flag does not help a role that is not the table owner.
    const withFlag = (role, id) =>
      h.db.transaction(async (tx) => {
        await tx.exec(`set local role ${role}`)
        await tx.query(`select set_config('lexivane.audit_retention', 'on', true)`)
        return tx.query('delete from public.audit_log where id = $1', [id])
      })
    expect((await pgError(withFlag('service_role', target))).code).toBe(DENIED)
    // The owner (the SQL editor) can, but never a record younger than 30 days,
    // and never an update or a truncate.
    expect((await pgError(withFlag('sb_postgres', recent))).code).toBe(DENIED)
    const update = h.db.transaction(async (tx) => {
      await tx.exec('set local role sb_postgres')
      await tx.query(`select set_config('lexivane.audit_retention', 'on', true)`)
      return tx.query(`update public.audit_log set action = 'edited' where id = $1`, [target])
    })
    expect((await pgError(update)).code).toBe(DENIED)
    const truncate = h.db.transaction(async (tx) => {
      await tx.exec('set local role sb_postgres')
      await tx.query(`select set_config('lexivane.audit_retention', 'on', true)`)
      return tx.exec('truncate public.audit_log')
    })
    expect((await pgError(truncate)).code).toBe(DENIED)
    const byOwner = await withFlag('sb_postgres', target)
    expect(byOwner.affectedRows).toBe(1)
    // The flag does not outlive its transaction.
    expect((await pgError(h.asOwner('delete from public.audit_log where id = $1', [recent]))).code).toBe(DENIED)
  })

  it('is refused for everyone but an administrator', async () => {
    expect((await pgError(h.request(anon, 'select public.admin_run_retention()'))).code).toBe(DENIED)
    for (const id of [alice, editor]) {
      const error = await pgError(h.request(user(id), 'select public.admin_run_retention()'))
      expect(error.message).toBe('forbidden: administrators only')
    }
  })
})

describe('delete_my_account', () => {
  it('removes presence, activity days and metrics with the account, and nobody else\'s', async () => {
    const leaving = await h.signUp('leaving@example.test')
    const staying = await h.signUp('staying@example.test')
    for (const id of [leaving, staying]) {
      await save(id, sampleState())
      await h.request(user(id), 'select public.heartbeat($1)', [`dddddddd-0000-4000-8000-${id.slice(-12)}`])
    }
    await h.asSuperuser(`insert into public.user_activity_days (user_id, day) values ($1, current_date - 3), ($2, current_date - 3)`, [leaving, staying])
    const counts = async (id) =>
      (
        await h.asSuperuser(
          `select (select count(*)::int from auth.users where id = $1) as account,
                  (select count(*)::int from public.profiles where id = $1) as profile,
                  (select count(*)::int from public.user_state where user_id = $1) as state,
                  (select count(*)::int from public.user_metrics where user_id = $1) as metrics,
                  (select count(*)::int from public.presence where user_id = $1) as presence,
                  (select count(*)::int from public.user_activity_days where user_id = $1) as days`,
          [id],
        )
      ).rows[0]
    expect(await counts(leaving)).toEqual({ account: 1, profile: 1, state: 1, metrics: 1, presence: 1, days: 2 })
    const daily = (await h.asSuperuser('select coalesce(sum(user_sessions), 0)::int as n from public.activity_daily')).rows[0].n

    await h.request(user(leaving), 'select public.delete_my_account()')

    expect(await counts(leaving)).toEqual({ account: 0, profile: 0, state: 0, metrics: 0, presence: 0, days: 0 })
    expect(await counts(staying)).toEqual({ account: 1, profile: 1, state: 1, metrics: 1, presence: 1, days: 2 })
    // The anonymous counters are not rewritten.
    expect((await h.asSuperuser('select coalesce(sum(user_sessions), 0)::int as n from public.activity_daily')).rows[0].n).toBe(daily)
  })

  it('cleans up the same way when Supabase Auth deletes the account', async () => {
    const id = await h.signUp('removed-in-dashboard@example.test')
    await save(id, sampleState())
    await h.request(user(id), 'select public.heartbeat($1)', ['dddddddd-0000-4000-8000-00000000aa01'])
    await h.db.transaction(async (tx) => {
      await tx.exec('set local role supabase_auth_admin')
      await tx.query('delete from auth.users where id = $1', [id])
    })
    const left = await h.asSuperuser(
      `select (select count(*)::int from public.user_metrics where user_id = $1) as metrics,
              (select count(*)::int from public.presence where user_id = $1) as presence,
              (select count(*)::int from public.user_activity_days where user_id = $1) as days`,
      [id],
    )
    expect(left.rows[0]).toEqual({ metrics: 0, presence: 0, days: 0 })
  })

  it('leaves a departing administrator\'s settings in place, unattributed', async () => {
    const departing = await h.signUp('departing-admin@example.test')
    await h.setRole(departing, 'admin')
    await h.request(user(departing), `insert into public.app_settings (key, value) values ('left_behind', '1')`)
    await h.request(user(departing), 'select public.delete_my_account()')
    const row = await h.asSuperuser(`select value, updated_by from public.app_settings where key = 'left_behind'`)
    expect(row.rows).toEqual([{ value: 1, updated_by: null }])
    await h.asOwner(`delete from public.app_settings where key = 'left_behind'`)
  })
})
