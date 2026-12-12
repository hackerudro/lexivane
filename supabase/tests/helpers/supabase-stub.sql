-- Test-only stand-in for what a Supabase project provides before any
-- migration runs. Never apply this to a real project.
--
-- Role map (PGlite's bootstrap superuser `postgres` plays `supabase_admin`):
--   sb_postgres          Supabase's `postgres`: owns everything the migration
--                        creates; not a superuser; bypasses RLS.
--   supabase_auth_admin  owns schema auth and auth.users; inserts and deletes
--                        accounts the way Supabase Auth does.
--   anon, authenticated, service_role   the API roles.

create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role supabase_auth_admin nologin noinherit createrole;
create role sb_postgres nologin nosuperuser createdb createrole bypassrls;

grant create on database postgres to sb_postgres;
grant all on schema public to sb_postgres;
grant usage on schema public to anon, authenticated, service_role;

create schema auth authorization supabase_auth_admin;
grant usage on schema auth to anon, authenticated, service_role, sb_postgres;

create table auth.users (
  id                 uuid primary key default gen_random_uuid(),
  email              text unique,
  raw_user_meta_data jsonb,
  raw_app_meta_data  jsonb,
  created_at         timestamptz not null default now()
);
alter table auth.users owner to supabase_auth_admin;
grant all on table auth.users to sb_postgres;

create function auth.jwt() returns jsonb
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')
  )::jsonb;
$$;

create function auth.uid() returns uuid
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid;
$$;

create function auth.role() returns text
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
  )::text;
$$;

alter function auth.jwt() owner to supabase_auth_admin;
alter function auth.uid() owner to supabase_auth_admin;
alter function auth.role() owner to supabase_auth_admin;

-- Supabase hands every new object in `public` to the API roles. The
-- migration has to take that back; reproducing it here is what makes the
-- grant tests meaningful.
alter default privileges for role sb_postgres in schema public
  grant all on tables to anon, authenticated, service_role;
alter default privileges for role sb_postgres in schema public
  grant all on functions to anon, authenticated, service_role;
alter default privileges for role sb_postgres in schema public
  grant all on sequences to anon, authenticated, service_role;
