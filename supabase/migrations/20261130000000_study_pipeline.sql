-- Academics study pipeline.
--
-- Models the real study process instead of another tracker:
--   01 Hedy   -> lecture captures, professor explanations, examples, verbal emphasis
--   02 Canvas -> slides, assignments, quizzes, study guides, practice problems, exam objectives
--   03 Study doc -> one professor-specific synthesis built from 01 + 02
-- plus the record of studying itself: exams, AI study sessions (mode, how much
-- help was needed, error types, the session's continuation record), topics with
-- a mastery level history and delayed retest dates, and unassisted practice
-- attempts, which record how the user does without AI.
--
-- Questions and problems are deliberately not stored: they live in the AI
-- study conversations. Life OS keeps the evidence of studying, not the content.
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
      -- 01 Hedy: what happened during instruction
      'lecture_capture',
      'professor_explanation',
      'example',
      'verbal_emphasis',
      'exam_announcement',
      'exclusion',
      'student_question',
      'professor_correction',
      'analogy',
      'terminology',
      -- 02 Canvas: the documented source of record
      'syllabus',
      'module',
      'slides',
      'assignment',
      'homework',
      'quiz',
      'practice_exam',
      'study_guide',
      'practice_problems',
      'exam_objectives',
      'announcement',
      'rubric',
      'lab',
      'instructor_feedback',
      'reading',
      'answer_key',
      'supplementary'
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
  exam_id uuid,
  version text not null default 'v1' check (version in ('v1', 'v2', 'v3', 'v4', 'v5', 'v6')),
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

create table if not exists public.study_exams (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid not null references public.study_courses(id) on delete cascade,
  title text not null,
  exam_date date,
  format text,
  scope_confirmed text,
  scope_excluded text,
  scope_unknown text,
  permitted_resources text,
  status text not null default 'upcoming' check (status in ('upcoming', 'taken')),
  debrief text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists study_exams_user_course_idx
  on public.study_exams (user_id, course_id, exam_date);

alter table public.study_docs
  drop constraint if exists study_docs_exam_id_fkey;
alter table public.study_docs
  add constraint study_docs_exam_id_fkey
  foreign key (exam_id) references public.study_exams(id) on delete set null;
create index if not exists study_docs_exam_idx on public.study_docs (exam_id);

-- One row per AI study conversation (or a no-AI session). Counts are how many
-- problems ended at each rung of the assistance ladder; the problems
-- themselves stay in the AI conversation.
create table if not exists public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid not null references public.study_courses(id) on delete cascade,
  exam_id uuid references public.study_exams(id) on delete set null,
  session_date date not null default current_date,
  minutes integer check (minutes is null or minutes >= 0),
  mode text not null check (
    mode in (
      'reconnaissance',
      'diagnostic',
      'instruction',
      'socratic',
      'professor_practice',
      'problem_lab',
      'retrieval',
      'teach_back',
      'error_repair',
      'exam_simulation',
      'exam_debrief'
    )
  ),
  ai_used boolean not null default true,
  doc_version text check (doc_version is null or doc_version in ('v1', 'v2', 'v3', 'v4', 'v5', 'v6')),
  solved_independently integer not null default 0 check (solved_independently >= 0),
  solved_with_hints integer not null default 0 check (solved_with_hints >= 0),
  needed_explanation integer not null default 0 check (needed_explanation >= 0),
  error_types text[] not null default '{}' check (
    error_types <@ array[
      'knowledge_gap',
      'misconception',
      'recognition',
      'method',
      'calculation',
      'interpretation',
      'reading',
      'recall',
      'transfer',
      'confidence'
    ]::text[]
  ),
  continuation_record text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists study_sessions_user_course_idx
  on public.study_sessions (user_id, course_id, session_date desc);
create index if not exists study_sessions_exam_idx on public.study_sessions (exam_id);

-- Mastery is tracked per topic, not per question. Levels follow the
-- 0-6 progression (unassessed .. retained); it is an organizing framework,
-- not a score.
create table if not exists public.study_topics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid not null references public.study_courses(id) on delete cascade,
  exam_id uuid references public.study_exams(id) on delete set null,
  name text not null,
  unit text,
  mastery_level smallint not null default 0 check (mastery_level between 0 and 6),
  emphasized boolean not null default false,
  prerequisite boolean not null default false,
  retest_on date,
  last_evidence_on date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists study_topics_user_course_idx
  on public.study_topics (user_id, course_id);
create index if not exists study_topics_retest_idx
  on public.study_topics (user_id, retest_on)
  where retest_on is not null;
create index if not exists study_topics_exam_idx on public.study_topics (exam_id);

create table if not exists public.study_topic_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  topic_id uuid not null references public.study_topics(id) on delete cascade,
  session_id uuid references public.study_sessions(id) on delete set null,
  happened_on date not null default current_date,
  from_level smallint check (from_level between 0 and 6),
  to_level smallint not null check (to_level between 0 and 6),
  error_type text check (
    error_type is null or error_type in (
      'knowledge_gap',
      'misconception',
      'recognition',
      'method',
      'calculation',
      'interpretation',
      'reading',
      'recall',
      'transfer',
      'confidence'
    )
  ),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists study_topic_events_topic_idx
  on public.study_topic_events (user_id, topic_id, happened_on desc);
create index if not exists study_topic_events_session_idx on public.study_topic_events (session_id);

-- Cover each foreign key with an index that leads with it (Supabase advisor
-- 0001_unindexed_foreign_keys); the user_id-leading indexes above serve the
-- per-user queries.
create index if not exists study_sources_course_idx on public.study_sources (course_id);
create index if not exists study_docs_course_idx on public.study_docs (course_id);
create index if not exists study_unassisted_attempts_course_idx on public.study_unassisted_attempts (course_id);
create index if not exists study_exams_course_idx on public.study_exams (course_id);
create index if not exists study_sessions_course_idx on public.study_sessions (course_id);
create index if not exists study_topics_course_idx on public.study_topics (course_id);
create index if not exists study_topic_events_topic_only_idx on public.study_topic_events (topic_id);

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
    'study_unassisted_attempts',
    'study_exams',
    'study_sessions',
    'study_topics',
    'study_topic_events'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);

    execute format('drop policy if exists %I on public.%I', t || '_select_own', t);
    execute format(
      'create policy %I on public.%I for select using ((select auth.uid()) = user_id)',
      t || '_select_own', t
    );

    execute format('drop policy if exists %I on public.%I', t || '_insert_own', t);
    execute format(
      'create policy %I on public.%I for insert with check ((select auth.uid()) = user_id)',
      t || '_insert_own', t
    );

    execute format('drop policy if exists %I on public.%I', t || '_update_own', t);
    execute format(
      'create policy %I on public.%I for update using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)',
      t || '_update_own', t
    );

    execute format('drop policy if exists %I on public.%I', t || '_delete_own', t);
    execute format(
      'create policy %I on public.%I for delete using ((select auth.uid()) = user_id)',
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
