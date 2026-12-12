-- Lexivane: OAuth profiles, suspension, presence, activity aggregates,
-- learning metrics, application settings and the administration functions.
--
-- Builds on 0001_init.sql (run that first). Run in the Supabase SQL editor
-- (as `postgres`) or with `supabase db push`. Like 0001 the script is
-- idempotent: running it again changes nothing and loses nothing.
--
-- Conventions (the same as 0001)
--   * Row-level security on every table; table grants are the outer wall.
--   * Everything is revoked from the API roles first, then granted back.
--   * Writes made without a JWT (SQL editor, restore) are taken as written.
--   * Stable error prefixes: not_authenticated (42501), forbidden: ... (42501),
--     invalid_input: <field> (22023), rate_limited (PT429).
--
-- What this script replaces from 0001 (the undo script puts 0001's versions
-- back): is_admin(), is_staff(), save_state(), submit_report(),
-- delete_my_account(), private.handle_new_user(), private.tg_profiles_guard(),
-- private.tg_audit_log_immutable(), and the policies profiles_update_own,
-- user_state_insert_own and user_state_update_own.

-- ---------------------------------------------------------------------------
-- 1. profiles: new columns and their checks
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column if not exists avatar_url              text,
  add column if not exists auth_provider           text,
  add column if not exists country                 text,
  add column if not exists preferred_language      text,
  add column if not exists objectives              text[],
  add column if not exists proficiency             text,
  add column if not exists prior_ielts             numeric(2,1),
  add column if not exists target_band             numeric(2,1),
  add column if not exists ielts_module            text,
  add column if not exists daily_minutes           integer,
  add column if not exists deadline                date,
  add column if not exists onboarding_completed_at timestamptz,
  add column if not exists status                  text not null default 'active',
  add column if not exists status_reason           text,
  add column if not exists status_changed_at       timestamptz,
  add column if not exists status_changed_by       uuid references auth.users (id) on delete set null,
  add column if not exists analytics_opt_out       boolean not null default false;

-- `add constraint` has no "if not exists", so each check is added only when
-- it is missing.
do $$
declare
  c record;
begin
  for c in
    select * from (values
      ('profiles_avatar_url_check',
       $c$avatar_url is null or (char_length(avatar_url) <= 500 and avatar_url ~ '^https://[^\s"<>\\]+$')$c$),
      ('profiles_auth_provider_len',
       $c$auth_provider is null or char_length(auth_provider) between 1 and 40$c$),
      ('profiles_country_check',
       $c$country is null or country ~ '^[A-Z]{2}$'$c$),
      ('profiles_preferred_language_len',
       $c$preferred_language is null or char_length(preferred_language) between 1 and 35$c$),
      ('profiles_objectives_check',
       $c$objectives is null or (
            cardinality(objectives) <= 12
            and objectives <@ array[
              'ielts-academic', 'ielts-general', 'toefl', 'everyday', 'speaking', 'professional',
              'academic-writing', 'business', 'vocabulary', 'study-abroad', 'interviews', 'general'
            ]::text[])$c$),
      ('profiles_proficiency_check',
       $c$proficiency is null or proficiency in ('beginner', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'unsure')$c$),
      ('profiles_prior_ielts_check',
       $c$prior_ielts is null or (prior_ielts between 0 and 9 and prior_ielts * 2 = trunc(prior_ielts * 2))$c$),
      ('profiles_target_band_check',
       $c$target_band is null or (target_band between 5 and 9 and target_band * 2 = trunc(target_band * 2))$c$),
      ('profiles_ielts_module_check',
       $c$ielts_module is null or ielts_module in ('academic', 'general')$c$),
      ('profiles_daily_minutes_check',
       $c$daily_minutes is null or daily_minutes between 5 and 240$c$),
      ('profiles_status_check',
       $c$status in ('active', 'suspended')$c$),
      ('profiles_status_reason_len',
       $c$status_reason is null or char_length(status_reason) between 1 and 500$c$)
    ) as t (name, def)
  loop
    if not exists (
      select 1 from pg_catalog.pg_constraint k
      where k.conrelid = 'public.profiles'::regclass and k.conname = c.name
    ) then
      execute format('alter table public.profiles add constraint %I check (%s)', c.name, c.def);
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. New tables
-- ---------------------------------------------------------------------------

-- One row per browser session that sends the heartbeat. No address, no user
-- agent. `ended_at` is set by end_session() and cleared by the next heartbeat.
create table if not exists public.presence (
  session_id   uuid primary key,
  user_id      uuid references auth.users (id) on delete cascade,
  started_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  ended_at     timestamptz
);

-- Which accounts were seen on which UTC day (for DAU, WAU, MAU, retention).
create table if not exists public.user_activity_days (
  user_id uuid not null references auth.users (id) on delete cascade,
  day     date not null,
  primary key (user_id, day)
);

-- Counters only. Guests are counted as sessions, never as people.
create table if not exists public.activity_daily (
  day            date primary key,
  guest_sessions integer not null default 0,
  user_sessions  integer not null default 0,
  constraint activity_daily_counts_check check (guest_sessions >= 0 and user_sessions >= 0)
);

create table if not exists public.activity_hourly (
  day      date not null,
  hour     smallint not null,
  sessions integer not null default 0,
  primary key (day, hour),
  constraint activity_hourly_hour_check check (hour between 0 and 23),
  constraint activity_hourly_sessions_check check (sessions >= 0)
);

-- Totals worked out by the server from the synced state. One row per account.
create table if not exists public.user_metrics (
  user_id         uuid primary key references auth.users (id) on delete cascade,
  updated_at      timestamptz not null default now(),
  sessions        bigint not null default 0,
  minutes         bigint not null default 0,
  exercises       bigint not null default 0,
  exercises_ok    bigint not null default 0,
  reviews         bigint not null default 0,
  reviews_ok      bigint not null default 0,
  families_started integer not null default 0,
  words_started   integer not null default 0,
  words_mastered  integer not null default 0,
  active_days     integer not null default 0,
  last_activity   date
);

create table if not exists public.app_settings (
  key        text primary key,
  value      jsonb,
  public     boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  constraint app_settings_key_len check (char_length(key) between 1 and 100),
  constraint app_settings_value_size check (value is null or octet_length(value::text) <= 16384)
);

-- ---------------------------------------------------------------------------
-- 3. Indexes
-- ---------------------------------------------------------------------------

create index if not exists profiles_created_at_idx on public.profiles (created_at desc, id);
create index if not exists profiles_last_seen_at_idx on public.profiles (last_seen_at desc nulls last, id);
create index if not exists profiles_status_idx on public.profiles (status);
create index if not exists profiles_staff_idx on public.profiles (role) where role <> 'learner';

create index if not exists presence_last_seen_at_idx on public.presence (last_seen_at);
create index if not exists presence_user_idx on public.presence (user_id) where user_id is not null;

create index if not exists user_activity_days_day_idx on public.user_activity_days (day);

-- ---------------------------------------------------------------------------
-- 4. Role and status helpers
-- ---------------------------------------------------------------------------

-- A suspended account has no staff powers.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin' and p.status = 'active'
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
    where p.id = auth.uid() and p.role in ('editor', 'admin') and p.status = 'active'
  );
$$;

create or replace function public.is_suspended()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.status = 'suspended'
  );
$$;

-- ---------------------------------------------------------------------------
-- 5. Internal helpers (schema `private`)
-- ---------------------------------------------------------------------------

create or replace function private.require_admin()
returns void
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'forbidden: administrators only' using errcode = '42501';
  end if;
end;
$$;

-- An integer setting, or the default when the row is missing, null or not a
-- number.
create or replace function private.setting_int(p_key text, p_default integer)
returns integer
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v jsonb;
begin
  select s.value into v from public.app_settings s where s.key = p_key;
  if not found or v is null or jsonb_typeof(v) <> 'number' then
    return p_default;
  end if;
  return trunc(least(greatest((v #>> '{}')::numeric, -2000000000), 2000000000))::integer;
exception when others then
  return p_default;
end;
$$;

-- A JSON number clamped to 0..p_max; anything else counts as 0.
create or replace function private.jnum(p jsonb, p_max numeric)
returns numeric
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when jsonb_typeof(p) = 'number' then least(greatest((p #>> '{}')::numeric, 0), p_max)
    else 0::numeric
  end;
$$;

-- 'YYYY-MM-DD' to a date; null when it is not one.
create or replace function private.safe_date(p text)
returns date
language plpgsql
immutable
set search_path = public, pg_temp
as $$
begin
  if p is null or p !~ '^\d{4}-\d{2}-\d{2}$' then
    return null;
  end if;
  return p::date;
exception when others then
  return null;
end;
$$;

-- Recomputes one account's user_metrics row from a learning state. Raises on
-- a state it cannot read; the caller decides what to do with that.
--   state.log['YYYY-MM-DD'] = { reviews, correct, newFam, newWords, ex, exOk,
--                               mastered, sessions, minutes }  (any may be missing)
--   state.words['word|pos'] = { stage, ok, bad, prod, ... }
--   state.families[id]      = { introduced, known }
-- Values are clamped per day so that one edited state cannot distort the
-- totals without limit. The client stays the authority on a learner's own
-- numbers; these are an aggregate estimate.
create or replace function private.refresh_user_metrics(p_user uuid, p_state jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_opt_out  boolean;
  v_log      jsonb;
  v_words    jsonb;
  v_families jsonb;
  v_tomorrow date := (now() at time zone 'utc')::date + 1;
  v_sessions bigint;
  v_minutes  bigint;
  v_ex       bigint;
  v_ex_ok    bigint;
  v_rev      bigint;
  v_rev_ok   bigint;
  v_days     integer;
  v_last     date;
  v_started  integer;
  v_mastered integer;
  v_fams     integer;
begin
  select p.analytics_opt_out into v_opt_out from public.profiles p where p.id = p_user;
  if not found then
    return;
  end if;
  if v_opt_out then
    delete from public.user_metrics m where m.user_id = p_user;
    return;
  end if;

  if p_state is null or jsonb_typeof(p_state) <> 'object' then
    raise exception 'malformed state';
  end if;

  v_log := p_state -> 'log';
  v_words := p_state -> 'words';
  v_families := p_state -> 'families';
  if v_log is null or jsonb_typeof(v_log) = 'null' then v_log := '{}'::jsonb; end if;
  if v_words is null or jsonb_typeof(v_words) = 'null' then v_words := '{}'::jsonb; end if;
  if v_families is null or jsonb_typeof(v_families) = 'null' then v_families := '{}'::jsonb; end if;
  if jsonb_typeof(v_log) <> 'object'
     or jsonb_typeof(v_words) <> 'object'
     or jsonb_typeof(v_families) <> 'object' then
    raise exception 'malformed state';
  end if;

  -- The clamps are written out rather than calling private.jnum(): a call
  -- per field per day is what made this slow.
  select
    coalesce(sum(trunc(x.sessions)), 0)::bigint,
    coalesce(sum(trunc(x.minutes)), 0)::bigint,
    coalesce(sum(trunc(x.ex)), 0)::bigint,
    coalesce(sum(least(trunc(x.ex_ok), trunc(x.ex))), 0)::bigint,
    coalesce(sum(trunc(x.reviews)), 0)::bigint,
    coalesce(sum(least(trunc(x.correct), trunc(x.reviews))), 0)::bigint,
    (count(*) filter (where x.sessions + x.minutes + x.ex + x.reviews + x.other > 0))::integer,
    max(x.day) filter (where x.sessions + x.minutes + x.ex + x.reviews + x.other > 0)
  into v_sessions, v_minutes, v_ex, v_ex_ok, v_rev, v_rev_ok, v_days, v_last
  from (
    select
      private.safe_date(d.key) as day,
      case when jsonb_typeof(d.value -> 'sessions') = 'number'
          then least(greatest((d.value ->> 'sessions')::numeric, 0), 500) else 0 end as sessions,
      case when jsonb_typeof(d.value -> 'minutes') = 'number'
          then least(greatest((d.value ->> 'minutes')::numeric, 0), 1440) else 0 end as minutes,
      case when jsonb_typeof(d.value -> 'ex') = 'number'
          then least(greatest((d.value ->> 'ex')::numeric, 0), 20000) else 0 end as ex,
      case when jsonb_typeof(d.value -> 'exOk') = 'number'
          then least(greatest((d.value ->> 'exOk')::numeric, 0), 20000) else 0 end as ex_ok,
      case when jsonb_typeof(d.value -> 'reviews') = 'number'
          then least(greatest((d.value ->> 'reviews')::numeric, 0), 20000) else 0 end as reviews,
      case when jsonb_typeof(d.value -> 'correct') = 'number'
          then least(greatest((d.value ->> 'correct')::numeric, 0), 20000) else 0 end as correct,
      case when jsonb_typeof(d.value -> 'newFam') = 'number'
          then least(greatest((d.value ->> 'newFam')::numeric, 0), 1) else 0 end
        + case when jsonb_typeof(d.value -> 'newWords') = 'number'
          then least(greatest((d.value ->> 'newWords')::numeric, 0), 1) else 0 end
        + case when jsonb_typeof(d.value -> 'mastered') = 'number'
          then least(greatest((d.value ->> 'mastered')::numeric, 0), 1) else 0 end as other
    from jsonb_each(v_log) as d (key, value)
    where jsonb_typeof(d.value) = 'object'
      and d.key ~ '^\d{4}-\d{2}-\d{2}$'
  ) x
  where x.day is not null and x.day between date '2000-01-01' and v_tomorrow;

  -- Mirrors isMastered() in src/lib/srs.js: the 30-day step reached, at least
  -- four correct answers, 80% accuracy, production score of 50 or more.
  select
    count(*)::integer,
    (count(*) filter (
      where c.stage >= 5 and c.ok >= 4 and c.ok >= 0.8 * (c.ok + c.bad) and c.prod >= 50
    ))::integer
  into v_started, v_mastered
  from (
    -- Written out rather than calling private.jnum(): this runs once per
    -- word on every save.
    select
      case when jsonb_typeof(w.value -> 'stage') = 'number'
        then least(greatest((w.value ->> 'stage')::numeric, 0), 1000) else 0 end as stage,
      case when jsonb_typeof(w.value -> 'ok') = 'number'
        then least(greatest((w.value ->> 'ok')::numeric, 0), 1000000) else 0 end as ok,
      case when jsonb_typeof(w.value -> 'bad') = 'number'
        then least(greatest((w.value ->> 'bad')::numeric, 0), 1000000) else 0 end as bad,
      case when jsonb_typeof(w.value -> 'prod') = 'number'
        then least(greatest((w.value ->> 'prod')::numeric, 0), 100) else 0 end as prod
    from jsonb_each(v_words) as w (key, value)
    where jsonb_typeof(w.value) = 'object'
  ) c;

  select count(*)::integer into v_fams from jsonb_object_keys(v_families);

  insert into public.user_metrics as m
    (user_id, updated_at, sessions, minutes, exercises, exercises_ok, reviews, reviews_ok,
     families_started, words_started, words_mastered, active_days, last_activity)
  values
    (p_user, now(), v_sessions, v_minutes, v_ex, v_ex_ok, v_rev, v_rev_ok,
     v_fams, v_started, v_mastered, v_days, v_last)
  on conflict (user_id) do update
  set updated_at = excluded.updated_at,
      sessions = excluded.sessions,
      minutes = excluded.minutes,
      exercises = excluded.exercises,
      exercises_ok = excluded.exercises_ok,
      reviews = excluded.reviews,
      reviews_ok = excluded.reviews_ok,
      families_started = excluded.families_started,
      words_started = excluded.words_started,
      words_mastered = excluded.words_mastered,
      active_days = excluded.active_days,
      last_activity = excluded.last_activity;
end;
$$;

-- Deletes presence rows and activity aggregates that are older than the
-- settings allow. Used by heartbeat() now and then and by admin_run_retention().
create or replace function private.retention_sweep()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_today         date := (now() at time zone 'utc')::date;
  v_presence_days integer := greatest(coalesce(private.setting_int('presence_retention_days', 2), 2), 1);
  v_activity_days integer := greatest(coalesce(private.setting_int('activity_retention_days', 400), 400), 30);
  v_presence      bigint;
  v_user_days     bigint;
  v_daily         bigint;
  v_hourly        bigint;
begin
  delete from public.presence s
  where s.last_seen_at < now() - make_interval(days => v_presence_days);
  get diagnostics v_presence = row_count;

  delete from public.user_activity_days a where a.day < v_today - v_activity_days;
  get diagnostics v_user_days = row_count;

  delete from public.activity_daily d where d.day < v_today - v_activity_days;
  get diagnostics v_daily = row_count;

  delete from public.activity_hourly h where h.day < v_today - v_activity_days;
  get diagnostics v_hourly = row_count;

  return jsonb_build_object(
    'presence', v_presence,
    'user_activity_days', v_user_days,
    'activity_daily', v_daily,
    'activity_hourly', v_hourly);
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Trigger functions
-- ---------------------------------------------------------------------------

-- auth.users -> profiles. Must never fail, or sign-in fails with it.
-- Reads what the OAuth provider sent: full_name or name, avatar_url or
-- picture, and the provider name from the app metadata. The email address is
-- not copied.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_meta     jsonb;
  v_name     text;
  v_avatar   text;
  v_provider text;
begin
  begin
    v_meta := new.raw_user_meta_data;
    if v_meta is not null and jsonb_typeof(v_meta) = 'object' then
      v_name := left(coalesce(
        private.clean(v_meta ->> 'full_name'),
        private.clean(v_meta ->> 'name'),
        private.clean(v_meta ->> 'display_name')), 80);
      v_avatar := coalesce(
        private.clean(v_meta ->> 'avatar_url'),
        private.clean(v_meta ->> 'picture'));
      if v_avatar is not null
         and (char_length(v_avatar) > 500 or v_avatar !~ '^https://[^\s"<>\\]+$') then
        v_avatar := null;
      end if;
    end if;
    -- to_jsonb() so that a missing column is null rather than an error.
    v_provider := left(lower(private.clean(to_jsonb(new) #>> '{raw_app_meta_data,provider}')), 40);

    insert into public.profiles (id, display_name, avatar_url, auth_provider)
    values (new.id, v_name, v_avatar, v_provider)
    on conflict (id) do nothing;
  exception when others then
    -- Whatever the metadata looked like, the account still gets a profile.
    begin
      insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
    exception when others then
      null;
    end;
  end;
  return new;
end;
$$;

-- profiles: what an API user may change on a row.
--   everyone:  never id, created_at or auth_provider
--   the owner: not role, not status*, onboarding_completed_at once only;
--              nothing at all while suspended
--   an admin:  role and status of others (never the last administrator's,
--              never their own suspension), but not another person's
--              analytics choice
-- Roles that bypass row-level security (the SQL editor's `postgres`,
-- `service_role`, and the security-definer functions in this file, which run
-- as the owner) are taken as written. That is how the first administrator is
-- made and how admin_set_role() and admin_set_status() write.
create or replace function private.tg_profiles_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_uid     uuid := auth.uid();
  v_trusted boolean;
  v_owner   boolean;
  v_admin   boolean;
begin
  if v_uid is not null then
    new.id := old.id;
    new.created_at := old.created_at;
  end if;

  -- Trusted: a superuser, a role that bypasses row-level security, or the
  -- role that owns this table (so nothing here depends on which attributes
  -- the hosting service gives its `postgres` role).
  select (r.rolsuper or r.rolbypassrls or exists (
           select 1 from pg_catalog.pg_class c where c.oid = tg_relid and c.relowner = r.oid))
  into v_trusted
  from pg_catalog.pg_roles r
  where r.rolname = current_user;
  if coalesce(v_trusted, false) then
    return new;
  end if;

  v_owner := v_uid is not null and v_uid = old.id;
  if v_owner and old.status = 'suspended' then
    raise exception 'forbidden: suspended' using errcode = '42501';
  end if;

  v_admin := public.is_admin();

  if new.role is distinct from old.role then
    if not v_admin then
      raise exception 'forbidden: only an administrator can change a role'
        using errcode = '42501';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('lexivane.staff', 0));
    if old.role = 'admin' and old.status = 'active' and not exists (
      select 1 from public.profiles p
      where p.role = 'admin' and p.status = 'active' and p.id <> old.id
    ) then
      raise exception 'forbidden: last administrator' using errcode = '42501';
    end if;
  end if;

  if new.status is distinct from old.status then
    if not v_admin then
      raise exception 'forbidden: only an administrator can change a status'
        using errcode = '42501';
    end if;
    if new.status = 'suspended' then
      if v_owner then
        raise exception 'forbidden: cannot suspend yourself' using errcode = '42501';
      end if;
      perform pg_advisory_xact_lock(hashtextextended('lexivane.staff', 0));
      if old.role = 'admin' and not exists (
        select 1 from public.profiles p
        where p.role = 'admin' and p.status = 'active' and p.id <> old.id
      ) then
        raise exception 'forbidden: last administrator' using errcode = '42501';
      end if;
    end if;
    new.status_changed_at := now();
    new.status_changed_by := v_uid;
  else
    if not v_admin then
      new.status_reason := old.status_reason;
    end if;
    new.status_changed_at := old.status_changed_at;
    -- May still become null: the foreign key clears it when the
    -- administrator who set it deletes their account.
    if new.status_changed_by is not null then
      new.status_changed_by := old.status_changed_by;
    end if;
  end if;

  new.auth_provider := old.auth_provider;

  if old.onboarding_completed_at is not null or not v_owner then
    new.onboarding_completed_at := old.onboarding_completed_at;
  elsif new.onboarding_completed_at is not null then
    new.onboarding_completed_at := least(new.onboarding_completed_at, now());
  end if;

  if not v_owner then
    new.analytics_opt_out := old.analytics_opt_out;
  end if;

  return new;
end;
$$;

-- user_state: a suspended account cannot write its own rows directly.
-- (Deleting the whole account still works: that cascade runs as the owner.)
create or replace function private.tg_require_active()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_trusted boolean;
begin
  if auth.uid() is not null and public.is_suspended() then
    select (r.rolsuper or r.rolbypassrls or exists (
             select 1 from pg_catalog.pg_class c where c.oid = tg_relid and c.relowner = r.oid))
    into v_trusted
    from pg_catalog.pg_roles r
    where r.rolname = current_user;
    if not coalesce(v_trusted, false) then
      raise exception 'forbidden: suspended' using errcode = '42501';
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

-- user_state -> user_metrics. Runs inside the same statement as the save.
-- A state the server cannot read never makes the save fail: the metrics from
-- the last readable state are kept.
create or replace function private.tg_user_state_metrics()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    delete from public.user_metrics m where m.user_id = old.user_id;
    return null;
  end if;
  begin
    perform private.refresh_user_metrics(new.user_id, new.state);
  exception when others then
    null;
  end;
  return null;
end;
$$;

-- profiles.analytics_opt_out: opting out removes what was collected about
-- the account; opting back in rebuilds the metrics from the saved state.
create or replace function private.tg_profiles_opt_out()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_state jsonb;
begin
  if new.analytics_opt_out then
    delete from public.presence s where s.user_id = new.id;
    delete from public.user_activity_days a where a.user_id = new.id;
    delete from public.user_metrics m where m.user_id = new.id;
  else
    begin
      select s.state into v_state from public.user_state s where s.user_id = new.id;
      if found then
        perform private.refresh_user_metrics(new.id, v_state);
      end if;
    exception when others then
      null;
    end;
  end if;
  return null;
end;
$$;

create or replace function private.tg_audit_profiles_status()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- The reason stays on the profile; editors can read the log.
  perform private.audit(
    'profile.status', 'profiles', new.id::text,
    jsonb_build_object('from', old.status, 'to', new.status));
  return null;
end;
$$;

-- app_settings: check the known keys, stamp who changed the row.
create or replace function private.tg_app_settings_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_num numeric;
  v_min numeric;
  v_max numeric;
  v_nullable boolean := false;
begin
  if new.value is not null and jsonb_typeof(new.value) = 'null' then
    new.value := null;
  end if;

  if new.key in ('presence_interval_seconds', 'presence_window_seconds', 'presence_retention_days',
                 'activity_retention_days', 'audit_retention_days') then
    case new.key
      when 'presence_interval_seconds' then v_min := 15; v_max := 3600;
      when 'presence_window_seconds' then v_min := 60; v_max := 86400;
      when 'presence_retention_days' then v_min := 1; v_max := 90;
      when 'activity_retention_days' then v_min := 30; v_max := 3650;
      else v_min := 30; v_max := 3650; v_nullable := true;
    end case;
    if new.value is null then
      if not v_nullable then
        raise exception 'invalid_input: value' using errcode = '22023';
      end if;
    else
      if jsonb_typeof(new.value) <> 'number' then
        raise exception 'invalid_input: value' using errcode = '22023';
      end if;
      v_num := (new.value #>> '{}')::numeric;
      if v_num <> trunc(v_num) or v_num < v_min or v_num > v_max then
        raise exception 'invalid_input: value' using errcode = '22023',
          detail = format('%s must be a whole number from %s to %s.', new.key, v_min, v_max);
      end if;
    end if;
  end if;

  if v_uid is null then
    return new;
  end if;

  if tg_op = 'UPDATE'
     and (new.key, new.value, new.public) is not distinct from (old.key, old.value, old.public) then
    -- Nothing an administrator controls changed. updated_by may still become
    -- null: that is the foreign key clearing it when the account is deleted.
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

create or replace function private.tg_audit_app_settings()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    perform private.audit(
      'setting.create', 'app_settings', new.key,
      jsonb_build_object('value', new.value, 'public', new.public));
  elsif tg_op = 'DELETE' then
    perform private.audit(
      'setting.delete', 'app_settings', old.key,
      jsonb_build_object('value', old.value, 'public', old.public));
  elsif (new.key, new.value, new.public) is distinct from (old.key, old.value, old.public) then
    perform private.audit(
      'setting.update', 'app_settings', new.key,
      jsonb_build_object(
        'from', jsonb_build_object('key', old.key, 'value', old.value, 'public', old.public),
        'to', jsonb_build_object('key', new.key, 'value', new.value, 'public', new.public)));
  end if;
  return null;
end;
$$;

-- audit_log stays append-only for everyone. The one exception is the
-- retention run: admin_run_retention() (running as the table owner) sets a
-- transaction-local flag, and even then only rows older than 30 days go.
create or replace function private.tg_audit_log_immutable()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' and tg_level = 'ROW' then
    if current_setting('lexivane.audit_retention', true) = 'on' then
      if old.at < now() - interval '30 days' and exists (
        select 1 from pg_catalog.pg_class c
        where c.oid = tg_relid and pg_catalog.pg_get_userbyid(c.relowner) = current_user
      ) then
        return old;
      end if;
    end if;
  end if;
  raise exception 'audit_log is append-only: % is not allowed', lower(tg_op)
    using errcode = '42501';
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Seeds, then triggers (the seeds are not written to the audit log)
-- ---------------------------------------------------------------------------

insert into public.app_settings (key, value, public) values
  ('presence_interval_seconds', '60'::jsonb, true),
  ('presence_window_seconds', '300'::jsonb, true),
  ('presence_retention_days', '2'::jsonb, false),
  ('activity_retention_days', '400'::jsonb, false),
  ('audit_retention_days', null, false)
on conflict (key) do nothing;

drop trigger if exists profiles_audit_status on public.profiles;
create trigger profiles_audit_status
  after update on public.profiles
  for each row when (old.status is distinct from new.status)
  execute function private.tg_audit_profiles_status();

drop trigger if exists profiles_opt_out on public.profiles;
create trigger profiles_opt_out
  after update on public.profiles
  for each row when (old.analytics_opt_out is distinct from new.analytics_opt_out)
  execute function private.tg_profiles_opt_out();

drop trigger if exists user_state_active on public.user_state;
create trigger user_state_active
  before insert or update or delete on public.user_state
  for each row execute function private.tg_require_active();

drop trigger if exists user_state_metrics on public.user_state;
create trigger user_state_metrics
  after insert or update or delete on public.user_state
  for each row execute function private.tg_user_state_metrics();

drop trigger if exists app_settings_guard on public.app_settings;
create trigger app_settings_guard
  before insert or update on public.app_settings
  for each row execute function private.tg_app_settings_guard();

drop trigger if exists app_settings_audit on public.app_settings;
create trigger app_settings_audit
  after insert or update or delete on public.app_settings
  for each row execute function private.tg_audit_app_settings();

-- Accounts that existed before this migration: record which provider they
-- use. Skipped with a notice if this role cannot read the auth metadata.
do $$
begin
  update public.profiles p
  set auth_provider = left(lower(private.clean(to_jsonb(u) #>> '{raw_app_meta_data,provider}')), 40)
  from auth.users u
  where u.id = p.id
    and p.auth_provider is null
    and private.clean(to_jsonb(u) #>> '{raw_app_meta_data,provider}') is not null;
exception when others then
  raise notice 'auth_provider was not backfilled: %', sqlerrm;
end;
$$;

-- States that were synced before this migration get their metrics now.
do $$
declare
  r record;
begin
  for r in
    select s.user_id, s.state
    from public.user_state s
    where not exists (select 1 from public.user_metrics m where m.user_id = s.user_id)
  loop
    begin
      perform private.refresh_user_metrics(r.user_id, r.state);
    exception when others then
      null;
    end;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. RPC functions: learner side
-- ---------------------------------------------------------------------------

-- As in 0001, plus: a suspended account cannot save. The user_state_metrics
-- trigger recomputes user_metrics as part of the same write.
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
  if public.is_suspended() then
    raise exception 'forbidden: suspended' using errcode = '42501';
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

-- As in 0001, plus: a suspended account cannot submit a report.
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
  if public.is_suspended() then
    raise exception 'forbidden: suspended' using errcode = '42501';
  end if;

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

-- Deletes the caller's account, suspended or not. Presence, activity days
-- and metrics are removed explicitly; profile and state go by cascade;
-- reports and messages stay with user_id = null. The daily and hourly
-- counters are not changed: they hold no identity.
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
  delete from public.presence s where s.user_id = v_uid;
  delete from public.user_activity_days a where a.user_id = v_uid;
  delete from public.user_metrics m where m.user_id = v_uid;
  delete from auth.users u where u.id = v_uid;
end;
$$;

-- The presence heartbeat. Signed out or signed in; the account, if any, is
-- read from the token and never from an argument.
create or replace function public.heartbeat(p_session uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid       uuid := auth.uid();
  v_now       timestamptz := now();
  v_today     date := (v_now at time zone 'utc')::date;
  v_hour      smallint := extract(hour from (v_now at time zone 'utc'))::smallint;
  v_interval  integer := greatest(coalesce(private.setting_int('presence_interval_seconds', 60), 60), 15);
  v_window    integer := greatest(coalesce(private.setting_int('presence_window_seconds', 300), 300), 60);
  v_throttle  integer;
  v_result    jsonb;
  v_opt_out   boolean;
  v_row       public.presence%rowtype;
  v_found     boolean;
  v_old_day   date;
  v_new_day   boolean := false;
  v_new_hour  boolean := false;
  v_became_user boolean := false;
  v_restart   boolean := false;
  v_count     bigint;
begin
  if p_session is null then
    raise exception 'invalid_input: session' using errcode = '22023';
  end if;

  v_throttle := least(45, (v_interval * 3) / 4);
  v_result := jsonb_build_object('ok', true, 'interval', v_interval, 'window', v_window);

  if v_uid is not null then
    select p.analytics_opt_out into v_opt_out from public.profiles p where p.id = v_uid;
    if not found then
      -- A token that outlived its account: count the session as a guest's.
      v_uid := null;
    elsif v_opt_out then
      return jsonb_build_object('ok', true, 'skipped', 'opt_out');
    end if;
  end if;

  select * into v_row from public.presence s where s.session_id = p_session;
  v_found := found;

  if v_found
     and v_row.user_id is not distinct from v_uid
     and v_row.ended_at is null
     and v_row.last_seen_at > v_now - make_interval(secs => v_throttle) then
    -- Too soon after the last one: nothing is written.
    return v_result;
  end if;

  if v_found then
    v_became_user := v_row.user_id is null and v_uid is not null;
    -- The tab now belongs to somebody else (signed out, or another account
    -- signed in): that is a new session under the same id.
    v_restart := v_row.user_id is not null and v_row.user_id is distinct from v_uid;
  end if;

  if not v_found or v_restart then
    -- 60 new sessions an hour per salted address (or account) hash, and
    -- 2000 an hour for the whole project.
    perform private.rate_limit_hit('presence', private.reporter_hash(), 60, null, 2000);
  end if;

  if not v_found then
    insert into public.presence (session_id, user_id, started_at, last_seen_at)
    values (p_session, v_uid, v_now, v_now)
    on conflict (session_id) do nothing;
    get diagnostics v_count = row_count;
    if v_count = 0 then
      -- Another request opened the same session in the same instant.
      return v_result;
    end if;
    v_new_day := true;
    v_new_hour := true;
  else
    update public.presence s
    set user_id = v_uid,
        started_at = case when v_restart then v_now else s.started_at end,
        last_seen_at = v_now,
        ended_at = null
    where s.session_id = p_session
      and s.last_seen_at = v_row.last_seen_at;
    get diagnostics v_count = row_count;
    if v_count = 0 then
      return v_result;
    end if;
    if v_restart then
      v_new_day := true;
      v_new_hour := true;
    else
      v_old_day := (v_row.last_seen_at at time zone 'utc')::date;
      v_new_day := v_old_day <> v_today;
      v_new_hour := v_new_day
        or extract(hour from (v_row.last_seen_at at time zone 'utc'))::smallint <> v_hour;
    end if;
  end if;

  -- Counters move only when a session is first seen on a day or in an hour.
  if v_new_day then
    insert into public.activity_daily as d (day, guest_sessions, user_sessions)
    values (v_today,
            case when v_uid is null then 1 else 0 end,
            case when v_uid is null then 0 else 1 end)
    on conflict (day) do update
    set guest_sessions = d.guest_sessions + excluded.guest_sessions,
        user_sessions = d.user_sessions + excluded.user_sessions;
  elsif v_became_user then
    -- Counted as a guest session earlier today; the visitor has signed in.
    update public.activity_daily d
    set guest_sessions = greatest(d.guest_sessions - 1, 0),
        user_sessions = d.user_sessions + 1
    where d.day = v_today;
  end if;

  if v_new_hour then
    insert into public.activity_hourly as h (day, hour, sessions)
    values (v_today, v_hour, 1)
    on conflict (day, hour) do update
    set sessions = h.sessions + 1;
  end if;

  if v_uid is not null then
    if v_new_day or v_became_user then
      insert into public.user_activity_days (user_id, day)
      values (v_uid, v_today)
      on conflict (user_id, day) do nothing;
    end if;
    -- At most one profile write every two minutes per account.
    update public.profiles p
    set last_seen_at = v_now
    where p.id = v_uid
      and (p.last_seen_at is null or p.last_seen_at < v_now - interval '2 minutes');
  end if;

  -- Roughly one new session in fifty also clears out expired rows.
  if not v_found and get_byte(uuid_send(p_session), 15) % 50 = 0 then
    perform private.retention_sweep();
  end if;

  return v_result;
end;
$$;

-- Best effort, on sign-out or when the page is hidden. Knowing the random
-- session id is what allows it; the row is kept so a returning tab is not
-- counted as a new session.
create or replace function public.end_session(p_session uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_session is null then
    return;
  end if;
  update public.presence s
  set ended_at = now()
  where s.session_id = p_session and s.ended_at is null;
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. RPC functions: administration
--    All of them refuse anyone who is not an active administrator, and none
--    of them returns an email address, a learning state, notes or an address.
-- ---------------------------------------------------------------------------

create or replace function public.admin_live()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_now      timestamptz := now();
  v_window   integer := greatest(coalesce(private.setting_int('presence_window_seconds', 300), 300), 60);
  v_interval integer := greatest(coalesce(private.setting_int('presence_interval_seconds', 60), 60), 15);
  v_sessions bigint;
  v_users    bigint;
  v_guests   bigint;
  v_minutes  jsonb;
begin
  perform private.require_admin();

  select count(*), count(distinct s.user_id), count(*) filter (where s.user_id is null)
  into v_sessions, v_users, v_guests
  from public.presence s
  where s.ended_at is null
    and s.last_seen_at > v_now - make_interval(secs => v_window);

  -- A session counts for a minute when it had started by then and had not yet
  -- ended or gone quiet for longer than the window.
  select jsonb_agg(
           jsonb_build_object(
             'minute', m.minute,
             'sessions', (
               select count(*) from public.presence s
               where s.started_at < m.minute + interval '1 minute'
                 and coalesce(s.ended_at, s.last_seen_at + make_interval(secs => v_window)) >= m.minute))
           order by m.minute)
  into v_minutes
  from generate_series(
         date_trunc('minute', v_now) - interval '29 minutes',
         date_trunc('minute', v_now),
         interval '1 minute') as m (minute);

  return jsonb_build_object(
    'window_seconds', v_window,
    'interval_seconds', v_interval,
    'sessions', v_sessions,
    'users', v_users,
    'guest_sessions', v_guests,
    'by_minute', coalesce(v_minutes, '[]'::jsonb),
    'generated_at', v_now);
end;
$$;

create or replace function public.admin_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_now       timestamptz := now();
  v_today     date := (v_now at time zone 'utc')::date;
  v_day_start timestamptz := (v_today::timestamp at time zone 'utc');
  v_window    integer := greatest(coalesce(private.setting_int('presence_window_seconds', 300), 300), 60);
  v_since     date;
  v_total     bigint;
  v_today_new bigint;
  v_new_7     bigint;
  v_new_30    bigint;
  v_suspended bigint;
  v_onboarded bigint;
  v_sessions  bigint;
  v_users     bigint;
  v_guests    bigint;
  v_dau       bigint;
  v_wau       bigint;
  v_mau       bigint;
  v_returning bigint;
  v_guest_today bigint;
  v_learning  jsonb;
begin
  perform private.require_admin();

  select
    count(*),
    count(*) filter (where p.created_at >= v_day_start),
    count(*) filter (where p.created_at >= v_now - interval '7 days'),
    count(*) filter (where p.created_at >= v_now - interval '30 days'),
    count(*) filter (where p.status = 'suspended'),
    count(*) filter (where p.onboarding_completed_at is not null)
  into v_total, v_today_new, v_new_7, v_new_30, v_suspended, v_onboarded
  from public.profiles p;

  select count(*), count(distinct s.user_id), count(*) filter (where s.user_id is null)
  into v_sessions, v_users, v_guests
  from public.presence s
  where s.ended_at is null
    and s.last_seen_at > v_now - make_interval(secs => v_window);

  -- Activity can only be reported from the first day a heartbeat arrived.
  select min(d.day) into v_since from public.activity_daily d;
  if v_since is not null then
    select
      count(distinct a.user_id) filter (where a.day = v_today),
      count(distinct a.user_id) filter (where a.day > v_today - 7),
      count(distinct a.user_id)
    into v_dau, v_wau, v_mau
    from public.user_activity_days a
    where a.day > v_today - 30 and a.day <= v_today;

    select count(*) into v_returning
    from (
      select a.user_id
      from public.user_activity_days a
      where a.day > v_today - 7 and a.day <= v_today
      group by a.user_id
      having count(*) >= 2
    ) r;

    select coalesce((select d.guest_sessions from public.activity_daily d where d.day = v_today), 0)
    into v_guest_today;
  end if;

  select jsonb_build_object(
    'accounts_counted', count(*),
    'sessions', sum(m.sessions),
    'minutes', sum(m.minutes),
    'avg_session_minutes',
      case when coalesce(sum(m.sessions) filter (where m.sessions > 0), 0) > 0
        then round((sum(m.minutes) filter (where m.sessions > 0))::numeric
                   / (sum(m.sessions) filter (where m.sessions > 0)), 1)
      end,
    'exercises', sum(m.exercises),
    'exercises_ok', sum(m.exercises_ok),
    'reviews', sum(m.reviews),
    'reviews_ok', sum(m.reviews_ok),
    'recall_accuracy',
      case when coalesce(sum(m.reviews), 0) > 0
        then round(sum(m.reviews_ok)::numeric / sum(m.reviews), 4)
      end)
  into v_learning
  from public.user_metrics m;

  return jsonb_build_object(
    'users_total', v_total,
    'users_new_today', v_today_new,
    'users_new_7d', v_new_7,
    'users_new_30d', v_new_30,
    'users_suspended', v_suspended,
    'active_now', jsonb_build_object(
      'sessions', v_sessions,
      'users', v_users,
      'guest_sessions', v_guests,
      'window_seconds', v_window),
    'dau', v_dau,
    'wau', v_wau,
    'mau', v_mau,
    'guest_sessions_today', v_guest_today,
    'returning_users_7d', v_returning,
    'onboarding_completed', v_onboarded,
    'onboarding_rate', case when v_total > 0 then round(v_onboarded::numeric / v_total, 4) end,
    'learning', v_learning,
    'reports_new', (select count(*) from public.error_reports r where r.status = 'new'),
    'patches_in_review', (select count(*) from public.content_patches c where c.status = 'in_review'),
    'measured_since', v_since,
    'generated_at', v_now);
end;
$$;

create or replace function public.admin_users(
  p_search   text default null,
  p_status   text default null,
  p_role     text default null,
  p_provider text default null,
  p_sort     text default null,
  p_dir      text default null,
  p_limit    integer default null,
  p_offset   integer default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_search   text := left(private.clean(p_search), 100);
  v_status   text := private.clean(p_status);
  v_role     text := private.clean(p_role);
  v_provider text := lower(private.clean(p_provider));
  v_sort     text := coalesce(lower(private.clean(p_sort)), 'created_at');
  v_dir      text := coalesce(lower(private.clean(p_dir)), 'desc');
  v_limit    integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset   integer := greatest(coalesce(p_offset, 0), 0);
  v_like     text;
  v_id       uuid;
  v_result   jsonb;
begin
  perform private.require_admin();

  if v_status is not null and v_status not in ('active', 'suspended') then
    raise exception 'invalid_input: status' using errcode = '22023';
  end if;
  if v_role is not null and v_role not in ('learner', 'editor', 'admin') then
    raise exception 'invalid_input: role' using errcode = '22023';
  end if;
  if char_length(v_provider) > 40 then
    raise exception 'invalid_input: provider' using errcode = '22023';
  end if;
  if v_sort not in ('created_at', 'last_seen_at', 'display_name', 'sessions') then
    raise exception 'invalid_input: sort' using errcode = '22023';
  end if;
  if v_dir not in ('asc', 'desc') then
    raise exception 'invalid_input: dir' using errcode = '22023';
  end if;

  if v_search is not null then
    v_like := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    if v_search ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      v_id := v_search::uuid;
    end if;
  end if;

  with filtered as (
    select
      p.id, p.display_name, p.created_at, p.auth_provider, p.last_seen_at, p.status, p.role,
      p.objectives, p.target_band, p.proficiency, m.sessions,
      (p.onboarding_completed_at is not null) as onboarded
    from public.profiles p
    left join public.user_metrics m on m.user_id = p.id
    where (v_status is null or p.status = v_status)
      and (v_role is null or p.role = v_role)
      and (v_provider is null or p.auth_provider = v_provider)
      and (v_search is null
           or p.display_name ilike v_like escape '\'
           or (v_id is not null and p.id = v_id))
  ),
  page as (
    select f.*,
           row_number() over (
             order by
               case when v_sort = 'created_at' and v_dir = 'asc' then f.created_at end asc nulls last,
               case when v_sort = 'created_at' and v_dir = 'desc' then f.created_at end desc nulls last,
               case when v_sort = 'last_seen_at' and v_dir = 'asc' then f.last_seen_at end asc nulls last,
               case when v_sort = 'last_seen_at' and v_dir = 'desc' then f.last_seen_at end desc nulls last,
               case when v_sort = 'display_name' and v_dir = 'asc' then lower(f.display_name) end asc nulls last,
               case when v_sort = 'display_name' and v_dir = 'desc' then lower(f.display_name) end desc nulls last,
               case when v_sort = 'sessions' and v_dir = 'asc' then f.sessions end asc nulls last,
               case when v_sort = 'sessions' and v_dir = 'desc' then f.sessions end desc nulls last,
               f.id
           ) as rn
    from filtered f
  )
  select jsonb_build_object(
    'total', (select count(*) from filtered),
    'rows', coalesce((
      select jsonb_agg(
               jsonb_build_object(
                 'id', g.id,
                 'display_name', g.display_name,
                 'created_at', g.created_at,
                 'auth_provider', g.auth_provider,
                 'last_seen_at', g.last_seen_at,
                 'status', g.status,
                 'role', g.role,
                 'objectives', g.objectives,
                 'target_band', g.target_band,
                 'proficiency', g.proficiency,
                 'sessions', g.sessions,
                 'onboarded', g.onboarded)
               order by g.rn)
      from page g
      where g.rn > v_offset and g.rn <= v_offset + v_limit), '[]'::jsonb))
  into v_result;

  return v_result;
end;
$$;

-- One account. Returns null when there is no such account.
create or replace function public.admin_user(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_result jsonb;
begin
  perform private.require_admin();
  if p_user is null then
    raise exception 'invalid_input: user' using errcode = '22023';
  end if;

  select jsonb_build_object(
    'id', p.id,
    'display_name', p.display_name,
    'created_at', p.created_at,
    'auth_provider', p.auth_provider,
    'last_seen_at', p.last_seen_at,
    'status', p.status,
    'role', p.role,
    'objectives', p.objectives,
    'target_band', p.target_band,
    'proficiency', p.proficiency,
    'sessions', m.sessions,
    'onboarded', (p.onboarding_completed_at is not null),
    'country', p.country,
    'preferred_language', p.preferred_language,
    'daily_minutes', p.daily_minutes,
    'deadline', p.deadline,
    'status_reason', p.status_reason,
    'status_changed_at', p.status_changed_at,
    'metrics', case when m.user_id is null then null else jsonb_build_object(
      'updated_at', m.updated_at,
      'sessions', m.sessions,
      'minutes', m.minutes,
      'exercises', m.exercises,
      'exercises_ok', m.exercises_ok,
      'reviews', m.reviews,
      'reviews_ok', m.reviews_ok,
      'families_started', m.families_started,
      'words_started', m.words_started,
      'words_mastered', m.words_mastered,
      'active_days', m.active_days,
      'last_activity', m.last_activity) end)
  into v_result
  from public.profiles p
  left join public.user_metrics m on m.user_id = p.id
  where p.id = p_user;

  return v_result;
end;
$$;

create or replace function public.admin_set_status(p_user uuid, p_status text, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid    uuid := auth.uid();
  v_status text := private.clean(p_status);
  v_reason text := private.clean(p_reason);
  v_old    public.profiles%rowtype;
begin
  perform private.require_admin();

  if p_user is null then
    raise exception 'invalid_input: user' using errcode = '22023';
  end if;
  if v_status is null or v_status not in ('active', 'suspended') then
    raise exception 'invalid_input: status' using errcode = '22023';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'invalid_input: reason' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('lexivane.staff', 0));

  select * into v_old from public.profiles p where p.id = p_user for update;
  if not found then
    raise exception 'invalid_input: user' using errcode = '22023';
  end if;

  if v_status = 'suspended' then
    if p_user = v_uid then
      raise exception 'forbidden: cannot suspend yourself' using errcode = '42501';
    end if;
    if v_old.role = 'admin' and v_old.status = 'active' and not exists (
      select 1 from public.profiles p
      where p.role = 'admin' and p.status = 'active' and p.id <> p_user
    ) then
      raise exception 'forbidden: last administrator' using errcode = '42501';
    end if;
  end if;

  if v_old.status = v_status and v_old.status_reason is not distinct from v_reason then
    return;
  end if;

  -- The profiles_audit_status trigger writes the audit record when the
  -- status itself changes.
  update public.profiles p
  set status = v_status,
      status_reason = v_reason,
      status_changed_at = now(),
      status_changed_by = v_uid
  where p.id = p_user;
end;
$$;

create or replace function public.admin_set_role(p_user uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text := private.clean(p_role);
  v_old  public.profiles%rowtype;
begin
  perform private.require_admin();

  if p_user is null then
    raise exception 'invalid_input: user' using errcode = '22023';
  end if;
  if v_role is null or v_role not in ('learner', 'editor', 'admin') then
    raise exception 'invalid_input: role' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('lexivane.staff', 0));

  select * into v_old from public.profiles p where p.id = p_user for update;
  if not found then
    raise exception 'invalid_input: user' using errcode = '22023';
  end if;
  if v_old.role = v_role then
    return;
  end if;

  if v_old.role = 'admin' and v_old.status = 'active' and not exists (
    select 1 from public.profiles p
    where p.role = 'admin' and p.status = 'active' and p.id <> p_user
  ) then
    raise exception 'forbidden: last administrator' using errcode = '42501';
  end if;

  -- The profiles_audit_role trigger from 0001 writes the audit record.
  update public.profiles p set role = v_role where p.id = p_user;
end;
$$;

create or replace function public.admin_analytics(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_now      timestamptz := now();
  v_today    date := (v_now at time zone 'utc')::date;
  v_first    date;
  v_week0    date;
  v_since    date;
  v_growth   jsonb;
  v_active   jsonb;
  v_hourly   jsonb;
  v_objectives jsonb;
  v_bands    jsonb;
  v_prof     jsonb;
  v_providers jsonb;
  v_funnel   jsonb;
  v_retention jsonb;
  v_corrections jsonb;
begin
  perform private.require_admin();
  if p_days is null or p_days < 7 or p_days > 365 then
    raise exception 'invalid_input: days' using errcode = '22023';
  end if;

  v_first := v_today - (p_days - 1);
  v_week0 := date_trunc('week', v_first::timestamp)::date;
  select min(d.day) into v_since from public.activity_daily d;

  -- Growth: accounts that still exist, by the UTC day they were created.
  select jsonb_agg(
           jsonb_build_object('day', g.day, 'new_users', g.new_users, 'total_users', g.total_users)
           order by g.day)
  into v_growth
  from (
    select
      d.day::date as day,
      coalesce(n.new_users, 0) as new_users,
      (select count(*) from public.profiles p where p.created_at < (v_first::timestamp at time zone 'utc'))
        + coalesce(sum(n.new_users) over (order by d.day), 0) as total_users
    from generate_series(v_first::timestamp, v_today::timestamp, interval '1 day') as d (day)
    left join (
      select (p.created_at at time zone 'utc')::date as day, count(*) as new_users
      from public.profiles p
      where p.created_at >= (v_first::timestamp at time zone 'utc')
      group by 1
    ) n on n.day = d.day::date
  ) g;

  -- Active accounts and guest sessions per day; null before measuring began.
  select jsonb_agg(
           jsonb_build_object(
             'day', d.day::date,
             'users', case when v_since is null or d.day::date < v_since then null else coalesce(u.users, 0) end,
             'guest_sessions', case when v_since is null or d.day::date < v_since then null else coalesce(a.guest_sessions, 0) end)
           order by d.day)
  into v_active
  from generate_series(v_first::timestamp, v_today::timestamp, interval '1 day') as d (day)
  left join (
    select a.day, count(*) as users
    from public.user_activity_days a
    where a.day between v_first and v_today
    group by a.day
  ) u on u.day = d.day::date
  left join public.activity_daily a on a.day = d.day::date;

  select jsonb_agg(
           jsonb_build_object(
             'hour', h.hour,
             'sessions', case when v_since is null then null else coalesce(s.sessions, 0) end)
           order by h.hour)
  into v_hourly
  from generate_series(0, 23) as h (hour)
  left join (
    select x.hour, sum(x.sessions) as sessions
    from public.activity_hourly x
    where x.day between v_first and v_today
    group by x.hour
  ) s on s.hour = h.hour;

  -- Goals: accounts that opted out of statistics are left out.
  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'users', o.users) order by o.users desc, o.id), '[]'::jsonb)
  into v_objectives
  from (
    select x.id, count(distinct p.id) as users
    from public.profiles p
    cross join lateral unnest(p.objectives) as x (id)
    where not p.analytics_opt_out and x.id is not null
    group by x.id
  ) o;

  select coalesce(jsonb_agg(jsonb_build_object('band', b.band, 'users', b.users) order by b.band), '[]'::jsonb)
  into v_bands
  from (
    select p.target_band as band, count(*) as users
    from public.profiles p
    where not p.analytics_opt_out and p.target_band is not null
    group by p.target_band
  ) b;

  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'users', q.users) order by q.users desc, q.id), '[]'::jsonb)
  into v_prof
  from (
    select p.proficiency as id, count(*) as users
    from public.profiles p
    where not p.analytics_opt_out and p.proficiency is not null
    group by p.proficiency
  ) q;

  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'users', q.users) order by q.users desc, q.id), '[]'::jsonb)
  into v_providers
  from (
    select coalesce(p.auth_provider, 'unknown') as id, count(*) as users
    from public.profiles p
    group by 1
  ) q;

  -- Funnel over every account, not only those created in the period.
  select jsonb_build_object(
    'registered', count(*),
    'onboarded', count(*) filter (where p.onboarding_completed_at is not null),
    'first_session', count(*) filter (where
      exists (select 1 from public.user_activity_days a where a.user_id = p.id)
      or exists (select 1 from public.user_metrics m where m.user_id = p.id and m.sessions > 0)),
    'active_7d', count(*) filter (where exists (
      select 1 from public.user_activity_days a
      where a.user_id = p.id and a.day > v_today - 7 and a.day <= v_today)))
  into v_funnel
  from public.profiles p;

  -- Retention by sign-up week (Monday, UTC). wN is the share of the cohort
  -- seen in the N-th week after the sign-up week.
  select jsonb_agg(
           jsonb_build_object(
             'cohort_week', r.wk, 'size', r.size,
             'w1', r.w1, 'w2', r.w2, 'w3', r.w3, 'w4', r.w4)
           order by r.wk)
  into v_retention
  from (
    select
      w.wk,
      count(c.id) as size,
      case when w.wk + 13 >= v_today or v_since is null or w.wk + 13 < v_since or count(c.id) = 0 then null
        else round((count(c.id) filter (where exists (
          select 1 from public.user_activity_days a
          where a.user_id = c.id and a.day between w.wk + 7 and w.wk + 13)))::numeric / count(c.id), 4) end as w1,
      case when w.wk + 20 >= v_today or v_since is null or w.wk + 20 < v_since or count(c.id) = 0 then null
        else round((count(c.id) filter (where exists (
          select 1 from public.user_activity_days a
          where a.user_id = c.id and a.day between w.wk + 14 and w.wk + 20)))::numeric / count(c.id), 4) end as w2,
      case when w.wk + 27 >= v_today or v_since is null or w.wk + 27 < v_since or count(c.id) = 0 then null
        else round((count(c.id) filter (where exists (
          select 1 from public.user_activity_days a
          where a.user_id = c.id and a.day between w.wk + 21 and w.wk + 27)))::numeric / count(c.id), 4) end as w3,
      case when w.wk + 34 >= v_today or v_since is null or w.wk + 34 < v_since or count(c.id) = 0 then null
        else round((count(c.id) filter (where exists (
          select 1 from public.user_activity_days a
          where a.user_id = c.id and a.day between w.wk + 28 and w.wk + 34)))::numeric / count(c.id), 4) end as w4
    from (
      select g.wk::date as wk
      from generate_series(v_week0::timestamp, v_today::timestamp, interval '7 days') as g (wk)
    ) w
    left join (
      select p.id, date_trunc('week', (p.created_at at time zone 'utc'))::date as wk
      from public.profiles p
      where not p.analytics_opt_out
        and p.created_at >= (v_week0::timestamp at time zone 'utc')
    ) c on c.wk = w.wk
    group by w.wk
  ) r;

  select jsonb_agg(
           jsonb_build_object('week', w.wk, 'reports', coalesce(r.n, 0), 'patches', coalesce(c.n, 0))
           order by w.wk)
  into v_corrections
  from (
    select g.wk::date as wk
    from generate_series(v_week0::timestamp, v_today::timestamp, interval '7 days') as g (wk)
  ) w
  left join (
    select date_trunc('week', (e.created_at at time zone 'utc'))::date as wk, count(*) as n
    from public.error_reports e
    where e.created_at >= (v_week0::timestamp at time zone 'utc')
    group by 1
  ) r on r.wk = w.wk
  left join (
    select date_trunc('week', (k.created_at at time zone 'utc'))::date as wk, count(*) as n
    from public.content_patches k
    where k.created_at >= (v_week0::timestamp at time zone 'utc')
    group by 1
  ) c on c.wk = w.wk;

  return jsonb_build_object(
    'days', p_days,
    'growth', coalesce(v_growth, '[]'::jsonb),
    'active', coalesce(v_active, '[]'::jsonb),
    'hourly', coalesce(v_hourly, '[]'::jsonb),
    'objectives', v_objectives,
    'bands', v_bands,
    'proficiency', v_prof,
    'providers', v_providers,
    'funnel', v_funnel,
    'retention', coalesce(v_retention, '[]'::jsonb),
    'corrections', coalesce(v_corrections, '[]'::jsonb),
    'generated_at', v_now);
end;
$$;

-- Word statistics from the newest 500 synced states of accounts that have
-- not opted out. This reads whole states: it is the most expensive function
-- here and is meant to be called by hand, not polled.
create or replace function public.admin_word_stats(p_limit integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  c_cap      constant integer := 500;
  v_limit    integer := least(greatest(coalesce(p_limit, 20), 1), 100);
  v_total    bigint;
  v_studied  jsonb;
  v_missed   jsonb;
  v_families jsonb;
begin
  perform private.require_admin();

  select count(*) into v_total
  from public.user_state s
  join public.profiles p on p.id = s.user_id
  where not p.analytics_opt_out;

  -- One row per answered word per state. A state does not say which family
  -- a word belongs to, so a word is matched to the family that was started at
  -- the same millisecond in the same state, when exactly one family was.
  -- The match is a key lookup in a small per-state map, so the cost grows
  -- with the number of words read and with nothing else.
  with items as materialized (
    select e.user_id, x.key, x.ok, x.bad, x.family_id
    from (
      select s.user_id,
             case when jsonb_typeof(s.state -> 'words') = 'object'
                  then s.state -> 'words' else '{}'::jsonb end as words,
             case when jsonb_typeof(s.state -> 'families') = 'object'
                  then s.state -> 'families' else '{}'::jsonb end as families
      from public.user_state s
      join public.profiles p on p.id = s.user_id
      where not p.analytics_opt_out
      order by s.updated_at desc, s.user_id
      limit c_cap
    ) e
    cross join lateral (
      select coalesce(jsonb_object_agg(t.started, t.family_id), '{}'::jsonb) as by_start
      from (
        select f.value ->> 'introduced' as started, min(f.key) as family_id
        from jsonb_each(e.families) as f (key, value)
        where jsonb_typeof(f.value) = 'object'
          and jsonb_typeof(f.value -> 'introduced') = 'number'
        group by 1
        having count(*) = 1
      ) t
    ) fm
    cross join lateral (
      select q.key, q.ok, q.bad,
             case when q.started is not null then fm.by_start ->> q.started end as family_id
      from (
        select w.key,
               case when jsonb_typeof(w.value -> 'ok') = 'number'
                 then least(greatest((w.value ->> 'ok')::numeric, 0), 1000000) else 0 end as ok,
               case when jsonb_typeof(w.value -> 'bad') = 'number'
                 then least(greatest((w.value ->> 'bad')::numeric, 0), 1000000) else 0 end as bad,
               case when jsonb_typeof(w.value -> 'introduced') = 'number'
                 then w.value ->> 'introduced' end as started
        from jsonb_each(e.words) as w (key, value)
        where jsonb_typeof(w.value) = 'object'
      ) q
      where q.ok + q.bad > 0
    ) x
  ),
  -- A word appears once in a state, so the number of rows is the number of
  -- learners.
  by_word as (
    select i.key, count(*) as learners, sum(i.ok) as ok, sum(i.bad) as bad
    from items i
    group by i.key
  ),
  -- Learners' own families (my-...) are left out.
  by_family as (
    select i.family_id, count(distinct i.user_id) as learners, sum(i.ok) as ok, sum(i.bad) as bad
    from items i
    where i.family_id is not null and i.family_id not like 'my-%'
    group by i.family_id
    having sum(i.ok) + sum(i.bad) >= 5
  )
  select
    (select coalesce(jsonb_agg(jsonb_build_object('key', t.key, 'learners', t.learners, 'answers', t.answers)
                               order by t.answers desc, t.key), '[]'::jsonb)
     from (
       select b.key, b.learners, (b.ok + b.bad) as answers
       from by_word b
       order by (b.ok + b.bad) desc, b.key
       limit v_limit
     ) t),
    (select coalesce(jsonb_agg(jsonb_build_object('key', t.key, 'learners', t.learners, 'ok', t.ok, 'bad', t.bad,
                                                  'accuracy', t.accuracy)
                               order by t.bad desc, t.accuracy, t.key), '[]'::jsonb)
     from (
       select b.key, b.learners, b.ok, b.bad, round(b.ok / (b.ok + b.bad), 4) as accuracy
       from by_word b
       where b.bad > 0
       order by b.bad desc, round(b.ok / (b.ok + b.bad), 4), b.key
       limit v_limit
     ) t),
    (select coalesce(jsonb_agg(jsonb_build_object('family_id', t.family_id, 'learners', t.learners,
                                                  'accuracy', t.accuracy)
                               order by t.accuracy, t.answers desc, t.family_id), '[]'::jsonb)
     from (
       select b.family_id, b.learners, (b.ok + b.bad) as answers, round(b.ok / (b.ok + b.bad), 4) as accuracy
       from by_family b
       order by round(b.ok / (b.ok + b.bad), 4), (b.ok + b.bad) desc, b.family_id
       limit v_limit
     ) t)
  into v_studied, v_missed, v_families;

  return jsonb_build_object(
    'accounts_counted', least(v_total, c_cap),
    'capped', v_total > c_cap,
    'most_studied', v_studied,
    'most_missed', v_missed,
    'hardest_families', v_families,
    'generated_at', now());
end;
$$;

-- Deletes what the settings say is too old and reports how many rows went.
-- audit_log is `null` in the result while audit_retention_days is null (keep).
create or replace function public.admin_run_retention()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_counts     jsonb;
  v_audit_days integer := private.setting_int('audit_retention_days', null);
  v_audit      bigint;
  v_rate       bigint;
begin
  perform private.require_admin();

  v_counts := private.retention_sweep();

  delete from public.rate_limits r where r.at < now() - interval '25 hours';
  get diagnostics v_rate = row_count;

  if v_audit_days is not null then
    perform set_config('lexivane.audit_retention', 'on', true);
    delete from public.audit_log a
    where a.at < now() - make_interval(days => greatest(v_audit_days, 30));
    get diagnostics v_audit = row_count;
    perform set_config('lexivane.audit_retention', 'off', true);
  end if;

  v_counts := v_counts || jsonb_build_object('rate_limits', v_rate, 'audit_log', v_audit);
  perform private.audit('retention.run', 'retention', null, v_counts);

  return v_counts || jsonb_build_object('generated_at', now());
end;
$$;

-- ---------------------------------------------------------------------------
-- 10. Row-level security
-- ---------------------------------------------------------------------------

alter table public.presence           enable row level security;
alter table public.user_activity_days enable row level security;
alter table public.activity_daily     enable row level security;
alter table public.activity_hourly    enable row level security;
alter table public.user_metrics       enable row level security;
alter table public.app_settings       enable row level security;

-- presence, user_activity_days, activity_daily, activity_hourly: no policies
-- at all. They are reached only through the functions above.

-- profiles: the owner's write policy now also needs an active account. The
-- guard trigger raises `forbidden: suspended` first; this is the second wall.
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()) and status = 'active');

-- user_state: the same for inserts and updates. (Deletes are stopped by the
-- user_state_active trigger.)
drop policy if exists user_state_insert_own on public.user_state;
create policy user_state_insert_own on public.user_state
  for insert to authenticated
  with check (user_id = (select auth.uid()) and not (select public.is_suspended()));

drop policy if exists user_state_update_own on public.user_state;
create policy user_state_update_own on public.user_state
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and not (select public.is_suspended()));

-- user_metrics: the owner reads their own row; nobody writes through the API.
drop policy if exists user_metrics_select_own on public.user_metrics;
create policy user_metrics_select_own on public.user_metrics
  for select to authenticated
  using (user_id = (select auth.uid()));

-- app_settings: public rows for everyone, everything for administrators.
drop policy if exists app_settings_select_public on public.app_settings;
create policy app_settings_select_public on public.app_settings
  for select to anon, authenticated
  using (public);

drop policy if exists app_settings_select_admin on public.app_settings;
create policy app_settings_select_admin on public.app_settings
  for select to authenticated
  using ((select public.is_admin()));

drop policy if exists app_settings_insert_admin on public.app_settings;
create policy app_settings_insert_admin on public.app_settings
  for insert to authenticated
  with check ((select public.is_admin()));

drop policy if exists app_settings_update_admin on public.app_settings;
create policy app_settings_update_admin on public.app_settings
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists app_settings_delete_admin on public.app_settings;
create policy app_settings_delete_admin on public.app_settings
  for delete to authenticated
  using ((select public.is_admin()));

-- ---------------------------------------------------------------------------
-- 11. Grants: revoke everything, then grant what the policies need
-- ---------------------------------------------------------------------------

revoke all on table
  public.presence, public.user_activity_days, public.activity_daily, public.activity_hourly,
  public.user_metrics, public.app_settings
from public;
revoke all on table
  public.presence, public.user_activity_days, public.activity_daily, public.activity_hourly,
  public.user_metrics, public.app_settings
from anon, authenticated;

grant select                         on table public.user_metrics to authenticated;
grant select                         on table public.app_settings to anon;
grant select, insert, update, delete on table public.app_settings to authenticated;

grant all on table
  public.presence, public.user_activity_days, public.activity_daily, public.activity_hourly,
  public.user_metrics, public.app_settings
to service_role;

revoke all on function public.is_suspended() from public;
revoke all on function public.heartbeat(uuid) from public;
revoke all on function public.end_session(uuid) from public;
revoke all on function public.admin_overview() from public;
revoke all on function public.admin_live() from public;
revoke all on function public.admin_users(text, text, text, text, text, text, integer, integer) from public;
revoke all on function public.admin_user(uuid) from public;
revoke all on function public.admin_set_status(uuid, text, text) from public;
revoke all on function public.admin_set_role(uuid, text) from public;
revoke all on function public.admin_analytics(integer) from public;
revoke all on function public.admin_word_stats(integer) from public;
revoke all on function public.admin_run_retention() from public;

revoke all on function public.is_suspended() from anon, authenticated;
revoke all on function public.heartbeat(uuid) from anon, authenticated;
revoke all on function public.end_session(uuid) from anon, authenticated;
revoke all on function public.admin_overview() from anon, authenticated;
revoke all on function public.admin_live() from anon, authenticated;
revoke all on function public.admin_users(text, text, text, text, text, text, integer, integer) from anon, authenticated;
revoke all on function public.admin_user(uuid) from anon, authenticated;
revoke all on function public.admin_set_status(uuid, text, text) from anon, authenticated;
revoke all on function public.admin_set_role(uuid, text) from anon, authenticated;
revoke all on function public.admin_analytics(integer) from anon, authenticated;
revoke all on function public.admin_word_stats(integer) from anon, authenticated;
revoke all on function public.admin_run_retention() from anon, authenticated;

grant execute on function public.is_suspended() to authenticated, service_role;
grant execute on function public.heartbeat(uuid) to anon, authenticated;
grant execute on function public.end_session(uuid) to anon, authenticated;
grant execute on function public.admin_overview() to authenticated;
grant execute on function public.admin_live() to authenticated;
grant execute on function public.admin_users(text, text, text, text, text, text, integer, integer) to authenticated;
grant execute on function public.admin_user(uuid) to authenticated;
grant execute on function public.admin_set_status(uuid, text, text) to authenticated;
grant execute on function public.admin_set_role(uuid, text) to authenticated;
grant execute on function public.admin_analytics(integer) to authenticated;
grant execute on function public.admin_word_stats(integer) to authenticated;
grant execute on function public.admin_run_retention() to authenticated;

-- Internal functions: callable by their owner only.
revoke all on all functions in schema private from public;
revoke all on all functions in schema private from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 12. Comments
-- ---------------------------------------------------------------------------

comment on table public.presence is 'One row per browser session that sends the heartbeat. No address, no user agent. No API access; written by heartbeat() and end_session().';
comment on table public.user_activity_days is 'Which accounts were seen on which UTC day. No API access.';
comment on table public.activity_daily is 'Sessions per UTC day, guests and accounts counted separately. Counters only. No API access.';
comment on table public.activity_hourly is 'Sessions per UTC hour. Counters only. No API access.';
comment on table public.user_metrics is 'Per-account totals the server works out from the synced state. An estimate; the client stays the authority. Owner may read.';
comment on table public.app_settings is 'Operator settings. Rows with public = true are readable by everyone: never put a secret in one.';

-- Ask PostgREST to pick up the new tables and functions straight away.
notify pgrst, 'reload schema';
