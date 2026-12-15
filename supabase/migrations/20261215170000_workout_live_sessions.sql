-- Live workouts: the Workout page saves each session (the pasted plan, every
-- set as planned and as done, the times) to public.workout_sessions.
--
-- Additive only. workout_sessions already exists (20260515_0002) with its
-- owner-only RLS policy and updated_at trigger; this adds columns and changes
-- no existing column, row, policy or trigger. Existing rows keep their values:
-- the new columns are nullable or have defaults.

alter table public.workout_sessions
  add column if not exists title text,
  add column if not exists status text not null default 'finished',
  add column if not exists started_at timestamptz,
  add column if not exists finished_at timestamptz,
  -- The workout exactly as it was pasted, kept word for word.
  add column if not exists plan_text text,
  -- The whole session as the app models it (blocks, sets, planned and done values).
  add column if not exists body jsonb not null default '{}'::jsonb,
  -- Bumped by every save. A save names the rev it read, so a copy that is
  -- out of date can't overwrite a newer one; the app merges and retries.
  add column if not exists rev integer not null default 0,
  -- Set when the owner discards a session. The row stays, so a phone that
  -- was offline learns of it instead of uploading the session again.
  add column if not exists deleted_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.workout_sessions'::regclass and conname = 'workout_sessions_status_check'
  ) then
    alter table public.workout_sessions
      add constraint workout_sessions_status_check check (status in ('planned', 'active', 'finished'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.workout_sessions'::regclass and conname = 'workout_sessions_size_check'
  ) then
    alter table public.workout_sessions
      add constraint workout_sessions_size_check check (
        rev >= 0
        and char_length(coalesce(plan_text, '')) <= 50000
        and char_length(coalesce(title, '')) <= 200
        and octet_length(body::text) <= 1000000
      );
  end if;
end $$;

-- New tables in public are granted to anon by default (including TRUNCATE,
-- which skips row-level security). Only signed-in owners need this table.
revoke all on public.workout_sessions from public, anon, authenticated;
grant select, insert, update, delete on public.workout_sessions to authenticated;
grant all on public.workout_sessions to service_role;
