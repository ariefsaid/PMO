-- A corrected safety day keeps the officer entries; a late checkpoint is reminded after midnight; the purchase number follows the
-- organisation's day; a toolbox talk sent twice with one request id is stored once (#3804, REQ-28..32).
-- Production has no corrected safety day, so no data is repaired. Existing numbers do not change: the counter is keyed by the day
-- of the number, so the first number of a day after this change carries on from any number the old function minted for that day.
-- Test: supabase/tests/3103_site_corrections_and_org_day.test.sql. Rollback: rollback/3103_site_corrections_and_org_day_down.sql.
-- The grants, search_path and definer setting of every function are unchanged.
-- drops: correct_safety_day(uuid,text) | "select * into d from public.safety_days where id = p_day and org_id = public.auth_org_id();" | the caller is read once, as (select public.auth_org_id()), not once per row (3103)
-- drops: next_procurement_doc_number(uuid,text) | "declare v_seq int;" | the minting moved to next_procurement_doc_number_at(), which takes the organisation day; this function calls it (3103)
-- drops: next_procurement_doc_number(uuid,text) | "begin" | the minting moved to next_procurement_doc_number_at(), which takes the organisation day; this function calls it (3103)
-- drops: next_procurement_doc_number(uuid,text) | "insert into public.procurement_doc_counters (org_id, prefix, doc_date, last_seq)" | the minting moved to next_procurement_doc_number_at(), which takes the organisation day; this function calls it (3103)
-- drops: next_procurement_doc_number(uuid,text) | "values (p_org, p_prefix, current_date, 1)" | the minting moved to next_procurement_doc_number_at(), which takes the organisation day; this function calls it (3103)
-- drops: next_procurement_doc_number(uuid,text) | "on conflict (org_id, prefix, doc_date)" | the minting moved to next_procurement_doc_number_at(), which takes the organisation day; this function calls it (3103)
-- drops: next_procurement_doc_number(uuid,text) | "do update set last_seq = public.procurement_doc_counters.last_seq + 1" | the minting moved to next_procurement_doc_number_at(), which takes the organisation day; this function calls it (3103)
-- drops: next_procurement_doc_number(uuid,text) | "returning last_seq into v_seq;" | the minting moved to next_procurement_doc_number_at(), which takes the organisation day; this function calls it (3103)
-- drops: next_procurement_doc_number(uuid,text) | "return p_prefix || '-' || to_char(current_date, 'YYMMDD') || lpad(v_seq::text, 4, '0');" | the minting moved to next_procurement_doc_number_at(), which takes the organisation day; this function calls it (3103)
-- drops: next_procurement_doc_number(uuid,text) | "end;" | the minting moved to next_procurement_doc_number_at(), which takes the organisation day; this function calls it (3103)

alter table public.safety_toolbox_talks add column if not exists client_request_id uuid;
create unique index if not exists safety_talks_client_request on public.safety_toolbox_talks (org_id, client_request_id) where client_request_id is not null;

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
  select * into d from public.safety_days where id = p_day and org_id = (select public.auth_org_id());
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
  -- the safety officer's entries (near misses and observations) carry forward, so the month count does not fall
  insert into public.safety_officer_entries (org_id, day_id, body, near_misses, observations, incident_id, author_id, created_at)
    select org_id, v_new, body, near_misses, observations, incident_id, author_id, created_at from public.safety_officer_entries where day_id = d.id;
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
       -- due within the last 24 hours: a checkpoint that goes late after midnight is still reminded, an old one stays silent
       and c.due_at > p_now - interval '24 hours'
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

CREATE OR REPLACE FUNCTION public.next_procurement_doc_number_at(p_org uuid, p_prefix text, p_at timestamptz)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_seq int; v_day date := public.org_date(p_org, p_at);
begin
  -- the day is the organisation's, not the server's. The counter is keyed by that day, so a number never repeats.
  insert into public.procurement_doc_counters (org_id, prefix, doc_date, last_seq)
    values (p_org, p_prefix, v_day, 1)
  on conflict (org_id, prefix, doc_date)
    do update set last_seq = public.procurement_doc_counters.last_seq + 1
  returning last_seq into v_seq;
  -- pad to 4 digits, never cut: 10000 stays 10000
  return p_prefix || '-' || to_char(v_day, 'YYMMDD') || case when v_seq < 10000 then lpad(v_seq::text, 4, '0') else v_seq::text end;
end; $function$;

CREATE OR REPLACE FUNCTION public.next_procurement_doc_number(p_org uuid, p_prefix text)
 RETURNS text
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ select public.next_procurement_doc_number_at(p_org, p_prefix, now()) $function$;

create function public.safety_save_talk(p_day uuid, p_topic text, p_presenter text, p_held_at timestamptz, p_attendees jsonb, p_client_request_id uuid default null)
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
  -- a second send of one request returns the talk of the first, even after the slow reply or after the day locked
  if p_client_request_id is not null then
    select t.id into v_talk from public.safety_toolbox_talks t
     where t.org_id = (select public.auth_org_id()) and t.client_request_id = p_client_request_id and t.day_id = p_day;
    if v_talk is not null then return v_talk; end if;
  end if;
  if not public.safety_day_writable(p_day) then
    raise exception 'safety day is not open for entry' using errcode = '42501';
  end if;
  if p_attendees is null or jsonb_typeof(p_attendees) <> 'array' or jsonb_array_length(p_attendees) = 0 then
    raise exception 'a toolbox talk needs at least one attendee' using errcode = '23514';
  end if;
  select org_id into v_org from public.safety_days where id = p_day;
  insert into public.safety_toolbox_talks (org_id, day_id, topic, presenter, held_at, client_request_id)
    values (v_org, p_day, p_topic, p_presenter, p_held_at, p_client_request_id)
  on conflict (org_id, client_request_id) where client_request_id is not null do nothing
  returning id into v_talk;
  if v_talk is null then                                           -- lost a race to a concurrent send of the same request
    select t.id into v_talk from public.safety_toolbox_talks t where t.org_id = v_org and t.client_request_id = p_client_request_id and t.day_id = p_day;
    if v_talk is null then raise exception 'this request id belongs to another safety day' using errcode = '23505'; end if;
    return v_talk;
  end if;
  for a in select * from jsonb_array_elements(p_attendees) loop
    insert into public.safety_toolbox_attendees (org_id, day_id, talk_id, worker_id, visitor_name)
      values (v_org, p_day, v_talk, nullif(a ->> 'worker_id', '')::uuid, nullif(btrim(coalesce(a ->> 'visitor_name', '')), ''));
  end loop;
  return v_talk;
end $function$;

revoke all on function public.next_procurement_doc_number_at(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.next_procurement_doc_number_at(uuid, text, timestamptz) to service_role;
drop function public.safety_save_talk(uuid, text, text, timestamptz, jsonb);
revoke all on function public.safety_save_talk(uuid, text, text, timestamptz, jsonb, uuid) from public, anon;
grant execute on function public.safety_save_talk(uuid, text, text, timestamptz, jsonb, uuid) to authenticated, service_role;

-- The assistant dispatcher matches an automation's schedule in the time zone of the organisation (REQ-30).
-- It reads the zone through this function, as it reads the feature switch: the service role only.
create or replace function public.service_org_timezone(p_org_id uuid)
 returns text
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare v_tz text;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'service_role_only' using errcode = '42501';
  end if;
  select coalesce(o.default_timezone, 'UTC') into v_tz from public.organizations o where o.id = p_org_id;
  return v_tz;
end $function$;
revoke all on function public.service_org_timezone(uuid) from public, anon, authenticated;
grant execute on function public.service_org_timezone(uuid) to service_role;
