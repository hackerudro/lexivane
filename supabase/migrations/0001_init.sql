-- Lexivane: accounts, sync, reports, content patches, feature flags, audit log.
--
-- Run in the Supabase SQL editor (as `postgres`) or with `supabase db push`.
-- The script is idempotent: running it again changes nothing and loses nothing.
-- It expects what every Supabase project already has: schema `auth`, table
-- `auth.users`, function `auth.uid()`, and roles `anon`, `authenticated`,
-- `service_role`.
--
-- Conventions
--   * Every table has row-level security switched on. Table grants are the
--     outer wall; policies are the inner wall.
--   * Supabase grants ALL on new objects in `public` to anon/authenticated by
--     default privileges, so each object is revoked first and then granted
--     exactly what its policies need.
--   * Columns the server owns (rev, stamps, authorship, role) are pinned by
--     BEFORE triggers whenever the write comes from an API user (a JWT with a
--     `sub`). SQL run without a JWT (SQL editor, restore) is taken as written.
--   * Errors raised for the client use stable message prefixes:
--       not_authenticated (42501), forbidden (42501), invalid_input: <field>
--       (22023), state_too_large (54000), rate_limited (PT429).

-- ---------------------------------------------------------------------------
-- 0. Private schema (not exposed by the API)
-- ---------------------------------------------------------------------------

create schema if not exists private;
revoke all on schema private from public;
revoke all on schema private from anon, authenticated;

create table if not exists private.settings (
  key        text primary key,
  value      text not null,
  created_at timestamptz not null default now()
);
alter table private.settings enable row level security;
revoke all on table private.settings from public;
revoke all on table private.settings from anon, authenticated;

-- Salt for reporter hashes. Generated once per project and never exposed.
insert into private.settings (key, value)
values (
  'reporter_salt',
  encode(sha256(convert_to(
    gen_random_uuid()::text || gen_random_uuid()::text || clock_timestamp()::text,
    'UTF8')), 'hex')
)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id              uuid primary key references auth.users (id) on delete cascade,
  display_name    text,
  role            text not null default 'learner',
  native_language text,
  created_at      timestamptz not null default now(),
  last_seen_at    timestamptz,
  constraint profiles_role_check check (role in ('learner', 'editor', 'admin')),
  constraint profiles_display_name_len check (display_name is null or char_length(display_name) between 1 and 80),
  constraint profiles_native_language_len check (native_language is null or char_length(native_language) between 1 and 40)
);

create table if not exists public.user_state (
  user_id        uuid primary key references auth.users (id) on delete cascade,
  state          jsonb not null,
  schema_version integer,
  rev            bigint not null default 1,
  updated_at     timestamptz not null default now(),
  device         text,
  -- 4 MB, measured on the text form Postgres gives the jsonb value.
  constraint user_state_size check (octet_length(state::text) <= 4194304),
  constraint user_state_device_len check (device is null or char_length(device) <= 200)
);

create table if not exists public.error_reports (
  id              bigint generated always as identity primary key,
  created_at      timestamptz not null default now(),
  user_id         uuid references auth.users (id) on delete set null,
  reporter_hash   text,
  family_id       text not null,
  word_key        text,
  field           text,
  message         text not null,
  suggestion      text,
  contact         text,
  page            text,
  content_version text,
  status          text not null default 'new',
  resolution      text,
  resolved_by     uuid references auth.users (id) on delete set null,
  resolved_at     timestamptz,
  constraint error_reports_status_check check (status in ('new', 'triaged', 'accepted', 'rejected', 'fixed')),
  constraint error_reports_family_id_len check (char_length(family_id) between 1 and 120),
  constraint error_reports_word_key_len check (word_key is null or char_length(word_key) <= 160),
  constraint error_reports_field_len check (field is null or char_length(field) <= 60),
  constraint error_reports_message_len check (char_length(message) between 1 and 2000),
  constraint error_reports_suggestion_len check (suggestion is null or char_length(suggestion) <= 2000),
  constraint error_reports_contact_len check (contact is null or char_length(contact) <= 200),
  constraint error_reports_page_len check (page is null or char_length(page) <= 300),
  constraint error_reports_content_version_len check (content_version is null or char_length(content_version) <= 60),
  constraint error_reports_resolution_len check (resolution is null or char_length(resolution) <= 2000)
);

create table if not exists public.contact_messages (
  id            bigint generated always as identity primary key,
  created_at    timestamptz not null default now(),
  user_id       uuid references auth.users (id) on delete set null,
  reporter_hash text,
  name          text,
  email         text,
  subject       text,
  body          text not null,
  status        text not null default 'new',
  constraint contact_messages_status_check check (status in ('new', 'read', 'archived')),
  constraint contact_messages_name_len check (name is null or char_length(name) <= 120),
  constraint contact_messages_email_len check (email is null or char_length(email) <= 200),
  constraint contact_messages_subject_len check (subject is null or char_length(subject) <= 200),
  constraint contact_messages_body_len check (char_length(body) between 1 and 4000)
);

create table if not exists public.content_patches (
  id           bigint generated always as identity primary key,
  family_id    text not null,
  word_key     text,
  kind         text not null,
  locale       text,
  patch        jsonb not null,
  note         text,
  status       text not null default 'draft',
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  reviewed_by  uuid references auth.users (id) on delete set null,
  reviewed_at  timestamptz,
  published_at timestamptz,
  report_id    bigint references public.error_reports (id) on delete set null,
  constraint content_patches_kind_check check (kind in ('edit', 'translation', 'new_family', 'retire')),
  constraint content_patches_status_check check (status in ('draft', 'in_review', 'approved', 'published', 'rejected')),
  constraint content_patches_family_id_len check (char_length(family_id) between 1 and 120),
  constraint content_patches_word_key_len check (word_key is null or char_length(word_key) <= 160),
  constraint content_patches_locale_len check (locale is null or char_length(locale) <= 35),
  constraint content_patches_note_len check (note is null or char_length(note) <= 2000),
  constraint content_patches_patch_size check (octet_length(patch::text) <= 262144)
);

create table if not exists public.feature_flags (
  key         text primary key,
  enabled     boolean not null default false,
  value       jsonb,
  description text,
  updated_by  uuid references auth.users (id) on delete set null,
  updated_at  timestamptz not null default now(),
  constraint feature_flags_key_len check (char_length(key) between 1 and 100),
  constraint feature_flags_description_len check (description is null or char_length(description) <= 500),
  constraint feature_flags_value_size check (value is null or octet_length(value::text) <= 16384)
);

-- `actor` deliberately has no foreign key: the log is append-only, so a
-- cascading "set null" could never run. It keeps the bare user id.
create table if not exists public.audit_log (
  id        bigint generated always as identity primary key,
  at        timestamptz not null default now(),
  actor     uuid,
  action    text not null,
  entity    text not null,
  entity_id text,
  detail    jsonb
);

-- Internal sliding-window log for rate limiting. One row per accepted
-- submission; `bucket` is a salted hash, never an address or a user id.
create table if not exists public.rate_limits (
  id     bigint generated always as identity primary key,
  action text not null,
  bucket text not null,
  at     timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 2. Indexes (admin lists paginate by keyset or range on these)
-- ---------------------------------------------------------------------------

create index if not exists user_state_updated_at_idx on public.user_state (updated_at);

create index if not exists error_reports_status_created_idx on public.error_reports (status, created_at desc, id desc);
create index if not exists error_reports_created_idx on public.error_reports (created_at desc, id desc);
create index if not exists error_reports_user_idx on public.error_reports (user_id, created_at desc) where user_id is not null;
create index if not exists error_reports_family_idx on public.error_reports (family_id);

create index if not exists contact_messages_status_created_idx on public.contact_messages (status, created_at desc, id desc);

create index if not exists content_patches_status_created_idx on public.content_patches (status, created_at desc, id desc);
create index if not exists content_patches_family_idx on public.content_patches (family_id);
create index if not exists content_patches_created_by_idx on public.content_patches (created_by) where created_by is not null;
create index if not exists content_patches_report_idx on public.content_patches (report_id) where report_id is not null;
create index if not exists content_patches_published_idx on public.content_patches (published_at desc, id desc) where status = 'published';

create index if not exists audit_log_at_idx on public.audit_log (at desc, id desc);
create index if not exists audit_log_entity_idx on public.audit_log (entity, entity_id);

create index if not exists rate_limits_lookup_idx on public.rate_limits (action, bucket, at);
create index if not exists rate_limits_at_idx on public.rate_limits (at);

-- ---------------------------------------------------------------------------
-- 3. Role helpers (used by policies; security definer so that reading
--    `profiles` inside a policy on `profiles` cannot recurse)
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

-- ---------------------------------------------------------------------------
-- 4. Internal helpers (schema `private`; only ever called by definer code)
-- ---------------------------------------------------------------------------

-- Trim surrounding whitespace; empty becomes null.
create or replace function private.clean(p text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select nullif(regexp_replace(p, '^\s+|\s+$', '', 'g'), '');
$$;

-- Salted SHA-256 of who is submitting: the signed-in user id, else the first
-- x-forwarded-for address, else one shared bucket. The raw value is never
-- stored or returned.
create or replace function private.reporter_hash()
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid      uuid := auth.uid();
  v_headers  text;
  v_ip       text;
  v_identity text;
  v_salt     text;
begin
  if v_uid is not null then
    v_identity := 'user:' || v_uid::text;
  else
    begin
      v_headers := nullif(current_setting('request.headers', true), '');
      if v_headers is not null then
        v_ip := lower(btrim(split_part(v_headers::json ->> 'x-forwarded-for', ',', 1)));
      end if;
    exception when others then
      v_ip := null;
    end;
    if v_ip is null or v_ip = '' then
      v_identity := 'unknown';
    else
      v_identity := 'ip:' || left(v_ip, 100);
    end if;
  end if;

  select s.value into v_salt from private.settings s where s.key = 'reporter_salt';
  if v_salt is null then
    raise exception 'reporter salt is missing from private.settings';
  end if;

  return encode(sha256(convert_to(v_salt || '|' || v_identity, 'UTF8')), 'hex');
end;
$$;

-- Count one submission against the limits or raise `rate_limited`.
-- p_per_day and p_global_per_hour may be null (no such limit).
create or replace function private.rate_limit_hit(
  p_action          text,
  p_bucket          text,
  p_per_hour        integer,
  p_per_day         integer,
  p_global_per_hour integer
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_now   timestamptz := clock_timestamp();
  v_count bigint;
begin
  -- One submission of a kind at a time, so two parallel calls cannot both
  -- slip under a limit.
  perform pg_advisory_xact_lock(hashtextextended('lexivane.rate_limit.' || p_action, 0));

  delete from public.rate_limits r where r.at < v_now - interval '25 hours';

  if p_global_per_hour is not null then
    select count(*) into v_count
    from public.rate_limits r
    where r.action = p_action and r.at > v_now - interval '1 hour';
    if v_count >= p_global_per_hour then
      raise exception 'rate_limited' using
        errcode = 'PT429',
        detail = 'global',
        hint = 'The service is receiving too many submissions. Try again later.';
    end if;
  end if;

  select count(*) into v_count
  from public.rate_limits r
  where r.action = p_action and r.bucket = p_bucket and r.at > v_now - interval '1 hour';
  if v_count >= p_per_hour then
    raise exception 'rate_limited' using
      errcode = 'PT429',
      detail = 'hour',
      hint = 'Too many submissions in the last hour. Try again later.';
  end if;

  if p_per_day is not null then
    select count(*) into v_count
    from public.rate_limits r
    where r.action = p_action and r.bucket = p_bucket and r.at > v_now - interval '24 hours';
    if v_count >= p_per_day then
      raise exception 'rate_limited' using
        errcode = 'PT429',
        detail = 'day',
        hint = 'Too many submissions in the last 24 hours. Try again tomorrow.';
    end if;
  end if;

  insert into public.rate_limits (action, bucket, at) values (p_action, p_bucket, v_now);
end;
$$;

create or replace function private.audit(
  p_action    text,
  p_entity    text,
  p_entity_id text,
  p_detail    jsonb
)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  insert into public.audit_log (actor, action, entity, entity_id, detail)
  values (auth.uid(), p_action, p_entity, p_entity_id, p_detail);
$$;

-- ---------------------------------------------------------------------------
-- 5. Trigger functions
-- ---------------------------------------------------------------------------

-- auth.users -> profiles. Must never fail, or sign-up fails with it.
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

-- profiles: nobody but an administrator changes a role.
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

-- user_state: the server owns rev and updated_at.
create or replace function private.tg_user_state_rev()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.rev := 1;
  else
    new.user_id := old.user_id;
    new.rev := old.rev + 1;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- error_reports: staff change status and resolution only; the server stamps
-- who resolved it. (user_id and resolved_by may still become null, which is
-- what the foreign keys do when an account is deleted.)
create or replace function private.tg_error_reports_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return new;
  end if;

  new.created_at := old.created_at;
  new.reporter_hash := old.reporter_hash;
  new.family_id := old.family_id;
  new.word_key := old.word_key;
  new.field := old.field;
  new.message := old.message;
  new.suggestion := old.suggestion;
  new.contact := old.contact;
  new.page := old.page;
  new.content_version := old.content_version;
  if new.user_id is not null then
    new.user_id := old.user_id;
  end if;

  if new.status is distinct from old.status then
    if new.status in ('accepted', 'rejected', 'fixed') then
      new.resolved_by := v_uid;
      new.resolved_at := now();
    else
      new.resolved_by := null;
      new.resolved_at := null;
    end if;
  else
    if new.resolved_by is not null then
      new.resolved_by := old.resolved_by;
    end if;
    new.resolved_at := old.resolved_at;
  end if;

  return new;
end;
$$;

-- contact_messages: administrators change status only.
create or replace function private.tg_contact_messages_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    return new;
  end if;

  new.created_at := old.created_at;
  new.reporter_hash := old.reporter_hash;
  new.name := old.name;
  new.email := old.email;
  new.subject := old.subject;
  new.body := old.body;
  if new.user_id is not null then
    new.user_id := old.user_id;
  end if;
  return new;
end;
$$;

-- content_patches: the server owns authorship and review stamps.
create or replace function private.tg_content_patches_stamp()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.created_by := v_uid;
    new.created_at := now();
    new.reviewed_by := null;
    new.reviewed_at := null;
    new.published_at := null;
    if new.status in ('approved', 'rejected', 'published') then
      new.reviewed_by := v_uid;
      new.reviewed_at := now();
    end if;
    if new.status = 'published' then
      new.published_at := now();
    end if;
    return new;
  end if;

  new.created_at := old.created_at;
  if new.created_by is not null then
    new.created_by := old.created_by;
  end if;

  if new.status is distinct from old.status then
    if new.status in ('approved', 'rejected') then
      new.reviewed_by := v_uid;
      new.reviewed_at := now();
      new.published_at := null;
    elsif new.status = 'published' then
      if old.reviewed_by is null or old.reviewed_at is null then
        new.reviewed_by := v_uid;
        new.reviewed_at := now();
      else
        new.reviewed_by := old.reviewed_by;
        new.reviewed_at := old.reviewed_at;
      end if;
      new.published_at := now();
    else
      new.reviewed_by := null;
      new.reviewed_at := null;
      new.published_at := null;
    end if;
  else
    if new.reviewed_by is not null then
      new.reviewed_by := old.reviewed_by;
    end if;
    new.reviewed_at := old.reviewed_at;
    new.published_at := old.published_at;
  end if;

  return new;
end;
$$;

-- feature_flags: stamp who changed it.
create or replace function private.tg_feature_flags_stamp()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return new;
  end if;

  if tg_op = 'UPDATE'
     and (new.key, new.enabled, new.value, new.description)
         is not distinct from (old.key, old.enabled, old.value, old.description) then
    -- Nothing an administrator controls changed. Keep the stamps, but let
    -- updated_by become null: that is the foreign key clearing it while the
    -- account that last changed the flag is being deleted.
    if new.updated_by is not null then
      new.updated_by := old.updated_by;
    end if;
    new.updated_at := old.updated_at;
    return new;
  end if;

  new.updated_by := v_uid;
  new.updated_at := now();
  return new;
end;
$$;

-- Audit writers (security definer: nobody holds INSERT on audit_log).
create or replace function private.tg_audit_profiles_role()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform private.audit(
    'profile.role', 'profiles', new.id::text,
    jsonb_build_object('from', old.role, 'to', new.role));
  return null;
end;
$$;

create or replace function private.tg_audit_error_reports()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform private.audit(
    'report.status', 'error_reports', new.id::text,
    jsonb_build_object('from', old.status, 'to', new.status, 'family_id', new.family_id));
  return null;
end;
$$;

create or replace function private.tg_audit_content_patches()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    perform private.audit(
      'patch.create', 'content_patches', new.id::text,
      jsonb_build_object('family_id', new.family_id, 'word_key', new.word_key,
                         'kind', new.kind, 'locale', new.locale, 'status', new.status));
  elsif tg_op = 'DELETE' then
    perform private.audit(
      'patch.delete', 'content_patches', old.id::text,
      jsonb_build_object('family_id', old.family_id, 'word_key', old.word_key,
                         'kind', old.kind, 'locale', old.locale, 'status', old.status));
  elsif new.status is distinct from old.status then
    perform private.audit(
      'patch.status', 'content_patches', new.id::text,
      jsonb_build_object('from', old.status, 'to', new.status,
                         'family_id', new.family_id, 'kind', new.kind));
  elsif (new.family_id, new.word_key, new.kind, new.locale, new.patch, new.note, new.report_id)
        is distinct from
        (old.family_id, old.word_key, old.kind, old.locale, old.patch, old.note, old.report_id) then
    perform private.audit(
      'patch.edit', 'content_patches', new.id::text,
      jsonb_build_object('family_id', new.family_id, 'kind', new.kind, 'status', new.status));
  end if;
  return null;
end;
$$;

create or replace function private.tg_audit_feature_flags()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    perform private.audit(
      'flag.create', 'feature_flags', new.key,
      jsonb_build_object('enabled', new.enabled, 'value', new.value));
  elsif tg_op = 'DELETE' then
    perform private.audit(
      'flag.delete', 'feature_flags', old.key,
      jsonb_build_object('enabled', old.enabled, 'value', old.value));
  elsif (new.key, new.enabled, new.value, new.description)
        is distinct from (old.key, old.enabled, old.value, old.description) then
    perform private.audit(
      'flag.update', 'feature_flags', new.key,
      jsonb_build_object(
        'from', jsonb_build_object('key', old.key, 'enabled', old.enabled, 'value', old.value),
        'to', jsonb_build_object('key', new.key, 'enabled', new.enabled, 'value', new.value)));
  end if;
  return null;
end;
$$;

-- audit_log is append-only for everyone, whatever their privileges.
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

-- ---------------------------------------------------------------------------
-- 6. Triggers
-- ---------------------------------------------------------------------------

-- auth.users belongs to Supabase Auth, not to the role running this script.
-- Creating a trigger on it needs only the TRIGGER privilege, but dropping one
-- needs ownership, so the trigger is created once and never dropped here (its
-- function is replaced above, which is enough to change its behaviour).
do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_trigger t
    where t.tgrelid = 'auth.users'::regclass
      and t.tgname = 'lexivane_on_auth_user_created'
  ) then
    create trigger lexivane_on_auth_user_created
      after insert on auth.users
      for each row execute function private.handle_new_user();
  end if;
end;
$$;

drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard
  before update on public.profiles
  for each row execute function private.tg_profiles_guard();

drop trigger if exists profiles_audit_role on public.profiles;
create trigger profiles_audit_role
  after update on public.profiles
  for each row when (old.role is distinct from new.role)
  execute function private.tg_audit_profiles_role();

drop trigger if exists user_state_rev on public.user_state;
create trigger user_state_rev
  before insert or update on public.user_state
  for each row execute function private.tg_user_state_rev();

drop trigger if exists error_reports_guard on public.error_reports;
create trigger error_reports_guard
  before update on public.error_reports
  for each row execute function private.tg_error_reports_guard();

drop trigger if exists error_reports_audit on public.error_reports;
create trigger error_reports_audit
  after update on public.error_reports
  for each row when (old.status is distinct from new.status)
  execute function private.tg_audit_error_reports();

drop trigger if exists contact_messages_guard on public.contact_messages;
create trigger contact_messages_guard
  before update on public.contact_messages
  for each row execute function private.tg_contact_messages_guard();

drop trigger if exists content_patches_stamp on public.content_patches;
create trigger content_patches_stamp
  before insert or update on public.content_patches
  for each row execute function private.tg_content_patches_stamp();

drop trigger if exists content_patches_audit on public.content_patches;
create trigger content_patches_audit
  after insert or update or delete on public.content_patches
  for each row execute function private.tg_audit_content_patches();

drop trigger if exists feature_flags_stamp on public.feature_flags;
create trigger feature_flags_stamp
  before insert or update on public.feature_flags
  for each row execute function private.tg_feature_flags_stamp();

drop trigger if exists feature_flags_audit on public.feature_flags;
create trigger feature_flags_audit
  after insert or update or delete on public.feature_flags
  for each row execute function private.tg_audit_feature_flags();

drop trigger if exists audit_log_no_update_delete on public.audit_log;
create trigger audit_log_no_update_delete
  before update or delete on public.audit_log
  for each row execute function private.tg_audit_log_immutable();

drop trigger if exists audit_log_no_truncate on public.audit_log;
create trigger audit_log_no_truncate
  before truncate on public.audit_log
  for each statement execute function private.tg_audit_log_immutable();

-- Accounts that existed before this migration get a profile too.
insert into public.profiles (id)
select u.id from auth.users u
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 7. RPC functions
-- ---------------------------------------------------------------------------

-- Optimistic-concurrency save of the caller's learning state.
-- Runs with the caller's rights, so the owner-only policies still apply.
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

create or replace function public.submit_contact(
  p_name    text default null,
  p_email   text default null,
  p_subject text default null,
  p_body    text default null
)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name    text := private.clean(p_name);
  v_email   text := private.clean(p_email);
  v_subject text := private.clean(p_subject);
  v_body    text := private.clean(p_body);
  v_uid     uuid;
  v_hash    text;
  v_id      bigint;
begin
  if char_length(v_name) > 120 then
    raise exception 'invalid_input: name' using errcode = '22023';
  end if;
  if char_length(v_email) > 200 or (v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+$') then
    raise exception 'invalid_input: email' using errcode = '22023';
  end if;
  if char_length(v_subject) > 200 then
    raise exception 'invalid_input: subject' using errcode = '22023';
  end if;
  if v_body is null or char_length(v_body) > 4000 then
    raise exception 'invalid_input: body' using errcode = '22023';
  end if;

  v_hash := private.reporter_hash();
  perform private.rate_limit_hit('contact', v_hash, 3, null, 100);

  select u.id into v_uid from auth.users u where u.id = auth.uid();

  insert into public.contact_messages (user_id, reporter_hash, name, email, subject, body)
  values (v_uid, v_hash, v_name, v_email, v_subject, v_body)
  returning id into v_id;

  return v_id;
end;
$$;

-- Deletes the caller's account. Profile and state go with it (cascade);
-- reports and messages stay with user_id = null.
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

-- Aggregate counts for the administration dashboard. No per-user data.
create or replace function public.admin_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'forbidden: administrators only' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'generated_at', now(),
    'accounts', (select count(*) from public.profiles),
    'active_7d', (select count(*) from public.user_state s where s.updated_at >= now() - interval '7 days'),
    'active_30d', (select count(*) from public.user_state s where s.updated_at >= now() - interval '30 days'),
    'reports', (
      select jsonb_object_agg(x.status, (select count(*) from public.error_reports r where r.status = x.status))
      from unnest(array['new', 'triaged', 'accepted', 'rejected', 'fixed']) as x (status)),
    'patches', (
      select jsonb_object_agg(x.status, (select count(*) from public.content_patches c where c.status = x.status))
      from unnest(array['draft', 'in_review', 'approved', 'published', 'rejected']) as x (status)),
    'contact_messages', (
      select jsonb_object_agg(x.status, (select count(*) from public.contact_messages m where m.status = x.status))
      from unnest(array['new', 'read', 'archived']) as x (status))
  );
end;
$$;

create or replace function public.touch_last_seen()
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  update public.profiles p set last_seen_at = now() where p.id = v_uid;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Row-level security
-- ---------------------------------------------------------------------------

alter table public.profiles         enable row level security;
alter table public.user_state       enable row level security;
alter table public.error_reports    enable row level security;
alter table public.contact_messages enable row level security;
alter table public.content_patches  enable row level security;
alter table public.feature_flags    enable row level security;
alter table public.audit_log        enable row level security;
alter table public.rate_limits      enable row level security;

-- profiles ------------------------------------------------------------------
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));

drop policy if exists profiles_select_admin on public.profiles;
create policy profiles_select_admin on public.profiles
  for select to authenticated
  using ((select public.is_admin()));

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists profiles_update_admin on public.profiles;
create policy profiles_update_admin on public.profiles
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- user_state ----------------------------------------------------------------
drop policy if exists user_state_select_own on public.user_state;
create policy user_state_select_own on public.user_state
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists user_state_insert_own on public.user_state;
create policy user_state_insert_own on public.user_state
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists user_state_update_own on public.user_state;
create policy user_state_update_own on public.user_state
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists user_state_delete_own on public.user_state;
create policy user_state_delete_own on public.user_state
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- error_reports (no insert or delete policy: inserts go through submit_report)
drop policy if exists error_reports_select_own on public.error_reports;
create policy error_reports_select_own on public.error_reports
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists error_reports_select_staff on public.error_reports;
create policy error_reports_select_staff on public.error_reports
  for select to authenticated
  using ((select public.is_staff()));

drop policy if exists error_reports_update_staff on public.error_reports;
create policy error_reports_update_staff on public.error_reports
  for update to authenticated
  using ((select public.is_staff()))
  with check ((select public.is_staff()));

-- contact_messages (inserts go through submit_contact) ------------------------
drop policy if exists contact_messages_select_admin on public.contact_messages;
create policy contact_messages_select_admin on public.contact_messages
  for select to authenticated
  using ((select public.is_admin()));

drop policy if exists contact_messages_update_admin on public.contact_messages;
create policy contact_messages_update_admin on public.contact_messages
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- content_patches -----------------------------------------------------------
drop policy if exists content_patches_select_published on public.content_patches;
create policy content_patches_select_published on public.content_patches
  for select to anon, authenticated
  using (status = 'published');

drop policy if exists content_patches_select_staff on public.content_patches;
create policy content_patches_select_staff on public.content_patches
  for select to authenticated
  using ((select public.is_staff()));

drop policy if exists content_patches_insert_staff on public.content_patches;
create policy content_patches_insert_staff on public.content_patches
  for insert to authenticated
  with check (
    (select public.is_admin())
    or (
      (select public.is_staff())
      and created_by = (select auth.uid())
      and status in ('draft', 'in_review')
    )
  );

drop policy if exists content_patches_update_own_draft on public.content_patches;
create policy content_patches_update_own_draft on public.content_patches
  for update to authenticated
  using (
    (select public.is_staff())
    and created_by = (select auth.uid())
    and status = 'draft'
  )
  with check (
    (select public.is_staff())
    and created_by = (select auth.uid())
    and status in ('draft', 'in_review')
  );

drop policy if exists content_patches_update_admin on public.content_patches;
create policy content_patches_update_admin on public.content_patches
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists content_patches_delete_admin on public.content_patches;
create policy content_patches_delete_admin on public.content_patches
  for delete to authenticated
  using ((select public.is_admin()));

-- feature_flags -------------------------------------------------------------
drop policy if exists feature_flags_select_all on public.feature_flags;
create policy feature_flags_select_all on public.feature_flags
  for select to anon, authenticated
  using (true);

drop policy if exists feature_flags_insert_admin on public.feature_flags;
create policy feature_flags_insert_admin on public.feature_flags
  for insert to authenticated
  with check ((select public.is_admin()));

drop policy if exists feature_flags_update_admin on public.feature_flags;
create policy feature_flags_update_admin on public.feature_flags
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists feature_flags_delete_admin on public.feature_flags;
create policy feature_flags_delete_admin on public.feature_flags
  for delete to authenticated
  using ((select public.is_admin()));

-- audit_log (read only; no insert, update or delete policy) -------------------
drop policy if exists audit_log_select_staff on public.audit_log;
create policy audit_log_select_staff on public.audit_log
  for select to authenticated
  using ((select public.is_staff()));

-- rate_limits: no policies at all.

-- ---------------------------------------------------------------------------
-- 9. Grants: revoke everything, then grant what the policies need
-- ---------------------------------------------------------------------------

revoke all on table
  public.profiles, public.user_state, public.error_reports, public.contact_messages,
  public.content_patches, public.feature_flags, public.audit_log, public.rate_limits
from public;
revoke all on table
  public.profiles, public.user_state, public.error_reports, public.contact_messages,
  public.content_patches, public.feature_flags, public.audit_log, public.rate_limits
from anon, authenticated;

grant usage on schema public to anon, authenticated, service_role;

grant select, update                 on table public.profiles         to authenticated;
grant select, insert, update, delete on table public.user_state       to authenticated;
grant select, update                 on table public.error_reports    to authenticated;
grant select, update                 on table public.contact_messages to authenticated;
grant select                         on table public.content_patches  to anon;
grant select, insert, update, delete on table public.content_patches  to authenticated;
grant select                         on table public.feature_flags    to anon;
grant select, insert, update, delete on table public.feature_flags    to authenticated;
grant select                         on table public.audit_log        to authenticated;

-- service_role is for operator scripts only; the frontend never holds it.
grant all on table
  public.profiles, public.user_state, public.error_reports, public.contact_messages,
  public.content_patches, public.feature_flags, public.audit_log, public.rate_limits
to service_role;

revoke all on function public.is_admin() from public;
revoke all on function public.is_staff() from public;
revoke all on function public.save_state(jsonb, bigint, integer, text) from public;
revoke all on function public.submit_report(text, text, text, text, text, text, text, text) from public;
revoke all on function public.submit_contact(text, text, text, text) from public;
revoke all on function public.delete_my_account() from public;
revoke all on function public.admin_stats() from public;
revoke all on function public.touch_last_seen() from public;

revoke all on function public.is_admin() from anon, authenticated;
revoke all on function public.is_staff() from anon, authenticated;
revoke all on function public.save_state(jsonb, bigint, integer, text) from anon, authenticated;
revoke all on function public.submit_report(text, text, text, text, text, text, text, text) from anon, authenticated;
revoke all on function public.submit_contact(text, text, text, text) from anon, authenticated;
revoke all on function public.delete_my_account() from anon, authenticated;
revoke all on function public.admin_stats() from anon, authenticated;
revoke all on function public.touch_last_seen() from anon, authenticated;

grant execute on function public.is_admin() to authenticated, service_role;
grant execute on function public.is_staff() to authenticated, service_role;
grant execute on function public.save_state(jsonb, bigint, integer, text) to authenticated;
grant execute on function public.submit_report(text, text, text, text, text, text, text, text) to anon, authenticated;
grant execute on function public.submit_contact(text, text, text, text) to anon, authenticated;
grant execute on function public.delete_my_account() to authenticated;
grant execute on function public.admin_stats() to authenticated;
grant execute on function public.touch_last_seen() to authenticated;

-- Internal functions: callable by their owner only.
revoke all on all functions in schema private from public;
revoke all on all functions in schema private from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 10. Comments
-- ---------------------------------------------------------------------------

comment on table public.profiles is 'One row per account. role is learner, editor or admin; only an administrator changes it.';
comment on table public.user_state is 'One synced copy of a learner''s state per account. Owner-only. Write through save_state().';
comment on table public.error_reports is 'Content error reports. Inserted only by submit_report().';
comment on table public.contact_messages is 'Contact form messages. Inserted only by submit_contact(); administrators read them.';
comment on table public.content_patches is 'Editorial corrections. Rows with status published are public, including note and authorship columns.';
comment on table public.feature_flags is 'Public feature switches. Readable by everyone: never put a secret in value.';
comment on table public.audit_log is 'Append-only log written by triggers. Updates, deletes and truncates raise.';
comment on table public.rate_limits is 'Internal sliding-window log for submit_report() and submit_contact(). No API access.';

-- Ask PostgREST to pick up the new tables and functions straight away.
notify pgrst, 'reload schema';
