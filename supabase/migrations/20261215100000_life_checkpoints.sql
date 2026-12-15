-- Portable checkpoints: the owner's own note about where a line of work
-- stopped, kept word for word so another device or AI chat can pick it up.
-- Additive only: two new tables and one function. Nothing existing changes.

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

revoke all on public.life_checkpoints from public, anon, authenticated;
grant select, insert, update, delete on public.life_checkpoints to authenticated;
grant all on public.life_checkpoints to service_role;

-- At most one private read-only link per owner. The token is the secret:
-- whoever holds the link can read what life_checkpoints_for_link returns.
create table if not exists public.life_read_links (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  token text not null unique check (token ~ '^[A-Za-z0-9_-]{32,128}$'),
  created_at timestamptz not null default now(),
  last_read_at timestamptz
);

alter table public.life_read_links enable row level security;

drop policy if exists life_read_links_own on public.life_read_links;
create policy life_read_links_own on public.life_read_links
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- No update grant: a new link replaces the old one (delete, then insert).
revoke all on public.life_read_links from public, anon, authenticated;
grant select, insert, delete on public.life_read_links to authenticated;
grant all on public.life_read_links to service_role;

-- What the private link returns: the newest checkpoint of each of the
-- owner's ten most recently used threads that aren't hidden. Nothing else.
-- Null means the link is unknown or turned off; an empty list means the
-- link works and nothing is saved yet. Callers must keep those apart.
create or replace function public.life_checkpoints_for_link(link_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_id uuid;
  latest jsonb;
begin
  if link_token is null or link_token !~ '^[A-Za-z0-9_-]{32,128}$' then
    return null;
  end if;

  update public.life_read_links l
     set last_read_at = now()
   where l.token = link_token
  returning l.user_id into owner_id;

  if owner_id is null then
    return null;
  end if;

  select coalesce(
           jsonb_agg(
             jsonb_build_object('thread', newest.thread, 'body', newest.body, 'saved_at', newest.saved_at)
             order by newest.saved_at desc
           ),
           '[]'::jsonb
         )
    into latest
    from (
      select per_thread.thread, per_thread.body, per_thread.saved_at
        from (
          select distinct on (c.thread) c.thread, c.body, c.saved_at
            from public.life_checkpoints c
           where c.user_id = owner_id
             and c.archived_at is null
           order by c.thread, c.saved_at desc
        ) per_thread
       order by per_thread.saved_at desc
       limit 10
    ) newest;

  return jsonb_build_object('checkpoints', latest);
end;
$$;

revoke all on function public.life_checkpoints_for_link(text) from public;
grant execute on function public.life_checkpoints_for_link(text) to anon, authenticated, service_role;
