-- Reverse of 3210_labour_rate_import.sql: the import goes, and the functions of 3203 are as 3203 made them. Rates and change rows that
-- an import wrote stay.
drop function public.labour_rate_import(jsonb, boolean);
drop function public.labour_own_rates_check(uuid, jsonb);
drop function public.labour_own_rate_apply(uuid, jsonb, date, boolean);
drop function public.labour_own_rate_put(uuid, uuid, uuid, public.labour_cost_rates, uuid, boolean, boolean);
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

create or replace function public.labour_settled_lines(p_org uuid, p_keys uuid[], p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_object_agg(l.record_id, jsonb_build_array(l.amount, l.class_id)), '{}')
    from public.labour_cost_lines(p_workers => p_keys, p_from => p_from, p_to => p_to, p_lock_org => p_org) l where l.rate_id is not null
$$;
revoke all on function public.labour_settled_lines(uuid, uuid[], date, date) from public, anon, authenticated;

create or replace function public.labour_settled_changed(p_org uuid, p_keys uuid[], p_from date, p_to date, p_before jsonb) returns date
language sql stable security definer set search_path = public, pg_temp as $$
  select max(l.work_date) from public.labour_cost_lines(p_workers => p_keys, p_from => p_from, p_to => p_to, p_lock_org => p_org) l
   where p_before ? l.record_id::text and p_before->l.record_id::text is distinct from jsonb_build_array(l.amount, l.class_id)
$$;
revoke all on function public.labour_settled_changed(uuid, uuid[], date, date, jsonb) from public, anon, authenticated;

drop function public.labour_settled_changes(uuid, uuid[], date, date, jsonb);
drop function public.labour_may_be_settled(uuid, uuid[], date, date);
drop function public.labour_last_approved_day(uuid, uuid[], date, date);
drop index public.labour_cost_rates_person_idx;
