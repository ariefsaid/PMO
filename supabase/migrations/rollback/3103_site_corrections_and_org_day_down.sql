-- Rollback of 3103. Puts back the four functions as they were and drops the request id of a toolbox talk.
drop function if exists public.service_org_timezone(uuid);
drop function if exists public.next_procurement_doc_number_at(uuid, text, timestamptz);
drop function if exists public.safety_save_talk(uuid, text, text, timestamptz, jsonb, uuid);
drop index if exists public.safety_talks_client_request;
alter table public.safety_toolbox_talks drop column if exists client_request_id;
CREATE OR REPLACE FUNCTION public.correct_safety_day(p_day uuid, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  d public.safety_days%rowtype;
  v_new uuid;
  t record;
  v_talk uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  select * into d from public.safety_days where id = p_day and org_id = public.auth_org_id();
  if not found or not public.safety_may_enter(d.project_id) then
    raise exception 'not allowed to correct this safety day' using errcode = '42501';
  end if;
  if d.status <> 'locked' then
    raise exception 'only a locked safety day is corrected' using errcode = '23514';
  end if;
  if exists (select 1 from public.safety_days s where s.supersedes_id = d.id) then
    raise exception 'this safety day already has a correction' using errcode = '23505';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'a correction needs a reason' using errcode = '23514';
  end if;
  perform set_config('pmo.safety_internal', 'on', true);
  insert into public.safety_days (org_id, work_order_id, work_date, version, supersedes_id, correction_reason, author_id)
    values (d.org_id, d.work_order_id, d.work_date, d.version + 1, d.id, btrim(p_reason), auth.uid()) returning id into v_new;
  insert into public.safety_fitness_checks (org_id, day_id, worker_id, visitor_name, check_type_id, result, note)
    select org_id, v_new, worker_id, visitor_name, check_type_id, result, note from public.safety_fitness_checks where day_id = d.id;
  insert into public.safety_checklist_answers (org_id, day_id, item_id, label, position, answer, note)
    select org_id, v_new, item_id, label, position, answer, note from public.safety_checklist_answers where day_id = d.id;
  insert into public.safety_permits (org_id, day_id, permit_number, type_id, valid_from, valid_to, issued_by, state)
    select org_id, v_new, permit_number, type_id, valid_from, valid_to, issued_by, state from public.safety_permits where day_id = d.id;
  for t in select * from public.safety_toolbox_talks where day_id = d.id loop
    insert into public.safety_toolbox_talks (org_id, day_id, topic, presenter, held_at)
      values (t.org_id, v_new, t.topic, t.presenter, t.held_at) returning id into v_talk;
    insert into public.safety_toolbox_attendees (org_id, day_id, talk_id, worker_id, visitor_name)
      select org_id, v_new, v_talk, worker_id, visitor_name from public.safety_toolbox_attendees where talk_id = t.id;
    -- the same stored file stays readable through the original photo row (its id is in the object path)
    insert into public.safety_toolbox_photos (org_id, day_id, talk_id, file_path, uploaded_by)
      select org_id, v_new, v_talk, file_path, uploaded_by from public.safety_toolbox_photos where talk_id = t.id;
  end loop;
  perform set_config('pmo.safety_internal', 'off', true);
  return v_new;
end $function$
;
CREATE OR REPLACE FUNCTION public.remind_late_site_checkpoints(p_now timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare r record; v_pm uuid; v_to uuid[]; v_who uuid; v_n integer := 0; v_label text;
begin
  for r in
    select c.id, c.org_id, c.work_order_id, c.crew_id, c.name, c.due_at, cr.name as crew_name, cr.field_controller_id,
           w.project_id, coalesce(nullif(concat_ws(' · ', w.wo_number, w.title), ''), 'Work order') as wo_label
      from public.site_checkpoints c
      join public.organizations og on og.id = c.org_id
      join public.crews cr on cr.id = c.crew_id
      join public.work_orders w on w.id = c.work_order_id and w.status = 'Issued'
     where c.recorded_at is null and c.late_notified_at is null
       and p_now > c.due_at + c.grace_minutes * interval '1 minute'
       and c.work_date = (p_now at time zone coalesce(og.default_timezone, 'UTC'))::date
       -- an organisation whose list is now empty has switched the feature off
       and exists (select 1 from public.site_checkpoint_templates t where t.org_id = c.org_id)
     order by c.due_at
       for update of c skip locked
  loop
    begin
      update public.site_checkpoints set late_notified_at = p_now where id = r.id;
      v_to := array[]::uuid[];
      if r.field_controller_id is not null and exists (
           select 1 from public.profiles p where p.id = r.field_controller_id and p.org_id = r.org_id and p.status = 'active') then
        v_to := array[r.field_controller_id];
      else
        select p.project_manager_id into v_pm from public.projects p
          join public.profiles m on m.id = p.project_manager_id and m.org_id = r.org_id and m.status = 'active'
         where p.id = r.project_id;
        if v_pm is not null then
          v_to := array[v_pm];
        else
          v_to := coalesce((select array_agg(p.id) from public.profiles p
                             where p.org_id = r.org_id and p.role = 'Admin' and p.status = 'active'), array[]::uuid[]);
        end if;
      end if;
      v_label := r.name || ' · ' || r.crew_name;
      foreach v_who in array v_to loop
        perform public.notify_workflow_user(r.org_id, v_who, 'Checkpoint is late', v_label, 'warning',
                                            'work_order', r.work_order_id, r.wo_label);
      end loop;
      perform public.log_audit('site_checkpoint.late_notified', r.org_id, null, r.id,
        jsonb_build_object('work_order_id', r.work_order_id, 'crew_id', r.crew_id, 'recipients', to_jsonb(v_to)));
      v_n := v_n + 1;
    exception when others then
      raise warning 'remind_late_site_checkpoints: checkpoint % skipped: %', r.id, sqlerrm;
    end;
  end loop;
  return v_n;
end; $function$
;
CREATE OR REPLACE FUNCTION public.next_procurement_doc_number(p_org uuid, p_prefix text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_seq int;
begin
  insert into public.procurement_doc_counters (org_id, prefix, doc_date, last_seq)
    values (p_org, p_prefix, current_date, 1)
  on conflict (org_id, prefix, doc_date)
    do update set last_seq = public.procurement_doc_counters.last_seq + 1
  returning last_seq into v_seq;
  return p_prefix || '-' || to_char(current_date, 'YYMMDD') || lpad(v_seq::text, 4, '0');
end; $function$
;
CREATE OR REPLACE FUNCTION public.safety_save_talk(p_day uuid, p_topic text, p_presenter text, p_held_at timestamp with time zone, p_attendees jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_talk uuid;
  v_org uuid;
  a jsonb;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not public.safety_day_writable(p_day) then
    raise exception 'safety day is not open for entry' using errcode = '42501';
  end if;
  if p_attendees is null or jsonb_typeof(p_attendees) <> 'array' or jsonb_array_length(p_attendees) = 0 then
    raise exception 'a toolbox talk needs at least one attendee' using errcode = '23514';
  end if;
  select org_id into v_org from public.safety_days where id = p_day;
  insert into public.safety_toolbox_talks (org_id, day_id, topic, presenter, held_at)
    values (v_org, p_day, p_topic, p_presenter, p_held_at) returning id into v_talk;
  for a in select * from jsonb_array_elements(p_attendees) loop
    insert into public.safety_toolbox_attendees (org_id, day_id, talk_id, worker_id, visitor_name)
      values (v_org, p_day, v_talk, nullif(a ->> 'worker_id', '')::uuid, nullif(btrim(coalesce(a ->> 'visitor_name', '')), ''));
  end loop;
  return v_talk;
end $function$
;
revoke all on function public.safety_save_talk(uuid, text, text, timestamptz, jsonb) from public, anon;
grant execute on function public.safety_save_talk(uuid, text, text, timestamptz, jsonb) to authenticated, service_role;
