-- MCAT Study Control Center — schema (spec §4, §15.2–§15.3).
-- Normalizes the Foundation OS blob into four tables, links materialized
-- tasks to plan days, and adds the columns the rebuilt page needs.
-- Idempotent: every statement is safe to re-apply. No data is moved here;
-- mcat_foundation_states.state is left untouched (spec §4.2, §14.5).

-- ---------------------------------------------------------------------------
-- mcat_topics: per-user topic progress (the 14 mutable fields only).
-- Static topic facts stay in code and merge on read (spec §6).
-- ---------------------------------------------------------------------------
create table if not exists public.mcat_topics (
  user_id uuid not null references auth.users(id) on delete cascade,
  topic_id text not null,
  status text not null default 'Not learned yet',
  weakness numeric not null default 4,
  retest_urgency numeric not null default 2,
  questions_attempted integer not null default 0,
  questions_correct integer not null default 0,
  explanation_confidence numeric not null default 3,
  retest_success numeric not null default 0,
  flashcards_due integer not null default 0,
  last_reviewed date,
  last_retested date,
  next_review_date date,
  interval_days integer not null default 0,
  ease_factor numeric not null default 2.5,
  last_reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, topic_id),
  constraint mcat_topics_questions_chk
    check (questions_attempted >= 0 and questions_correct >= 0
           and questions_correct <= questions_attempted),
  constraint mcat_topics_flashcards_chk check (flashcards_due >= 0)
);

create index if not exists mcat_topics_user_next_review_idx
  on public.mcat_topics (user_id, next_review_date);

alter table public.mcat_topics enable row level security;

drop policy if exists mcat_topics_select_own on public.mcat_topics;
create policy mcat_topics_select_own on public.mcat_topics
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists mcat_topics_insert_own on public.mcat_topics;
create policy mcat_topics_insert_own on public.mcat_topics
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists mcat_topics_update_own on public.mcat_topics;
create policy mcat_topics_update_own on public.mcat_topics
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists mcat_topics_delete_own on public.mcat_topics;
create policy mcat_topics_delete_own on public.mcat_topics
  for delete to authenticated using ((select auth.uid()) = user_id);

drop trigger if exists set_mcat_topics_updated_at on public.mcat_topics;
create trigger set_mcat_topics_updated_at
  before update on public.mcat_topics
  for each row execute function public.set_updated_at();

grant select, insert, update, delete on public.mcat_topics to authenticated;
grant all on public.mcat_topics to service_role;

-- ---------------------------------------------------------------------------
-- mcat_sessions: one row per logged study session. occurrence_id links a
-- session to the plan day it logs (spec §4.1, §14.1).
-- ---------------------------------------------------------------------------
create table if not exists public.mcat_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  occurrence_id uuid references public.mcat_plan_occurrences(id) on delete set null,
  date date not null,
  topic_id text not null,
  minutes integer not null default 0,
  questions_attempted integer not null default 0,
  questions_correct integer not null default 0,
  confidence_before integer,
  confidence_after integer,
  mistake_types text[] not null default '{}',
  notes text,
  flashcards_made integer not null default 0,
  created_at timestamptz not null default now(),
  constraint mcat_sessions_minutes_chk check (minutes >= 0),
  constraint mcat_sessions_questions_chk
    check (questions_attempted >= 0 and questions_correct >= 0
           and questions_correct <= questions_attempted),
  constraint mcat_sessions_flashcards_chk check (flashcards_made >= 0)
);

create index if not exists mcat_sessions_user_date_idx
  on public.mcat_sessions (user_id, date);
create index if not exists mcat_sessions_user_topic_idx
  on public.mcat_sessions (user_id, topic_id);
create index if not exists mcat_sessions_user_occurrence_idx
  on public.mcat_sessions (user_id, occurrence_id);

-- One plan-linked session per occurrence (spec §14.4). Ad-hoc sessions
-- (null occurrence_id) are unconstrained.
create unique index if not exists mcat_sessions_occurrence_unique_idx
  on public.mcat_sessions (occurrence_id)
  where occurrence_id is not null;

alter table public.mcat_sessions enable row level security;

drop policy if exists mcat_sessions_select_own on public.mcat_sessions;
create policy mcat_sessions_select_own on public.mcat_sessions
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists mcat_sessions_insert_own on public.mcat_sessions;
create policy mcat_sessions_insert_own on public.mcat_sessions
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists mcat_sessions_update_own on public.mcat_sessions;
create policy mcat_sessions_update_own on public.mcat_sessions
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists mcat_sessions_delete_own on public.mcat_sessions;
create policy mcat_sessions_delete_own on public.mcat_sessions
  for delete to authenticated using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.mcat_sessions to authenticated;
grant all on public.mcat_sessions to service_role;

-- ---------------------------------------------------------------------------
-- mcat_errors: one row per logged error.
-- ---------------------------------------------------------------------------
create table if not exists public.mcat_errors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  date date not null,
  topic_id text not null,
  type text not null,
  note text,
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists mcat_errors_user_date_idx
  on public.mcat_errors (user_id, date);
create index if not exists mcat_errors_user_topic_idx
  on public.mcat_errors (user_id, topic_id);
create index if not exists mcat_errors_user_resolved_idx
  on public.mcat_errors (user_id, resolved);

alter table public.mcat_errors enable row level security;

drop policy if exists mcat_errors_select_own on public.mcat_errors;
create policy mcat_errors_select_own on public.mcat_errors
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists mcat_errors_insert_own on public.mcat_errors;
create policy mcat_errors_insert_own on public.mcat_errors
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists mcat_errors_update_own on public.mcat_errors;
create policy mcat_errors_update_own on public.mcat_errors
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists mcat_errors_delete_own on public.mcat_errors;
create policy mcat_errors_delete_own on public.mcat_errors
  for delete to authenticated using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.mcat_errors to authenticated;
grant all on public.mcat_errors to service_role;

-- ---------------------------------------------------------------------------
-- mcat_cars_entries: one row per logged CARS practice block.
-- ---------------------------------------------------------------------------
create table if not exists public.mcat_cars_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  date date not null,
  passages integer not null default 0,
  questions_attempted integer not null default 0,
  questions_correct integer not null default 0,
  error_types text[] not null default '{}',
  minutes integer not null default 0,
  created_at timestamptz not null default now(),
  constraint mcat_cars_passages_chk check (passages >= 0),
  constraint mcat_cars_minutes_chk check (minutes >= 0),
  constraint mcat_cars_questions_chk
    check (questions_attempted >= 0 and questions_correct >= 0
           and questions_correct <= questions_attempted)
);

create index if not exists mcat_cars_entries_user_date_idx
  on public.mcat_cars_entries (user_id, date);

alter table public.mcat_cars_entries enable row level security;

drop policy if exists mcat_cars_entries_select_own on public.mcat_cars_entries;
create policy mcat_cars_entries_select_own on public.mcat_cars_entries
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists mcat_cars_entries_insert_own on public.mcat_cars_entries;
create policy mcat_cars_entries_insert_own on public.mcat_cars_entries
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists mcat_cars_entries_update_own on public.mcat_cars_entries;
create policy mcat_cars_entries_update_own on public.mcat_cars_entries
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists mcat_cars_entries_delete_own on public.mcat_cars_entries;
create policy mcat_cars_entries_delete_own on public.mcat_cars_entries
  for delete to authenticated using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.mcat_cars_entries to authenticated;
grant all on public.mcat_cars_entries to service_role;

-- ---------------------------------------------------------------------------
-- universal_tasks: durable, duplicate-safe link to the plan day a task
-- materializes (spec §4.3, §7).
-- ---------------------------------------------------------------------------
alter table public.universal_tasks
  add column if not exists mcat_occurrence_id uuid
  references public.mcat_plan_occurrences(id) on delete set null;

create unique index if not exists universal_tasks_user_mcat_occurrence_idx
  on public.universal_tasks (user_id, mcat_occurrence_id)
  where mcat_occurrence_id is not null;

-- The template-day index was built for the abandoned "seed 70 tasks"
-- approach. Left as-is it would block materializing day N of any second plan
-- instance, so it now covers legacy seed tasks only (spec §15.2).
drop index if exists public.universal_tasks_user_source_template_day_idx;
create unique index if not exists universal_tasks_user_source_template_day_idx
  on public.universal_tasks (user_id, source, template_key, template_day_index)
  where source = 'mcat_phase_0_seed'
    and template_key is not null
    and template_day_index is not null;

-- ---------------------------------------------------------------------------
-- Per-user MCAT meta and plan-day logging dismissal.
-- ---------------------------------------------------------------------------
alter table public.mcat_foundation_states
  add column if not exists stage text not null default 'Foundation Builder';

-- Set when the user clears a completed day that has nothing to log, so it
-- leaves "Needs logging" without inventing a session (spec §15.3).
alter table public.mcat_plan_occurrences
  add column if not exists logging_dismissed_at timestamptz;
