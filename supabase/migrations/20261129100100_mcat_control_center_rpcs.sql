-- MCAT Study Control Center — atomic mutation RPCs (spec §14.2, §15.1, §15.3).
-- Thin transactional wrappers: TypeScript builds the payloads, these functions
-- commit multi-table writes together. Every function is security invoker with
-- an empty search_path (RLS applies; every name is schema-qualified), checks
-- auth.uid() itself, and is executable only by signed-in users.
-- Idempotent: create or replace throughout.

-- ---------------------------------------------------------------------------
-- Shared: upsert one topic's mutable progress for the caller. Used by
-- mcat_log_session and mcat_log_error so the column mapping lives in one
-- place. Explicit column list: created_at / updated_at keep their defaults.
-- ---------------------------------------------------------------------------
create or replace function public.mcat_upsert_topic_progress(p_topic jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;
  if coalesce(p_topic->>'topic_id', '') = '' then
    raise exception 'Topic progress needs a topic_id';
  end if;

  insert into public.mcat_topics (
    user_id, topic_id, status, weakness, retest_urgency, questions_attempted,
    questions_correct, explanation_confidence, retest_success, flashcards_due,
    last_reviewed, last_retested, next_review_date, interval_days, ease_factor,
    last_reviewed_at
  )
  values (
    v_uid,
    p_topic->>'topic_id',
    coalesce(p_topic->>'status', 'Not learned yet'),
    coalesce((p_topic->>'weakness')::numeric, 4),
    coalesce((p_topic->>'retest_urgency')::numeric, 2),
    coalesce((p_topic->>'questions_attempted')::integer, 0),
    coalesce((p_topic->>'questions_correct')::integer, 0),
    coalesce((p_topic->>'explanation_confidence')::numeric, 3),
    coalesce((p_topic->>'retest_success')::numeric, 0),
    coalesce((p_topic->>'flashcards_due')::integer, 0),
    nullif(p_topic->>'last_reviewed', '')::date,
    nullif(p_topic->>'last_retested', '')::date,
    nullif(p_topic->>'next_review_date', '')::date,
    coalesce((p_topic->>'interval_days')::integer, 0),
    coalesce((p_topic->>'ease_factor')::numeric, 2.5),
    nullif(p_topic->>'last_reviewed_at', '')::timestamptz
  )
  on conflict (user_id, topic_id) do update set
    status = excluded.status,
    weakness = excluded.weakness,
    retest_urgency = excluded.retest_urgency,
    questions_attempted = excluded.questions_attempted,
    questions_correct = excluded.questions_correct,
    explanation_confidence = excluded.explanation_confidence,
    retest_success = excluded.retest_success,
    flashcards_due = excluded.flashcards_due,
    last_reviewed = excluded.last_reviewed,
    last_retested = excluded.last_retested,
    next_review_date = excluded.next_review_date,
    interval_days = excluded.interval_days,
    ease_factor = excluded.ease_factor,
    last_reviewed_at = excluded.last_reviewed_at,
    updated_at = now();
end;
$$;

-- ---------------------------------------------------------------------------
-- Seed: create the active plan instance (if absent) and insert missing days.
-- Race-safe: on conflict against the active-instance and day indexes.
-- ---------------------------------------------------------------------------
create or replace function public.mcat_seed_phase0(
  p_template_key text,
  p_phase_name text,
  p_seed_start_date date,
  p_seed_end_date date,
  p_total_planned_minutes integer,
  p_occurrences jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_instance public.mcat_plan_instances%rowtype;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  insert into public.mcat_plan_instances
    (user_id, template_key, phase_name, seed_start_date, seed_end_date,
     total_planned_minutes, status)
  values
    (v_uid, p_template_key, p_phase_name, p_seed_start_date, p_seed_end_date,
     p_total_planned_minutes, 'active')
  on conflict (user_id, template_key) where status = 'active' do nothing;

  select * into v_instance
  from public.mcat_plan_instances
  where user_id = v_uid and template_key = p_template_key and status = 'active';
  if not found then
    raise exception 'Failed to resolve an active MCAT plan instance';
  end if;

  insert into public.mcat_plan_occurrences (
    user_id, plan_instance_id, template_key, template_day_index,
    template_week_index, planned_date, learning_type, topic, title,
    description, estimated_minutes, status, generated_from
  )
  select
    v_uid, v_instance.id, p_template_key,
    (occ->>'template_day_index')::integer,
    (occ->>'template_week_index')::integer,
    (occ->>'planned_date')::date,
    occ->>'learning_type',
    occ->>'topic',
    occ->>'title',
    occ->>'description',
    (occ->>'estimated_minutes')::integer,
    'planned',
    coalesce(occ->'generated_from', '{}'::jsonb)
  from jsonb_array_elements(coalesce(p_occurrences, '[]'::jsonb)) as occ
  on conflict (user_id, plan_instance_id, template_key, template_day_index)
    do nothing;

  return jsonb_build_object(
    'plan_instance_id', v_instance.id,
    'seed_start_date', v_instance.seed_start_date,
    'occurrence_count',
      (select count(*) from public.mcat_plan_occurrences
        where plan_instance_id = v_instance.id and user_id = v_uid)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Restart (spec §15.1): archive the active plan, skip its unfinished days,
-- archive their open tasks, then seed a fresh plan — all or nothing.
-- ---------------------------------------------------------------------------
create or replace function public.mcat_restart_plan(
  p_template_key text,
  p_phase_name text,
  p_seed_start_date date,
  p_seed_end_date date,
  p_total_planned_minutes integer,
  p_occurrences jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_now timestamptz := now();
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  update public.universal_tasks t
    set status = 'archived',
        archived_at = coalesce(t.archived_at, v_now),
        daily_role = null,
        updated_at = v_now
  where t.user_id = v_uid
    and coalesce(t.status, '') not in ('done', 'archived', 'trashed')
    and exists (
      select 1
      from public.mcat_plan_occurrences o
      join public.mcat_plan_instances i on i.id = o.plan_instance_id
      where i.user_id = v_uid
        and i.template_key = p_template_key
        and i.status = 'active'
        and o.status in ('planned', 'available', 'in_progress')
        and (t.mcat_occurrence_id = o.id or t.id = o.linked_task_id)
    );

  update public.mcat_plan_occurrences o
    set status = 'skipped',
        skipped_at = coalesce(o.skipped_at, v_now),
        skipped_reason = 'Plan restarted'
  where o.user_id = v_uid
    and o.status in ('planned', 'available', 'in_progress')
    and o.plan_instance_id in (
      select id from public.mcat_plan_instances
      where user_id = v_uid and template_key = p_template_key and status = 'active'
    );

  update public.mcat_plan_instances
    set status = 'archived', updated_at = v_now
  where user_id = v_uid and template_key = p_template_key and status = 'active';

  return public.mcat_seed_phase0(
    p_template_key, p_phase_name, p_seed_start_date, p_seed_end_date,
    p_total_planned_minutes, p_occurrences
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Start: activate a day and create-or-reuse exactly one linked task (§7).
-- Resolution: linked task -> task by mcat_occurrence_id -> legacy seed task
-- for the same template day -> insert. The task insert uses an explicit
-- column list so table defaults apply (spec §15.3).
-- ---------------------------------------------------------------------------
create or replace function public.mcat_start_occurrence(
  p_occurrence_id uuid,
  p_task jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_occ public.mcat_plan_occurrences%rowtype;
  v_task_id uuid;
  v_now timestamptz := now();
  v_zero uuid := '00000000-0000-0000-0000-000000000000'::uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  -- Row lock serializes two tabs starting the same day.
  select * into v_occ
  from public.mcat_plan_occurrences
  where id = p_occurrence_id and user_id = v_uid
  for update;
  if not found then
    raise exception 'MCAT occurrence % not found', p_occurrence_id;
  end if;
  if v_occ.status not in ('planned', 'available', 'in_progress') then
    raise exception 'MCAT occurrence % is %, so it cannot be started', p_occurrence_id, v_occ.status;
  end if;

  -- One in-progress day per plan (mcat_plan_occurrences_one_in_progress_idx).
  update public.mcat_plan_occurrences
    set status = 'available'
  where user_id = v_uid
    and status = 'in_progress'
    and id <> p_occurrence_id
    and coalesce(plan_instance_id, v_zero) = coalesce(v_occ.plan_instance_id, v_zero);

  if v_occ.linked_task_id is not null then
    select id into v_task_id from public.universal_tasks
    where id = v_occ.linked_task_id and user_id = v_uid;
  end if;
  if v_task_id is null then
    select id into v_task_id from public.universal_tasks
    where user_id = v_uid and mcat_occurrence_id = p_occurrence_id;
  end if;
  if v_task_id is null then
    select id into v_task_id from public.universal_tasks
    where user_id = v_uid
      and source = 'mcat_phase_0_seed'
      and mcat_occurrence_id is null
      and template_key = v_occ.template_key
      and template_day_index = v_occ.template_day_index
    order by created_at
    limit 1;
  end if;

  if v_task_id is null then
    insert into public.universal_tasks (
      id, user_id, title, description, task_type, domain, due_date,
      estimated_minutes, priority, priority_score, consequence_level, status,
      daily_role, notes, source, template_key, template_day_index,
      template_week_index, template_phase, generated_from, mcat_occurrence_id
    )
    values (
      coalesce(nullif(p_task->>'id', '')::uuid, gen_random_uuid()),
      v_uid,
      coalesce(nullif(p_task->>'title', ''), v_occ.title),
      p_task->>'description',
      coalesce(nullif(p_task->>'task_type', ''), 'MCAT'),
      coalesce(nullif(p_task->>'domain', ''), nullif(p_task->>'task_type', ''), 'MCAT'),
      nullif(p_task->>'due_date', '')::timestamptz,
      coalesce((p_task->>'estimated_minutes')::integer, v_occ.estimated_minutes),
      p_task->>'priority',
      nullif(p_task->>'priority_score', '')::numeric,
      p_task->>'consequence_level',
      'today',
      coalesce(nullif(p_task->>'daily_role', ''), 'Must Do'),
      p_task->>'notes',
      'mcat_active_study',
      v_occ.template_key,
      v_occ.template_day_index,
      v_occ.template_week_index,
      p_task->>'template_phase',
      coalesce(p_task->'generated_from', '{}'::jsonb),
      p_occurrence_id
    )
    on conflict (user_id, mcat_occurrence_id) where mcat_occurrence_id is not null
      do nothing
    returning id into v_task_id;

    if v_task_id is null then
      select id into v_task_id from public.universal_tasks
      where user_id = v_uid and mcat_occurrence_id = p_occurrence_id;
    end if;
  end if;

  -- Reused or adopted task becomes today's linked MCAT task. A task trashed
  -- in the Daily OS comes back too: isTrashedTask() also checks deleted_at,
  -- so leaving it set would hide the day's only task. It also takes the due
  -- date the client sends (today's local midnight for an overdue day), so an
  -- adopted seed task or a re-started day does not show as overdue.
  update public.universal_tasks
    set status = 'today',
        source = 'mcat_active_study',
        mcat_occurrence_id = p_occurrence_id,
        daily_role = coalesce(daily_role, 'Must Do'),
        due_date = coalesce(nullif(p_task->>'due_date', '')::timestamptz, due_date),
        completed_at = null,
        archived_at = null,
        deleted_at = null,
        updated_at = v_now
  where id = v_task_id and user_id = v_uid;

  update public.mcat_plan_occurrences
    set status = 'in_progress',
        started_at = coalesce(started_at, v_now),
        linked_task_id = v_task_id
  where id = p_occurrence_id and user_id = v_uid;

  return jsonb_build_object('occurrence_id', p_occurrence_id, 'task_id', v_task_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Mark done: complete the day and its linked task together. Never logs a
-- session ("log later"). p_completed_at carries the task's completion time
-- when reconciling a task finished in the Daily OS (spec §15.4).
-- ---------------------------------------------------------------------------
create or replace function public.mcat_mark_done(
  p_occurrence_id uuid,
  p_completed_at timestamptz default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_occ public.mcat_plan_occurrences%rowtype;
  v_task_id uuid;
  v_at timestamptz := coalesce(p_completed_at, now());
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  select * into v_occ
  from public.mcat_plan_occurrences
  where id = p_occurrence_id and user_id = v_uid
  for update;
  if not found then
    raise exception 'MCAT occurrence % not found', p_occurrence_id;
  end if;
  if v_occ.status = 'skipped' then
    raise exception 'MCAT occurrence % was skipped, so it cannot be marked done', p_occurrence_id;
  end if;

  update public.mcat_plan_occurrences
    set status = 'completed', completed_at = coalesce(completed_at, v_at)
  where id = p_occurrence_id and user_id = v_uid;

  -- linked_task_id may be null or stale; mcat_occurrence_id is the durable link.
  if v_occ.linked_task_id is not null then
    select id into v_task_id from public.universal_tasks
    where id = v_occ.linked_task_id and user_id = v_uid;
  end if;
  if v_task_id is null then
    select id into v_task_id from public.universal_tasks
    where user_id = v_uid and mcat_occurrence_id = p_occurrence_id;
  end if;

  if v_task_id is not null then
    update public.universal_tasks
      set status = 'done',
          completed_at = coalesce(completed_at, v_at),
          daily_role = null,
          updated_at = now()
    where id = v_task_id and user_id = v_uid;
  end if;

  return jsonb_build_object('occurrence_id', p_occurrence_id, 'task_id', v_task_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Log results: insert one session and upsert topic progress together.
-- A second log for the same day fails on mcat_sessions_occurrence_unique_idx
-- and the whole call rolls back (spec §14.4).
-- ---------------------------------------------------------------------------
create or replace function public.mcat_log_session(
  p_session jsonb,
  p_topic jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_session_id uuid;
  v_occurrence_id uuid := nullif(p_session->>'occurrence_id', '')::uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  -- A linked plan day must be the caller's; guards the global unique index.
  if v_occurrence_id is not null and not exists (
    select 1 from public.mcat_plan_occurrences
    where id = v_occurrence_id and user_id = v_uid
  ) then
    raise exception 'MCAT occurrence % not found for current user', v_occurrence_id;
  end if;

  insert into public.mcat_sessions (
    user_id, occurrence_id, date, topic_id, minutes, questions_attempted,
    questions_correct, confidence_before, confidence_after, mistake_types,
    notes, flashcards_made
  )
  values (
    v_uid,
    v_occurrence_id,
    (p_session->>'date')::date,
    p_session->>'topic_id',
    coalesce((p_session->>'minutes')::integer, 0),
    coalesce((p_session->>'questions_attempted')::integer, 0),
    coalesce((p_session->>'questions_correct')::integer, 0),
    nullif(p_session->>'confidence_before', '')::integer,
    nullif(p_session->>'confidence_after', '')::integer,
    array(select jsonb_array_elements_text(coalesce(p_session->'mistake_types', '[]'::jsonb))),
    p_session->>'notes',
    coalesce((p_session->>'flashcards_made')::integer, 0)
  )
  returning id into v_session_id;

  perform public.mcat_upsert_topic_progress(p_topic);

  return jsonb_build_object('session_id', v_session_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Log an error: insert it and apply the topic bump together (spec §15.3).
-- ---------------------------------------------------------------------------
create or replace function public.mcat_log_error(
  p_error jsonb,
  p_topic jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_error_id uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  insert into public.mcat_errors (user_id, date, topic_id, type, note, resolved)
  values (
    v_uid,
    (p_error->>'date')::date,
    p_error->>'topic_id',
    p_error->>'type',
    p_error->>'note',
    false
  )
  returning id into v_error_id;

  perform public.mcat_upsert_topic_progress(p_topic);

  return jsonb_build_object('error_id', v_error_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Skip with a reason; archive the linked task. A completed day stays done.
-- ---------------------------------------------------------------------------
create or replace function public.mcat_skip_occurrence(
  p_occurrence_id uuid,
  p_reason text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_occ public.mcat_plan_occurrences%rowtype;
  v_task_id uuid;
  v_now timestamptz := now();
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'Skip reason is required';
  end if;

  select * into v_occ
  from public.mcat_plan_occurrences
  where id = p_occurrence_id and user_id = v_uid
  for update;
  if not found then
    raise exception 'MCAT occurrence % not found', p_occurrence_id;
  end if;
  if v_occ.status = 'completed' then
    raise exception 'MCAT occurrence % is completed, so it cannot be skipped', p_occurrence_id;
  end if;

  update public.mcat_plan_occurrences
    set status = 'skipped',
        skipped_at = coalesce(skipped_at, v_now),
        skipped_reason = trim(p_reason)
  where id = p_occurrence_id and user_id = v_uid;

  if v_occ.linked_task_id is not null then
    select id into v_task_id from public.universal_tasks
    where id = v_occ.linked_task_id and user_id = v_uid;
  end if;
  if v_task_id is null then
    select id into v_task_id from public.universal_tasks
    where user_id = v_uid and mcat_occurrence_id = p_occurrence_id;
  end if;

  if v_task_id is not null then
    update public.universal_tasks
      set status = 'archived',
          archived_at = coalesce(archived_at, v_now),
          daily_role = null,
          updated_at = v_now
    where id = v_task_id and user_id = v_uid and coalesce(status, '') <> 'done';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reschedule: the day stays actionable (status -> planned) so overdue
-- detection still applies on the new date (spec §14.1). p_due_at is the new
-- date's local midnight from the browser; date::timestamptz here would be UTC
-- midnight and read back a day early in US time zones (spec §15.3).
-- ---------------------------------------------------------------------------
create or replace function public.mcat_move_occurrence(
  p_occurrence_id uuid,
  p_new_date date,
  p_due_at timestamptz default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_occ public.mcat_plan_occurrences%rowtype;
  v_task_id uuid;
  v_now timestamptz := now();
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;
  if p_new_date is null then
    raise exception 'A new date is required';
  end if;

  select * into v_occ
  from public.mcat_plan_occurrences
  where id = p_occurrence_id and user_id = v_uid
  for update;
  if not found then
    raise exception 'MCAT occurrence % not found', p_occurrence_id;
  end if;
  if v_occ.status not in ('planned', 'available', 'in_progress') then
    raise exception 'MCAT occurrence % is %, so it cannot be rescheduled', p_occurrence_id, v_occ.status;
  end if;

  update public.mcat_plan_occurrences
    set planned_date = p_new_date,
        moved_from_date = coalesce(moved_from_date, v_occ.planned_date),
        status = 'planned'
  where id = p_occurrence_id and user_id = v_uid;

  if v_occ.linked_task_id is not null then
    select id into v_task_id from public.universal_tasks
    where id = v_occ.linked_task_id and user_id = v_uid;
  end if;
  if v_task_id is null then
    select id into v_task_id from public.universal_tasks
    where user_id = v_uid and mcat_occurrence_id = p_occurrence_id;
  end if;

  if v_task_id is not null then
    update public.universal_tasks
      set due_date = coalesce(p_due_at, p_new_date::timestamptz),
          status = case when status = 'today' then 'scheduled' else status end,
          updated_at = v_now
    where id = v_task_id and user_id = v_uid;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Only signed-in users (and the service role) may call these.
-- ---------------------------------------------------------------------------
revoke execute on function public.mcat_upsert_topic_progress(jsonb) from public, anon;
revoke execute on function public.mcat_seed_phase0(text, text, date, date, integer, jsonb) from public, anon;
revoke execute on function public.mcat_restart_plan(text, text, date, date, integer, jsonb) from public, anon;
revoke execute on function public.mcat_start_occurrence(uuid, jsonb) from public, anon;
revoke execute on function public.mcat_mark_done(uuid, timestamptz) from public, anon;
revoke execute on function public.mcat_log_session(jsonb, jsonb) from public, anon;
revoke execute on function public.mcat_log_error(jsonb, jsonb) from public, anon;
revoke execute on function public.mcat_skip_occurrence(uuid, text) from public, anon;
revoke execute on function public.mcat_move_occurrence(uuid, date, timestamptz) from public, anon;

grant execute on function public.mcat_upsert_topic_progress(jsonb) to authenticated, service_role;
grant execute on function public.mcat_seed_phase0(text, text, date, date, integer, jsonb) to authenticated, service_role;
grant execute on function public.mcat_restart_plan(text, text, date, date, integer, jsonb) to authenticated, service_role;
grant execute on function public.mcat_start_occurrence(uuid, jsonb) to authenticated, service_role;
grant execute on function public.mcat_mark_done(uuid, timestamptz) to authenticated, service_role;
grant execute on function public.mcat_log_session(jsonb, jsonb) to authenticated, service_role;
grant execute on function public.mcat_log_error(jsonb, jsonb) to authenticated, service_role;
grant execute on function public.mcat_skip_occurrence(uuid, text) to authenticated, service_role;
grant execute on function public.mcat_move_occurrence(uuid, date, timestamptz) to authenticated, service_role;
