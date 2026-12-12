// 0002: profiles filled from OAuth metadata, the new profile columns and what
// their owner may change, suspension, and the role and status functions.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { anon, createDb, pgError, user } from './helpers/harness.mjs'

let h
let alice
let bob
let editor
let admin

const DENIED = '42501'
const INVALID = '22023'
const CHECK = '23514'

const profileOf = async (id, db = h) =>
  (await db.asSuperuser('select * from public.profiles where id = $1', [id])).rows[0]
const stateOf = async (id) =>
  (await h.asSuperuser('select state, rev from public.user_state where user_id = $1', [id])).rows[0]
const save = (id, state, db = h) =>
  db.request(user(id), `select * from public.save_state($1::jsonb, null, 1, 'test')`, [state])
const auditFor = async (id, action, db = h) =>
  (
    await db.asSuperuser(
      'select actor, action, detail from public.audit_log where entity = $1 and entity_id = $2 and action = $3 order by id',
      ['profiles', id, action],
    )
  ).rows
const setStatus = (as, target, status, reason = null, db = h) =>
  db.request(user(as), 'select public.admin_set_status($1, $2, $3)', [target, status, reason])
const setRoleRpc = (as, target, role, db = h) =>
  db.request(user(as), 'select public.admin_set_role($1, $2)', [target, role])

beforeAll(async () => {
  h = await createDb()
  alice = await h.signUp('alice@example.test', { full_name: 'Alice Rahman' }, { provider: 'google' })
  bob = await h.signUp('bob@example.test', { name: 'Bob' }, { provider: 'azure' })
  editor = await h.signUp('editor@example.test')
  admin = await h.signUp('admin@example.test', { full_name: 'The Admin' }, { provider: 'google' })
  await h.setRole(editor, 'editor')
  await h.setRole(admin, 'admin')
})

afterAll(async () => {
  await h?.close()
})

describe('profile creation from OAuth metadata', () => {
  it('takes the name, picture and provider from a Google sign-in and never the email', async () => {
    const id = await h.signUp(
      'rahim.private@example.test',
      {
        full_name: '  Rahim Uddin  ',
        name: 'Rahim',
        avatar_url: 'https://lh3.example.test/a/photo.png',
        picture: 'https://lh3.example.test/a/other.png',
        email: 'rahim.private@example.test',
        email_verified: true,
      },
      { provider: 'google', providers: ['google'] },
    )
    const p = await profileOf(id)
    expect(p).toMatchObject({
      display_name: 'Rahim Uddin',
      avatar_url: 'https://lh3.example.test/a/photo.png',
      auth_provider: 'google',
      role: 'learner',
      status: 'active',
      analytics_opt_out: false,
      onboarding_completed_at: null,
    })
    expect(JSON.stringify(p)).not.toContain('rahim.private')
    expect(JSON.stringify(p)).not.toContain('@')
  })

  it('falls back to name and picture (Microsoft), then to display_name', async () => {
    const ms = await h.signUp(
      'karim@example.test',
      { name: 'Karim Hossain', picture: 'https://graph.example.test/photo' },
      { provider: 'azure' },
    )
    expect(await profileOf(ms)).toMatchObject({
      display_name: 'Karim Hossain',
      avatar_url: 'https://graph.example.test/photo',
      auth_provider: 'azure',
    })
    const old = await h.signUp('old@example.test', { display_name: ' Old Style ' })
    expect(await profileOf(old)).toMatchObject({ display_name: 'Old Style', avatar_url: null, auth_provider: null })
    const long = await h.signUp('long@example.test', { full_name: 'n'.repeat(300) }, { provider: 'GitHub ' })
    const p = await profileOf(long)
    expect(p.display_name).toHaveLength(80)
    expect(p.auth_provider).toBe('github')
  })

  it('drops a picture that is not a plain https address', async () => {
    const bad = [
      'http://insecure.example.test/a.png',
      'javascript:alert(1)',
      'https://x.example.test/a b.png',
      'https://x.example.test/"><script>',
      `https://x.example.test/${'a'.repeat(500)}`,
    ]
    for (const [i, url] of bad.entries()) {
      const id = await h.signUp(`bad-avatar-${i}@example.test`, { name: 'Has a name', avatar_url: url })
      expect(await profileOf(id)).toMatchObject({ display_name: 'Has a name', avatar_url: null })
    }
  })

  it('still creates the profile when the metadata is not what it should be', async () => {
    const shapes = [
      [[1, 2, 3], 'a string'],
      ['just text', [1]],
      [{ full_name: { nested: true }, avatar_url: 42 }, { provider: { odd: 1 } }],
      [{ full_name: '   ', picture: '' }, { provider: '' }],
      [null, null],
    ]
    for (const [i, [meta, app]] of shapes.entries()) {
      const id = await h.signUp(`odd-${i}@example.test`, meta, app)
      const p = await profileOf(id)
      expect(p).toBeTruthy()
      expect(p.role).toBe('learner')
      expect(p.status).toBe('active')
    }
  })

  it('ignores a role, status or opt-out smuggled in through the metadata', async () => {
    const id = await h.signUp(
      'sneaky@example.test',
      { role: 'admin', status: 'suspended', analytics_opt_out: true, auth_provider: 'internal' },
      { provider: 'google', role: 'admin' },
    )
    expect(await profileOf(id)).toMatchObject({
      role: 'learner',
      status: 'active',
      analytics_opt_out: false,
      auth_provider: 'google',
    })
  })
})

describe('the new profile columns', () => {
  it('lets the owner record their goals', async () => {
    const result = await h.request(
      user(alice),
      `update public.profiles set
         country = 'BD', preferred_language = 'bn', native_language = 'bn',
         objectives = '{ielts-academic,speaking,study-abroad}', proficiency = 'B2',
         prior_ielts = 6.5, target_band = 7.5, ielts_module = 'academic',
         daily_minutes = 30, deadline = '2027-06-01',
         avatar_url = 'https://cdn.example.test/alice.png'
       where id = $1`,
      [alice],
    )
    expect(result.affectedRows).toBe(1)
    const p = await profileOf(alice)
    expect(p).toMatchObject({
      country: 'BD',
      preferred_language: 'bn',
      objectives: ['ielts-academic', 'speaking', 'study-abroad'],
      proficiency: 'B2',
      prior_ielts: '6.5',
      target_band: '7.5',
      ielts_module: 'academic',
      daily_minutes: 30,
      avatar_url: 'https://cdn.example.test/alice.png',
    })
    // Every one of them can be cleared again.
    const cleared = await h.request(
      user(bob),
      `update public.profiles set country = null, objectives = '{}', prior_ielts = null, target_band = null,
         ielts_module = null, daily_minutes = null, deadline = null, avatar_url = null where id = $1`,
      [bob],
    )
    expect(cleared.affectedRows).toBe(1)
  })

  it('rejects values outside what the contract allows', async () => {
    const thirteen = `'{${Array(13).fill('speaking').join(',')}}'`
    const bad = [
      `country = 'bd'`,
      `country = 'BGD'`,
      `preferred_language = '${'x'.repeat(36)}'`,
      `objectives = '{ielts-academic,world-domination}'`,
      `objectives = ${thirteen}`,
      `objectives = array['speaking', null]`,
      `proficiency = 'C3'`,
      `prior_ielts = 9.5`,
      `prior_ielts = 6.3`,
      `prior_ielts = -0.5`,
      `target_band = 4.5`,
      `target_band = 7.2`,
      `target_band = 9.5`,
      `ielts_module = 'computer'`,
      `daily_minutes = 4`,
      `daily_minutes = 241`,
      `avatar_url = 'http://plain.example.test/a.png'`,
      `avatar_url = 'https://x.example.test/${'a'.repeat(500)}'`,
    ]
    const before = await profileOf(alice)
    for (const assignment of bad) {
      const error = await pgError(
        h.request(user(alice), `update public.profiles set ${assignment} where id = $1`, [alice]),
      )
      expect(`${assignment}: ${error.code}`).toBe(`${assignment}: ${CHECK}`)
    }
    expect(await profileOf(alice)).toEqual(before)
    // The same checks bind an administrator and the SQL editor.
    expect((await pgError(h.request(user(admin), `update public.profiles set status = 'banned' where id = $1`, [bob]))).code).toBe(CHECK)
    expect((await pgError(h.asOwner(`update public.profiles set target_band = 3 where id = $1`, [bob]))).code).toBe(CHECK)
  })

  it('does not let the owner change role, status, provider or created_at', async () => {
    const before = await profileOf(alice)

    const role = await pgError(h.request(user(alice), `update public.profiles set role = 'admin' where id = $1`, [alice]))
    expect(role.code).toBe(DENIED)
    expect(role.message).toBe('forbidden: only an administrator can change a role')

    const status = await pgError(
      h.request(user(alice), `update public.profiles set status = 'suspended' where id = $1`, [alice]),
    )
    expect(status.code).toBe(DENIED)
    expect(status.message).toBe('forbidden: only an administrator can change a status')

    // Server-owned columns are overwritten rather than rejected.
    const sent = await h.request(
      user(alice),
      `update public.profiles set
         auth_provider = 'azure', created_at = '2001-01-01', status_reason = 'I say so',
         status_changed_at = '2001-01-01', status_changed_by = $1, display_name = 'Alice R'
       where id = $1`,
      [alice],
    )
    expect(sent.affectedRows).toBe(1)
    const after = await profileOf(alice)
    expect(after.display_name).toBe('Alice R')
    expect(after).toMatchObject({
      auth_provider: before.auth_provider,
      status: 'active',
      status_reason: null,
      status_changed_at: null,
      status_changed_by: null,
      role: 'learner',
    })
    expect(after.created_at).toEqual(before.created_at)
    expect(await auditFor(alice, 'profile.status')).toEqual([])
    expect(await auditFor(alice, 'profile.role')).toEqual([])
  })

  it('lets the owner set onboarding_completed_at once and never clear or move it', async () => {
    const id = await h.signUp('onboard@example.test')
    await h.request(user(id), `update public.profiles set onboarding_completed_at = '2026-11-01T10:00:00Z' where id = $1`, [id])
    const first = (await profileOf(id)).onboarding_completed_at
    expect(first.toISOString()).toBe('2026-11-01T10:00:00.000Z')

    await h.request(user(id), `update public.profiles set onboarding_completed_at = null where id = $1`, [id])
    expect((await profileOf(id)).onboarding_completed_at).toEqual(first)
    await h.request(user(id), `update public.profiles set onboarding_completed_at = now() where id = $1`, [id])
    expect((await profileOf(id)).onboarding_completed_at).toEqual(first)
    // An administrator using the API cannot clear it either.
    await h.request(user(admin), `update public.profiles set onboarding_completed_at = null where id = $1`, [id])
    expect((await profileOf(id)).onboarding_completed_at).toEqual(first)

    // A time in the future is brought back to now.
    const eager = await h.signUp('eager@example.test')
    await h.request(user(eager), `update public.profiles set onboarding_completed_at = now() + interval '5 years' where id = $1`, [eager])
    const stamped = (await profileOf(eager)).onboarding_completed_at
    expect(Math.abs(stamped.getTime() - Date.now())).toBeLessThan(5 * 60 * 1000)

    // Nobody else sets it for the owner.
    const other = await h.signUp('not-yet@example.test')
    await h.request(user(admin), `update public.profiles set onboarding_completed_at = now() where id = $1`, [other])
    expect((await profileOf(other)).onboarding_completed_at).toBeNull()
  })

  it('keeps the analytics choice with the owner: an administrator cannot flip it', async () => {
    await h.request(user(admin), `update public.profiles set analytics_opt_out = true, display_name = 'Bobby' where id = $1`, [bob])
    const p = await profileOf(bob)
    expect(p.analytics_opt_out).toBe(false)
    expect(p.display_name).toBe('Bobby')
    await h.request(user(bob), `update public.profiles set analytics_opt_out = true where id = $1`, [bob])
    expect((await profileOf(bob)).analytics_opt_out).toBe(true)
    await h.request(user(admin), `update public.profiles set analytics_opt_out = false where id = $1`, [bob])
    expect((await profileOf(bob)).analytics_opt_out).toBe(true)
    await h.request(user(bob), `update public.profiles set analytics_opt_out = false where id = $1`, [bob])
  })

  it('still shows a learner nobody else, new columns included, and anon nothing', async () => {
    const mine = await h.request(user(alice), 'select id, status, auth_provider, objectives from public.profiles')
    expect(mine.rows).toHaveLength(1)
    expect(mine.rows[0].id).toBe(alice)
    const other = await h.request(user(alice), 'select status, country, target_band from public.profiles where id = $1', [bob])
    expect(other.rows).toEqual([])
    const asEditor = await h.request(user(editor), 'select id from public.profiles')
    expect(asEditor.rows).toEqual([{ id: editor }])
    expect((await pgError(h.request(anon, 'select status from public.profiles'))).code).toBe(DENIED)
  })
})

describe('suspension', () => {
  let target

  beforeAll(async () => {
    target = await h.signUp('suspended@example.test', { full_name: 'To Be Suspended' }, { provider: 'google' })
    await save(target, { words: { 'derive|verb': { stage: 1, ok: 1, bad: 0 } }, log: {}, families: {} })
  })

  it('is set by an administrator, stamped by the server and audited without the reason', async () => {
    await setStatus(admin, target, 'suspended', '  Repeated abuse of the report form.  ')
    const p = await profileOf(target)
    expect(p).toMatchObject({
      status: 'suspended',
      status_reason: 'Repeated abuse of the report form.',
      status_changed_by: admin,
    })
    expect(p.status_changed_at).toBeInstanceOf(Date)
    const audit = await auditFor(target, 'profile.status')
    expect(audit).toEqual([{ actor: admin, action: 'profile.status', detail: { from: 'active', to: 'suspended' } }])
    expect(JSON.stringify(audit)).not.toContain('abuse')
  })

  it('lets the suspended account read its profile, state and metrics', async () => {
    const profile = await h.request(user(target), 'select status, status_reason from public.profiles')
    expect(profile.rows).toEqual([{ status: 'suspended', status_reason: 'Repeated abuse of the report form.' }])
    const state = await h.request(user(target), 'select state from public.user_state')
    expect(state.rows[0].state.words['derive|verb'].ok).toBe(1)
    const metrics = await h.request(user(target), 'select words_started from public.user_metrics')
    expect(metrics.rows).toEqual([{ words_started: 1 }])
    const flag = await h.request(user(target), 'select public.is_suspended() as s')
    expect(flag.rows[0].s).toBe(true)
  })

  it('refuses save_state and submit_report with forbidden: suspended', async () => {
    const before = await stateOf(target)
    const saved = await pgError(save(target, { overwritten: true }))
    expect(saved.code).toBe(DENIED)
    expect(saved.message).toBe('forbidden: suspended')
    expect(await stateOf(target)).toEqual(before)

    const reports = await h.asSuperuser('select count(*)::int as n from public.error_reports')
    const report = await pgError(
      h.request(user(target), `select public.submit_report(p_family_id => 'derive', p_message => 'Let me in.')`),
    )
    expect(report.code).toBe(DENIED)
    expect(report.message).toBe('forbidden: suspended')
    expect((await h.asSuperuser('select count(*)::int as n from public.error_reports')).rows[0].n).toBe(reports.rows[0].n)
  })

  it('refuses direct writes to its own rows', async () => {
    const before = await stateOf(target)
    const attempts = [
      [`update public.user_state set state = '{"x":1}' where user_id = $1`, [target]],
      ['delete from public.user_state where user_id = $1', [target]],
      [`update public.profiles set display_name = 'New name' where id = $1`, [target]],
      [`update public.profiles set analytics_opt_out = true where id = $1`, [target]],
      ['select public.touch_last_seen()', []],
    ]
    for (const [sql, params] of attempts) {
      const error = await pgError(h.request(user(target), sql, params))
      expect(`${sql}: ${error.code} ${error.message}`).toBe(`${sql}: ${DENIED} forbidden: suspended`)
    }
    expect(await stateOf(target)).toEqual(before)
    expect((await profileOf(target)).display_name).toBe('To Be Suspended')

    // With no row to update, the insert path is stopped as well.
    const fresh = await h.signUp('suspended-empty@example.test')
    await setStatus(admin, fresh, 'suspended')
    const insert = await pgError(
      h.request(user(fresh), `insert into public.user_state (user_id, state) values ($1, '{}')`, [fresh]),
    )
    expect(insert.code).toBe(DENIED)
    expect(insert.message).toBe('forbidden: suspended')
    expect((await pgError(save(fresh, { a: 1 }))).message).toBe('forbidden: suspended')
  })

  it('cannot lift its own suspension by any route', async () => {
    const direct = await pgError(
      h.request(user(target), `update public.profiles set status = 'active' where id = $1`, [target]),
    )
    expect(direct.code).toBe(DENIED)
    expect(direct.message).toBe('forbidden: suspended')
    const mixed = await pgError(
      h.request(user(target), `update public.profiles set status = 'active', status_reason = null, role = 'admin' where id = $1`, [target]),
    )
    expect(mixed.code).toBe(DENIED)
    const rpc = await pgError(setStatus(target, target, 'active'))
    expect(rpc.code).toBe(DENIED)
    expect(rpc.message).toBe('forbidden: administrators only')
    expect((await profileOf(target)).status).toBe('suspended')
    expect(await auditFor(target, 'profile.status')).toHaveLength(1)
  })

  it('can still send a contact message and a heartbeat', async () => {
    const message = await h.request(user(target), `select public.submit_contact(p_body => 'Why was I suspended?') as id`)
    expect(Number(message.rows[0].id)).toBeGreaterThan(0)
    const beat = await h.request(user(target), 'select public.heartbeat($1) as r', ['5a5a5a5a-0000-4000-8000-000000000001'])
    expect(beat.rows[0].r.ok).toBe(true)
  })

  it('is lifted by an administrator, after which writing works again', async () => {
    await setStatus(admin, target, 'active')
    const p = await profileOf(target)
    expect(p).toMatchObject({ status: 'active', status_reason: null, status_changed_by: admin })
    const saved = await save(target, { back: true })
    expect(saved.rows[0].conflict).toBe(false)
    await h.request(user(target), `update public.profiles set display_name = 'Back again' where id = $1`, [target])
    expect(await auditFor(target, 'profile.status')).toEqual([
      { actor: admin, action: 'profile.status', detail: { from: 'active', to: 'suspended' } },
      { actor: admin, action: 'profile.status', detail: { from: 'suspended', to: 'active' } },
    ])
  })

  it('lets a suspended account delete itself', async () => {
    const leaving = await h.signUp('suspended-leaving@example.test')
    await save(leaving, { words: {}, log: {}, families: {} })
    await h.request(user(leaving), 'select public.heartbeat($1)', ['5a5a5a5a-0000-4000-8000-000000000002'])
    await setStatus(admin, leaving, 'suspended', 'Test')
    await h.request(user(leaving), 'select public.delete_my_account()')
    const left = await h.asSuperuser(
      `select
         (select count(*)::int from auth.users where id = $1) as account,
         (select count(*)::int from public.profiles where id = $1) as profile,
         (select count(*)::int from public.user_state where user_id = $1) as state,
         (select count(*)::int from public.user_metrics where user_id = $1) as metrics,
         (select count(*)::int from public.presence where user_id = $1) as presence`,
      [leaving],
    )
    expect(left.rows[0]).toEqual({ account: 0, profile: 0, state: 0, metrics: 0, presence: 0 })
  })

  it('takes staff powers away from a suspended editor or administrator', async () => {
    const staffEditor = await h.signUp('suspended-editor@example.test')
    const staffAdmin = await h.signUp('suspended-admin@example.test')
    await h.setRole(staffEditor, 'editor')
    await h.setRole(staffAdmin, 'admin')
    await setStatus(admin, staffEditor, 'suspended')
    await setStatus(admin, staffAdmin, 'suspended')

    for (const id of [staffEditor, staffAdmin]) {
      const flags = await h.request(user(id), 'select public.is_admin() as admin, public.is_staff() as staff')
      expect(flags.rows[0]).toEqual({ admin: false, staff: false })
      expect((await h.request(user(id), 'select id from public.error_reports')).rows).toEqual([])
      expect((await h.request(user(id), 'select id from public.audit_log')).rows).toEqual([])
      expect((await h.request(user(id), 'select id from public.profiles')).rows).toEqual([{ id }])
      const insert = await pgError(
        h.request(user(id), `insert into public.content_patches (family_id, kind, patch) values ('derive', 'edit', '{}')`),
      )
      expect(insert.code).toBe(DENIED)
    }
    const overview = await pgError(h.request(user(staffAdmin), 'select public.admin_overview()'))
    expect(overview.message).toBe('forbidden: administrators only')
    const lift = await pgError(setStatus(staffAdmin, staffAdmin, 'active'))
    expect(lift.message).toBe('forbidden: administrators only')
    const promote = await pgError(setRoleRpc(staffAdmin, alice, 'admin'))
    expect(promote.message).toBe('forbidden: administrators only')
    expect((await profileOf(alice)).role).toBe('learner')
  })

  it('validates admin_set_status and refuses self-suspension', async () => {
    const ghost = '00000000-0000-4000-8000-00000000dead'
    const cases = [
      [[ghost, 'suspended', null], INVALID, 'invalid_input: user'],
      [[null, 'suspended', null], INVALID, 'invalid_input: user'],
      [[alice, 'banned', null], INVALID, 'invalid_input: status'],
      [[alice, null, null], INVALID, 'invalid_input: status'],
      [[alice, 'suspended', 'r'.repeat(501)], INVALID, 'invalid_input: reason'],
      [[admin, 'suspended', 'Tired'], DENIED, 'forbidden: cannot suspend yourself'],
    ]
    for (const [args, code, message] of cases) {
      const error = await pgError(h.request(user(admin), 'select public.admin_set_status($1, $2, $3)', args))
      expect(`${error.code} ${error.message}`).toBe(`${code} ${message}`)
    }
    expect((await profileOf(alice)).status).toBe('active')
    expect((await profileOf(admin)).status).toBe('active')

    // Setting the status it already has changes nothing and logs nothing.
    await setStatus(admin, alice, 'active')
    expect((await profileOf(alice)).status_changed_at).toBeNull()
    expect(await auditFor(alice, 'profile.status')).toEqual([])
  })

  it('applies the same rules when an administrator updates profiles.status directly', async () => {
    const id = await h.signUp('direct-status@example.test')
    await h.request(
      user(admin),
      `update public.profiles set status = 'suspended', status_reason = 'Direct', status_changed_by = $2,
         status_changed_at = '2001-01-01' where id = $1`,
      [id, alice],
    )
    const p = await profileOf(id)
    expect(p).toMatchObject({ status: 'suspended', status_reason: 'Direct', status_changed_by: admin })
    expect(p.status_changed_at.getFullYear()).toBeGreaterThan(2001)
    expect(await auditFor(id, 'profile.status')).toEqual([
      { actor: admin, action: 'profile.status', detail: { from: 'active', to: 'suspended' } },
    ])

    const self = await pgError(
      h.request(user(admin), `update public.profiles set status = 'suspended' where id = $1`, [admin]),
    )
    expect(self.message).toBe('forbidden: cannot suspend yourself')
    // An editor cannot reach the row at all.
    const asEditor = await h.request(user(editor), `update public.profiles set status = 'active' where id = $1`, [id])
    expect(asEditor.affectedRows).toBe(0)
    expect((await profileOf(id)).status).toBe('suspended')
  })

  it('clears status_changed_by when the administrator who set it leaves', async () => {
    const leavingAdmin = await h.signUp('leaving-admin@example.test')
    await h.setRole(leavingAdmin, 'admin')
    const id = await h.signUp('suspended-by-leaver@example.test')
    await setStatus(leavingAdmin, id, 'suspended', 'Kept')
    await h.request(user(leavingAdmin), 'select public.delete_my_account()')
    expect(await profileOf(id)).toMatchObject({ status: 'suspended', status_reason: 'Kept', status_changed_by: null })
  })
})

describe('roles', () => {
  it('admin_set_role promotes and demotes, and each change is audited once', async () => {
    const id = await h.signUp('promote@example.test')
    await setRoleRpc(admin, id, 'editor')
    expect((await profileOf(id)).role).toBe('editor')
    await setRoleRpc(admin, id, 'editor')
    await setRoleRpc(admin, id, 'admin')
    await setRoleRpc(admin, id, 'learner')
    expect((await profileOf(id)).role).toBe('learner')
    expect(await auditFor(id, 'profile.role')).toEqual([
      { actor: admin, action: 'profile.role', detail: { from: 'learner', to: 'editor' } },
      { actor: admin, action: 'profile.role', detail: { from: 'editor', to: 'admin' } },
      { actor: admin, action: 'profile.role', detail: { from: 'admin', to: 'learner' } },
    ])
  })

  it('validates admin_set_role', async () => {
    const ghost = '00000000-0000-4000-8000-00000000dead'
    const cases = [
      [[ghost, 'editor'], 'invalid_input: user'],
      [[null, 'editor'], 'invalid_input: user'],
      [[alice, 'owner'], 'invalid_input: role'],
      [[alice, null], 'invalid_input: role'],
    ]
    for (const [args, message] of cases) {
      const error = await pgError(h.request(user(admin), 'select public.admin_set_role($1, $2)', args))
      expect(`${error.code} ${error.message}`).toBe(`${INVALID} ${message}`)
    }
    expect((await profileOf(alice)).role).toBe('learner')
  })

  it('keeps direct role updates by an administrator working and audited, as in 0001', async () => {
    const id = await h.signUp('direct-role@example.test')
    const changed = await h.request(user(admin), `update public.profiles set role = 'editor' where id = $1`, [id])
    expect(changed.affectedRows).toBe(1)
    expect((await profileOf(id)).role).toBe('editor')
    expect(await auditFor(id, 'profile.role')).toEqual([
      { actor: admin, action: 'profile.role', detail: { from: 'learner', to: 'editor' } },
    ])
  })

  it('protects the last administrator from demotion and suspension', async () => {
    const fresh = await createDb()
    try {
      const only = await fresh.signUp('only-admin@example.test')
      const second = await fresh.signUp('second@example.test')
      await fresh.setRole(only, 'admin')

      for (const role of ['editor', 'learner']) {
        const viaRpc = await pgError(setRoleRpc(only, only, role, fresh))
        expect(`${viaRpc.code} ${viaRpc.message}`).toBe(`${DENIED} forbidden: last administrator`)
        const direct = await pgError(
          fresh.request(user(only), 'update public.profiles set role = $2 where id = $1', [only, role]),
        )
        expect(`${direct.code} ${direct.message}`).toBe(`${DENIED} forbidden: last administrator`)
      }
      const selfSuspend = await pgError(setStatus(only, only, 'suspended', null, fresh))
      expect(selfSuspend.message).toBe('forbidden: cannot suspend yourself')
      expect(await profileOf(only, fresh)).toMatchObject({ role: 'admin', status: 'active' })
      expect(await auditFor(only, 'profile.role', fresh)).toHaveLength(1) // the SQL-editor promotion

      // A suspended second administrator does not count as "another one".
      await fresh.setRole(second, 'admin')
      await setStatus(only, second, 'suspended', null, fresh)
      const stillLast = await pgError(setRoleRpc(only, only, 'learner', fresh))
      expect(stillLast.message).toBe('forbidden: last administrator')

      // With a second active administrator, either may step down or be suspended.
      await setStatus(only, second, 'active', null, fresh)
      await setStatus(second, only, 'suspended', 'Handing over', fresh)
      expect((await profileOf(only, fresh)).status).toBe('suspended')
      // ... and now `second` is the last one.
      const last = await pgError(setRoleRpc(second, second, 'editor', fresh))
      expect(last.message).toBe('forbidden: last administrator')
      await setStatus(second, only, 'active', null, fresh)
      await setRoleRpc(second, second, 'learner', fresh)
      expect((await profileOf(second, fresh)).role).toBe('learner')
      expect((await profileOf(only, fresh)).role).toBe('admin')

      // The SQL editor stays the way out if every administrator is gone.
      await fresh.asOwner(`update public.profiles set role = 'learner' where id = $1`, [only])
      expect((await profileOf(only, fresh)).role).toBe('learner')
    } finally {
      await fresh.close()
    }
  })
})

describe('who may call the administration functions', () => {
  const CALLS = [
    ['select public.admin_overview()', []],
    ['select public.admin_live()', []],
    ['select public.admin_users()', []],
    ['select public.admin_users(null, null, null, null, null, null, 10, 0)', []],
    ['select public.admin_user($1)', 'target'],
    [`select public.admin_set_status($1, 'suspended', 'x')`, 'target'],
    [`select public.admin_set_role($1, 'admin')`, 'self'],
    ['select public.admin_analytics(30)', []],
    ['select public.admin_word_stats(10)', []],
    ['select public.admin_run_retention()', []],
    ['select public.admin_stats()', []],
  ]
  const paramsFor = (spec, self) => (spec === 'target' ? [bob] : spec === 'self' ? [self] : spec)

  it('refuses a guest at the grant', async () => {
    for (const [sql, spec] of CALLS) {
      const error = await pgError(h.request(anon, sql, paramsFor(spec, bob)))
      expect(`${sql}: ${error.code}`).toBe(`${sql}: ${DENIED}`)
      expect(error.message).toMatch(/^permission denied/)
    }
  })

  it('refuses a learner, an editor and a token without a subject inside the function', async () => {
    for (const id of [alice, editor]) {
      for (const [sql, spec] of CALLS) {
        const error = await pgError(h.request(user(id), sql, paramsFor(spec, id)))
        expect(`${sql}: ${error.code} ${error.message}`).toBe(`${sql}: ${DENIED} forbidden: administrators only`)
      }
    }
    for (const [sql, spec] of CALLS) {
      const error = await pgError(h.request({ role: 'authenticated' }, sql, paramsFor(spec, bob)))
      expect(error.code).toBe(DENIED)
    }
    expect((await profileOf(bob)).status).toBe('active')
    expect((await profileOf(alice)).role).toBe('learner')
    expect((await profileOf(editor)).role).toBe('editor')
  })

  it('lets an administrator call every one of them', async () => {
    const id = await h.signUp('callable@example.test')
    for (const [sql, spec] of CALLS) {
      if (sql.includes('admin_set_role')) continue
      const params = spec === 'target' ? [id] : spec
      const result = await h.request(user(admin), sql, params)
      expect(result.rows).toHaveLength(1)
    }
  })
})

describe('when the schema owner has no BYPASSRLS attribute', () => {
  // 0001 trusted "roles that bypass row-level security". Whether Supabase's
  // `postgres` role has that attribute cannot be checked from here, so 0002
  // also trusts the owner of the table. This runs the owner-dependent paths
  // with the attribute taken away.
  it('still lets the SQL editor and the definer functions write profiles', async () => {
    const fresh = await createDb()
    try {
      await fresh.asSuperuser('alter role sb_postgres nobypassrls')
      const boss = await fresh.signUp('boss@example.test')
      const learner = await fresh.signUp('learner@example.test')

      // The first-administrator procedure.
      await fresh.setRole(boss, 'admin')
      expect((await profileOf(boss, fresh)).role).toBe('admin')

      await setRoleRpc(boss, learner, 'editor', fresh)
      await setStatus(boss, learner, 'suspended', 'Checked without BYPASSRLS', fresh)
      expect(await profileOf(learner, fresh)).toMatchObject({ role: 'editor', status: 'suspended', status_changed_by: boss })
      expect(await auditFor(learner, 'profile.status', fresh)).toHaveLength(1)
      expect(await auditFor(learner, 'profile.role', fresh)).toHaveLength(1)

      // The heartbeat of a suspended account still stamps last_seen_at ...
      const beat = await fresh.request(user(learner), 'select public.heartbeat($1) as r', ['5b5b5b5b-0000-4000-8000-000000000001'])
      expect(beat.rows[0].r.ok).toBe(true)
      expect((await profileOf(learner, fresh)).last_seen_at).toBeInstanceOf(Date)
      // ... while its own writes stay refused ...
      expect((await pgError(save(learner, { a: 1 }, fresh))).message).toBe('forbidden: suspended')
      const own = await pgError(
        fresh.request(user(learner), `update public.profiles set status = 'active' where id = $1`, [learner]),
      )
      expect(own.message).toBe('forbidden: suspended')
      // ... and it can still delete itself.
      await fresh.request(user(learner), 'select public.delete_my_account()')
      expect(await profileOf(learner, fresh)).toBeUndefined()

      // An ordinary learner gains nothing from the change.
      const other = await fresh.signUp('other@example.test')
      const denied = await pgError(
        fresh.request(user(other), `update public.profiles set role = 'admin' where id = $1`, [other]),
      )
      expect(denied.message).toBe('forbidden: only an administrator can change a role')
      await save(other, { words: {}, log: {}, families: {} }, fresh)
      const retention = await fresh.request(user(boss), 'select public.admin_run_retention() as r')
      expect(retention.rows[0].r.presence).toBe(0)
    } finally {
      await fresh.close()
    }
  })
})
