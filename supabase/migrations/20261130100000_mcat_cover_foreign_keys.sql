-- MCAT Study Control Center — give every MCAT plan-day foreign key an index
-- that leads with its own column (Supabase performance advisor lint
-- unindexed_foreign_keys). Without one, deleting the referenced row scans
-- the whole referencing table to apply the on delete action.
--
--   universal_tasks.mcat_occurrence_id -> mcat_plan_occurrences (set null)
--     Only covered by universal_tasks_user_mcat_occurrence_idx, which leads
--     with user_id. Added by 20261129100000_mcat_control_center_schema.
--   mcat_plan_occurrences.linked_task_id -> universal_tasks (set null)
--     Every task delete scanned the occurrences table.
--   mcat_plan_occurrences.plan_instance_id -> mcat_plan_instances (cascade)
--     Only covered by indexes that lead with user_id.
--
-- All three columns are nullable, so the indexes are partial: the foreign
-- key's lookup (column = $1) implies not null. Idempotent.

create index if not exists universal_tasks_mcat_occurrence_idx
  on public.universal_tasks (mcat_occurrence_id)
  where mcat_occurrence_id is not null;

create index if not exists mcat_plan_occurrences_linked_task_idx
  on public.mcat_plan_occurrences (linked_task_id)
  where linked_task_id is not null;

create index if not exists mcat_plan_occurrences_plan_instance_idx
  on public.mcat_plan_occurrences (plan_instance_id)
  where plan_instance_id is not null;
