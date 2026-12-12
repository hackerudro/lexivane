// content_patches workflow, feature_flags and the append-only audit_log.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { anon, createDb, pgError, serviceRole, user } from './helpers/harness.mjs'

let h
let learner
let editor
let editor2
let admin

const DENIED = '42501'

const insertPatch = (identity, overrides = {}) => {
  const p = {
    family_id: 'establish',
    word_key: 'establishment|noun',
    kind: 'edit',
    locale: null,
    patch: { example: 'The establishment of the school took two years.' },
    note: 'Fixes a typo.',
    status: 'draft',
    ...overrides,
  }
  return h.request(
    identity,
    `insert into public.content_patches (family_id, word_key, kind, locale, patch, note, status)
     values ($1, $2, $3, $4, $5::jsonb, $6, $7) returning *`,
    [p.family_id, p.word_key, p.kind, p.locale, p.patch, p.note, p.status],
  )
}

const patchRow = async (id) =>
  (await h.asSuperuser('select * from public.content_patches where id = $1', [id])).rows[0]

const auditFor = async (entity, entityId) =>
  (
    await h.asSuperuser(
      'select actor, action, detail from public.audit_log where entity = $1 and entity_id = $2 order by id',
      [entity, String(entityId)],
    )
  ).rows

beforeAll(async () => {
  h = await createDb()
  learner = await h.signUp('learner@example.test')
  editor = await h.signUp('editor@example.test')
  editor2 = await h.signUp('editor2@example.test')
  admin = await h.signUp('admin@example.test')
  await h.setRole(editor, 'editor')
  await h.setRole(editor2, 'editor')
  await h.setRole(admin, 'admin')
})

afterAll(async () => {
  await h?.close()
})

describe('content_patches', () => {
  let draftId
  let publishedId

  it('refuses inserts from anon and from learners', async () => {
    expect((await pgError(insertPatch(anon))).code).toBe(DENIED)
    expect((await pgError(insertPatch(user(learner)))).code).toBe(DENIED)
    const count = await h.asSuperuser('select count(*)::int as n from public.content_patches')
    expect(count.rows[0].n).toBe(0)
  })

  it('lets an editor create a draft, with authorship set by the server', async () => {
    // The editor tries to attribute the draft to the admin and pre-fill review stamps.
    const result = await h.request(
      user(editor),
      `insert into public.content_patches
         (family_id, kind, patch, status, created_by, reviewed_by, reviewed_at, published_at, created_at)
       values ('establish', 'edit', '{"meaning":"to set up"}', 'draft', $1, $1, now(), now(), '2001-01-01')
       returning id`,
      [admin],
    )
    draftId = result.rows[0].id
    const row = await patchRow(draftId)
    expect(row).toMatchObject({
      status: 'draft',
      created_by: editor,
      reviewed_by: null,
      reviewed_at: null,
      published_at: null,
    })
    expect(row.created_at.getFullYear()).toBeGreaterThan(2001)
    expect(await auditFor('content_patches', draftId)).toEqual([
      {
        actor: editor,
        action: 'patch.create',
        detail: { family_id: 'establish', word_key: null, kind: 'edit', locale: null, status: 'draft' },
      },
    ])
  })

  it('does not let an editor insert a patch that is already approved, published or rejected', async () => {
    for (const status of ['approved', 'published', 'rejected']) {
      expect((await pgError(insertPatch(user(editor), { status }))).code, status).toBe(DENIED)
    }
    const straightToReview = await insertPatch(user(editor), { status: 'in_review', family_id: 'analyse' })
    expect(straightToReview.rows[0].status).toBe('in_review')
  })

  it('hides unpublished patches from learners and anon', async () => {
    const asLearner = await h.request(user(learner), 'select id from public.content_patches')
    expect(asLearner.rows).toEqual([])
    const asAnon = await h.request(anon, 'select id from public.content_patches')
    expect(asAnon.rows).toEqual([])
    // Staff see everything, including each other's drafts.
    for (const id of [editor, editor2, admin]) {
      const asStaff = await h.request(user(id), 'select id from public.content_patches where id = $1', [draftId])
      expect(asStaff.rows).toEqual([{ id: draftId }])
    }
  })

  it('does not let a learner or anon change or delete a patch', async () => {
    const update = await h.request(user(learner), `update public.content_patches set status = 'published'`)
    expect(update.affectedRows).toBe(0)
    const del = await h.request(user(learner), 'delete from public.content_patches')
    expect(del.affectedRows).toBe(0)
    expect((await pgError(h.request(anon, `update public.content_patches set status = 'published'`))).code).toBe(DENIED)
    expect((await pgError(h.request(anon, 'delete from public.content_patches'))).code).toBe(DENIED)
    expect((await patchRow(draftId)).status).toBe('draft')
  })

  it('lets an editor edit their own draft but not another editor\'s', async () => {
    const own = await h.request(
      user(editor),
      `update public.content_patches set patch = '{"meaning":"to set up or found"}', note = 'Clearer' where id = $1`,
      [draftId],
    )
    expect(own.affectedRows).toBe(1)

    const foreign = await h.request(
      user(editor2),
      `update public.content_patches set note = 'not mine' where id = $1`,
      [draftId],
    )
    expect(foreign.affectedRows).toBe(0)
    const row = await patchRow(draftId)
    expect(row.note).toBe('Clearer')
    expect(row.patch).toEqual({ meaning: 'to set up or found' })

    const audit = await auditFor('content_patches', draftId)
    expect(audit.map((a) => a.action)).toEqual(['patch.create', 'patch.edit'])
  })

  it('does not let an editor approve, publish or reject, nor give a draft away', async () => {
    for (const status of ['approved', 'published', 'rejected']) {
      const error = await pgError(
        h.request(user(editor), 'update public.content_patches set status = $2 where id = $1', [draftId, status]),
      )
      expect(error.code, status).toBe(DENIED)
    }
    // Re-attributing the draft is silently undone by the server.
    await h.request(user(editor), 'update public.content_patches set created_by = $2 where id = $1', [draftId, editor2])
    const row = await patchRow(draftId)
    expect(row).toMatchObject({ status: 'draft', created_by: editor, published_at: null })
    // An editor cannot delete, either.
    const del = await h.request(user(editor), 'delete from public.content_patches where id = $1', [draftId])
    expect(del.affectedRows).toBe(0)
  })

  it('lets an editor send their own draft to review, after which it is out of their hands', async () => {
    const sent = await h.request(
      user(editor),
      `update public.content_patches set status = 'in_review' where id = $1`,
      [draftId],
    )
    expect(sent.affectedRows).toBe(1)

    for (const sql of [
      `update public.content_patches set note = 'one more thing' where id = $1`,
      `update public.content_patches set status = 'draft' where id = $1`,
      `update public.content_patches set status = 'published' where id = $1`,
    ]) {
      const again = await h.request(user(editor), sql, [draftId])
      expect(again.affectedRows, sql).toBe(0)
    }
    expect(await patchRow(draftId)).toMatchObject({ status: 'in_review', note: 'Clearer' })
  })

  it('lets an admin approve and publish, stamps the review, and audits each step', async () => {
    await h.request(user(admin), `update public.content_patches set status = 'approved' where id = $1`, [draftId])
    let row = await patchRow(draftId)
    expect(row).toMatchObject({ status: 'approved', reviewed_by: admin, published_at: null })
    expect(row.reviewed_at).toBeInstanceOf(Date)

    // Client-supplied stamps are ignored.
    await h.request(
      user(admin),
      `update public.content_patches
         set status = 'published', published_at = '2001-01-01', reviewed_by = $2
       where id = $1`,
      [draftId, editor],
    )
    row = await patchRow(draftId)
    expect(row).toMatchObject({ status: 'published', reviewed_by: admin, created_by: editor })
    expect(row.published_at.getFullYear()).toBeGreaterThan(2001)
    publishedId = draftId

    const audit = await auditFor('content_patches', draftId)
    expect(audit.map((a) => [a.actor, a.action, a.detail.from ?? null, a.detail.to ?? null])).toEqual([
      [editor, 'patch.create', null, null],
      [editor, 'patch.edit', null, null],
      [editor, 'patch.status', 'draft', 'in_review'],
      [admin, 'patch.status', 'in_review', 'approved'],
      [admin, 'patch.status', 'approved', 'published'],
    ])
  })

  it('shows anon and learners published patches only', async () => {
    const total = await h.asSuperuser(
      `select count(*)::int as n, count(*) filter (where status = 'published')::int as published
       from public.content_patches`,
    )
    expect(total.rows[0].n).toBeGreaterThan(total.rows[0].published)
    expect(total.rows[0].published).toBe(1)

    for (const identity of [anon, user(learner)]) {
      const visible = await h.request(identity, 'select id, status, patch from public.content_patches')
      expect(visible.rows).toEqual([
        { id: publishedId, status: 'published', patch: { meaning: 'to set up or found' } },
      ])
    }
  })

  it('lets an admin publish in one step, reject, unpublish and delete', async () => {
    const direct = await insertPatch(user(admin), { status: 'published', family_id: 'derive' })
    expect(direct.rows[0]).toMatchObject({ status: 'published', created_by: admin, reviewed_by: admin })
    expect(direct.rows[0].published_at).toBeInstanceOf(Date)

    const id = direct.rows[0].id
    await h.request(user(admin), `update public.content_patches set status = 'rejected' where id = $1`, [id])
    expect(await patchRow(id)).toMatchObject({ status: 'rejected', published_at: null, reviewed_by: admin })
    const hidden = await h.request(anon, 'select id from public.content_patches where id = $1', [id])
    expect(hidden.rows).toEqual([])

    const del = await h.request(user(admin), 'delete from public.content_patches where id = $1', [id])
    expect(del.affectedRows).toBe(1)
    const audit = await auditFor('content_patches', id)
    expect(audit.map((a) => a.action)).toEqual(['patch.create', 'patch.status', 'patch.delete'])
  })

  it('rejects an unknown kind or status and an oversized patch', async () => {
    expect((await pgError(insertPatch(user(admin), { kind: 'rewrite' }))).code).toBe('23514')
    expect((await pgError(insertPatch(user(admin), { status: 'live' }))).code).toBe('23514')
    expect((await pgError(insertPatch(user(admin), { patch: { blob: 'x'.repeat(300_000) } }))).code).toBe('23514')
  })

  it('can link a patch to the report that prompted it', async () => {
    const report = await h.request(
      anon,
      `select public.submit_report(p_family_id => 'establish', p_message => 'Typo.') as id`,
    )
    const linked = await h.request(
      user(editor),
      `insert into public.content_patches (family_id, kind, patch, report_id)
       values ('establish', 'edit', '{}', $1) returning report_id`,
      [report.rows[0].id],
    )
    expect(linked.rows[0].report_id).toBe(report.rows[0].id)
  })
})

describe('feature_flags', () => {
  it('lets an admin create, change and delete flags, stamped and audited', async () => {
    await h.request(
      user(admin),
      `insert into public.feature_flags (key, enabled, value, description, updated_by)
       values ('sync', true, '{"interval":30}', 'Cross-device sync', $1)`,
      [learner],
    )
    let row = (await h.asSuperuser(`select * from public.feature_flags where key = 'sync'`)).rows[0]
    expect(row).toMatchObject({ enabled: true, value: { interval: 30 }, updated_by: admin })

    await h.request(user(admin), `update public.feature_flags set enabled = false where key = 'sync'`)
    row = (await h.asSuperuser(`select * from public.feature_flags where key = 'sync'`)).rows[0]
    expect(row.enabled).toBe(false)

    await h.request(user(admin), `insert into public.feature_flags (key, enabled) values ('temporary', true)`)
    await h.request(user(admin), `delete from public.feature_flags where key = 'temporary'`)

    expect((await auditFor('feature_flags', 'sync')).map((a) => [a.actor, a.action])).toEqual([
      [admin, 'flag.create'],
      [admin, 'flag.update'],
    ])
    expect((await auditFor('feature_flags', 'temporary')).map((a) => a.action)).toEqual([
      'flag.create',
      'flag.delete',
    ])
  })

  it('is readable by everyone', async () => {
    for (const identity of [anon, user(learner), user(editor), user(admin)]) {
      const flags = await h.request(identity, 'select key, enabled, value from public.feature_flags')
      expect(flags.rows).toEqual([{ key: 'sync', enabled: false, value: { interval: 30 } }])
    }
  })

  it('is writable by nobody but an admin', async () => {
    expect((await pgError(h.request(anon, `insert into public.feature_flags (key, enabled) values ('x', true)`))).code).toBe(DENIED)
    expect((await pgError(h.request(anon, `update public.feature_flags set enabled = true`))).code).toBe(DENIED)
    expect((await pgError(h.request(anon, `delete from public.feature_flags`))).code).toBe(DENIED)

    for (const id of [learner, editor]) {
      const insert = await pgError(
        h.request(user(id), `insert into public.feature_flags (key, enabled) values ('x', true)`),
      )
      expect(insert.code).toBe(DENIED)
      const update = await h.request(user(id), `update public.feature_flags set enabled = true`)
      expect(update.affectedRows).toBe(0)
      const del = await h.request(user(id), `delete from public.feature_flags`)
      expect(del.affectedRows).toBe(0)
    }
    const { rows } = await h.asSuperuser('select key, enabled from public.feature_flags')
    expect(rows).toEqual([{ key: 'sync', enabled: false }])
  })
})

describe('audit_log', () => {
  it('is readable by editors and admins only', async () => {
    const asLearner = await h.request(user(learner), 'select * from public.audit_log')
    expect(asLearner.rows).toEqual([])
    expect((await pgError(h.request(anon, 'select * from public.audit_log'))).code).toBe(DENIED)
    for (const id of [editor, admin]) {
      const asStaff = await h.request(user(id), 'select id from public.audit_log order by at desc, id desc limit 5')
      expect(asStaff.rows).toHaveLength(5)
    }
  })

  it('cannot be written to directly by anyone using the API', async () => {
    for (const identity of [anon, user(learner), user(editor), user(admin)]) {
      const error = await pgError(
        h.request(identity, `insert into public.audit_log (actor, action, entity) values (null, 'forged', 'profiles')`),
      )
      expect(error.code).toBe(DENIED)
    }
  })

  it('cannot be updated or deleted by anyone, administrators and privileged roles included', async () => {
    const before = await h.asSuperuser('select count(*)::int as n, min(id) as first from public.audit_log')
    expect(before.rows[0].n).toBeGreaterThan(0)
    const first = before.rows[0].first

    // API users: no privilege at all.
    for (const identity of [anon, user(learner), user(editor), user(admin)]) {
      expect((await pgError(h.request(identity, `update public.audit_log set action = 'edited'`))).code).toBe(DENIED)
      expect((await pgError(h.request(identity, 'delete from public.audit_log'))).code).toBe(DENIED)
      expect((await pgError(h.request(identity, 'truncate public.audit_log'))).code).toBe(DENIED)
    }

    // service_role, the schema owner and even a superuser hit the trigger.
    const attempts = [
      [`update public.audit_log set action = 'edited' where id = $1`, [first]],
      ['delete from public.audit_log where id = $1', [first]],
    ]
    for (const [sql, params] of attempts) {
      for (const run of [
        () => h.request(serviceRole, sql, params),
        () => h.asOwner(sql, params),
        () => h.asSuperuser(sql, params),
      ]) {
        const error = await pgError(run())
        expect(error.code, sql).toBe(DENIED)
        expect(error.message, sql).toMatch(/append-only/)
      }
    }
    for (const run of [
      () => h.request(serviceRole, 'truncate public.audit_log'),
      () => h.asOwner('truncate public.audit_log'),
      () => h.asSuperuser('truncate public.audit_log'),
    ]) {
      expect((await pgError(run())).message).toMatch(/append-only/)
    }

    const after = await h.asSuperuser('select count(*)::int as n from public.audit_log')
    expect(after.rows[0].n).toBe(before.rows[0].n)
    const untouched = await h.asSuperuser(`select count(*)::int as n from public.audit_log where action = 'edited'`)
    expect(untouched.rows[0].n).toBe(0)
  })
})
