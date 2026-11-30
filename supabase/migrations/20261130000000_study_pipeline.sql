-- Academics study pipeline.
--
-- Models the real study process instead of another tracker:
--   01 Hedy   -> lecture captures, professor explanations, examples, verbal emphasis
--   02 Canvas -> slides, assignments, quizzes, study guides, practice problems, exam objectives
--   03 Study doc -> one professor-specific synthesis built from 01 + 02
-- plus unassisted practice attempts, which record how the user does without AI.
--
-- external_ref columns are reserved for a later Hedy / Canvas import so
-- re-imports can update rows in place. Nothing in this migration connects
-- to either service.

create table if not exists public.study_courses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_name text not null,
  professor text,
  term text,
  hedy_ref text,
  canvas_ref text,
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists study_courses_user_idx
  on public.study_courses (user_id, archived_at);

create table if not exists public.study_sources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid not null references public.study_courses(id) on delete cascade,
  stage text not null check (stage in ('hedy', 'canvas')),
  kind text not null check (
    kind in (
      'lecture_capture',
      'professor_explanation',
      'example',
      'verbal_emphasis',
      'slides',
      'assignment',
      'quiz',
      'study_guide',
      'practice_problems',
      'exam_objectives'
    )
  ),
  title text not null,
  unit text,
  source_date date,
  content text,
  link text,
  external_ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists study_sources_user_course_idx
  on public.study_sources (user_id, course_id, stage);

create unique index if not exists study_sources_external_ref_idx
  on public.study_sources (user_id, stage, external_ref)
  where external_ref is not null;

create table if not exists public.study_docs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid not null references public.study_courses(id) on delete cascade,
  title text not null,
  unit text,
  body text not null default '',
  source_ids jsonb not null default '[]'::jsonb,
  synthesized_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists study_docs_user_course_idx
  on public.study_docs (user_id, course_id);

create table if not exists public.study_unassisted_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid not null references public.study_courses(id) on delete cascade,
  unit text,
  attempted_on date not null default current_date,
  material text,
  items_attempted integer not null check (items_attempted > 0),
  items_correct integer not null check (items_correct >= 0),
  minutes integer,
  no_ai_confirmed boolean not null default false,
  broke_down text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint study_unassisted_attempts_correct_lte_attempted
    check (items_correct <= items_attempted),
  constraint study_unassisted_attempts_no_ai
    check (no_ai_confirmed)
);

create index if not exists study_unassisted_attempts_user_course_idx
  on public.study_unassisted_attempts (user_id, course_id, attempted_on desc);

-- ---------------------------------------------------------------
-- RLS: each user sees and writes only their own rows.
-- ---------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'study_courses',
    'study_sources',
    'study_docs',
    'study_unassisted_attempts'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);

    execute format('drop policy if exists %I on public.%I', t || '_select_own', t);
    execute format(
      'create policy %I on public.%I for select using (auth.uid() = user_id)',
      t || '_select_own', t
    );

    execute format('drop policy if exists %I on public.%I', t || '_insert_own', t);
    execute format(
      'create policy %I on public.%I for insert with check (auth.uid() = user_id)',
      t || '_insert_own', t
    );

    execute format('drop policy if exists %I on public.%I', t || '_update_own', t);
    execute format(
      'create policy %I on public.%I for update using (auth.uid() = user_id) with check (auth.uid() = user_id)',
      t || '_update_own', t
    );

    execute format('drop policy if exists %I on public.%I', t || '_delete_own', t);
    execute format(
      'create policy %I on public.%I for delete using (auth.uid() = user_id)',
      t || '_delete_own', t
    );

    execute format(
      'grant select, insert, update, delete on public.%I to authenticated', t
    );
    execute format('grant all on public.%I to service_role', t);

    execute format('drop trigger if exists %I on public.%I', 'set_' || t || '_updated_at', t);
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.set_updated_at()',
      'set_' || t || '_updated_at', t
    );
  end loop;
end $$;
