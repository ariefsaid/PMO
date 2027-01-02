-- 3210_labour_rate_import.sql — own labour rates from a list, for example a spreadsheet (ADR-0120, amendment).
--   labour_rate_import checks each row and gives it to labour_own_rate_apply (3203), the function of the single save. So an import
--   equals the same rates typed by hand. Admin and Finance, at most 500 rows, in the given order.
--   Each row runs in its own block: it is saved completely or not at all, and a later row knows the earlier ones. A preview
--   (p_save false) runs the same saves and undoes them at the end, so the preview and the save cannot disagree.
--   The change row of a saved rate gets the kind rate_imported. A refusal names a reason and never an amount.
-- The history lock for many people at once:
--   Pricing the hours of one person takes as long as pricing those of many. So labour_own_rates_check reads the settled hours of one
--   row of each person together, before and after a trial that it undoes. labour_own_rate_apply then knows the answer (p_until, or
--   p_check false) and does not read them again. The rule is one: labour_settled_changes compares the lines for both.
--   labour_settled_lines prices nothing when the span has no approved hours, or no rate that can price them.
-- Proven by supabase/tests/3210_rate_import.test.sql. Reverse: supabase/migrations/rollback/3210_labour_rate_import_down.sql.
-- drops: labour_own_rate_apply(uuid,jsonb,date,boolean) | "v_result := public.labour_own_rate_put(p_org, v_worker, v_profile, v, v_rate_id, v_until is null and not p ? 'effective_to');" | The same call, which also passes p_check.
-- drops: labour_own_rate_put(uuid,uuid,uuid,public.labour_cost_rates,uuid,boolean,boolean) | "v_before := public.labour_settled_lines(p_org, v_keys, v_first, v_last);" | The same read, unless the caller has compared the settled hours already.
-- drops: labour_settled_changed(uuid,uuid[],date,date,jsonb) | "select max(l.work_date) from public.labour_cost_lines(p_workers => p_keys, p_from => p_from, p_to => p_to, p_lock_org => p_org) l" | The lines come from labour_settled_changes, which holds the comparison.
-- drops: labour_settled_changed(uuid,uuid[],date,date,jsonb) | "where p_before ? l.record_id::text and p_before->l.record_id::text is distinct from jsonb_build_array(l.amount, l.class_id)" | The same comparison, in labour_settled_changes.
-- drops: labour_settled_lines(uuid,uuid[],date,date) | "from public.labour_cost_lines(p_workers => p_keys, p_from => p_from, p_to => p_to, p_lock_org => p_org) l where l.rate_id is not null" | The same read, when labour_may_be_settled says that there can be a price.

-- The rates of a login without a people row, next to labour_cost_rates_worker_idx.
create index labour_cost_rates_person_idx on public.labour_cost_rates (person_id) where person_id is not null;

-- ── the settled hours ───────────────────────────────────────────────────────────────────────────────────────
-- The last day in the span on which one of these people has approved hours, with or without a price.
create function public.labour_last_approved_day(p_org uuid, p_keys uuid[], p_from date, p_to date) returns date
language sql stable security definer set search_path = public, pg_temp as $$
  -- One lookup for each person and each timesheet, so that their indexes answer.
  select greatest(max(a.day), max(t.day)) from unnest(p_keys) k(key)
   cross join lateral (
     select max(a.work_date) as day from public.attendance_days a
      where a.worker_id = k.key and a.org_id = p_org and a.status = 'present' and a.approved_at is not null
        and a.work_date >= coalesce(p_from, '-infinity') and a.work_date <= coalesce(p_to, 'infinity')) a
   cross join lateral (
     select max(e.day) as day from public.timesheets t
      cross join lateral (
        select max(e.entry_date) as day from public.timesheet_entries e
         where e.timesheet_id = t.id and e.hours > 0
           and e.entry_date >= coalesce(p_from, '-infinity') and e.entry_date <= coalesce(p_to, 'infinity')) e
      where t.user_id = k.key and t.org_id = p_org and t.status = 'Approved') t
$$;
revoke all on function public.labour_last_approved_day(uuid, uuid[], date, date) from public, anon, authenticated;

-- Can an approved hour of these people in the span have a price? False only when there are no such hours, or no own, role or class
-- rate of theirs in the span.
create function public.labour_may_be_settled(p_org uuid, p_keys uuid[], p_from date, p_to date) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select public.labour_last_approved_day(p_org, p_keys, p_from, p_to) is not null and exists (
    select 1 from public.labour_cost_rates r
     where r.org_id = p_org and r.archived_at is null
       and r.effective_from <= coalesce(p_to, 'infinity') and coalesce(r.effective_to, 'infinity') >= coalesce(p_from, '-infinity')
       and case r.subject_kind when 'person' then r.worker_id = any(p_keys) or r.person_id = any(p_keys)
             when 'role' then exists (select 1 from public.profiles p where p.id = any(p_keys) and p.role::text = r.role_key)
             else exists (select 1 from public.labour_class_assignments a where a.worker_id = any(p_keys) and a.class_id = r.class_id and a.archived_at is null) end)
$$;
revoke all on function public.labour_may_be_settled(uuid, uuid[], date, date) from public, anon, authenticated;

create or replace function public.labour_settled_lines(p_org uuid, p_keys uuid[], p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select case when public.labour_may_be_settled(p_org, p_keys, p_from, p_to) then (
    select coalesce(jsonb_object_agg(l.record_id, jsonb_build_array(l.amount, l.class_id)), '{}')
      from public.labour_cost_lines(p_workers => p_keys, p_from => p_from, p_to => p_to, p_lock_org => p_org) l where l.rate_id is not null) else '{}' end
$$;
revoke all on function public.labour_settled_lines(uuid, uuid[], date, date) from public, anon, authenticated;

-- The lines of p_before that have another amount or class now.
create function public.labour_settled_changes(p_org uuid, p_keys uuid[], p_from date, p_to date, p_before jsonb) returns table(worker_id uuid, work_date date)
language sql stable security definer set search_path = public, pg_temp as $$
  select l.worker_id, l.work_date from public.labour_cost_lines(p_workers => p_keys, p_from => p_from, p_to => p_to, p_lock_org => p_org) l
   where p_before <> '{}' and p_before ? l.record_id::text and p_before->l.record_id::text is distinct from jsonb_build_array(l.amount, l.class_id)
$$;
revoke all on function public.labour_settled_changes(uuid, uuid[], date, date, jsonb) from public, anon, authenticated;

create or replace function public.labour_settled_changed(p_org uuid, p_keys uuid[], p_from date, p_to date, p_before jsonb) returns date
language sql stable security definer set search_path = public, pg_temp as $$
  select max(c.work_date) from public.labour_settled_changes(p_org, p_keys, p_from, p_to, p_before) c
$$;
revoke all on function public.labour_settled_changed(uuid, uuid[], date, date, jsonb) from public, anon, authenticated;

-- ── the writer of an own rate, as in 3203, with two more arguments ──────────────────────────────────────────
-- p_check false: the caller has compared the settled hours (labour_own_rates_check), so this try does not.
drop function public.labour_own_rate_put(uuid, uuid, uuid, public.labour_cost_rates, uuid, boolean);
create function public.labour_own_rate_put(p_org uuid, p_worker uuid, p_profile uuid, p_rate public.labour_cost_rates, p_rate_id uuid, p_keep_end boolean, p_check boolean)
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
  v_before := case when p_check then public.labour_settled_lines(p_org, v_keys, v_first, v_last) else '{}' end;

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
revoke all on function public.labour_own_rate_put(uuid, uuid, uuid, public.labour_cost_rates, uuid, boolean, boolean) from public, anon, authenticated;

-- p_until: the caller knows that the first try changes settled hours until that day. The search for the first allowed date starts there.
drop function public.labour_own_rate_apply(uuid, jsonb);
create function public.labour_own_rate_apply(p_org uuid, p jsonb, p_until date default null, p_check boolean default true) returns jsonb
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
  if p_until is not null then v_until := p_until; v.effective_from := p_until + 1; end if;
  loop
    begin
      v_result := public.labour_own_rate_put(p_org, v_worker, v_profile, v, v_rate_id, v_until is null and not p ? 'effective_to', p_check);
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
revoke all on function public.labour_own_rate_apply(uuid, jsonb, date, boolean) from public, anon, authenticated;

-- The history lock for one new rate of each person in p_rates (the input of labour_own_rate_apply). Answers for each worker whose
-- rate would change settled hours the last day that it would change. A worker who is not in the answer changes none.
-- First it compares the newest approved days of each person, the people of one month together: a rate that changes settled hours
-- almost always changes the last one. Only for the other people it compares all their days from the start date.
create function public.labour_own_rates_check(p_org uuid, p_rates jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare g record; v_out jsonb := '{}'; v_rates jsonb; v_rate jsonb; v_left jsonb; v_keys uuid[]; v_from date; v_before jsonb; v_found jsonb;
begin
  for g in
    with asked as materialized (
      select x.rate, (x.rate->>'effective_from')::date as start_on, public.labour_person_keys(p_org, (x.rate->>'worker_id')::uuid, null) as keys
        from jsonb_array_elements(p_rates) x(rate)
    ), reach as materialized (
      -- A rate reaches to the next own rate, as in labour_own_rate_put: further when an older rate runs into that one.
      select s.*, case when not exists (select 1 from public.labour_cost_rates r where r.org_id = p_org and (r.worker_id = any(s.keys) or r.person_id = any(s.keys)) and r.archived_at is null
                                           and r.effective_from < n.starts and coalesce(r.effective_to, 'infinity') >= n.starts) then n.starts - 1 end as reach
        from asked s cross join lateral (select min(r.effective_from) as starts from public.labour_cost_rates r
                                          where r.org_id = p_org and (r.worker_id = any(s.keys) or r.person_id = any(s.keys)) and r.archived_at is null and r.effective_from > s.start_on) n
    ), days as materialized (
      select s.rate, s.start_on, public.labour_last_approved_day(p_org, s.keys, s.start_on, s.reach) as last_day from reach s
    )
    select jsonb_agg(d.rate) as rates, min(d.start_on) as start_day, min(d.last_day) as first_day, max(d.last_day) as last_day
      from days d where d.last_day is not null group by date_trunc('month', d.last_day)
  loop
    v_rates := g.rates; v_from := g.first_day;
    loop
      v_keys := array(select k from jsonb_array_elements(v_rates) x cross join lateral unnest(public.labour_person_keys(p_org, (x->>'worker_id')::uuid, null)) k);
      v_before := public.labour_settled_lines(p_org, v_keys, v_from, g.last_day);
      if v_before <> '{}' then
        v_left := '[]';
        begin
          for v_rate in select x from jsonb_array_elements(v_rates) x loop
            if public.labour_own_rate_apply(p_org, v_rate, null, false)->>'case' <> 'unchanged' then v_left := v_left || v_rate; end if;
          end loop;
          select coalesce(jsonb_object_agg(o.worker_id, o.until), '{}') into v_found from (
            select x->>'worker_id' as worker_id, max(c.work_date) as until
              from jsonb_array_elements(v_left) x
             cross join lateral unnest(public.labour_person_keys(p_org, (x->>'worker_id')::uuid, null)) k(key)
              join public.labour_settled_changes(p_org, v_keys, v_from, g.last_day, v_before) c on c.worker_id = k.key
             group by 1) o;
          raise exception using errcode = 'LCM00';                                                       -- undo the trial
        exception when sqlstate 'LCM00' then null;
        end;
        v_out := v_out || v_found;
        v_rates := v_left;
      end if;
      exit when v_from = g.start_day;                                                                    -- mut:all_days
      select jsonb_agg(x) into v_rates from jsonb_array_elements(v_rates) x where not v_out ? (x->>'worker_id');
      exit when v_rates is null;
      v_from := g.start_day;
    end loop;
  end loop;
  return v_out;
end $$;
revoke all on function public.labour_own_rates_check(uuid, jsonb) from public, anon, authenticated;

-- ── the import ──────────────────────────────────────────────────────────────────────────────────────────────
create function public.labour_rate_import(p_rows jsonb, p_save boolean) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid; v_rows jsonb; v_round integer; v_settled jsonb; r record;
  v_out jsonb[] := '{}'; v_case text; v_reason text; v_detail jsonb; v_result jsonb; v_ended jsonb; v_replaces jsonb;
begin
  perform public.assert_not_light();
  v_org := public.labour_cost_gate();
  perform public.assert_is_active_member();
  if p_save is null then raise exception 'say whether to save' using errcode = '22023'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array'
     or exists (select 1 from jsonb_path_query(p_rows, 'lax $[*]') x where jsonb_typeof(x->'n') is distinct from 'number') then
    raise exception 'rows must be a JSON array of objects with a row number n' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) > 500 then raise exception 'an import holds at most 500 rows' using errcode = '22023'; end if;      -- mut:limit
  lock table public.labour_cost_rates in share row exclusive mode;                                                                       -- mut:lock
  -- As in the single save: an older snapshot would not show the rates that another writer saved before the lock.
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'LCM_RATES_CHANGED: somebody changed the rates' using errcode = '40001', detail = '{}';
  end if;

  -- The rows with their person, class, standard values and reason for a refusal. rate is the input of labour_own_rate_apply.
  with cells as (
    select x.ord, x.v->'n' as n, x.v->>'code' as code, x.v->>'basis' as basis, x.v->>'amount' as amount, x.v->>'start' as start,
           nullif(btrim(x.v->>'class'), '') as class, nullif(btrim(x.v->>'overtime'), '') as overtime,
           nullif(btrim(x.v->>'day_hours'), '') as day_hours, nullif(btrim(x.v->>'month_hours'), '') as month_hours
      from jsonb_array_elements(p_rows) with ordinality x(v, ord)
  ), read as (
    -- A text that is not a number or a date reads as null.
    select c.ord, case when c.amount ~ '^\d{1,12}(\.\d{1,2})?$' then c.amount::numeric end as amount,
           case when c.start ~ '^\d{4}-\d{2}-\d{2}$' and pg_input_is_valid(c.start, 'date') then c.start::date end as start_on,
           case when coalesce(c.overtime, '1') ~ '^\d{1,3}(\.\d{1,6})?$' then coalesce(c.overtime, '1')::numeric end as overtime,
           case when coalesce(c.day_hours, '8') ~ '^\d{1,3}(\.\d{1,6})?$' then coalesce(c.day_hours, '8')::numeric end as day_hours,
           case when coalesce(c.month_hours, '173') ~ '^\d{1,3}(\.\d{1,6})?$' then coalesce(c.month_hours, '173')::numeric end as month_hours
      from cells c
  ), known as (
    select c.ord, w.id as worker_id, w.profile_id, w.name as person, w.kind,
           case when w.id is not null and v.start_on is not null then
             coalesce(lag(c.n) over same, lead(c.n) over same)#>>'{}' end as other
      from cells c join read v using (ord)
      left join public.people w on w.org_id = v_org and w.archived_at is null and lower(btrim(w.code)) = lower(btrim(c.code))
    window same as (partition by w.id, v.start_on order by c.ord)
  ), checked as (
    select c.ord, c.n, c.code, k.worker_id, k.profile_id, k.person, k.other, l.name as class, v.start_on,
           to_jsonb(array_remove(array[case when c.class is null then 'class' end, case when c.overtime is null then 'overtime' end,
                                       case when c.day_hours is null then 'day_hours' end, case when c.month_hours is null then 'month_hours' end], null)) as used,
           case when k.worker_id is null then 'unknown_person'
                when k.kind = 'vendor' then 'vendor_worker'
                when k.other is not null then 'repeated_row'                                                                             -- mut:repeated
                when c.basis is null or c.basis not in ('hourly', 'daily', 'monthly') then 'unknown_basis'
                when (v.amount > 0) is not true then 'bad_amount'
                when v.start_on is null then 'bad_start'
                when l.id is null then case when c.class is null then 'class_missing' else 'class_unknown' end
                when (v.overtime between 1 and 5) is not true then 'bad_overtime'
                when (v.day_hours between 1 and 24) is not true then 'bad_day_hours'
                when (v.month_hours between 1 and 744) is not true then 'bad_month_hours' end as reason,
           jsonb_build_object('worker_id', k.worker_id, 'basis', c.basis, 'amount', v.amount, 'class_id', l.id, 'overtime_multiplier', round(v.overtime, 2),
                              'day_hours', round(v.day_hours, 2), 'month_hours', round(v.month_hours, 2), 'effective_from', v.start_on) as rate
      from cells c join read v using (ord) join known k using (ord)
      left join lateral (
        -- The one class with that name or code, or the class that the person holds on the start date.
        select min(x.id::text)::uuid as id, min(x.name) as name from public.labour_cost_classes x
         where x.org_id = v_org and x.archived_at is null
           and case when c.class is null then x.id = (select a.class_id from public.labour_class_for(v_org, k.worker_id, v.start_on) a)
                    else lower(c.class) in (lower(x.code), lower(btrim(x.name))) end
        having count(*) = 1) l on true
  )
  -- Round 1 holds the first good row of each person, round 2 the second, and so on: people do not change each other's rates.
  select jsonb_agg(to_jsonb(k)) into v_rows
    from (select c.*, case when c.reason is null then row_number() over (partition by c.worker_id, c.reason order by c.ord) else 0 end as round from checked c) k;

  begin
    for v_round in 0 .. coalesce((select max((x->>'round')::integer) from jsonb_array_elements(v_rows) x), -1) loop
      v_settled := public.labour_own_rates_check(v_org, (select jsonb_agg(x->'rate') from jsonb_array_elements(v_rows) x where v_round > 0 and (x->>'round')::integer = v_round));
      for r in select x.* from jsonb_to_recordset(v_rows) x(ord integer, n jsonb, code text, worker_id uuid, profile_id uuid, person text, other text, class text,
                                                            start_on date, used jsonb, reason text, rate jsonb, round integer) where x.round = v_round order by x.ord
      loop
        v_reason := r.reason; v_ended := null; v_replaces := null;
        v_detail := case when v_reason = 'repeated_row' then jsonb_build_object('other', r.other) else '{}' end;
        if v_reason is null then
          -- What prices this person on the start date without an own rate: the role rate of a login, else the class rate. It is
          -- shown for a new rate only, and then there is no own rate on that date.
          select jsonb_build_object('source', x.source, 'name', x.name) into v_replaces from (
            select 1 as rank, 'role' as source, q.role_key as name from public.labour_rate_for(v_org, r.profile_id, r.start_on) q
             where r.profile_id is not null and q.subject_kind = 'role'
            union all
            select 2, 'class', c.name from public.labour_class_for(v_org, r.worker_id, r.start_on) a
             cross join lateral public.labour_class_rate_for(v_org, a.class_id, r.start_on) q join public.labour_cost_classes c on c.id = a.class_id) x
           order by x.rank limit 1;
          begin
            v_result := public.labour_own_rate_apply(v_org, r.rate, (v_settled->>r.worker_id::text)::date, v_settled ? r.worker_id::text);
            -- A new rate that ends the one before it is a change for the person.
            v_case := case when v_result->>'ended_rate_id' is not null then 'changed' else v_result->>'case' end;
            if v_case <> 'unchanged' then
              update public.labour_cost_changes set kind = 'rate_imported'                                                          -- mut:change_kind
               where id = (select c.id from public.labour_cost_changes c where c.worker_id = r.worker_id and c.rate_id = (v_result->>'rate_id')::uuid order by c.at desc limit 1);
            end if;
            select jsonb_build_object('amount', e.amount::text, 'basis', e.basis, 'on', v_result->'ended_on') into v_ended
              from public.labour_cost_rates e where e.id = (v_result->>'ended_rate_id')::uuid;
          exception when check_violation then
            if sqlerrm not like 'LCM\_RATE\_LOCKED:%' then raise; end if;
            get stacked diagnostics v_detail = pg_exception_detail;
            v_reason := 'settled_hours';
          end;
        end if;
        v_out[r.ord] := jsonb_build_object('n', r.n, 'case', case when v_reason is null then v_case else 'refused' end,
          'reason', v_reason, 'detail', v_detail, 'person', r.person, 'code', r.code, 'class', r.class, 'used', case when v_reason is null then r.used else '[]' end,
          'ended', v_ended, 'replaces', case when v_reason is null and v_case = 'new' then v_replaces end);
      end loop;
    end loop;
    if not p_save then raise exception using errcode = 'LCM00'; end if;                                                             -- mut:undo
  exception when sqlstate 'LCM00' then null;
  end;
  return jsonb_build_object('rows', to_jsonb(v_out));
end $$;
revoke all on function public.labour_rate_import(jsonb, boolean) from public, anon;
grant execute on function public.labour_rate_import(jsonb, boolean) to authenticated, service_role;
