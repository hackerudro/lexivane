// error_reports, contact_messages and rate_limits: no direct writes, RPC-only
// inserts with validation and rate limits, and who may read what.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { anon, createDb, pgError, user } from './helpers/harness.mjs'

let h
let learner
let other
let editor
let admin

const DENIED = '42501'
const INVALID = '22023'
const RATE_LIMITED = 'PT429'

const REPORT_SQL = `select public.submit_report(
  p_family_id => $1, p_word_key => $2, p_field => $3, p_message => $4,
  p_suggestion => $5, p_contact => $6, p_page => $7, p_content_version => $8) as id`

const report = (identity, overrides = {}, options) => {
  const r = {
    family_id: 'establish',
    word_key: 'establishment|noun',
    field: 'example',
    message: 'The example sentence has a typo.',
    suggestion: null,
    contact: null,
    page: '/words/establishment/',
    content_version: '2026.12.1',
    ...overrides,
  }
  return h.request(
    identity,
    REPORT_SQL,
    [r.family_id, r.word_key, r.field, r.message, r.suggestion, r.contact, r.page, r.content_version],
    options,
  )
}

const contact = (identity, overrides = {}, options) => {
  const c = { name: 'Rahim', email: 'rahim@example.test', subject: 'Hello', body: 'A question.', ...overrides }
  return h.request(
    identity,
    'select public.submit_contact(p_name => $1, p_email => $2, p_subject => $3, p_body => $4) as id',
    [c.name, c.email, c.subject, c.body],
    options,
  )
}

const from = (ip) => ({ headers: { 'x-forwarded-for': ip, 'user-agent': 'vitest' } })

beforeAll(async () => {
  h = await createDb()
  learner = await h.signUp('learner@example.test')
  other = await h.signUp('other@example.test')
  editor = await h.signUp('editor@example.test')
  admin = await h.signUp('admin@example.test')
  await h.setRole(editor, 'editor')
  await h.setRole(admin, 'admin')
})

beforeEach(async () => {
  // Start every test with empty rate-limit windows.
  await h.asSuperuser('delete from public.rate_limits')
})

afterAll(async () => {
  await h?.close()
})

describe('direct table access', () => {
  it('lets anon read none of the internal tables', async () => {
    for (const table of ['error_reports', 'contact_messages', 'audit_log', 'rate_limits']) {
      const error = await pgError(h.request(anon, `select * from public.${table}`))
      expect(error.code, table).toBe(DENIED)
    }
    expect((await pgError(h.request(anon, 'select * from private.settings'))).code).toBe(DENIED)
  })

  it('lets anon insert into none of them directly', async () => {
    const inserts = [
      `insert into public.error_reports (family_id, message) values ('establish', 'direct')`,
      `insert into public.contact_messages (body) values ('direct')`,
      `insert into public.audit_log (action, entity) values ('forged', 'profiles')`,
      `insert into public.rate_limits (action, bucket) values ('report', 'x')`,
    ]
    for (const sql of inserts) {
      expect((await pgError(h.request(anon, sql))).code, sql).toBe(DENIED)
    }
    const column = { error_reports: 'status', contact_messages: 'status', audit_log: 'action', rate_limits: 'action' }
    for (const table of Object.keys(column)) {
      const update = `update public.${table} set ${column[table]} = 'x'`
      expect((await pgError(h.request(anon, update))).code, table).toBe(DENIED)
      expect((await pgError(h.request(anon, `delete from public.${table}`))).code, table).toBe(DENIED)
    }
  })

  it('lets signed-in users, staff included, insert into none of them directly', async () => {
    const inserts = [
      `insert into public.error_reports (family_id, message) values ('establish', 'direct')`,
      `insert into public.contact_messages (body) values ('direct')`,
      `insert into public.audit_log (action, entity) values ('forged', 'profiles')`,
      `insert into public.rate_limits (action, bucket) values ('report', 'x')`,
    ]
    for (const id of [learner, editor, admin]) {
      for (const sql of inserts) {
        expect((await pgError(h.request(user(id), sql))).code, sql).toBe(DENIED)
      }
      expect((await pgError(h.request(user(id), 'select * from public.rate_limits'))).code).toBe(DENIED)
      expect((await pgError(h.request(user(id), 'delete from public.rate_limits'))).code).toBe(DENIED)
      expect((await pgError(h.request(user(id), 'delete from public.error_reports'))).code).toBe(DENIED)
      expect((await pgError(h.request(user(id), 'delete from public.contact_messages'))).code).toBe(DENIED)
      expect((await pgError(h.request(user(id), 'select * from private.settings'))).code).toBe(DENIED)
      expect((await pgError(h.request(user(id), 'select private.reporter_hash()'))).code).toBe(DENIED)
    }
  })
})

describe('submit_report', () => {
  it('accepts a report from anon and stores it trimmed, unlinked and hashed', async () => {
    const result = await report(anon, {
      family_id: '  establish ',
      message: '\n  Typo in the example.  \n',
      suggestion: '   ',
      contact: ' me@example.test ',
    })
    const id = result.rows[0].id
    expect(typeof id).toBe('number')

    const { rows } = await h.asSuperuser('select * from public.error_reports where id = $1', [id])
    expect(rows[0]).toMatchObject({
      user_id: null,
      family_id: 'establish',
      word_key: 'establishment|noun',
      field: 'example',
      message: 'Typo in the example.',
      suggestion: null,
      contact: 'me@example.test',
      page: '/words/establishment/',
      content_version: '2026.12.1',
      status: 'new',
      resolved_by: null,
    })
    expect(rows[0].reporter_hash).toMatch(/^[0-9a-f]{64}$/)
  })

  it('works with only the required arguments', async () => {
    const result = await h.request(
      anon,
      `select public.submit_report(p_family_id => 'analyse', p_message => 'Wrong part of speech.') as id`,
    )
    expect(result.rows[0].id).toBeGreaterThan(0)
  })

  it('validates lengths and required fields', async () => {
    const cases = [
      [{ family_id: '   ' }, 'family_id'],
      [{ family_id: null }, 'family_id'],
      [{ family_id: 'f'.repeat(121) }, 'family_id'],
      [{ message: '' }, 'message'],
      [{ message: ' \n\t ' }, 'message'],
      [{ message: null }, 'message'],
      [{ message: 'm'.repeat(2001) }, 'message'],
      [{ suggestion: 's'.repeat(2001) }, 'suggestion'],
      [{ contact: 'c'.repeat(201) }, 'contact'],
      [{ page: 'p'.repeat(301) }, 'page'],
      [{ word_key: 'w'.repeat(161) }, 'word_key'],
      [{ field: 'f'.repeat(61) }, 'field'],
      [{ content_version: 'v'.repeat(61) }, 'content_version'],
    ]
    for (const [overrides, field] of cases) {
      const error = await pgError(report(anon, overrides))
      expect(error.code, field).toBe(INVALID)
      expect(error.message, field).toBe(`invalid_input: ${field}`)
    }
    // Rejected input uses up none of the allowance.
    const used = await h.asSuperuser('select count(*)::int as n from public.rate_limits')
    expect(used.rows[0].n).toBe(0)

    // The limits themselves are accepted.
    const edge = await report(anon, {
      message: 'm'.repeat(2000),
      suggestion: 's'.repeat(2000),
      contact: 'c'.repeat(200),
      page: 'p'.repeat(300),
    })
    expect(edge.rows[0].id).toBeGreaterThan(0)
  })

  it('rejects the 6th report within an hour from one reporter', async () => {
    const before = await h.asSuperuser('select count(*)::int as n from public.error_reports')
    for (let i = 1; i <= 5; i += 1) {
      await report(anon, { message: `Report number ${i}` })
    }
    const sixth = await pgError(report(anon, { message: 'Report number 6' }))
    expect(sixth.code).toBe(RATE_LIMITED)
    expect(sixth.message).toBe('rate_limited')
    expect(sixth.detail).toBe('hour')

    const after = await h.asSuperuser('select count(*)::int as n from public.error_reports')
    expect(after.rows[0].n - before.rows[0].n).toBe(5)

    // The window slides: once the oldest entry is more than an hour old,
    // one more report is accepted.
    await h.asSuperuser(`
      update public.rate_limits set at = at - interval '61 minutes'
      where id = (select min(id) from public.rate_limits)`)
    const seventh = await report(anon, { message: 'Report after the window moved' })
    expect(seventh.rows[0].id).toBeGreaterThan(0)
    expect((await pgError(report(anon))).code).toBe(RATE_LIMITED)
  })

  it('counts each forwarded address separately and never stores the address', async () => {
    const ipA = '203.0.113.77'
    const ipB = '2001:db8::beef'
    for (let i = 0; i < 5; i += 1) await report(anon, {}, from(`${ipA}, 10.0.0.1`))
    expect((await pgError(report(anon, {}, from(ipA)))).code).toBe(RATE_LIMITED)
    // Same client through a different proxy chain is still the same reporter.
    expect((await pgError(report(anon, {}, from(`${ipA},198.51.100.2`)))).code).toBe(RATE_LIMITED)

    const fromB = await report(anon, {}, from(ipB))
    expect(fromB.rows[0].id).toBeGreaterThan(0)

    const buckets = await h.asSuperuser('select distinct bucket from public.rate_limits')
    expect(buckets.rows).toHaveLength(2)
    for (const { bucket } of buckets.rows) expect(bucket).toMatch(/^[0-9a-f]{64}$/)

    const leaked = await h.asSuperuser(
      `select
         (select count(*)::int from public.rate_limits r where r::text like '%' || $1 || '%' or r::text ilike '%' || $2 || '%') as rate_limits,
         (select count(*)::int from public.error_reports e where e::text like '%' || $1 || '%' or e::text ilike '%' || $2 || '%') as error_reports`,
      [ipA, ipB],
    )
    expect(leaked.rows[0]).toEqual({ rate_limits: 0, error_reports: 0 })
  })

  it('falls back to one shared bucket when the headers are missing or unreadable', async () => {
    await report(anon)
    await report(anon, {}, { headers: { 'user-agent': 'no forwarded-for here' } })
    await report(anon, {}, { headers: { 'x-forwarded-for': '   ' } })
    const buckets = await h.asSuperuser('select distinct bucket from public.rate_limits')
    expect(buckets.rows).toHaveLength(1)
  })

  it('rejects the 21st report within a day from one reporter', async () => {
    const ip = '198.51.100.21'
    const first = await report(anon, {}, from(ip))
    expect(first.rows[0].id).toBeGreaterThan(0)
    // 19 more accepted earlier today, all outside the last hour.
    await h.asSuperuser(`
      insert into public.rate_limits (action, bucket, at)
      select 'report', r.bucket, now() - interval '2 hours' - (g || ' minutes')::interval
      from public.rate_limits r, generate_series(1, 19) g`)
    const blocked = await pgError(report(anon, {}, from(ip)))
    expect(blocked.code).toBe(RATE_LIMITED)
    expect(blocked.detail).toBe('day')

    // Entries older than 24 hours no longer count.
    await h.asSuperuser(`
      update public.rate_limits set at = now() - interval '24 hours 5 minutes'
      where id = (select min(id) from public.rate_limits where at < now() - interval '1 hour')`)
    const allowed = await report(anon, {}, from(ip))
    expect(allowed.rows[0].id).toBeGreaterThan(0)
  })

  it('enforces the global ceiling of 300 reports per hour', async () => {
    await h.asSuperuser(`
      insert into public.rate_limits (action, bucket, at)
      select 'report', 'someone-else-' || g, now() - interval '10 minutes'
      from generate_series(1, 299) g`)
    const last = await report(anon, {}, from('192.0.2.1'))
    expect(last.rows[0].id).toBeGreaterThan(0)

    const blocked = await pgError(report(anon, {}, from('192.0.2.2')))
    expect(blocked.code).toBe(RATE_LIMITED)
    expect(blocked.detail).toBe('global')
    // Contact messages have their own ceiling.
    const message = await contact(anon, {}, from('192.0.2.2'))
    expect(message.rows[0].id).toBeGreaterThan(0)
  })

  it('prunes rate-limit entries that can no longer matter', async () => {
    await h.asSuperuser(`
      insert into public.rate_limits (action, bucket, at)
      select 'report', 'old-' || g, now() - interval '3 days' from generate_series(1, 40) g`)
    await report(anon)
    const left = await h.asSuperuser('select count(*)::int as n from public.rate_limits')
    expect(left.rows[0].n).toBe(1)
  })

  it('links a signed-in reporter and gives them their own allowance', async () => {
    // The shared anonymous bucket is exhausted...
    for (let i = 0; i < 5; i += 1) await report(anon)
    // ...but a signed-in learner is counted by account.
    const mine = await report(user(learner), { message: 'Signed-in report' })
    const { rows } = await h.asSuperuser('select user_id from public.error_reports where id = $1', [mine.rows[0].id])
    expect(rows[0].user_id).toBe(learner)

    for (let i = 0; i < 4; i += 1) await report(user(learner))
    expect((await pgError(report(user(learner)))).code).toBe(RATE_LIMITED)
    // Changing address does not reset a signed-in reporter's allowance.
    expect((await pgError(report(user(learner), {}, from('192.0.2.200')))).code).toBe(RATE_LIMITED)
    // Another account is unaffected.
    expect((await report(user(other))).rows[0].id).toBeGreaterThan(0)
  })
})

describe('reading and resolving reports', () => {
  let learnerReport
  let otherReport
  let anonReport

  beforeAll(async () => {
    await h.asSuperuser('delete from public.rate_limits')
    learnerReport = (await report(user(learner), { message: 'From the learner' })).rows[0].id
    otherReport = (await report(user(other), { message: 'From someone else' })).rows[0].id
    anonReport = (await report(anon, { message: 'From a guest' })).rows[0].id
  })

  it('shows a signed-in user only their own reports', async () => {
    const mine = await h.request(user(learner), 'select id, user_id from public.error_reports')
    expect(mine.rows.length).toBeGreaterThan(0)
    expect(mine.rows.every((r) => r.user_id === learner)).toBe(true)
    expect(mine.rows.map((r) => r.id)).toContain(learnerReport)
    const theirs = await h.request(user(learner), 'select id from public.error_reports where id = any($1)', [
      [otherReport, anonReport],
    ])
    expect(theirs.rows).toEqual([])
  })

  it('does not let a learner change any report, their own included', async () => {
    for (const id of [learnerReport, otherReport, anonReport]) {
      const result = await h.request(user(learner), `update public.error_reports set status = 'fixed' where id = $1`, [id])
      expect(result.affectedRows).toBe(0)
    }
    const { rows } = await h.asSuperuser('select distinct status from public.error_reports where id = any($1)', [
      [learnerReport, otherReport, anonReport],
    ])
    expect(rows).toEqual([{ status: 'new' }])
  })

  it('lets editors and admins read all reports', async () => {
    for (const id of [editor, admin]) {
      const all = await h.request(user(id), 'select id from public.error_reports where id = any($1)', [
        [learnerReport, otherReport, anonReport],
      ])
      expect(all.rows).toHaveLength(3)
    }
  })

  it('lets staff resolve a report, stamps who did it, and audits the status change', async () => {
    const triaged = await h.request(user(editor), `update public.error_reports set status = 'triaged' where id = $1`, [anonReport])
    expect(triaged.affectedRows).toBe(1)
    let row = (await h.asSuperuser('select * from public.error_reports where id = $1', [anonReport])).rows[0]
    expect(row).toMatchObject({ status: 'triaged', resolved_by: null, resolved_at: null })

    // The client may send its own stamps; the server's win.
    await h.request(
      user(editor),
      `update public.error_reports
         set status = 'fixed', resolution = 'Corrected in 2026.12.2', resolved_by = $2, resolved_at = '2001-01-01'
       where id = $1`,
      [anonReport, admin],
    )
    row = (await h.asSuperuser('select * from public.error_reports where id = $1', [anonReport])).rows[0]
    expect(row).toMatchObject({ status: 'fixed', resolution: 'Corrected in 2026.12.2', resolved_by: editor })
    expect(row.resolved_at.getFullYear()).toBeGreaterThan(2001)

    const audit = await h.asSuperuser(
      `select actor, action, detail from public.audit_log
       where entity = 'error_reports' and entity_id = $1 order by id`,
      [String(anonReport)],
    )
    expect(audit.rows).toEqual([
      { actor: editor, action: 'report.status', detail: { from: 'new', to: 'triaged', family_id: 'establish' } },
      { actor: editor, action: 'report.status', detail: { from: 'triaged', to: 'fixed', family_id: 'establish' } },
    ])

    // An edit that leaves the status alone writes no audit record.
    await h.request(user(admin), `update public.error_reports set resolution = 'Reworded' where id = $1`, [anonReport])
    const again = await h.asSuperuser(
      `select count(*)::int as n from public.audit_log where entity = 'error_reports' and entity_id = $1`,
      [String(anonReport)],
    )
    expect(again.rows[0].n).toBe(2)
  })

  it('does not let staff rewrite what the reporter wrote or re-assign the report', async () => {
    const before = (await h.asSuperuser('select * from public.error_reports where id = $1', [otherReport])).rows[0]
    await h.request(
      user(admin),
      `update public.error_reports
         set message = 'rewritten', family_id = 'other', contact = 'x@example.test', user_id = $2,
             reporter_hash = 'forged', created_at = '2001-01-01'
       where id = $1`,
      [otherReport, admin],
    )
    const after = (await h.asSuperuser('select * from public.error_reports where id = $1', [otherReport])).rows[0]
    expect(after).toEqual(before)
  })

  it('rejects an unknown status', async () => {
    const error = await pgError(
      h.request(user(admin), `update public.error_reports set status = 'done' where id = $1`, [otherReport]),
    )
    expect(error.code).toBe('23514')
  })
})

describe('submit_contact and contact_messages', () => {
  it('accepts a message from anon and from a signed-in user', async () => {
    const guest = await contact(anon, { name: '  Rahim ', subject: '', body: '  Hello there.  ' })
    const member = await contact(user(learner), { body: 'From a member.' })
    const { rows } = await h.asSuperuser(
      'select id, user_id, name, email, subject, body, status, reporter_hash from public.contact_messages where id = any($1) order by id',
      [[guest.rows[0].id, member.rows[0].id]],
    )
    expect(rows[0]).toMatchObject({
      user_id: null,
      name: 'Rahim',
      email: 'rahim@example.test',
      subject: null,
      body: 'Hello there.',
      status: 'new',
    })
    expect(rows[0].reporter_hash).toMatch(/^[0-9a-f]{64}$/)
    expect(rows[1]).toMatchObject({ user_id: learner, body: 'From a member.' })
  })

  it('validates its input', async () => {
    const cases = [
      [{ body: '  ' }, 'body'],
      [{ body: null }, 'body'],
      [{ body: 'b'.repeat(4001) }, 'body'],
      [{ name: 'n'.repeat(121) }, 'name'],
      [{ email: 'not-an-address' }, 'email'],
      [{ email: `${'e'.repeat(200)}@example.test` }, 'email'],
      [{ subject: 's'.repeat(201) }, 'subject'],
    ]
    for (const [overrides, field] of cases) {
      const error = await pgError(contact(anon, overrides))
      expect(error.code, field).toBe(INVALID)
      expect(error.message, field).toBe(`invalid_input: ${field}`)
    }
    const ok = await contact(anon, { name: null, email: null, subject: null, body: 'b'.repeat(4000) })
    expect(ok.rows[0].id).toBeGreaterThan(0)
  })

  it('rejects the 4th message within an hour from one reporter', async () => {
    const ip = from('203.0.113.9')
    for (let i = 0; i < 3; i += 1) await contact(anon, {}, ip)
    const fourth = await pgError(contact(anon, {}, ip))
    expect(fourth.code).toBe(RATE_LIMITED)
    expect(fourth.detail).toBe('hour')
    // Reports are counted separately from contact messages.
    expect((await report(anon, {}, ip)).rows[0].id).toBeGreaterThan(0)
  })

  it('shows messages to admins only', async () => {
    await contact(user(learner), { body: 'Private question.' })
    for (const id of [learner, other, editor]) {
      const read = await h.request(user(id), 'select * from public.contact_messages')
      expect(read.rows).toEqual([])
      const update = await h.request(user(id), `update public.contact_messages set status = 'archived'`)
      expect(update.affectedRows).toBe(0)
    }
    const all = await h.request(user(admin), 'select id from public.contact_messages')
    expect(all.rows.length).toBeGreaterThan(0)
  })

  it('lets an admin change the status and nothing else', async () => {
    const id = (await contact(anon, { body: 'Please reply.' })).rows[0].id
    await h.request(
      user(admin),
      `update public.contact_messages set status = 'read', body = 'edited', email = 'x@example.test' where id = $1`,
      [id],
    )
    const { rows } = await h.asSuperuser('select status, body, email from public.contact_messages where id = $1', [id])
    expect(rows[0]).toEqual({ status: 'read', body: 'Please reply.', email: 'rahim@example.test' })
  })
})
