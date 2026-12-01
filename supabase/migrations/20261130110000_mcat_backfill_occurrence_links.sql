-- MCAT Study Control Center — backfill universal_tasks.mcat_occurrence_id.
--
-- Tasks started before 20261129100000_mcat_control_center_schema added the
-- column are linked to their plan day only through
-- mcat_plan_occurrences.linked_task_id. The page loads MCAT tasks by
-- mcat_occurrence_id (fetchMcatTasks), so without this those tasks never
-- reach the snapshot. The RPCs already fall back to linked_task_id.
--
-- Idempotent: fills nulls only, and skips a plan day that another task of
-- the same user already holds (universal_tasks_user_mcat_occurrence_idx).

update public.universal_tasks t
   set mcat_occurrence_id = o.id
  from public.mcat_plan_occurrences o
 where o.linked_task_id = t.id
   and o.user_id = t.user_id
   and t.mcat_occurrence_id is null
   and not exists (
     select 1
       from public.universal_tasks other
      where other.user_id = t.user_id
        and other.mcat_occurrence_id = o.id
   );
