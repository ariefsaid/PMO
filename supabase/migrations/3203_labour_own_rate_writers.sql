-- 3203_labour_own_rate_writers.sql — one function applies an own labour rate and decides its case (ADR-0120, amendment).
--   labour_own_rate_apply: a new rate ends the one before it and ends before the next one; the same start date edits the rate; the
--   same values write nothing. A change that alters an approved hour that has a price is refused with LCM_RATE_LOCKED. An hour
--   counts as altered when its amount or its class changes: the class decides the cost category of the money.
--   The check reads labour_cost_lines before and after the write, in the span that the change touches. So it holds for approved
--   timesheets and approved attendance, whatever the switch says, and hours without a rate never block.
--   save_labour_person_rate (the form) and the older functions for a person rate use it. An end date and an archive follow the same rule.
--   Every writer of a rate takes the table lock of 3031 first, so two writers cannot interleave.
--   Each saved, changed, ended or archived rate, and each turn of the switch, writes one change row (3201).
--   save_labour_class_assignment refuses a vendor's worker. Existing assignments stay.
-- Proven by supabase/tests/3203_labour_own_rate_writers.test.sql. Reverse: supabase/migrations/rollback/3203_labour_own_rate_writers_down.sql.

-- ── the person ──────────────────────────────────────────────────────────────────────────────────────────────
-- Every id that names one person: the people row, the login, and the other people rows of that login.
create function public.labour_person_keys(p_org uuid, p_worker uuid, p_profile uuid) returns uuid[]
language sql stable security definer set search_path = public, pg_temp as $$
  with who as (select coalesce(p_profile, (select w.profile_id from public.people w where w.id = p_worker and w.org_id = p_org)) as login)
  select array(select p_worker where p_worker is not null
               union select who.login from who where who.login is not null
               union select w.id from public.people w join who on who.login = w.profile_id where w.org_id = p_org)
$$;
revoke all on function public.labour_person_keys(uuid, uuid, uuid) from public, anon, authenticated;

-- The person a new own rate is for: the people row, or the login when it has none. Former people and a vendor's workers are refused.
create function public.labour_own_person(p_org uuid, p_worker uuid, p_profile uuid)
returns table(worker_id uuid, profile_id uuid)
language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare w public.people%rowtype;
begin
  if num_nonnulls(p_worker, p_profile) <> 1 then raise exception 'give a worker or a login' using errcode = '22023'; end if;
  select * into w from public.people x where x.org_id = p_org and (x.id = p_worker or x.profile_id = p_profile)
   order by (x.archived_at is null) desc limit 1;
  if w.kind = 'vendor' then
    raise exception 'LCM_VENDOR_WORKER: the vendor''s bill is the cost of this person' using errcode = '23514', detail = '{}';
  end if;
  if w.archived_at is not null or (w.id is null and not exists (select 1 from public.profiles p where p.id = p_profile and p.org_id = p_org)) then
    raise exception 'LCM_NO_PERSON: this person is not in the people list now' using errcode = '22023', detail = '{}';
  end if;
  return query select w.id, case when w.id is null then p_profile end;
end $$;
revoke all on function public.labour_own_person(uuid, uuid, uuid) from public, anon, authenticated;

-- ── the rate ────────────────────────────────────────────────────────────────────────────────────────────────
-- A rate as the conditional writers compare it. An expected object without worker_id counts as one without a worker.
create function public.labour_rate_observed(r public.labour_cost_rates) returns jsonb
language sql stable set search_path = public, pg_temp as $$
  select jsonb_build_object('id',r.id,'subject_kind',r.subject_kind,'worker_id',r.worker_id,'person_id',r.person_id,'role_key',r.role_key,'class_id',r.class_id,'basis',r.basis,'amount',r.amount::text,'overtime_multiplier',r.overtime_multiplier::text,'day_hours',r.day_hours::text,'month_hours',r.month_hours::text,'effective_from',r.effective_from,'effective_to',r.effective_to)
$$;
revoke all on function public.labour_rate_observed(public.labour_cost_rates) from public, anon, authenticated;

-- The version of a set of rates: another value means that somebody changed them.
create function public.labour_rates_version(p_rates public.labour_cost_rates[]) returns text
language sql stable set search_path = public, pg_temp as $$
  select md5(coalesce(string_agg(public.labour_rate_observed(r)::text, ',' order by r.id), '')) from unnest(p_rates) r
$$;
revoke all on function public.labour_rates_version(public.labour_cost_rates[]) from public, anon, authenticated;

create function public.labour_own_rates_version(p_org uuid, p_keys uuid[]) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select public.labour_rates_version(array(select r from public.labour_cost_rates r
   where r.org_id = p_org and r.subject_kind = 'person' and r.archived_at is null and (r.worker_id = any(p_keys) or r.person_id = any(p_keys))))
$$;
revoke all on function public.labour_own_rates_version(uuid, uuid[]) from public, anon, authenticated;

-- The checked values of a rate form: basis, amount, overtime, day and month length, dates and class.
create function public.labour_rate_input(p_org uuid, p jsonb) returns public.labour_cost_rates
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r public.labour_cost_rates;
begin
  r.org_id := p_org; r.basis := p->>'basis';
  if r.basis is null or r.basis not in ('hourly', 'daily', 'monthly') then raise exception 'basis must be hourly, daily or monthly' using errcode = '22023'; end if;
  begin
    r.amount := (p->>'amount')::numeric;
    r.overtime_multiplier := coalesce((p->>'overtime_multiplier')::numeric, 1);
    r.day_hours := coalesce((p->>'day_hours')::numeric, 8);
    r.month_hours := coalesce((p->>'month_hours')::numeric, 173);
    r.effective_from := (p->>'effective_from')::date;
    r.effective_to := nullif(p->>'effective_to', '')::date;
    r.class_id := (p->>'class_id')::uuid;
  exception when others then
    raise exception 'a rate field is missing or not valid' using errcode = '22023';
  end;
  if r.amount is null or r.amount <= 0 or r.amount >= 1e12 or round(r.amount, 2) <> r.amount then raise exception 'amount must be greater than 0 with at most 2 decimals' using errcode = '22023'; end if;
  if r.overtime_multiplier < 1 or r.overtime_multiplier > 5 then raise exception 'overtime multiplier must be between 1 and 5' using errcode = '22023'; end if;
  if r.day_hours < 1 or r.day_hours > 24 then raise exception 'day length must be between 1 and 24 hours' using errcode = '22023'; end if;
  if r.month_hours < 1 or r.month_hours > 744 then raise exception 'month length must be between 1 and 744 hours' using errcode = '22023'; end if;
  if r.effective_from is null then raise exception 'start date is required' using errcode = '22023'; end if;
  if r.effective_to is not null and r.effective_to < r.effective_from then raise exception 'end date is before the start date' using errcode = '22023'; end if;
  if not exists (select 1 from public.labour_cost_classes c where c.id = r.class_id and c.org_id = p_org and c.archived_at is null) then
    raise exception 'class not found or archived' using errcode = '22023';
  end if;
  return r;
end $$;
revoke all on function public.labour_rate_input(uuid, jsonb) from public, anon, authenticated;

-- ── the history lock: the priced hours of a person before and after a write ─────────────────────────────────
create function public.labour_settled_lines(p_org uuid, p_keys uuid[], p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_object_agg(l.record_id, jsonb_build_array(l.amount, l.class_id)), '{}')
    from public.labour_cost_lines(p_workers => p_keys, p_from => p_from, p_to => p_to, p_lock_org => p_org) l where l.rate_id is not null
$$;
revoke all on function public.labour_settled_lines(uuid, uuid[], date, date) from public, anon, authenticated;

-- The last day on which a line of p_before has another amount or class now. Null: no settled hour changed.
create function public.labour_settled_changed(p_org uuid, p_keys uuid[], p_from date, p_to date, p_before jsonb) returns date
language sql stable security definer set search_path = public, pg_temp as $$
  select max(l.work_date) from public.labour_cost_lines(p_workers => p_keys, p_from => p_from, p_to => p_to, p_lock_org => p_org) l
   where p_before ? l.record_id::text and p_before->l.record_id::text is distinct from jsonb_build_array(l.amount, l.class_id)
$$;
revoke all on function public.labour_settled_changed(uuid, uuid[], date, date, jsonb) from public, anon, authenticated;

create function public.labour_refuse_settled(p_until date, p_first date) returns void
language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception 'LCM_RATE_LOCKED: this would change hours that already have a price' using errcode = '23514',
    detail = jsonb_build_object('priced_until', p_until, 'first_allowed', p_first)::text;
end $$;
revoke all on function public.labour_refuse_settled(date, date) from public, anon, authenticated;

-- ── the one writer of an own rate ───────────────────────────────────────────────────────────────────────────
-- One try: write the rate and report the last settled day that it changed (locked_until). The caller keeps or undoes it.
-- p_rate_id edits that rate, also its start date. p_keep_end keeps the end date of an edited rate.
create function public.labour_own_rate_put(p_org uuid, p_worker uuid, p_profile uuid, p_rate public.labour_cost_rates, p_rate_id uuid, p_keep_end boolean)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_keys uuid[] := public.labour_person_keys(p_org, p_worker, p_profile);
  v_own public.labour_cost_rates[]; old public.labour_cost_rates; o public.labour_cost_rates;
  v_from date := p_rate.effective_from; v_to date; v_next date; v_first date; v_last date; v_before jsonb;
  v_id uuid; v_ended uuid;
begin
  select coalesce(array_agg(r order by r.effective_from desc, (r.worker_id = p_worker) desc nulls last, r.id), '{}') into v_own from public.labour_cost_rates r
   where r.org_id = p_org and r.subject_kind = 'person' and r.archived_at is null and (r.worker_id = any(v_keys) or r.person_id = any(v_keys));
  select x.* into old from unnest(v_own) x where case when p_rate_id is null then x.effective_from = v_from else x.id = p_rate_id end limit 1;
  if p_rate_id is not null and old.id is null then raise exception 'rate not found' using errcode = 'P0002'; end if;
  if old.effective_from <> v_from and exists (select 1 from unnest(v_own) x where x.effective_from = v_from) then
    raise exception 'a rate for this person, role or class already starts on that date' using errcode = '23505';
  end if;
  -- It ends before the next own rate starts.
  select min(x.effective_from) into v_next from unnest(v_own) x where x.effective_from > v_from and x.id is distinct from old.id;
  v_to := least(case when p_keep_end and old.id is not null then old.effective_to else p_rate.effective_to end, v_next - 1);
  if v_to < v_from then raise exception 'end date is before the start date' using errcode = '22023'; end if;
  if (old.basis, old.amount, old.class_id, old.overtime_multiplier, old.day_hours, old.month_hours, old.effective_from)
     = (p_rate.basis, p_rate.amount, p_rate.class_id, p_rate.overtime_multiplier, p_rate.day_hours, p_rate.month_hours, v_from)
     and old.effective_to is not distinct from v_to then
    return jsonb_build_object('case', 'unchanged', 'rate_id', old.id, 'ended_rate_id', null, 'ended_on', null);
  end if;
  -- The span it touches: from the start to the day before the next own rate, or further when a rate that it cuts reached further.
  v_first := least(v_from, old.effective_from);
  select min(x.effective_from) - 1 into v_last from unnest(v_own) x where x.effective_from > greatest(v_from, old.effective_from) and x.id is distinct from old.id;
  if exists (select 1 from unnest(v_own) x where x.effective_from <= greatest(v_from, old.effective_from) and coalesce(x.effective_to, 'infinity') > v_last
              and (x.id = old.id or x.effective_from < v_from)) then v_last := null; end if;
  v_before := public.labour_settled_lines(p_org, v_keys, v_first, v_last);

  foreach o in array v_own loop
    if o.id is distinct from old.id and o.effective_from < v_from and coalesce(o.effective_to, v_from) >= v_from then
      update public.labour_cost_rates set effective_to = v_from - 1 where id = o.id;
      perform public.labour_record_change(p_org, auth.uid(), 'rate_ended', p_worker, p_profile, o.id,
        jsonb_build_object('effective_from', o.effective_from, 'effective_to', v_from - 1, 'previous_effective_to', o.effective_to));
      v_ended := coalesce(v_ended, o.id);
    end if;
  end loop;
  if old.id is null then
    insert into public.labour_cost_rates (org_id, subject_kind, worker_id, person_id, class_id, basis, amount, overtime_multiplier,
                                          day_hours, month_hours, effective_from, effective_to, created_by)
    values (p_org, 'person', p_worker, p_profile, p_rate.class_id, p_rate.basis, p_rate.amount, p_rate.overtime_multiplier,
            p_rate.day_hours, p_rate.month_hours, v_from, v_to, auth.uid()) returning id into v_id;
  else
    update public.labour_cost_rates set class_id = p_rate.class_id, basis = p_rate.basis, amount = p_rate.amount, overtime_multiplier = p_rate.overtime_multiplier,
           day_hours = p_rate.day_hours, month_hours = p_rate.month_hours, effective_from = v_from, effective_to = v_to
     where id = old.id returning id into v_id;
  end if;
  perform public.labour_record_change(p_org, auth.uid(), case when old.id is null then 'rate_added' else 'rate_edited' end, p_worker, p_profile, v_id,
    jsonb_build_object('effective_from', v_from, 'effective_to', v_to, 'class_id', p_rate.class_id, 'basis', p_rate.basis));
  return jsonb_build_object('case', case when old.id is null then 'new' else 'changed' end, 'rate_id', v_id,
    'ended_rate_id', v_ended, 'ended_on', case when v_ended is not null then v_from - 1 end,
    'locked_until', public.labour_settled_changed(p_org, v_keys, v_first, v_last, v_before));
end $$;
revoke all on function public.labour_own_rate_put(uuid, uuid, uuid, public.labour_cost_rates, uuid, boolean) from public, anon, authenticated;

-- Apply one own rate. p: worker_id or person_id, the values of labour_rate_input, and rate_id to edit that rate. Without the key
-- effective_to an edit keeps the end date. A refusal names the last settled day it would change, and the first start date from the
-- requested one that is not refused: each next try is a new rate that starts after the last settled day of the try before.
create function public.labour_own_rate_apply(p_org uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_worker uuid; v_profile uuid; v_rate_id uuid; v public.labour_cost_rates;
  v_asked date; v_result jsonb; v_day date; v_until date;
begin
  lock table public.labour_cost_rates in share row exclusive mode;
  begin
    v_worker := (p->>'worker_id')::uuid; v_profile := (p->>'person_id')::uuid; v_rate_id := (p->>'rate_id')::uuid;
  exception when data_exception then
    raise exception 'a rate field is missing or not valid' using errcode = '22023';
  end;
  select o.worker_id, o.profile_id into v_worker, v_profile from public.labour_own_person(p_org, v_worker, v_profile) o;
  v := public.labour_rate_input(p_org, p);
  v_asked := v.effective_from;
  loop
    begin
      v_result := public.labour_own_rate_put(p_org, v_worker, v_profile, v, v_rate_id, v_until is null and not p ? 'effective_to');
      v_day := (v_result->>'locked_until')::date;
      if v_day is null and v_until is null then return v_result - 'locked_until'; end if;
      raise exception using errcode = 'LCM00';                                                        -- undo this try
    exception when sqlstate 'LCM00' then null;
    end;
    if v_day is null then perform public.labour_refuse_settled(v_until, v.effective_from); end if;
    v_until := coalesce(v_until, v_day);
    v.effective_from := case when v_rate_id is null then v_day + 1 else v_asked end;
    if v.effective_to < v.effective_from then v.effective_to := null; end if;
    v_rate_id := null;
  end loop;
end $$;
revoke all on function public.labour_own_rate_apply(uuid, jsonb) from public, anon, authenticated;

-- End (p_end) or archive (p_end null) an own rate by the same rule. It ends before the next own rate starts. Returns the end date.
-- first_allowed in a refusal is the first day that the change may touch.
create function public.labour_own_rate_close(r public.labour_cost_rates, p_end date) returns date
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_keys uuid[] := public.labour_person_keys(r.org_id, r.worker_id, r.person_id);
  v_end date; v_first date; v_last date; v_before jsonb; v_day date;
begin
  select least(p_end, min(x.effective_from) - 1) into v_end from public.labour_cost_rates x
   where x.org_id = r.org_id and x.subject_kind = 'person' and x.archived_at is null and (x.worker_id = any(v_keys) or x.person_id = any(v_keys))
     and x.effective_from > r.effective_from;
  if p_end is null then v_end := null; v_first := r.effective_from; v_last := r.effective_to;
  else v_first := least(v_end, r.effective_to) + 1; v_last := case when r.effective_to is not null then greatest(v_end, r.effective_to) end; end if;
  v_before := public.labour_settled_lines(r.org_id, v_keys, v_first, v_last);
  update public.labour_cost_rates set effective_to = coalesce(v_end, effective_to), archived_at = case when p_end is null then now() end where id = r.id;
  v_day := public.labour_settled_changed(r.org_id, v_keys, v_first, v_last, v_before);
  if v_day is not null then perform public.labour_refuse_settled(v_day, v_day + 1); end if;
  return v_end;
end $$;
revoke all on function public.labour_own_rate_close(public.labour_cost_rates, date) from public, anon, authenticated;

-- ── the form ────────────────────────────────────────────────────────────────────────────────────────────────
-- Save one own rate. Admin and Finance. p_version is the version of the person's rates that the screen read.
create function public.save_labour_person_rate(p jsonb, p_version text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_keys uuid[]; v_result jsonb;
begin
  perform public.assert_not_light();
  v_org := public.labour_cost_gate();
  perform public.assert_is_active_member();
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'rate must be a JSON object' using errcode = '22023'; end if;
  lock table public.labour_cost_rates in share row exclusive mode;
  begin
    select public.labour_person_keys(v_org, o.worker_id, o.profile_id) into v_keys
      from public.labour_own_person(v_org, (p->>'worker_id')::uuid, (p->>'person_id')::uuid) o;
  exception when invalid_text_representation then
    raise exception 'a rate field is missing or not valid' using errcode = '22023';
  end;
  if p_version is distinct from public.labour_own_rates_version(v_org, v_keys) or current_setting('transaction_isolation') <> 'read committed' then   -- mut:version
    raise exception 'LCM_RATES_CHANGED: somebody changed the rates of this person' using errcode = '40001', detail = '{}';
  end if;
  v_result := public.labour_own_rate_apply(v_org, p);
  return v_result || jsonb_build_object('version', public.labour_own_rates_version(v_org, v_keys));
end $$;
revoke all on function public.save_labour_person_rate(jsonb, text) from public, anon;
grant execute on function public.save_labour_person_rate(jsonb, text) to authenticated, service_role;

-- ── the older writers ───────────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.save_labour_cost_rate(p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.labour_cost_gate();
  v_kind text := p->>'subject_kind';
  v_role text; v public.labour_cost_rates; v_id uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'rate must be a JSON object' using errcode = '22023'; end if;
  if v_kind is null or v_kind not in ('person', 'role', 'class') then raise exception 'subject_kind must be person, role or class' using errcode = '22023'; end if;
  if v_kind = 'person' then return (public.labour_own_rate_apply(v_org, p)->>'rate_id')::uuid; end if;
  lock table public.labour_cost_rates in share row exclusive mode;
  if v_kind = 'role' then
    begin v_role := p->>'role_key'; perform v_role::public.user_role;
    exception when others then raise exception 'a rate field is missing or not valid' using errcode = '22023'; end;
  end if;
  v := public.labour_rate_input(v_org, p);
  if (v_kind = 'class' and public.labour_class_locked(v_org, 'class', v.class_id, v.effective_from))
     or (v_kind <> 'class' and public.labour_rate_locked(v_org, null, v_kind, null, v_role, v.effective_from)) then
    raise exception 'LCM_RATE_LOCKED: this rate would change hours already priced on approved timesheets; start it after the last priced day' using errcode = '23514';
  end if;
  insert into public.labour_cost_rates (org_id, subject_kind, role_key, class_id, basis, amount, overtime_multiplier,
                                        day_hours, month_hours, effective_from, effective_to, created_by)
  values (v_org, v_kind, v_role, v.class_id, v.basis, v.amount, v.overtime_multiplier, v.day_hours, v.month_hours, v.effective_from, v.effective_to, auth.uid())
  returning id into v_id;
  perform public.labour_record_change(v_org, auth.uid(), 'rate_added', null, null, v_id,
    jsonb_build_object('effective_from', v.effective_from, 'effective_to', v.effective_to, 'class_id', v.class_id, 'basis', v.basis));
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
declare v_org uuid := public.labour_cost_gate(); r public.labour_cost_rates; v_end date := p_end;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  lock table public.labour_cost_rates in share row exclusive mode;
  select * into r from public.labour_cost_rates where id = p_id and org_id = v_org and archived_at is null for update;
  if not found then raise exception 'rate not found' using errcode = 'P0002'; end if;
  if p_end is null or p_end < r.effective_from then raise exception 'end date is before the start date' using errcode = '22023'; end if;
  if r.subject_kind = 'person' then v_end := public.labour_own_rate_close(r, p_end);
  elsif p_end > coalesce(r.effective_to, p_end) then
    -- Moving the end later adds a span: no approved hour inside it may already be priced.
    if exists (
      select 1 from public.timesheet_entries e
        join public.timesheets t on t.id = e.timesheet_id
       where e.org_id = v_org and t.org_id = v_org and t.status = 'Approved' and e.hours > 0
         and e.entry_date > r.effective_to and e.entry_date <= p_end
         and r.subject_kind = 'role' and exists (select 1 from public.profiles pr
                   where pr.id = t.user_id and pr.org_id = v_org and pr.role::text = r.role_key)
         and exists (select 1 from public.labour_rate_for(v_org, t.user_id, e.entry_date) x where x.id <> r.id)
    ) or (r.subject_kind = 'class' and exists (
      select 1 from public.labour_cost_attendance_days d
       cross join lateral public.labour_attendance_priced_by(v_org, d.worker_id, d.work_date) x
       where d.org_id = v_org and d.work_date > r.effective_to and d.work_date <= p_end
         and x.class_id = r.class_id and x.rate_id <> r.id and x.assignment_id is not null
    )) or (r.subject_kind = 'class' and exists (
      select 1 from public.headcount_days h
       where h.org_id = v_org and h.approved_at is not null and h.class_id = r.class_id
         and h.work_date > r.effective_to and h.work_date <= p_end
         and exists (select 1 from public.labour_class_rate_for(v_org, h.class_id, h.work_date) x where x.id <> r.id)
    )) then
      raise exception 'LCM_RATE_LOCKED: hours in the added span are already priced' using errcode = '23514';
    end if;
  end if;
  if r.subject_kind <> 'person' and (public.labour_rate_locked(v_org, p_id, null, null, null, p_end + 1)
     or public.labour_class_locked(v_org, 'rate', p_id, p_end + 1)) then
    raise exception 'LCM_RATE_LOCKED: hours after that date are already priced by this rate' using errcode = '23514';
  end if;
  update public.labour_cost_rates set effective_to = v_end where id = p_id;
  perform public.log_audit('labour_cost_rate.end', v_org, auth.uid(), p_id,
                           jsonb_build_object('effective_to', v_end, 'previous_effective_to', r.effective_to));
  if v_end is distinct from r.effective_to then
    perform public.labour_record_change(v_org, auth.uid(), 'rate_ended', r.worker_id, r.person_id, p_id,
      jsonb_build_object('effective_from', r.effective_from, 'effective_to', v_end, 'previous_effective_to', r.effective_to));
  end if;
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
  lock table public.labour_cost_rates in share row exclusive mode;
  select * into r from public.labour_cost_rates where id = p_id and org_id = v_org and archived_at is null for update;
  if not found then raise exception 'rate not found' using errcode = 'P0002'; end if;
  if r.subject_kind = 'person' then perform public.labour_own_rate_close(r, null);
  elsif public.labour_rate_locked(v_org, p_id, null, null, null, date '0001-01-01')
     or public.labour_class_locked(v_org, 'rate', p_id, date '0001-01-01') then
    raise exception 'LCM_RATE_LOCKED: hours are already priced by this rate' using errcode = '23514';
  end if;
  update public.labour_cost_rates set archived_at = now() where id = p_id;
  perform public.log_audit('labour_cost_rate.archive', v_org, auth.uid(), p_id,
                           jsonb_build_object('subject_kind', r.subject_kind, 'effective_from', r.effective_from,
                                              'effective_to', r.effective_to));
  perform public.labour_record_change(v_org, auth.uid(), 'rate_archived', r.worker_id, r.person_id, p_id,
    jsonb_build_object('effective_from', r.effective_from, 'effective_to', r.effective_to, 'class_id', r.class_id, 'basis', r.basis));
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
    v_subject := case v_kind when 'person' then (select coalesce(o.worker_id, o.profile_id)::text from public.labour_own_person(v_org, (p->>'worker_id')::uuid, (p->>'person_id')::uuid) o)
      when 'role' then p->>'role_key' when 'class' then v_class::text end;
  exception when data_exception then
    raise exception 'invalid conditional input' using errcode = '22023';
  end;
  if v_from is null or (v_to is not null and v_to < v_from) then
    raise exception 'invalid conditional interval' using errcode = '22023';
  end if;
  perform 1 from public.labour_cost_classes where id = v_class and org_id = v_org and archived_at is null for share;
  if not found then raise exception 'labour class changed' using errcode = '40001'; end if;
  select coalesce(jsonb_agg(public.labour_rate_observed(r) order by r.id::text), '[]'::jsonb) into v_observed
    from public.labour_cost_rates r where r.org_id = v_org and r.archived_at is null
      and r.subject_kind = v_kind and (case v_kind when 'person' then coalesce(r.worker_id, r.person_id)::text
        when 'role' then r.role_key when 'class' then r.class_id::text end) = v_subject
      and (v_to is null or r.effective_from <= v_to)
      and (r.effective_to is null or r.effective_to >= v_from);
  select coalesce(jsonb_agg(jsonb_build_object('worker_id', null) || x order by x->>'id'),'[]'::jsonb) into v_expected from jsonb_array_elements(p_expected) x;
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
  select public.labour_rate_observed(r) into v_observed from public.labour_cost_rates r
    where r.id = v_id and r.org_id = v_org and r.archived_at is null for update;
  if v_observed is distinct from (jsonb_build_object('worker_id', null) || p_expected) then raise exception 'labour rate changed' using errcode = '40001'; end if;
  select * into v_row from public.labour_cost_rates where id = v_id and org_id = v_org;
  if jsonb_typeof(p_expected_intervals) is distinct from 'array' then raise exception 'invalid conditional input' using errcode = '22023'; end if;
  v_until := case when v_row.effective_to is null then null else greatest(v_row.effective_to, p_end) end;
  select coalesce(jsonb_agg(public.labour_rate_observed(r) order by r.id::text), '[]'::jsonb) into v_intervals from public.labour_cost_rates r where r.org_id = v_org and r.archived_at is null
      and r.subject_kind = v_row.subject_kind and (case r.subject_kind when 'person' then coalesce(r.worker_id, r.person_id)::text when 'role' then r.role_key when 'class' then r.class_id::text end) is not distinct from (case v_row.subject_kind when 'person' then coalesce(v_row.worker_id, v_row.person_id)::text when 'role' then v_row.role_key when 'class' then v_row.class_id::text end)
      and (v_until is null or r.effective_from <= v_until) and (r.effective_to is null or r.effective_to >= v_row.effective_from);
  select coalesce(jsonb_agg(jsonb_build_object('worker_id', null) || x order by x->>'id'),'[]'::jsonb) into v_expected_intervals from jsonb_array_elements(p_expected_intervals) x;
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
  select public.labour_rate_observed(r) into v_observed from public.labour_cost_rates r
    where r.id = v_id and r.org_id = v_org and r.archived_at is null for update;
  if v_observed is distinct from (jsonb_build_object('worker_id', null) || p_expected) then raise exception 'labour rate changed' using errcode = '40001'; end if;
  select * into v_row from public.labour_cost_rates where id = v_id and org_id = v_org;
  if jsonb_typeof(p_expected_intervals) is distinct from 'array' then raise exception 'invalid conditional input' using errcode = '22023'; end if;
  v_until := v_row.effective_to;
  select coalesce(jsonb_agg(public.labour_rate_observed(r) order by r.id::text), '[]'::jsonb) into v_intervals from public.labour_cost_rates r where r.org_id = v_org and r.archived_at is null
      and r.subject_kind = v_row.subject_kind and (case r.subject_kind when 'person' then coalesce(r.worker_id, r.person_id)::text when 'role' then r.role_key when 'class' then r.class_id::text end) is not distinct from (case v_row.subject_kind when 'person' then coalesce(v_row.worker_id, v_row.person_id)::text when 'role' then v_row.role_key when 'class' then v_row.class_id::text end)
      and (v_until is null or r.effective_from <= v_until) and (r.effective_to is null or r.effective_to >= v_row.effective_from);
  select coalesce(jsonb_agg(jsonb_build_object('worker_id', null) || x order by x->>'id'),'[]'::jsonb) into v_expected_intervals from jsonb_array_elements(p_expected_intervals) x;
  if v_intervals is distinct from v_expected_intervals then raise exception 'labour rate intervals changed' using errcode = '40001'; end if;
  perform public.archive_labour_cost_rate(v_id);
end $function$;

CREATE OR REPLACE FUNCTION public.save_labour_cost_settings(p_enabled boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_org uuid := public.labour_cost_gate(); v_was boolean;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if p_enabled is null then raise exception 'enabled is required' using errcode = '22023'; end if;
  select s.enabled into v_was from public.labour_cost_settings s where s.org_id = v_org for update;
  insert into public.labour_cost_settings (org_id, enabled, updated_by) values (v_org, p_enabled, auth.uid())
    on conflict (org_id) do update set enabled = excluded.enabled, updated_at = now(), updated_by = (select auth.uid());
  perform public.log_audit('labour_cost_settings.set', v_org, auth.uid(), v_org, jsonb_build_object('enabled', p_enabled));
  if p_enabled is distinct from coalesce(v_was, false) then
    perform public.labour_record_change(v_org, auth.uid(), case when p_enabled then 'money_on' else 'money_off' end, null, null, null, '{}');
  end if;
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
  if exists (select 1 from public.people w where w.id = v_worker and w.kind = 'vendor') then                 -- mut:vendor_class
    raise exception 'LCM_VENDOR_WORKER: the vendor''s bill is the cost of this person' using errcode = '23514', detail = '{}';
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

-- drops: archive_labour_cost_rate(uuid) | "lock table public.labour_cost_rates in row exclusive mode;" | A person rate goes to labour_own_rate_close; the lock is the one of 3031, so writers cannot interleave.
-- drops: archive_labour_cost_rate(uuid) | "if public.labour_rate_locked(v_org, p_id, null, null, null, date '0001-01-01')" | A person rate goes to labour_own_rate_close; the lock is the one of 3031, so writers cannot interleave.
-- drops: archive_labour_rate_if_current(jsonb,jsonb) | "select jsonb_build_object('id',r.id,'subject_kind',r.subject_kind,'person_id',r.person_id,'role_key',r.role_key,'class_id',r.class_id,'basis',r.basis,'amount',r.amount::text,'overtime_multiplier',r.overtime_multiplier::text,'day_hours',r.day_hours::text,'month_hours',r.month_hours::text,'effective_from',r.effective_from,'effective_to',r.effective_to) into v_observed from public.labour_cost_rates r" | The compared object is labour_rate_observed, which adds worker_id.
-- drops: archive_labour_rate_if_current(jsonb,jsonb) | "if v_observed is distinct from p_expected then raise exception 'labour rate changed' using errcode = '40001'; end if;" | The compared object is labour_rate_observed, which adds worker_id.
-- drops: archive_labour_rate_if_current(jsonb,jsonb) | "select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'subject_kind',r.subject_kind,'person_id',r.person_id,'role_key',r.role_key,'class_id',r.class_id,'basis',r.basis,'amount',r.amount::text,'overtime_multiplier',r.overtime_multiplier::text,'day_hours',r.day_hours::text,'month_hours',r.month_hours::text,'effective_from',r.effective_from,'effective_to',r.effective_to) order by r.id::text), '[]'::jsonb) into v_intervals from public.labour_cost_rates r where r.org_id = v_org and r.archived_at is null" | The compared object is labour_rate_observed, which adds worker_id.
-- drops: archive_labour_rate_if_current(jsonb,jsonb) | "and r.subject_kind = v_row.subject_kind and (case r.subject_kind when 'person' then r.person_id::text when 'role' then r.role_key when 'class' then r.class_id::text end) is not distinct from (case v_row.subject_kind when 'person' then v_row.person_id::text when 'role' then v_row.role_key when 'class' then v_row.class_id::text end)" | The compared object is labour_rate_observed, which adds worker_id.
-- drops: archive_labour_rate_if_current(jsonb,jsonb) | "select coalesce(jsonb_agg(x order by x->>'id'),'[]'::jsonb) into v_expected_intervals from jsonb_array_elements(p_expected_intervals) x;" | The compared object is labour_rate_observed, which adds worker_id.
-- drops: end_labour_cost_rate(uuid,date) | "declare v_org uuid := public.labour_cost_gate(); r public.labour_cost_rates;" | A person rate goes to labour_own_rate_close; the lock is the one of 3031, so writers cannot interleave.
-- drops: end_labour_cost_rate(uuid,date) | "lock table public.labour_cost_rates in row exclusive mode;" | A person rate goes to labour_own_rate_close; the lock is the one of 3031, so writers cannot interleave.
-- drops: end_labour_cost_rate(uuid,date) | "if p_end > coalesce(r.effective_to, p_end) then" | A person rate goes to labour_own_rate_close; the lock is the one of 3031, so writers cannot interleave.
-- drops: end_labour_cost_rate(uuid,date) | "and ((r.subject_kind = 'person' and t.user_id = r.person_id)" | A person rate goes to labour_own_rate_close; the lock is the one of 3031, so writers cannot interleave.
-- drops: end_labour_cost_rate(uuid,date) | "or (r.subject_kind = 'role' and exists (select 1 from public.profiles pr" | A person rate goes to labour_own_rate_close; the lock is the one of 3031, so writers cannot interleave.
-- drops: end_labour_cost_rate(uuid,date) | "where pr.id = t.user_id and pr.org_id = v_org and pr.role::text = r.role_key)))" | A person rate goes to labour_own_rate_close; the lock is the one of 3031, so writers cannot interleave.
-- drops: end_labour_cost_rate(uuid,date) | "and x.class_id = r.class_id and x.rate_id <> r.id" | A person rate goes to labour_own_rate_close; the lock is the one of 3031, so writers cannot interleave.
-- drops: end_labour_cost_rate(uuid,date) | "if public.labour_rate_locked(v_org, p_id, null, null, null, p_end + 1)" | A person rate goes to labour_own_rate_close; the lock is the one of 3031, so writers cannot interleave.
-- drops: end_labour_cost_rate(uuid,date) | "or public.labour_class_locked(v_org, 'rate', p_id, p_end + 1) then" | A person rate goes to labour_own_rate_close; the lock is the one of 3031, so writers cannot interleave.
-- drops: end_labour_cost_rate(uuid,date) | "update public.labour_cost_rates set effective_to = p_end where id = p_id;" | A person rate goes to labour_own_rate_close; the lock is the one of 3031, so writers cannot interleave.
-- drops: end_labour_cost_rate(uuid,date) | "jsonb_build_object('effective_to', p_end, 'previous_effective_to', r.effective_to));" | A person rate goes to labour_own_rate_close; the lock is the one of 3031, so writers cannot interleave.
-- drops: end_labour_rate_if_current(jsonb,date,jsonb) | "select jsonb_build_object('id',r.id,'subject_kind',r.subject_kind,'person_id',r.person_id,'role_key',r.role_key,'class_id',r.class_id,'basis',r.basis,'amount',r.amount::text,'overtime_multiplier',r.overtime_multiplier::text,'day_hours',r.day_hours::text,'month_hours',r.month_hours::text,'effective_from',r.effective_from,'effective_to',r.effective_to) into v_observed from public.labour_cost_rates r" | The compared object is labour_rate_observed, which adds worker_id.
-- drops: end_labour_rate_if_current(jsonb,date,jsonb) | "if v_observed is distinct from p_expected then raise exception 'labour rate changed' using errcode = '40001'; end if;" | The compared object is labour_rate_observed, which adds worker_id.
-- drops: end_labour_rate_if_current(jsonb,date,jsonb) | "select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'subject_kind',r.subject_kind,'person_id',r.person_id,'role_key',r.role_key,'class_id',r.class_id,'basis',r.basis,'amount',r.amount::text,'overtime_multiplier',r.overtime_multiplier::text,'day_hours',r.day_hours::text,'month_hours',r.month_hours::text,'effective_from',r.effective_from,'effective_to',r.effective_to) order by r.id::text), '[]'::jsonb) into v_intervals from public.labour_cost_rates r where r.org_id = v_org and r.archived_at is null" | The compared object is labour_rate_observed, which adds worker_id.
-- drops: end_labour_rate_if_current(jsonb,date,jsonb) | "and r.subject_kind = v_row.subject_kind and (case r.subject_kind when 'person' then r.person_id::text when 'role' then r.role_key when 'class' then r.class_id::text end) is not distinct from (case v_row.subject_kind when 'person' then v_row.person_id::text when 'role' then v_row.role_key when 'class' then v_row.class_id::text end)" | The compared object is labour_rate_observed, which adds worker_id.
-- drops: end_labour_rate_if_current(jsonb,date,jsonb) | "select coalesce(jsonb_agg(x order by x->>'id'),'[]'::jsonb) into v_expected_intervals from jsonb_array_elements(p_expected_intervals) x;" | The compared object is labour_rate_observed, which adds worker_id.
-- drops: save_labour_cost_rate(jsonb) | "v_person uuid; v_role text; v_class uuid; v_basis text := p->>'basis';" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "v_amount numeric; v_mult numeric; v_day numeric; v_month numeric; v_from date; v_to date; v_id uuid;" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "if v_basis is null or v_basis not in ('hourly', 'daily', 'monthly') then raise exception 'basis must be hourly, daily or monthly' using errcode = '22023'; end if;" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "begin" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "v_amount := (p->>'amount')::numeric;" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "v_mult := coalesce((p->>'overtime_multiplier')::numeric, 1);" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "v_day := coalesce((p->>'day_hours')::numeric, 8);" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "v_month := coalesce((p->>'month_hours')::numeric, 173);" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "v_from := (p->>'effective_from')::date;" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "v_to := nullif(p->>'effective_to', '')::date;" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "v_class := (p->>'class_id')::uuid;" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "if v_kind = 'person' then v_person := (p->>'person_id')::uuid; elsif v_kind = 'role' then v_role := p->>'role_key'; perform v_role::public.user_role; end if;" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "exception when others then" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "raise exception 'a rate field is missing or not valid' using errcode = '22023';" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "end;" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "if v_amount is null or v_amount <= 0 or v_amount >= 1e12 or round(v_amount, 2) <> v_amount then raise exception 'amount must be greater than 0 with at most 2 decimals' using errcode = '22023'; end if;" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "if v_mult < 1 or v_mult > 5 then raise exception 'overtime multiplier must be between 1 and 5' using errcode = '22023'; end if;" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "if v_day < 1 or v_day > 24 then raise exception 'day length must be between 1 and 24 hours' using errcode = '22023'; end if;" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "if v_month < 1 or v_month > 744 then raise exception 'month length must be between 1 and 744 hours' using errcode = '22023'; end if;" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "if v_from is null then raise exception 'start date is required' using errcode = '22023'; end if;" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "if v_to is not null and v_to < v_from then raise exception 'end date is before the start date' using errcode = '22023'; end if;" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "if not exists (select 1 from public.labour_cost_classes c where c.id = v_class and c.org_id = v_org and c.archived_at is null) then" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "raise exception 'class not found or archived' using errcode = '22023';" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "if v_kind = 'person' and not exists (select 1 from public.profiles pr where pr.id = v_person and pr.org_id = v_org) then" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "raise exception 'person not found' using errcode = '22023';" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "if (v_kind = 'class' and public.labour_class_locked(v_org, 'class', v_class, v_from))" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "or (v_kind <> 'class' and public.labour_rate_locked(v_org, null, v_kind, v_person, v_role, v_from)) then" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "end if;" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "insert into public.labour_cost_rates (org_id, subject_kind, person_id, role_key, class_id, basis, amount, overtime_multiplier," | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_rate(jsonb) | "values (v_org, v_kind, v_person, v_role, v_class, v_basis, v_amount, v_mult, v_day, v_month, v_from, v_to, auth.uid())" | The values are checked by labour_rate_input; a person rate goes to labour_own_rate_apply.
-- drops: save_labour_cost_settings(boolean) | "declare v_org uuid := public.labour_cost_gate();" | The declaration also holds the switch before this call; the same values are written.
-- drops: save_labour_cost_settings(boolean) | "on conflict (org_id) do update set enabled = excluded.enabled, updated_at = now(), updated_by = auth.uid();" | The declaration also holds the switch before this call; the same values are written.
-- drops: save_labour_rate_if_current(jsonb,jsonb) | "v_subject := case v_kind when 'person' then ((p->>'person_id')::uuid)::text" | The compared object is labour_rate_observed, which adds worker_id.
-- drops: save_labour_rate_if_current(jsonb,jsonb) | "select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'subject_kind',r.subject_kind,'person_id',r.person_id,'role_key',r.role_key,'class_id',r.class_id,'basis',r.basis,'amount',r.amount::text,'overtime_multiplier',r.overtime_multiplier::text,'day_hours',r.day_hours::text,'month_hours',r.month_hours::text,'effective_from',r.effective_from,'effective_to',r.effective_to) order by r.id::text), '[]'::jsonb) into v_observed" | The compared object is labour_rate_observed, which adds worker_id.
-- drops: save_labour_rate_if_current(jsonb,jsonb) | "and r.subject_kind = v_kind and (case v_kind when 'person' then r.person_id::text" | The compared object is labour_rate_observed, which adds worker_id.
-- drops: save_labour_rate_if_current(jsonb,jsonb) | "select coalesce(jsonb_agg(x order by x->>'id'),'[]'::jsonb) into v_expected from jsonb_array_elements(p_expected) x;" | The compared object is labour_rate_observed, which adds worker_id.
