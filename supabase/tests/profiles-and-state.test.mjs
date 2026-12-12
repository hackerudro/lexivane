// profiles and user_state: a learner reaches only their own rows, never
// their own role; save_state resolves conflicts and enforces the size limit.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { anon, createDb, pgError, serviceRole, user } from './helpers/harness.mjs'

let h
let alice
let bob
let editor
let admin

const DENIED = '42501'

beforeAll(async () => {
  h = await createDb()
  alice = await h.signUp('alice@example.test', { display_name: '  Alice  ' })
  bob = await h.signUp('bob@example.test')
  editor = await h.signUp('editor@example.test')
  admin = await h.signUp('admin@example.test')
  await h.setRole(editor, 'editor')
  await h.setRole(admin, 'admin')
  await h.request(user(bob), `select * from public.save_state($1::jsonb, null, 3, 'bob-phone')`, [
    { owner: 'bob' },
  ])
})

afterAll(async () => {
  await h?.close()
})

const profileOf = async (id) =>
  (await h.asSuperuser('select * from public.profiles where id = $1', [id])).rows[0]
const stateOf = async (id) =>
  (await h.asSuperuser('select * from public.user_state where user_id = $1', [id])).rows[0]

describe('profiles', () => {
  it('creates a learner profile when an account is created', async () => {
    const a = await profileOf(alice)
    expect(a.role).toBe('learner')
    expect(a.display_name).toBe('Alice')
    expect((await profileOf(bob)).display_name).toBeNull()
  })

  it('ignores a role smuggled in through sign-up metadata', async () => {
    const id = await h.signUp('sneaky@example.test', { role: 'admin', display_name: 'x'.repeat(500) })
    const p = await profileOf(id)
    expect(p.role).toBe('learner')
    expect(p.display_name).toHaveLength(80)
  })

  it('hides profiles from anon entirely', async () => {
    expect((await pgError(h.request(anon, 'select * from public.profiles'))).code).toBe(DENIED)
    expect((await pgError(h.request(anon, `update public.profiles set display_name = 'x'`))).code).toBe(DENIED)
  })

  it('lets a user read only their own profile', async () => {
    const all = await h.request(user(alice), 'select id from public.profiles')
    expect(all.rows).toEqual([{ id: alice }])
    const other = await h.request(user(alice), 'select id from public.profiles where id = $1', [bob])
    expect(other.rows).toEqual([])
  })

  it('lets a user update their own profile but not another one', async () => {
    const own = await h.request(
      user(alice),
      `update public.profiles set display_name = 'Alice R', native_language = 'bn' where id = $1`,
      [alice],
    )
    expect(own.affectedRows).toBe(1)

    const before = await profileOf(bob)
    const other = await h.request(
      user(alice),
      `update public.profiles set display_name = 'hacked' where id = $1`,
      [bob],
    )
    expect(other.affectedRows).toBe(0)
    // An unfiltered update touches only the caller's own row.
    const sweep = await h.request(user(alice), `update public.profiles set native_language = 'bn'`)
    expect(sweep.affectedRows).toBe(1)
    expect(await profileOf(bob)).toEqual(before)
  })

  it('refuses inserting or deleting profiles through the API', async () => {
    const ghost = '00000000-0000-4000-8000-00000000dead'
    expect((await pgError(h.request(user(alice), 'insert into public.profiles (id) values ($1)', [ghost]))).code).toBe(DENIED)
    expect((await pgError(h.request(user(alice), 'insert into public.profiles (id) values ($1)', [bob]))).code).toBe(DENIED)
    expect((await pgError(h.request(user(alice), 'delete from public.profiles where id = $1', [bob]))).code).toBe(DENIED)
    expect((await pgError(h.request(user(alice), 'delete from public.profiles where id = $1', [alice]))).code).toBe(DENIED)
    expect(await profileOf(bob)).toBeTruthy()
  })

  it('pins id and created_at on a user update', async () => {
    const before = await profileOf(alice)
    await h.request(
      user(alice),
      `update public.profiles set id = $2, created_at = '2001-01-01' where id = $1`,
      [alice, '00000000-0000-4000-8000-00000000beef'],
    )
    const after = await profileOf(alice)
    expect(after.id).toBe(alice)
    expect(after.created_at).toEqual(before.created_at)
  })

  it('stops a learner from raising their own role', async () => {
    for (const role of ['editor', 'admin']) {
      const error = await pgError(
        h.request(user(alice), 'update public.profiles set role = $2 where id = $1', [alice, role]),
      )
      expect(error.code).toBe(DENIED)
      expect(error.message).toMatch(/^forbidden/)
    }
    // Hidden inside an otherwise legitimate update, too.
    const mixed = await pgError(
      h.request(user(alice), `update public.profiles set display_name = 'A', role = 'admin' where id = $1`, [alice]),
    )
    expect(mixed.code).toBe(DENIED)
    expect((await profileOf(alice)).role).toBe('learner')
    const audit = await h.asSuperuser(`select count(*)::int as n from public.audit_log where entity_id = $1`, [alice])
    expect(audit.rows[0].n).toBe(0)
  })

  it('stops an editor from changing any role', async () => {
    const own = await pgError(
      h.request(user(editor), `update public.profiles set role = 'admin' where id = $1`, [editor]),
    )
    expect(own.code).toBe(DENIED)
    const other = await h.request(user(editor), `update public.profiles set role = 'editor' where id = $1`, [bob])
    expect(other.affectedRows).toBe(0)
    expect((await profileOf(editor)).role).toBe('editor')
    expect((await profileOf(bob)).role).toBe('learner')
  })

  it('lets an admin read every profile and change a role, and audits the change', async () => {
    const all = await h.request(user(admin), 'select id from public.profiles')
    expect(all.rows.length).toBeGreaterThanOrEqual(4)

    const target = await h.signUp('promote-me@example.test')
    const changed = await h.request(
      user(admin),
      `update public.profiles set role = 'editor' where id = $1`,
      [target],
    )
    expect(changed.affectedRows).toBe(1)
    expect((await profileOf(target)).role).toBe('editor')

    const audit = await h.asSuperuser(
      `select actor, action, entity, detail from public.audit_log where entity = 'profiles' and entity_id = $1`,
      [target],
    )
    expect(audit.rows).toEqual([
      { actor: admin, action: 'profile.role', entity: 'profiles', detail: { from: 'learner', to: 'editor' } },
    ])
  })

  it('lets the SQL editor and service_role set roles (first-administrator procedure)', async () => {
    const first = await h.signUp('first-admin@example.test')
    await h.asOwner(`update public.profiles set role = 'admin' where id = $1`, [first])
    expect((await profileOf(first)).role).toBe('admin')
    const audit = await h.asSuperuser(
      `select actor, detail from public.audit_log where entity = 'profiles' and entity_id = $1`,
      [first],
    )
    expect(audit.rows).toEqual([{ actor: null, detail: { from: 'learner', to: 'admin' } }])

    await h.request(serviceRole, `update public.profiles set role = 'learner' where id = $1`, [first])
    expect((await profileOf(first)).role).toBe('learner')
  })

  it('rejects a role outside learner, editor, admin', async () => {
    const error = await pgError(
      h.request(user(admin), `update public.profiles set role = 'owner' where id = $1`, [bob]),
    )
    expect(error.code).toBe('23514')
  })

  it('touch_last_seen stamps only the caller', async () => {
    expect((await profileOf(alice)).last_seen_at).toBeNull()
    await h.request(user(alice), 'select public.touch_last_seen()')
    expect((await profileOf(alice)).last_seen_at).toBeInstanceOf(Date)
    expect((await profileOf(bob)).last_seen_at).toBeNull()
    expect((await pgError(h.request(anon, 'select public.touch_last_seen()'))).code).toBe(DENIED)
  })

  it('refuses is_admin and is_staff to anon and answers from the database for users', async () => {
    expect((await pgError(h.request(anon, 'select public.is_admin()'))).code).toBe(DENIED)
    expect((await pgError(h.request(anon, 'select public.is_staff()'))).code).toBe(DENIED)
    const check = async (id) =>
      (await h.request(user(id), 'select public.is_admin() as admin, public.is_staff() as staff')).rows[0]
    expect(await check(alice)).toEqual({ admin: false, staff: false })
    expect(await check(editor)).toEqual({ admin: false, staff: true })
    expect(await check(admin)).toEqual({ admin: true, staff: true })
    // A role claimed in the token but not present in profiles counts for nothing.
    const forged = await h.request(
      { role: 'authenticated', sub: '00000000-0000-4000-8000-00000000f00d' },
      'select public.is_admin() as admin, public.is_staff() as staff',
    )
    expect(forged.rows[0]).toEqual({ admin: false, staff: false })
  })
})

describe('user_state row-level security', () => {
  it('hides user_state from anon entirely', async () => {
    expect((await pgError(h.request(anon, 'select * from public.user_state'))).code).toBe(DENIED)
    expect((await pgError(h.request(anon, `insert into public.user_state (user_id, state) values ($1, '{}')`, [bob]))).code).toBe(DENIED)
    expect((await pgError(h.request(anon, 'delete from public.user_state'))).code).toBe(DENIED)
    expect((await pgError(h.request(anon, `select * from public.save_state('{}'::jsonb, null, 1, null)`))).code).toBe(DENIED)
  })

  it('lets nobody else select, insert, update or delete a user\'s state', async () => {
    const before = await stateOf(bob)

    const read = await h.request(user(alice), 'select * from public.user_state where user_id = $1', [bob])
    expect(read.rows).toEqual([])
    const readAll = await h.request(user(alice), 'select * from public.user_state')
    expect(readAll.rows).toEqual([])

    const insert = await pgError(
      h.request(user(alice), `insert into public.user_state (user_id, state) values ($1, '{"x":1}')`, [bob]),
    )
    expect(insert.code).toBe(DENIED)

    const update = await h.request(
      user(alice),
      `update public.user_state set state = '{"stolen":true}' where user_id = $1`,
      [bob],
    )
    expect(update.affectedRows).toBe(0)

    const del = await h.request(user(alice), 'delete from public.user_state where user_id = $1', [bob])
    expect(del.affectedRows).toBe(0)
    const delAll = await h.request(user(alice), 'delete from public.user_state')
    expect(delAll.affectedRows).toBe(0)

    expect(await stateOf(bob)).toEqual(before)
  })

  it('does not let a user move their own row onto another account', async () => {
    const mover = await h.signUp('mover@example.test')
    const victim = await h.signUp('victim@example.test')
    await h.request(user(mover), `insert into public.user_state (user_id, state) values ($1, '{"m":1}')`, [mover])
    await h.request(user(mover), 'update public.user_state set user_id = $2 where user_id = $1', [mover, victim])
    expect(await stateOf(victim)).toBeUndefined()
    expect((await stateOf(mover)).state).toEqual({ m: 1 })
  })

  it('keeps a learner\'s state private even from staff', async () => {
    for (const id of [editor, admin]) {
      const read = await h.request(user(id), 'select * from public.user_state where user_id = $1', [bob])
      expect(read.rows).toEqual([])
    }
  })

  it('lets the owner select, insert, update and delete directly, with a server-owned rev', async () => {
    const id = await h.signUp('direct@example.test')
    await h.request(
      user(id),
      `insert into public.user_state (user_id, state, rev, updated_at) values ($1, '{"a":1}', 99, '2001-01-01')`,
      [id],
    )
    let row = await stateOf(id)
    expect(row.rev).toBe(1)
    expect(row.updated_at.getFullYear()).toBeGreaterThan(2001)

    await h.request(user(id), `update public.user_state set state = '{"a":2}', rev = 1 where user_id = $1`, [id])
    row = await stateOf(id)
    expect(row.rev).toBe(2)
    expect(row.state).toEqual({ a: 2 })

    const own = await h.request(user(id), 'select user_id from public.user_state')
    expect(own.rows).toEqual([{ user_id: id }])

    const del = await h.request(user(id), 'delete from public.user_state where user_id = $1', [id])
    expect(del.affectedRows).toBe(1)
    expect(await stateOf(id)).toBeUndefined()
  })
})

describe('save_state', () => {
  const save = (id, state, expectedRev, device = 'laptop') =>
    h.request(user(id), 'select * from public.save_state($1::jsonb, $2::bigint, $3::int, $4::text)', [
      state,
      expectedRev,
      7,
      device,
    ])

  it('writes, detects a stale revision, and can be forced', async () => {
    const id = await h.signUp('sync@example.test')

    const first = await save(id, { n: 1 }, null)
    expect(first.rows).toHaveLength(1)
    expect(first.rows[0].rev).toBe(1)
    expect(first.rows[0].conflict).toBe(false)
    expect(first.rows[0].updated_at).toBeInstanceOf(Date)

    const second = await save(id, { n: 2 }, 1, '  phone  ')
    expect(second.rows[0]).toMatchObject({ rev: 2, conflict: false })
    let row = await stateOf(id)
    expect(row).toMatchObject({ state: { n: 2 }, rev: 2, schema_version: 7, device: 'phone' })

    // A second device still thinks the server is at rev 1.
    const stale = await save(id, { n: 'stale' }, 1)
    expect(stale.rows[0]).toMatchObject({ rev: 2, conflict: true })
    expect(stale.rows[0].updated_at).toEqual(row.updated_at)
    row = await stateOf(id)
    expect(row).toMatchObject({ state: { n: 2 }, rev: 2 })

    // A revision from the future is a conflict as well.
    const ahead = await save(id, { n: 'ahead' }, 5)
    expect(ahead.rows[0]).toMatchObject({ rev: 2, conflict: true })

    const forced = await save(id, { n: 'forced' }, null)
    expect(forced.rows[0]).toMatchObject({ rev: 3, conflict: false })
    expect((await stateOf(id)).state).toEqual({ n: 'forced' })
  })

  it('creates the row when none exists, whatever revision the client expected', async () => {
    const id = await h.signUp('fresh-sync@example.test')
    const result = await save(id, { n: 1 }, 12)
    expect(result.rows[0]).toMatchObject({ rev: 1, conflict: false })
  })

  it('only ever touches the caller\'s row', async () => {
    const before = await stateOf(bob)
    await save(alice, { owner: 'alice' }, null)
    expect(await stateOf(bob)).toEqual(before)
    expect((await stateOf(alice)).state).toEqual({ owner: 'alice' })
  })

  it('requires a signed-in user', async () => {
    expect((await pgError(h.request(anon, `select * from public.save_state('{}'::jsonb, null, 1, null)`))).code).toBe(DENIED)
    // A token without a subject gets past the grant but not the function.
    const noSub = await pgError(
      h.request({ role: 'authenticated' }, `select * from public.save_state('{}'::jsonb, null, 1, null)`),
    )
    expect(noSub.code).toBe(DENIED)
    expect(noSub.message).toBe('not_authenticated')
  })

  it('rejects a missing state', async () => {
    const error = await pgError(save(alice, null, null))
    expect(error.code).toBe('22023')
  })

  it('rejects a state above 4 MB and accepts one just below', async () => {
    const id = await h.signUp('big@example.test')
    const MB = 1024 * 1024

    const ok = await save(id, { blob: 'x'.repeat(4 * MB - 64) }, null)
    expect(ok.rows[0]).toMatchObject({ rev: 1, conflict: false })

    const tooBig = await pgError(save(id, { blob: 'x'.repeat(4 * MB + 1) }, 1))
    expect(tooBig.code).toBe('54000')
    expect(tooBig.message).toBe('state_too_large')

    const size = await h.asSuperuser(
      'select octet_length(state::text) as bytes, rev from public.user_state where user_id = $1',
      [id],
    )
    expect(size.rows[0].bytes).toBeLessThanOrEqual(4 * MB)
    expect(size.rows[0].rev).toBe(1)
  })

  it('enforces the 4 MB limit on direct table writes as well', async () => {
    const id = await h.signUp('big-direct@example.test')
    const huge = { blob: 'y'.repeat(4 * 1024 * 1024 + 1) }
    const insert = await pgError(
      h.request(user(id), 'insert into public.user_state (user_id, state) values ($1, $2::jsonb)', [id, huge]),
    )
    expect(insert.code).toBe('23514')

    await save(id, { small: true }, null)
    const update = await pgError(
      h.request(user(id), 'update public.user_state set state = $2::jsonb where user_id = $1', [id, huge]),
    )
    expect(update.code).toBe('23514')
    expect((await stateOf(id)).state).toEqual({ small: true })
  })
})
