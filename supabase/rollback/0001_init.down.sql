-- Lexivane: undo supabase/migrations/0001_init.sql.
--
-- DESTRUCTIVE. This deletes every profile, synced learning state, error
-- report, contact message, content patch, feature flag and audit record.
-- Take a backup first (docs/DATABASE.md, "Backup"). Accounts in auth.users
-- are not touched.
--
-- This file is kept outside supabase/migrations/ on purpose so that
-- `supabase db push` never runs it. Paste it into the SQL editor by hand.

-- Removes the sign-up trigger on auth.users together with its function.
-- Dropping the function with CASCADE works without owning auth.users, which
-- belongs to Supabase Auth; `drop trigger ... on auth.users` needs ownership.
drop function if exists private.handle_new_user() cascade;

drop function if exists public.save_state(jsonb, bigint, integer, text);
drop function if exists public.submit_report(text, text, text, text, text, text, text, text);
drop function if exists public.submit_contact(text, text, text, text);
drop function if exists public.delete_my_account();
drop function if exists public.admin_stats();
drop function if exists public.touch_last_seen();

drop table if exists public.content_patches;
drop table if exists public.error_reports;
drop table if exists public.contact_messages;
drop table if exists public.feature_flags;
drop table if exists public.audit_log;
drop table if exists public.rate_limits;
drop table if exists public.user_state;
drop table if exists public.profiles;

drop function if exists public.is_staff();
drop function if exists public.is_admin();

-- Trigger functions, helpers and the reporter salt.
drop schema if exists private cascade;

notify pgrst, 'reload schema';
