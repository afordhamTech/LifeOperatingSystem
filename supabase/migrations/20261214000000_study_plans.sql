-- Dated study checklists stay separate from evidence in study_sessions,
-- study_topics and study_unassisted_attempts. The same plan ID may be reused
-- across courses. A composite FK prevents references to another user's course
-- even for writes made outside the browser.
create unique index if not exists study_courses_id_user_idx
  on public.study_courses (id, user_id);

create table if not exists public.study_plans (
  user_id uuid not null,
  course_id uuid not null,
  plan_id text not null check (plan_id ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'),
  payload jsonb not null,
  revision serial,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, course_id, plan_id),
  foreign key (course_id, user_id) references public.study_courses (id, user_id)
    on delete cascade,
  constraint study_plans_payload_check check ((
    payload @> jsonb_build_object('schema', 'life-os-study-plan/1', 'id', plan_id)
    and payload - array['schema', 'id', 'course', 'title', 'steps'] = '{}'::jsonb
    and jsonb_typeof(payload->'course') = 'string'
    and char_length(btrim(payload->>'course')) between 1 and 120
    and jsonb_typeof(payload->'title') = 'string'
    and char_length(btrim(payload->>'title')) between 1 and 160
    and jsonb_typeof(payload->'steps') = 'array'
    and jsonb_array_length(payload->'steps') between 1 and 200
  ) is true)
);

create index if not exists study_plans_course_user_idx
  on public.study_plans (course_id, user_id);

-- A fresh integer on every write, including a delete followed by a new
-- import of the same plan. A stale editor must not overwrite either case.
create or replace function public.bump_study_plan_revision()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.revision := nextval('public.study_plans_revision_seq');
  new.updated_at := now();
  return new;
end;
$$;

revoke execute on function public.bump_study_plan_revision() from public, anon, authenticated;
drop trigger if exists study_plans_before_update on public.study_plans;
create trigger study_plans_before_update
  before update on public.study_plans
  for each row execute function public.bump_study_plan_revision();

alter table public.study_plans enable row level security;
drop policy if exists study_plans_own on public.study_plans;
create policy study_plans_own on public.study_plans
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- The client can replace a checklist, never its owner, course or revision.
revoke all on public.study_plans from public, anon, authenticated;
grant select, delete, insert (user_id, course_id, plan_id, payload),
  update (payload) on public.study_plans to authenticated;
grant all on public.study_plans to service_role;
revoke all on sequence public.study_plans_revision_seq from public, anon, authenticated;
grant usage on sequence public.study_plans_revision_seq to authenticated, service_role;
