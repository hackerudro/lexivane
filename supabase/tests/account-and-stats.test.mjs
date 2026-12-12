// delete_my_account and admin_stats.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { anon, createDb, pgError, user } from './helpers/harness.mjs'

let h
let admin
let editor

const DENIED = '42501'

const counts = async (id) =>
  (
    await h.asSuperuser(
      `select
         (select count(*)::int from auth.users where id = $1) as account,
         (select count(*)::int from public.profiles where id = $1) as profile,
         (select count(*)::int from public.user_state where user_id = $1) as state`,
      [id],
    )
  ).rows[0]

const save = (id, state) =>
  h.request(user(id), `select * from public.save_state($1::jsonb, null, 1, 'test')`, [state])

beforeAll(async () => {
  h = await createDb()
  admin = await h.signUp('admin@example.test')
  editor = await h.signUp('editor@example.test')
  await h.setRole(admin, 'admin')
  await h.setRole(editor, 'editor')
})

afterAll(async () => {
  await h?.close()
})

describe('delete_my_account', () => {
  it('removes the caller\'s account, profile and state and nobody else\'s', async () => {
    const leaving = await h.signUp('leaving@example.test')
    const staying = await h.signUp('staying@example.test')
    await save(leaving, { mine: true })
    await save(staying, { theirs: true })
    const report = await h.request(
      user(leaving),
      `select public.submit_report(p_family_id => 'establish', p_message => 'Before I go.', p_contact => 'me@example.test') as id`,
    )
    const message = await h.request(user(leaving), `select public.submit_contact(p_body => 'Goodbye.') as id`)
    expect(await counts(leaving)).toEqual({ account: 1, profile: 1, state: 1 })

    await h.request(user(leaving), 'select public.delete_my_account()')

    expect(await counts(leaving)).toEqual({ account: 0, profile: 0, state: 0 })
    expect(await counts(staying)).toEqual({ account: 1, profile: 1, state: 1 })
    expect(await counts(admin)).toMatchObject({ account: 1, profile: 1 })
    const kept = await h.asSuperuser('select state from public.user_state where user_id = $1', [staying])
    expect(kept.rows[0].state).toEqual({ theirs: true })

    // The report and the message survive, no longer linked to anyone.
    const orphanReport = await h.asSuperuser('select user_id, message from public.error_reports where id = $1', [report.rows[0].id])
    expect(orphanReport.rows).toEqual([{ user_id: null, message: 'Before I go.' }])
    const orphanMessage = await h.asSuperuser('select user_id, body from public.contact_messages where id = $1', [message.rows[0].id])
    expect(orphanMessage.rows).toEqual([{ user_id: null, body: 'Goodbye.' }])
  })

  it('is refused without a signed-in user and deletes nothing', async () => {
    const before = await h.asSuperuser('select count(*)::int as n from auth.users')
    expect((await pgError(h.request(anon, 'select public.delete_my_account()'))).code).toBe(DENIED)
    const noSub = await pgError(h.request({ role: 'authenticated' }, 'select public.delete_my_account()'))
    expect(noSub.code).toBe(DENIED)
    expect(noSub.message).toBe('not_authenticated')
    const after = await h.asSuperuser('select count(*)::int as n from auth.users')
    expect(after.rows[0].n).toBe(before.rows[0].n)
  })

  it('cannot be aimed at another account', async () => {
    const target = await h.signUp('target@example.test')
    const caller = await h.signUp('caller@example.test')
    // There is no argument to pass; the only id it reads is the token's.
    const error = await pgError(h.request(user(caller), 'select public.delete_my_account($1)', [target]))
    expect(error.code).toBe('42883')
    expect((await pgError(h.request(user(caller), 'delete from auth.users where id = $1', [target]))).code).toBe(DENIED)
    expect(await counts(target)).toMatchObject({ account: 1, profile: 1 })
  })

  it('still accepts a report from a token that outlives its account, unlinked', async () => {
    const gone = await h.signUp('gone@example.test')
    await h.request(user(gone), 'select public.delete_my_account()')
    const report = await h.request(
      user(gone),
      `select public.submit_report(p_family_id => 'establish', p_message => 'Sent with a stale token.') as id`,
    )
    const { rows } = await h.asSuperuser('select user_id from public.error_reports where id = $1', [report.rows[0].id])
    expect(rows).toEqual([{ user_id: null }])
    // And the stale token opens nothing else.
    const state = await pgError(save(gone, { back: true }))
    expect(state.code).toBe('23503')
    const profile = await h.request(user(gone), 'select * from public.profiles')
    expect(profile.rows).toEqual([])
  })

  it('lets a staff member leave: their work stays, unattributed, and the audit trail is intact', async () => {
    const departing = await h.signUp('departing-editor@example.test')
    await h.setRole(departing, 'admin')
    const patch = await h.request(
      user(departing),
      `insert into public.content_patches (family_id, kind, patch, status)
       values ('establish', 'edit', '{"a":1}', 'published') returning id`,
    )
    const report = await h.request(anon, `select public.submit_report(p_family_id => 'derive', p_message => 'Hm.') as id`)
    await h.request(user(departing), `update public.error_reports set status = 'fixed' where id = $1`, [report.rows[0].id])
    await h.request(user(departing), `insert into public.feature_flags (key, enabled) values ('by-departing', true)`)
    const auditBefore = await h.asSuperuser('select count(*)::int as n from public.audit_log where actor = $1', [departing])
    expect(auditBefore.rows[0].n).toBeGreaterThanOrEqual(3)

    await h.request(user(departing), 'select public.delete_my_account()')

    expect(await counts(departing)).toEqual({ account: 0, profile: 0, state: 0 })
    const p = await h.asSuperuser('select status, created_by, reviewed_by, published_at from public.content_patches where id = $1', [patch.rows[0].id])
    expect(p.rows[0]).toMatchObject({ status: 'published', created_by: null, reviewed_by: null })
    expect(p.rows[0].published_at).toBeInstanceOf(Date)
    const r = await h.asSuperuser('select status, resolved_by, resolved_at from public.error_reports where id = $1', [report.rows[0].id])
    expect(r.rows[0]).toMatchObject({ status: 'fixed', resolved_by: null })
    expect(r.rows[0].resolved_at).toBeInstanceOf(Date)
    const f = await h.asSuperuser(`select updated_by from public.feature_flags where key = 'by-departing'`)
    expect(f.rows).toEqual([{ updated_by: null }])

    // Deleting the account adds nothing to the audit log and removes nothing from it.
    const auditAfter = await h.asSuperuser('select count(*)::int as n from public.audit_log where actor = $1', [departing])
    expect(auditAfter.rows[0].n).toBe(auditBefore.rows[0].n)
  })

  it('cascades the same way when Supabase Auth deletes the account (dashboard)', async () => {
    const id = await h.signUp('removed-by-operator@example.test')
    await save(id, { x: 1 })
    await h.db.transaction(async (tx) => {
      await tx.exec('set local role supabase_auth_admin')
      await tx.query('delete from auth.users where id = $1', [id])
    })
    expect(await counts(id)).toEqual({ account: 0, profile: 0, state: 0 })
  })
})

describe('admin_stats', () => {
  it('is refused for everyone but an admin', async () => {
    const learner = await h.signUp('stats-learner@example.test')
    expect((await pgError(h.request(anon, 'select public.admin_stats()'))).code).toBe(DENIED)
    for (const id of [learner, editor]) {
      const error = await pgError(h.request(user(id), 'select public.admin_stats()'))
      expect(error.code).toBe(DENIED)
      expect(error.message).toMatch(/^forbidden/)
    }
    const noSub = await pgError(h.request({ role: 'authenticated' }, 'select public.admin_stats()'))
    expect(noSub.code).toBe(DENIED)
  })

  it('returns aggregate counts only', async () => {
    const fresh = await createDb()
    try {
      const boss = await fresh.signUp('boss@example.test')
      await fresh.setRole(boss, 'admin')
      const ids = []
      for (let i = 0; i < 4; i += 1) ids.push(await fresh.signUp(`learner${i}@example.test`))
      const saveIn = (id) =>
        fresh.request(user(id), `select * from public.save_state('{"n":1}'::jsonb, null, 1, 'test')`)
      await saveIn(ids[0])
      await saveIn(ids[1])
      await saveIn(ids[2])
      // Without a JWT the server takes timestamps as written: age two of them.
      await fresh.asOwner(`update public.user_state set updated_at = now() - interval '10 days' where user_id = $1`, [ids[1]])
      await fresh.asOwner(`update public.user_state set updated_at = now() - interval '45 days' where user_id = $1`, [ids[2]])

      for (let i = 0; i < 3; i += 1) {
        await fresh.request(anon, `select public.submit_report(p_family_id => 'establish', p_message => 'Report') as id`)
      }
      await fresh.request(user(boss), `update public.error_reports set status = 'fixed' where id = (select min(id) from public.error_reports)`)
      await fresh.request(anon, `select public.submit_contact(p_body => 'Hello') as id`)
      await fresh.request(user(boss), `insert into public.content_patches (family_id, kind, patch) values ('establish', 'edit', '{}')`)
      await fresh.request(user(boss), `insert into public.content_patches (family_id, kind, patch, status) values ('derive', 'edit', '{}', 'published')`)

      const { rows } = await fresh.request(user(boss), 'select public.admin_stats() as stats')
      const { generated_at: generatedAt, ...stats } = rows[0].stats
      expect(typeof generatedAt).toBe('string')
      expect(stats).toEqual({
        accounts: 5,
        active_7d: 1,
        active_30d: 2,
        reports: { new: 2, triaged: 0, accepted: 0, rejected: 0, fixed: 1 },
        patches: { draft: 1, in_review: 0, approved: 0, published: 1, rejected: 0 },
        contact_messages: { new: 1, read: 0, archived: 0 },
      })
      // No identifiers of any kind in the payload.
      expect(JSON.stringify(rows[0].stats)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/)
    } finally {
      await fresh.close()
    }
  })
})
