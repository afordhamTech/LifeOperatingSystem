-- MCAT Study Control Center — evaluate auth.uid() once per statement in the
-- mcat_plan_instances policies.
--
-- The Supabase performance advisor (lint 0003 auth_rls_initplan) flags these
-- four policies because a bare auth.uid() is re-evaluated for every row.
-- Wrapping it in a scalar subquery lets Postgres run it once. The rule is
-- unchanged: a signed-in user sees and writes only their own plan instances.
-- The other MCAT tables already use this form.
--
-- ALTER POLICY keeps each policy's name, command and roles, and re-applies
-- cleanly.

alter policy "mcat_plan_instances_select_own" on public.mcat_plan_instances
  using ((select auth.uid()) = user_id);

alter policy "mcat_plan_instances_insert_own" on public.mcat_plan_instances
  with check ((select auth.uid()) = user_id);

alter policy "mcat_plan_instances_update_own" on public.mcat_plan_instances
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter policy "mcat_plan_instances_delete_own" on public.mcat_plan_instances
  using ((select auth.uid()) = user_id);
