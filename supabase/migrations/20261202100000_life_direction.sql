-- Life OS direction layer (vision §II, §IV, §X, §XVI):
--   life_ambitions          revisable ambitions under the six permanent domains
--   capability_experiments  small real-world experiments that develop a capability
--   capability_evidence     optional dated notes on what happened in an experiment
--
-- No scores anywhere: experiments carry an evidence state (unassessed until the
-- owner evaluates it), ambitions carry none. Rows are soft-deleted through
-- archived_at. Child rows use owner-scoped composite foreign keys so a row can
-- only point at a parent owned by the same user.
--
-- Idempotent: safe to re-apply. Reuses public.set_updated_at() from
-- 20260505_0001_lifeee_v1_supabase.sql; does not redefine it.

-- ---------------------------------------------------------------------------
-- life_ambitions
-- ---------------------------------------------------------------------------
create table if not exists public.life_ambitions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  domain text not null,
  statement text not null,
  goal_type text,
  horizon text,
  why text,
  status text not null default 'active',
  revisit_on date,
  revised_from_id uuid,
  closing_note text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint life_ambitions_id_user_key unique (id, user_id),
  constraint life_ambitions_domain_chk
    check (domain in ('health', 'finance', 'relationships', 'clarity', 'craft', 'aliveness')),
  constraint life_ambitions_statement_chk
    check (char_length(btrim(statement)) between 1 and 500),
  constraint life_ambitions_goal_type_chk
    check (goal_type is null or goal_type in (
      'outcome', 'capability', 'maintenance', 'exploration', 'experiential',
      'relational', 'financial', 'structural', 'identity'
    )),
  constraint life_ambitions_horizon_chk
    check (horizon is null or horizon in ('lifetime', 'multi_year', 'annual', 'semester')),
  constraint life_ambitions_status_chk
    check (status in ('active', 'revised', 'concluded', 'set_aside')),
  constraint life_ambitions_not_own_revision_chk
    check (revised_from_id is null or revised_from_id <> id),
  -- A revision points at an earlier ambition of the same user.
  constraint life_ambitions_revised_from_fk
    foreign key (revised_from_id, user_id)
    references public.life_ambitions (id, user_id)
);

create index if not exists life_ambitions_user_status_idx
  on public.life_ambitions (user_id, status, domain);
create index if not exists life_ambitions_revised_from_user_idx
  on public.life_ambitions (revised_from_id, user_id);

alter table public.life_ambitions enable row level security;

drop policy if exists life_ambitions_select_own on public.life_ambitions;
create policy life_ambitions_select_own on public.life_ambitions
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists life_ambitions_insert_own on public.life_ambitions;
create policy life_ambitions_insert_own on public.life_ambitions
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists life_ambitions_update_own on public.life_ambitions;
create policy life_ambitions_update_own on public.life_ambitions
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists life_ambitions_delete_own on public.life_ambitions;
create policy life_ambitions_delete_own on public.life_ambitions
  for delete to authenticated using ((select auth.uid()) = user_id);

drop trigger if exists set_life_ambitions_updated_at on public.life_ambitions;
create trigger set_life_ambitions_updated_at
  before update on public.life_ambitions
  for each row execute function public.set_updated_at();

revoke all on public.life_ambitions from anon;
grant select, insert, update, delete on public.life_ambitions to authenticated;
grant all on public.life_ambitions to service_role;

-- ---------------------------------------------------------------------------
-- capability_experiments
-- ---------------------------------------------------------------------------
create table if not exists public.capability_experiments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  capability text not null,
  ambition_id uuid,
  objective text not null,
  practice text,
  evidence_sought text,
  status text not null default 'active',
  evidence_state text not null default 'unassessed',
  review_on date,
  outcome text,
  independent_now text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint capability_experiments_id_user_key unique (id, user_id),
  constraint capability_experiments_capability_chk
    check (capability in (
      'learning', 'reasoning', 'communication', 'social_adaptability', 'negotiation',
      'leadership', 'physical_strength', 'financial_reasoning', 'technical_fluency',
      'scientific_reasoning', 'creativity', 'practical_competence', 'emotional_regulation',
      'situational_awareness', 'judgment', 'follow_through', 'adaptability'
    )),
  constraint capability_experiments_objective_chk
    check (char_length(btrim(objective)) between 1 and 1000),
  constraint capability_experiments_status_chk
    check (status in ('active', 'paused', 'completed', 'stopped')),
  constraint capability_experiments_evidence_state_chk
    check (evidence_state in (
      'unknown', 'unassessed', 'stable', 'improving', 'deteriorating', 'requires_attention'
    )),
  -- An experiment may serve one of the same user's ambitions.
  constraint capability_experiments_ambition_fk
    foreign key (ambition_id, user_id)
    references public.life_ambitions (id, user_id)
);

create index if not exists capability_experiments_user_status_idx
  on public.capability_experiments (user_id, status, review_on);
create index if not exists capability_experiments_ambition_user_idx
  on public.capability_experiments (ambition_id, user_id);

alter table public.capability_experiments enable row level security;

drop policy if exists capability_experiments_select_own on public.capability_experiments;
create policy capability_experiments_select_own on public.capability_experiments
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists capability_experiments_insert_own on public.capability_experiments;
create policy capability_experiments_insert_own on public.capability_experiments
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists capability_experiments_update_own on public.capability_experiments;
create policy capability_experiments_update_own on public.capability_experiments
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists capability_experiments_delete_own on public.capability_experiments;
create policy capability_experiments_delete_own on public.capability_experiments
  for delete to authenticated using ((select auth.uid()) = user_id);

drop trigger if exists set_capability_experiments_updated_at on public.capability_experiments;
create trigger set_capability_experiments_updated_at
  before update on public.capability_experiments
  for each row execute function public.set_updated_at();

revoke all on public.capability_experiments from anon;
grant select, insert, update, delete on public.capability_experiments to authenticated;
grant all on public.capability_experiments to service_role;

-- ---------------------------------------------------------------------------
-- capability_evidence
-- ---------------------------------------------------------------------------
create table if not exists public.capability_evidence (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  experiment_id uuid not null,
  observed_on date not null default current_date,
  note text not null,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint capability_evidence_note_chk
    check (char_length(btrim(note)) between 1 and 2000),
  constraint capability_evidence_experiment_fk
    foreign key (experiment_id, user_id)
    references public.capability_experiments (id, user_id)
    on delete cascade
);

create index if not exists capability_evidence_experiment_user_idx
  on public.capability_evidence (experiment_id, user_id);
create index if not exists capability_evidence_user_observed_idx
  on public.capability_evidence (user_id, observed_on);

alter table public.capability_evidence enable row level security;

drop policy if exists capability_evidence_select_own on public.capability_evidence;
create policy capability_evidence_select_own on public.capability_evidence
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists capability_evidence_insert_own on public.capability_evidence;
create policy capability_evidence_insert_own on public.capability_evidence
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists capability_evidence_update_own on public.capability_evidence;
create policy capability_evidence_update_own on public.capability_evidence
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists capability_evidence_delete_own on public.capability_evidence;
create policy capability_evidence_delete_own on public.capability_evidence
  for delete to authenticated using ((select auth.uid()) = user_id);

drop trigger if exists set_capability_evidence_updated_at on public.capability_evidence;
create trigger set_capability_evidence_updated_at
  before update on public.capability_evidence
  for each row execute function public.set_updated_at();

revoke all on public.capability_evidence from anon;
grant select, insert, update, delete on public.capability_evidence to authenticated;
grant all on public.capability_evidence to service_role;
