-- Reverse of 3203_labour_own_rate_writers.sql: the writers as they were before. An own rate saved for a person keeps its row.

CREATE OR REPLACE FUNCTION public.save_labour_cost_rate(p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.labour_cost_gate();
  v_kind text := p->>'subject_kind';
  v_person uuid; v_role text; v_class uuid; v_basis text := p->>'basis';
  v_amount numeric; v_mult numeric; v_day numeric; v_month numeric; v_from date; v_to date; v_id uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'rate must be a JSON object' using errcode = '22023'; end if;
  if v_kind is null or v_kind not in ('person', 'role', 'class') then raise exception 'subject_kind must be person, role or class' using errcode = '22023'; end if;
  if v_basis is null or v_basis not in ('hourly', 'daily', 'monthly') then raise exception 'basis must be hourly, daily or monthly' using errcode = '22023'; end if;
  begin
    v_amount := (p->>'amount')::numeric;
    v_mult := coalesce((p->>'overtime_multiplier')::numeric, 1);
    v_day := coalesce((p->>'day_hours')::numeric, 8);
    v_month := coalesce((p->>'month_hours')::numeric, 173);
    v_from := (p->>'effective_from')::date;
    v_to := nullif(p->>'effective_to', '')::date;
    v_class := (p->>'class_id')::uuid;
    if v_kind = 'person' then v_person := (p->>'person_id')::uuid; elsif v_kind = 'role' then v_role := p->>'role_key'; perform v_role::public.user_role; end if;
  exception when others then
    raise exception 'a rate field is missing or not valid' using errcode = '22023';
  end;
  if v_amount is null or v_amount <= 0 or v_amount >= 1e12 or round(v_amount, 2) <> v_amount then raise exception 'amount must be greater than 0 with at most 2 decimals' using errcode = '22023'; end if;
  if v_mult < 1 or v_mult > 5 then raise exception 'overtime multiplier must be between 1 and 5' using errcode = '22023'; end if;
  if v_day < 1 or v_day > 24 then raise exception 'day length must be between 1 and 24 hours' using errcode = '22023'; end if;
  if v_month < 1 or v_month > 744 then raise exception 'month length must be between 1 and 744 hours' using errcode = '22023'; end if;
  if v_from is null then raise exception 'start date is required' using errcode = '22023'; end if;
  if v_to is not null and v_to < v_from then raise exception 'end date is before the start date' using errcode = '22023'; end if;
  if not exists (select 1 from public.labour_cost_classes c where c.id = v_class and c.org_id = v_org and c.archived_at is null) then
    raise exception 'class not found or archived' using errcode = '22023';
  end if;
  if v_kind = 'person' and not exists (select 1 from public.profiles pr where pr.id = v_person and pr.org_id = v_org) then
    raise exception 'person not found' using errcode = '22023';
  end if;
  if (v_kind = 'class' and public.labour_class_locked(v_org, 'class', v_class, v_from))
     or (v_kind <> 'class' and public.labour_rate_locked(v_org, null, v_kind, v_person, v_role, v_from)) then
    raise exception 'LCM_RATE_LOCKED: this rate would change hours already priced on approved timesheets; start it after the last priced day' using errcode = '23514';
  end if;
  insert into public.labour_cost_rates (org_id, subject_kind, person_id, role_key, class_id, basis, amount, overtime_multiplier,
                                        day_hours, month_hours, effective_from, effective_to, created_by)
  values (v_org, v_kind, v_person, v_role, v_class, v_basis, v_amount, v_mult, v_day, v_month, v_from, v_to, auth.uid())
  returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'a rate for this person, role or class already starts on that date' using errcode = '23505';
end $function$;

CREATE OR REPLACE FUNCTION public.end_labour_cost_rate(p_id uuid, p_end date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_org uuid := public.labour_cost_gate(); r public.labour_cost_rates;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  lock table public.labour_cost_rates in row exclusive mode;
  select * into r from public.labour_cost_rates where id = p_id and org_id = v_org and archived_at is null for update;
  if not found then raise exception 'rate not found' using errcode = 'P0002'; end if;
  if p_end is null or p_end < r.effective_from then raise exception 'end date is before the start date' using errcode = '22023'; end if;
  if p_end > coalesce(r.effective_to, p_end) then
    -- Moving the end later adds a span: no approved hour inside it may already be priced.
    if exists (
      select 1 from public.timesheet_entries e
        join public.timesheets t on t.id = e.timesheet_id
       where e.org_id = v_org and t.org_id = v_org and t.status = 'Approved' and e.hours > 0
         and e.entry_date > r.effective_to and e.entry_date <= p_end
         and ((r.subject_kind = 'person' and t.user_id = r.person_id)
              or (r.subject_kind = 'role' and exists (select 1 from public.profiles pr
                   where pr.id = t.user_id and pr.org_id = v_org and pr.role::text = r.role_key)))
         and exists (select 1 from public.labour_rate_for(v_org, t.user_id, e.entry_date) x where x.id <> r.id)
    ) or (r.subject_kind = 'class' and exists (
      select 1 from public.labour_cost_attendance_days d
       cross join lateral public.labour_attendance_priced_by(v_org, d.worker_id, d.work_date) x
       where d.org_id = v_org and d.work_date > r.effective_to and d.work_date <= p_end
         and x.class_id = r.class_id and x.rate_id <> r.id
    )) or (r.subject_kind = 'class' and exists (
      select 1 from public.headcount_days h
       where h.org_id = v_org and h.approved_at is not null and h.class_id = r.class_id
         and h.work_date > r.effective_to and h.work_date <= p_end
         and exists (select 1 from public.labour_class_rate_for(v_org, h.class_id, h.work_date) x where x.id <> r.id)
    )) then
      raise exception 'LCM_RATE_LOCKED: hours in the added span are already priced' using errcode = '23514';
    end if;
  end if;
  if public.labour_rate_locked(v_org, p_id, null, null, null, p_end + 1)
     or public.labour_class_locked(v_org, 'rate', p_id, p_end + 1) then
    raise exception 'LCM_RATE_LOCKED: hours after that date are already priced by this rate' using errcode = '23514';
  end if;
  update public.labour_cost_rates set effective_to = p_end where id = p_id;
  perform public.log_audit('labour_cost_rate.end', v_org, auth.uid(), p_id,
                           jsonb_build_object('effective_to', p_end, 'previous_effective_to', r.effective_to));
end $function$;

CREATE OR REPLACE FUNCTION public.archive_labour_cost_rate(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_org uuid := public.labour_cost_gate(); r public.labour_cost_rates;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  lock table public.labour_cost_rates in row exclusive mode;
  select * into r from public.labour_cost_rates where id = p_id and org_id = v_org and archived_at is null for update;
  if not found then raise exception 'rate not found' using errcode = 'P0002'; end if;
  if public.labour_rate_locked(v_org, p_id, null, null, null, date '0001-01-01')
     or public.labour_class_locked(v_org, 'rate', p_id, date '0001-01-01') then
    raise exception 'LCM_RATE_LOCKED: hours are already priced by this rate' using errcode = '23514';
  end if;
  update public.labour_cost_rates set archived_at = now() where id = p_id;
  perform public.log_audit('labour_cost_rate.archive', v_org, auth.uid(), p_id,
                           jsonb_build_object('subject_kind', r.subject_kind, 'effective_from', r.effective_from,
                                              'effective_to', r.effective_to));
end $function$;

CREATE OR REPLACE FUNCTION public.save_labour_rate_if_current(p jsonb, p_expected jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_org uuid; v_class uuid; v_from date; v_to date; v_observed jsonb; v_expected jsonb;
  v_kind text; v_subject text;
begin
  -- Reject unauthorized callers before taking a broad table lock.
  perform public.assert_not_light();
  perform public.labour_cost_gate();
  perform public.assert_is_active_member();
  lock table public.labour_cost_rates in share row exclusive mode;
  v_org := public.labour_conditional_interval_gate();
  if jsonb_typeof(p) is distinct from 'object' or jsonb_typeof(p_expected) is distinct from 'array' then
    raise exception 'invalid conditional input' using errcode = '22023';
  end if;
  begin
    v_class := (p->>'class_id')::uuid;
    v_from := (p->>'effective_from')::date;
    v_to := nullif(p->>'effective_to','')::date;
    v_kind := p->>'subject_kind';
    v_subject := case v_kind when 'person' then ((p->>'person_id')::uuid)::text
      when 'role' then p->>'role_key' when 'class' then v_class::text end;
  exception when data_exception then
    raise exception 'invalid conditional input' using errcode = '22023';
  end;
  if v_from is null or (v_to is not null and v_to < v_from) then
    raise exception 'invalid conditional interval' using errcode = '22023';
  end if;
  perform 1 from public.labour_cost_classes where id = v_class and org_id = v_org and archived_at is null for share;
  if not found then raise exception 'labour class changed' using errcode = '40001'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'subject_kind',r.subject_kind,'person_id',r.person_id,'role_key',r.role_key,'class_id',r.class_id,'basis',r.basis,'amount',r.amount::text,'overtime_multiplier',r.overtime_multiplier::text,'day_hours',r.day_hours::text,'month_hours',r.month_hours::text,'effective_from',r.effective_from,'effective_to',r.effective_to) order by r.id::text), '[]'::jsonb) into v_observed
    from public.labour_cost_rates r where r.org_id = v_org and r.archived_at is null
      and r.subject_kind = v_kind and (case v_kind when 'person' then r.person_id::text
        when 'role' then r.role_key when 'class' then r.class_id::text end) = v_subject
      and (v_to is null or r.effective_from <= v_to)
      and (r.effective_to is null or r.effective_to >= v_from);
  select coalesce(jsonb_agg(x order by x->>'id'),'[]'::jsonb) into v_expected from jsonb_array_elements(p_expected) x;
  if v_observed is distinct from v_expected then raise exception 'labour rate intervals changed' using errcode = '40001'; end if;
  return public.save_labour_cost_rate(p);
end $function$;

CREATE OR REPLACE FUNCTION public.end_labour_rate_if_current(p_expected jsonb, p_end date, p_expected_intervals jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_org uuid; v_id uuid; v_observed jsonb; v_intervals jsonb; v_expected_intervals jsonb; v_until date; v_row public.labour_cost_rates%rowtype;
begin
  -- Reject unauthorized callers before taking a broad table lock.
  perform public.assert_not_light();
  perform public.labour_cost_gate();
  perform public.assert_is_active_member();
  lock table public.labour_cost_rates in share row exclusive mode;
  v_org := public.labour_conditional_interval_gate();
  if jsonb_typeof(p_expected) is distinct from 'object' then
    raise exception 'invalid conditional input' using errcode = '22023';
  end if;
  begin v_id := (p_expected->>'id')::uuid;
  exception when invalid_text_representation then raise exception 'invalid conditional input' using errcode = '22023'; end;
  select jsonb_build_object('id',r.id,'subject_kind',r.subject_kind,'person_id',r.person_id,'role_key',r.role_key,'class_id',r.class_id,'basis',r.basis,'amount',r.amount::text,'overtime_multiplier',r.overtime_multiplier::text,'day_hours',r.day_hours::text,'month_hours',r.month_hours::text,'effective_from',r.effective_from,'effective_to',r.effective_to) into v_observed from public.labour_cost_rates r
    where r.id = v_id and r.org_id = v_org and r.archived_at is null for update;
  if v_observed is distinct from p_expected then raise exception 'labour rate changed' using errcode = '40001'; end if;
  select * into v_row from public.labour_cost_rates where id = v_id and org_id = v_org;
  if jsonb_typeof(p_expected_intervals) is distinct from 'array' then raise exception 'invalid conditional input' using errcode = '22023'; end if;
  v_until := case when v_row.effective_to is null then null else greatest(v_row.effective_to, p_end) end;
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'subject_kind',r.subject_kind,'person_id',r.person_id,'role_key',r.role_key,'class_id',r.class_id,'basis',r.basis,'amount',r.amount::text,'overtime_multiplier',r.overtime_multiplier::text,'day_hours',r.day_hours::text,'month_hours',r.month_hours::text,'effective_from',r.effective_from,'effective_to',r.effective_to) order by r.id::text), '[]'::jsonb) into v_intervals from public.labour_cost_rates r where r.org_id = v_org and r.archived_at is null
      and r.subject_kind = v_row.subject_kind and (case r.subject_kind when 'person' then r.person_id::text when 'role' then r.role_key when 'class' then r.class_id::text end) is not distinct from (case v_row.subject_kind when 'person' then v_row.person_id::text when 'role' then v_row.role_key when 'class' then v_row.class_id::text end)
      and (v_until is null or r.effective_from <= v_until) and (r.effective_to is null or r.effective_to >= v_row.effective_from);
  select coalesce(jsonb_agg(x order by x->>'id'),'[]'::jsonb) into v_expected_intervals from jsonb_array_elements(p_expected_intervals) x;
  if v_intervals is distinct from v_expected_intervals then raise exception 'labour rate intervals changed' using errcode = '40001'; end if;
  perform public.end_labour_cost_rate(v_id, p_end);
end $function$;

CREATE OR REPLACE FUNCTION public.archive_labour_rate_if_current(p_expected jsonb, p_expected_intervals jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_org uuid; v_id uuid; v_observed jsonb; v_intervals jsonb; v_expected_intervals jsonb; v_until date; v_row public.labour_cost_rates%rowtype;
begin
  -- Reject unauthorized callers before taking a broad table lock.
  perform public.assert_not_light();
  perform public.labour_cost_gate();
  perform public.assert_is_active_member();
  lock table public.labour_cost_rates in share row exclusive mode;
  v_org := public.labour_conditional_interval_gate();
  if jsonb_typeof(p_expected) is distinct from 'object' then
    raise exception 'invalid conditional input' using errcode = '22023';
  end if;
  begin v_id := (p_expected->>'id')::uuid;
  exception when invalid_text_representation then raise exception 'invalid conditional input' using errcode = '22023'; end;
  select jsonb_build_object('id',r.id,'subject_kind',r.subject_kind,'person_id',r.person_id,'role_key',r.role_key,'class_id',r.class_id,'basis',r.basis,'amount',r.amount::text,'overtime_multiplier',r.overtime_multiplier::text,'day_hours',r.day_hours::text,'month_hours',r.month_hours::text,'effective_from',r.effective_from,'effective_to',r.effective_to) into v_observed from public.labour_cost_rates r
    where r.id = v_id and r.org_id = v_org and r.archived_at is null for update;
  if v_observed is distinct from p_expected then raise exception 'labour rate changed' using errcode = '40001'; end if;
  select * into v_row from public.labour_cost_rates where id = v_id and org_id = v_org;
  if jsonb_typeof(p_expected_intervals) is distinct from 'array' then raise exception 'invalid conditional input' using errcode = '22023'; end if;
  v_until := v_row.effective_to;
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'subject_kind',r.subject_kind,'person_id',r.person_id,'role_key',r.role_key,'class_id',r.class_id,'basis',r.basis,'amount',r.amount::text,'overtime_multiplier',r.overtime_multiplier::text,'day_hours',r.day_hours::text,'month_hours',r.month_hours::text,'effective_from',r.effective_from,'effective_to',r.effective_to) order by r.id::text), '[]'::jsonb) into v_intervals from public.labour_cost_rates r where r.org_id = v_org and r.archived_at is null
      and r.subject_kind = v_row.subject_kind and (case r.subject_kind when 'person' then r.person_id::text when 'role' then r.role_key when 'class' then r.class_id::text end) is not distinct from (case v_row.subject_kind when 'person' then v_row.person_id::text when 'role' then v_row.role_key when 'class' then v_row.class_id::text end)
      and (v_until is null or r.effective_from <= v_until) and (r.effective_to is null or r.effective_to >= v_row.effective_from);
  select coalesce(jsonb_agg(x order by x->>'id'),'[]'::jsonb) into v_expected_intervals from jsonb_array_elements(p_expected_intervals) x;
  if v_intervals is distinct from v_expected_intervals then raise exception 'labour rate intervals changed' using errcode = '40001'; end if;
  perform public.archive_labour_cost_rate(v_id);
end $function$;

CREATE OR REPLACE FUNCTION public.save_labour_cost_settings(p_enabled boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_org uuid := public.labour_cost_gate();
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if p_enabled is null then raise exception 'enabled is required' using errcode = '22023'; end if;
  insert into public.labour_cost_settings (org_id, enabled, updated_by) values (v_org, p_enabled, auth.uid())
    on conflict (org_id) do update set enabled = excluded.enabled, updated_at = now(), updated_by = auth.uid();
  perform public.log_audit('labour_cost_settings.set', v_org, auth.uid(), v_org, jsonb_build_object('enabled', p_enabled));
  if p_enabled and not exists (select 1 from public.labour_cost_classes c where c.org_id = v_org) then
    insert into public.labour_cost_classes (org_id, code, name)
      values (v_org, 'direct', 'Direct'), (v_org, 'indirect', 'Indirect'), (v_org, 'guard', 'Guard');
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public.save_labour_class_assignment(p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.labour_cost_gate();
  v_worker uuid; v_class uuid; v_from date; v_to date; v_id uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'assignment must be a JSON object' using errcode = '22023'; end if;
  begin
    v_worker := (p->>'worker_id')::uuid;
    v_class := (p->>'class_id')::uuid;
    v_from := (p->>'effective_from')::date;
    v_to := nullif(p->>'effective_to', '')::date;
  exception when others then
    raise exception 'an assignment field is missing or not valid' using errcode = '22023';
  end;
  if v_from is null then raise exception 'start date is required' using errcode = '22023'; end if;
  if v_to is not null and v_to < v_from then raise exception 'end date is before the start date' using errcode = '22023'; end if;
  if v_worker is null or not exists (select 1 from public.people w where w.id = v_worker and w.org_id = v_org and w.archived_at is null) then
    raise exception 'person not found' using errcode = '22023';
  end if;
  -- Class rates price people with no login only (DD-R1122-8): a person who signs in is costed on their timesheet (1937).
  if exists (select 1 from public.people w where w.id = v_worker and w.profile_id is not null) then          -- mut:no_login
    raise exception 'LCM_HAS_LOGIN: this person signs in, so their hours are costed on their timesheet; a class is for people with no login' using errcode = '23514';
  end if;
  if not exists (select 1 from public.labour_cost_classes c where c.id = v_class and c.org_id = v_org and c.archived_at is null) then
    raise exception 'class not found or archived' using errcode = '22023';
  end if;
  if public.labour_class_locked(v_org, 'worker', v_worker, v_from) then
    raise exception 'LCM_CLASS_LOCKED: this would change hours already costed for this person; start the new class after the last costed day' using errcode = '23514';
  end if;
  insert into public.labour_class_assignments (org_id, worker_id, class_id, effective_from, effective_to, created_by)
  values (v_org, v_worker, v_class, v_from, v_to, auth.uid())
  returning id into v_id;
  perform public.log_audit('labour_class_assignment.save', v_org, auth.uid(), v_id,
                           jsonb_build_object('worker_id', v_worker, 'class_id', v_class, 'effective_from', v_from, 'effective_to', v_to));
  return v_id;
exception when unique_violation then
  raise exception 'this person already has a class starting on that date' using errcode = '23505';
end $function$;

drop function public.save_labour_person_rate(jsonb, text);
drop function public.labour_own_rate_close(public.labour_cost_rates, date);
drop function public.labour_own_rate_apply(uuid, jsonb);
drop function public.labour_own_rate_put(uuid, uuid, uuid, public.labour_cost_rates, uuid, boolean);
drop function public.labour_refuse_settled(date, date);
drop function public.labour_settled_changed(uuid, uuid[], date, date, jsonb);
drop function public.labour_settled_lines(uuid, uuid[], date, date);
drop function public.labour_rate_input(uuid, jsonb);
drop function public.labour_own_rates_version(uuid, uuid[]);
drop function public.labour_rates_version(public.labour_cost_rates[]);
drop function public.labour_rate_observed(public.labour_cost_rates);
drop function public.labour_own_person(uuid, uuid, uuid);
drop function public.labour_person_keys(uuid, uuid, uuid);
