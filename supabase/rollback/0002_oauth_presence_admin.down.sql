-- Lexivane: undo supabase/migrations/0002_oauth_presence_admin.sql and
-- leave the database as 0001_init.sql made it.
--
-- DESTRUCTIVE. This deletes presence rows, activity aggregates, learning
-- metrics and application settings, and drops the profile columns that 0002
-- added (avatar, provider, goals, onboarding time, status, analytics choice).
-- Suspended accounts become ordinary accounts again. Profiles, synced states,
-- reports, patches, flags and the audit log are kept. Take a backup first
-- (docs/DATABASE.md, "Backup").
--
-- To remove everything, run this file first and 0001_init.down.sql second.
-- The other order fails: objects from 0002 depend on objects from 0001.
--
-- This file is kept outside supabase/migrations/ on purpose so that
-- `supabase db push` never runs it. Paste it into the SQL editor by hand.

-- ---------------------------------------------------------------------------
-- 1. Functions that exist only in 0002
-- ---------------------------------------------------------------------------

drop function if exists public.heartbeat(uuid);
drop function if exists public.end_session(uuid);
drop function if exists public.admin_overview();
drop function if exists public.admin_live();
drop function if exists public.admin_users(text, text, text, text, text, text, integer, integer);
drop function if exists public.admin_user(uuid);
drop function if exists public.admin_set_status(uuid, text, text);
drop function if exists public.admin_set_role(uuid, text);
drop function if exists public.admin_analytics(integer);
drop function if exists public.admin_word_stats(integer);
drop function if exists public.admin_run_retention();

-- ---------------------------------------------------------------------------
-- 2. Triggers and policies from 0002; the 0001 policies come back
-- ---------------------------------------------------------------------------

drop trigger if exists profiles_audit_status on public.profiles;
drop trigger if exists profiles_opt_out on public.profiles;
drop trigger if exists user_state_active on public.user_state;
drop trigger if exists user_state_metrics on public.user_state;

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists user_state_insert_own on public.user_state;
create policy user_state_insert_own on public.user_state
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists user_state_update_own on public.user_state;
create policy user_state_update_own on public.user_state
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 3. Tables from 0002 (their policies, triggers and indexes go with them)
-- ---------------------------------------------------------------------------

drop table if exists public.presence;
drop table if exists public.user_activity_days;
drop table if exists public.activity_daily;
drop table if exists public.activity_hourly;
drop table if exists public.user_metrics;
drop table if exists public.app_settings;

-- New-session entries in the shared rate-limit log.
delete from public.rate_limits where action = 'presence';

-- ---------------------------------------------------------------------------
-- 4. Functions that 0002 replaced, exactly as 0001 defines them
-- ---------------------------------------------------------------------------

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  );
$$;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role in ('editor', 'admin')
  );
$$;

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(private.clean(new.raw_user_meta_data ->> 'display_name'), 80)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create or replace function private.tg_profiles_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_trusted boolean;
begin
  if auth.uid() is not null then
    new.id := old.id;
    new.created_at := old.created_at;
  end if;

  if new.role is distinct from old.role then
    -- Roles that bypass row-level security anyway (the SQL editor's
    -- `postgres`, `service_role`) may set roles; this is how the first
    -- administrator is made. API users must already be administrators.
    select (r.rolsuper or r.rolbypassrls) into v_trusted
    from pg_catalog.pg_roles r
    where r.rolname = current_user;

    if not coalesce(v_trusted, false) then
      if not public.is_admin() then
        raise exception 'forbidden: only an administrator can change a role'
          using errcode = '42501';
      end if;
    end if;
  end if;

  return new;
end;
$$;

create or replace function private.tg_audit_log_immutable()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'audit_log is append-only: % is not allowed', lower(tg_op)
    using errcode = '42501';
end;
$$;

create or replace function public.save_state(
  p_state          jsonb,
  p_expected_rev   bigint,
  p_schema_version integer,
  p_device         text
)
returns table (rev bigint, updated_at timestamptz, conflict boolean)
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_uid    uuid := auth.uid();
  v_rev    bigint;
  v_at     timestamptz;
  v_device text := left(regexp_replace(coalesce(p_device, ''), '^\s+|\s+$', '', 'g'), 200);
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_state is null then
    raise exception 'invalid_input: state' using errcode = '22023';
  end if;
  if octet_length(p_state::text) > 4194304 then
    raise exception 'state_too_large' using
      errcode = '54000',
      detail = 'The saved state may not exceed 4194304 bytes.';
  end if;
  if v_device = '' then
    v_device := null;
  end if;

  loop
    select s.rev, s.updated_at into v_rev, v_at
    from public.user_state s
    where s.user_id = v_uid
    for update;

    if found then
      if p_expected_rev is not null and p_expected_rev <> v_rev then
        return query select v_rev, v_at, true;
        return;
      end if;

      -- The user_state_rev trigger sets rev = rev + 1 and updated_at = now().
      update public.user_state s
      set state = p_state,
          schema_version = p_schema_version,
          device = v_device
      where s.user_id = v_uid
      returning s.rev, s.updated_at into v_rev, v_at;

      return query select v_rev, v_at, false;
      return;
    end if;

    insert into public.user_state as s (user_id, state, schema_version, device)
    values (v_uid, p_state, p_schema_version, v_device)
    on conflict (user_id) do nothing
    returning s.rev, s.updated_at into v_rev, v_at;

    if found then
      return query select v_rev, v_at, false;
      return;
    end if;
    -- Another device inserted the first row in the same instant: go round
    -- again and treat it as an existing row.
  end loop;
end;
$$;

create or replace function public.submit_report(
  p_family_id       text,
  p_word_key        text default null,
  p_field           text default null,
  p_message         text default null,
  p_suggestion      text default null,
  p_contact         text default null,
  p_page            text default null,
  p_content_version text default null
)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_family     text := private.clean(p_family_id);
  v_word_key   text := private.clean(p_word_key);
  v_field      text := private.clean(p_field);
  v_message    text := private.clean(p_message);
  v_suggestion text := private.clean(p_suggestion);
  v_contact    text := private.clean(p_contact);
  v_page       text := private.clean(p_page);
  v_version    text := private.clean(p_content_version);
  v_uid        uuid;
  v_hash       text;
  v_id         bigint;
begin
  if v_family is null or char_length(v_family) > 120 then
    raise exception 'invalid_input: family_id' using errcode = '22023';
  end if;
  if char_length(v_word_key) > 160 then
    raise exception 'invalid_input: word_key' using errcode = '22023';
  end if;
  if char_length(v_field) > 60 then
    raise exception 'invalid_input: field' using errcode = '22023';
  end if;
  if v_message is null or char_length(v_message) > 2000 then
    raise exception 'invalid_input: message' using errcode = '22023';
  end if;
  if char_length(v_suggestion) > 2000 then
    raise exception 'invalid_input: suggestion' using errcode = '22023';
  end if;
  if char_length(v_contact) > 200 then
    raise exception 'invalid_input: contact' using errcode = '22023';
  end if;
  if char_length(v_page) > 300 then
    raise exception 'invalid_input: page' using errcode = '22023';
  end if;
  if char_length(v_version) > 60 then
    raise exception 'invalid_input: content_version' using errcode = '22023';
  end if;

  v_hash := private.reporter_hash();
  perform private.rate_limit_hit('report', v_hash, 5, 20, 300);

  -- A token can outlive its account for a short while; only link the report
  -- to an account that still exists.
  select u.id into v_uid from auth.users u where u.id = auth.uid();

  insert into public.error_reports
    (user_id, reporter_hash, family_id, word_key, field, message, suggestion, contact, page, content_version)
  values
    (v_uid, v_hash, v_family, v_word_key, v_field, v_message, v_suggestion, v_contact, v_page, v_version)
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  delete from auth.users u where u.id = v_uid;
end;
$$;

drop function if exists public.is_suspended();

drop function if exists private.require_admin();
drop function if exists private.setting_int(text, integer);
drop function if exists private.jnum(jsonb, numeric);
drop function if exists private.safe_date(text);
drop function if exists private.refresh_user_metrics(uuid, jsonb);
drop function if exists private.retention_sweep();
drop function if exists private.tg_require_active();
drop function if exists private.tg_user_state_metrics();
drop function if exists private.tg_profiles_opt_out();
drop function if exists private.tg_audit_profiles_status();
drop function if exists private.tg_app_settings_guard();
drop function if exists private.tg_audit_app_settings();

-- ---------------------------------------------------------------------------
-- 5. profiles: indexes and columns from 0002 (their checks go with them)
-- ---------------------------------------------------------------------------

drop index if exists public.profiles_created_at_idx;
drop index if exists public.profiles_last_seen_at_idx;
drop index if exists public.profiles_status_idx;
drop index if exists public.profiles_staff_idx;

alter table public.profiles
  drop column if exists avatar_url,
  drop column if exists auth_provider,
  drop column if exists country,
  drop column if exists preferred_language,
  drop column if exists objectives,
  drop column if exists proficiency,
  drop column if exists prior_ielts,
  drop column if exists target_band,
  drop column if exists ielts_module,
  drop column if exists daily_minutes,
  drop column if exists deadline,
  drop column if exists onboarding_completed_at,
  drop column if exists status,
  drop column if exists status_reason,
  drop column if exists status_changed_at,
  drop column if exists status_changed_by,
  drop column if exists analytics_opt_out;

-- Functions replaced with `create or replace` keep their owner and grants, so
-- the privileges are already what 0001 set.

notify pgrst, 'reload schema';
