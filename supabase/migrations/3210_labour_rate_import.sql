-- 3210_labour_rate_import.sql — own labour rates from a list, for example a spreadsheet (ADR-0120, amendment).
--   labour_rate_import checks each row and gives it to labour_own_rate_apply (3203), the function of the single save. So an import
--   equals the same rates typed by hand. Admin and Finance, at most 500 rows, in the given order.
--   Each row runs in its own block: it is saved completely or not at all, and a later row knows the earlier ones. A preview
--   (p_save false) runs the same saves and undoes them at the end, so the preview and the save cannot disagree.
--   The change row of a saved rate gets the kind rate_imported. A refusal names a reason and never an amount.
-- Proven by supabase/tests/3210_rate_import.test.sql. Reverse: supabase/migrations/rollback/3210_labour_rate_import_down.sql.

create function public.labour_rate_import(p_rows jsonb, p_save boolean) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid; r record; v_out jsonb := '[]'; v_reason text; v_detail jsonb; v_used jsonb; v_case text; v_result jsonb; v_ended jsonb; v_replaces jsonb;
begin
  perform public.assert_not_light();
  v_org := public.labour_cost_gate();
  perform public.assert_is_active_member();
  if p_save is null then raise exception 'say whether to save' using errcode = '22023'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array'
     or exists (select 1 from jsonb_path_query(p_rows, 'lax $[*]') x where jsonb_typeof(x->'n') is distinct from 'number') then
    raise exception 'rows must be a JSON array of objects with a row number n' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) > 500 then raise exception 'an import holds at most 500 rows' using errcode = '22023'; end if;                  -- mut:limit
  lock table public.labour_cost_rates in share row exclusive mode;
  -- As in the single save: an older snapshot would not show the rates that another writer saved before the lock.
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'LCM_RATES_CHANGED: somebody changed the rates' using errcode = '40001', detail = '{}';
  end if;

  begin
    for r in
      with given as (
        -- The cells. An empty cell is null. A cell that does not read as a number or a date is null too, and its text says so.
        select x.ord, x.v->'n' as n, x.v->>'code' as code, x.v->>'basis' as basis, c.class, c.overtime as overtime_text, c.day_hours as day_text, c.month_hours as month_text,
               case when x.v->>'amount' ~ '^\d{1,12}(\.\d{1,2})?$' then (x.v->>'amount')::numeric end as amount,
               case when x.v->>'start' ~ '^\d{4}-\d{2}-\d{2}$' and pg_input_is_valid(x.v->>'start', 'date') then (x.v->>'start')::date end as start_on,
               case when c.overtime is null then 1 when c.overtime ~ '^\d{1,3}(\.\d{1,6})?$' then c.overtime::numeric end as overtime,
               case when c.day_hours is null then 8 when c.day_hours ~ '^\d{1,3}(\.\d{1,6})?$' then c.day_hours::numeric end as day_hours,
               case when c.month_hours is null then 173 when c.month_hours ~ '^\d{1,3}(\.\d{1,6})?$' then c.month_hours::numeric end as month_hours
          from jsonb_array_elements(p_rows) with ordinality x(v, ord)
         cross join lateral (select nullif(btrim(x.v->>'class'), '') as class, nullif(btrim(x.v->>'overtime'), '') as overtime,
                                    nullif(btrim(x.v->>'day_hours'), '') as day_hours, nullif(btrim(x.v->>'month_hours'), '') as month_hours) c
      ), known as (
        select g.*, w.id as worker_id, w.profile_id, w.name as person, w.kind,
               case when w.id is not null and g.start_on is not null then
                 coalesce(lag(g.n) over same, lead(g.n) over same)#>>'{}' end as other                                                          -- mut:repeated
          from given g left join public.people w on w.org_id = v_org and w.archived_at is null and lower(btrim(w.code)) = lower(btrim(g.code))
        window same as (partition by w.id, g.start_on order by g.ord)
      )
      select k.*, c.id as class_id, c.name as class_name
        from known k
        left join lateral (
          -- The one class with that name or code, or the class that the person holds on the start date.
          select min(c.id::text)::uuid as id, min(c.name) as name from public.labour_cost_classes c
           where c.org_id = v_org and c.archived_at is null
             and case when k.class is null then c.id = (select a.class_id from public.labour_class_for(v_org, k.worker_id, k.start_on) a)
                      else lower(k.class) in (lower(c.code), lower(btrim(c.name))) end
          having count(*) = 1) c on true
       order by k.ord
    loop
      v_detail := '{}'; v_used := '[]'; v_ended := null; v_replaces := null;
      v_reason := case
        when r.worker_id is null then 'unknown_person'
        when r.kind = 'vendor' then 'vendor_worker'
        when r.other is not null then 'repeated_row'
        when r.basis is null or r.basis not in ('hourly', 'daily', 'monthly') then 'unknown_basis'
        when r.amount is null or r.amount <= 0 then 'bad_amount'
        when r.start_on is null then 'bad_start'
        when r.class_id is null then case when r.class is null then 'class_missing' else 'class_unknown' end
        when (r.overtime between 1 and 5) is not true then 'bad_overtime'
        when (r.day_hours between 1 and 24) is not true then 'bad_day_hours'
        when (r.month_hours between 1 and 744) is not true then 'bad_month_hours' end;
      if v_reason = 'repeated_row' then v_detail := jsonb_build_object('other', r.other); end if;

      if v_reason is null then
        -- What prices this person on the start date without an own rate: the role rate of a login, else the class rate.
        select jsonb_build_object('source', x.source, 'name', x.name) into v_replaces from (
          select 1 as rank, 'role' as source, q.role_key as name from public.labour_rate_for(v_org, r.profile_id, r.start_on) q where q.subject_kind = 'role'
          union all
          select 2, 'class', c.name from public.labour_attendance_priced_by(v_org, r.worker_id, r.start_on) q
            join public.labour_cost_classes c on c.id = q.class_id where q.assignment_id is not null) x order by x.rank limit 1;
        begin
          v_result := public.labour_own_rate_apply(v_org, jsonb_build_object('worker_id', r.worker_id, 'basis', r.basis, 'amount', r.amount, 'class_id', r.class_id,
            'overtime_multiplier', round(r.overtime, 2), 'day_hours', round(r.day_hours, 2), 'month_hours', round(r.month_hours, 2), 'effective_from', r.start_on));
          -- A new rate that ends the one before it is a change for the person.
          v_case := case when v_result->>'ended_rate_id' is not null then 'changed' else v_result->>'case' end;
          if v_case <> 'unchanged' then
            update public.labour_cost_changes set kind = 'rate_imported'                                                                       -- mut:change_kind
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
      if v_reason is null then
        v_used := to_jsonb(array_remove(array[case when r.class is null then 'class' end, case when r.overtime_text is null then 'overtime' end,
                                              case when r.day_text is null then 'day_hours' end, case when r.month_text is null then 'month_hours' end], null));
      end if;
      v_out := v_out || jsonb_build_object('n', r.n, 'case', case when v_reason is null then v_case else 'refused' end, 'reason', v_reason, 'detail', v_detail,
        'person', r.person, 'code', r.code, 'class', r.class_name, 'used', v_used, 'ended', v_ended,
        'replaces', case when v_reason is null and v_case = 'new' then v_replaces end);
    end loop;
    if not p_save then raise exception using errcode = 'LCM00'; end if;                                                                        -- mut:undo
  exception when sqlstate 'LCM00' then null;
  end;
  return jsonb_build_object('rows', v_out);
end $$;
revoke all on function public.labour_rate_import(jsonb, boolean) from public, anon;
grant execute on function public.labour_rate_import(jsonb, boolean) to authenticated, service_role;
