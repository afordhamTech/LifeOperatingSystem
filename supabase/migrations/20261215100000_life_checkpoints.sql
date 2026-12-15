-- Portable checkpoints: the owner's note about where a line of work stopped,
-- kept word for word so another device or AI chat can pick it up.
-- Additive only: one new table. Nothing existing changes, and it adds no
-- functions, so nothing here runs with elevated rights.

create table if not exists public.life_checkpoints (
  -- Client-generated, so a save retried after a dropped connection
  -- updates the same row instead of adding a duplicate.
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  thread text not null check (char_length(btrim(thread)) between 1 and 80),
  body text not null check (char_length(btrim(body)) between 1 and 20000),
  source text not null default 'app' check (source in ('app', 'share')),
  -- When the owner saved it (device clock), kept for saves made offline.
  saved_at timestamptz not null default now(),
  -- Device clock of the last change; the newer copy wins when devices sync.
  updated_at timestamptz not null default now(),
  -- Set when the owner hides a finished thread. Hidden rows stay restorable.
  archived_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists life_checkpoints_user_saved_idx
  on public.life_checkpoints (user_id, saved_at desc);

alter table public.life_checkpoints enable row level security;

drop policy if exists life_checkpoints_own on public.life_checkpoints;
create policy life_checkpoints_own on public.life_checkpoints
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- New tables in public are granted to anon by default; this one isn't.
revoke all on public.life_checkpoints from public, anon, authenticated;
grant select, insert, update, delete on public.life_checkpoints to authenticated;
grant all on public.life_checkpoints to service_role;
