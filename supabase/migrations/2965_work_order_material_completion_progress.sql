-- 2965_work_order_material_completion_progress.sql — #3344. The material completion page made two reads: the report and, for the
-- warning banner above it, get_work_order_material_vs_progress. The completion read now returns that comparison as 'progress', so
-- the page needs one request. The comparison itself is unchanged: one helper holds the formula, and get_work_order_material_vs_progress
-- answers with the completion read's 'progress' key, so the stock balance page, the ahead-of-progress trigger (1871) and the page all
-- read the same figures. Guards, grants and tenancy are as shipped; the helper is internal (revoked from every client role).
-- Proven by supabase/tests/3344_work_order_material_completion_progress.test.sql, with 1341 and 2101 unchanged.
-- REVERSE: supabase/migrations/rollback/2965_work_order_material_completion_progress_down.sql.
-- get_work_order_material_vs_progress keeps its answer by returning the completion read's progress key; every line of its 2875 body
-- moved into work_order_material_progress, and the restatement guard requires each one named:
-- drops: get_work_order_material_vs_progress(uuid) | "declare v_org uuid; v_thr numeric; v_progress numeric; v_items jsonb;" | the helper declares its own variables (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "v_org := public.auth_org_id();" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "if not exists (select 1 from public.work_orders w where w.id = p_work_order_id and w.org_id = v_org) then" | the org check runs once, in get_work_order_material_completion (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "raise exception 'STK_NOT_FOUND: the work order is not in your organisation' using errcode = 'P0001';" | the org check raises in get_work_order_material_completion (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "end if;" | guard moved with its condition (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "select s.issue_progress_threshold_pct into v_thr from public.work_order_stock_settings s where s.org_id = v_org;" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "if v_thr is null then" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "return jsonb_build_object('threshold_pct', null, 'progress_pct', null, 'items', '[]'::jsonb);" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "end if;" | guard moved with its condition (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "select case when count(*) > 0 and bool_and(b.rate > 0) and sum(b.rate * l.quantity) > 0" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "then round(100 * sum(b.rate * least(greatest(coalesce(acc.q, 0), coalesce(dly.q, 0)), l.quantity))" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "/ sum(b.rate * l.quantity), 1) end" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "into v_progress" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "from public.work_order_lines l" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "join public.boq_items b on b.id = l.boq_item_id and b.org_id = l.org_id" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "left join lateral (" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "select sum(al.quantity) q from public.work_order_acceptance_lines al" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "join public.work_order_acceptances a on a.id = al.acceptance_id" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "where a.work_order_id = l.work_order_id and a.org_id = l.org_id and a.status = 'Confirmed'" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "and al.boq_item_id = l.boq_item_id) acc on true" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "left join lateral (" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "select sum(pl.quantity) q from public.dsr_progress_lines pl" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "join public.daily_site_reports r on r.id = pl.report_id" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "where pl.work_order_line_id = l.id and r.org_id = l.org_id" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "and r.status = 'validated'" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "and r.superseded_at is null and r.archived_at is null) dly on true" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "where l.work_order_id = p_work_order_id and l.org_id = v_org;" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "with issued as (" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "select (e->>'item_id')::uuid as item_id, (e->>'issued')::numeric as q" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "from jsonb_array_elements(public.get_work_order_material_completion(p_work_order_id)->'rows') e" | the rows arrive as p_rows (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "), allowed as (" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "select distinct a.item_id from public.work_order_lines wl" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "join public.boq_material_allowances a on a.boq_item_id = wl.boq_item_id and a.org_id = wl.org_id" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "where wl.work_order_id = p_work_order_id and wl.org_id = v_org" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "), ids as (" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "select item_id from issued union select item_id from allowed" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "), base as (" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "select i.id as item_id, i.code, i.name, u.code as unit_code," | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "public.mrq_plan_quantity(p_work_order_id, i.id) as planned, coalesce(x.q, 0) as net_issued" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "from ids join public.stock_items i on i.id = ids.item_id and i.org_id = v_org" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "join public.stock_units u on u.id = i.unit_id" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "left join issued x on x.item_id = i.id" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "), calc as (" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "select base.*, case when planned > 0 then round(100 * net_issued / planned, 1) end as issued_pct" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "from base where planned > 0 or net_issued <> 0" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | ")" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "select coalesce(jsonb_agg(jsonb_build_object(" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "'item_id', item_id, 'item_code', code, 'item_name', name, 'unit_code', unit_code," | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "'planned_qty', trim_scale(planned)::text, 'issued_qty', trim_scale(net_issued)::text," | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "'issued_pct', issued_pct," | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "'gap_pp', case when issued_pct is not null and v_progress is not null then issued_pct - v_progress end," | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "'unplanned', planned <= 0," | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "'warn', issued_pct is not null and v_progress is not null and issued_pct - v_progress > v_thr)" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "order by code), '[]'::jsonb)" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "into v_items from calc;" | moved to work_order_material_progress (2965).
-- drops: get_work_order_material_vs_progress(uuid) | "return jsonb_build_object('threshold_pct', v_thr, 'progress_pct', v_progress, 'items', v_items);" | the same object is built by work_order_material_progress (2965).

-- The comparison for one work order, given the completion report's rows (what reached the work order per material). A null threshold
-- means the feature is off: no comparison. Org scope comes from auth_org_id(), as in both reads it serves.
create or replace function public.work_order_material_progress(p_work_order_id uuid, p_rows jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_catalog, pg_temp as $$
declare v_org uuid; v_thr numeric; v_progress numeric; v_items jsonb;
begin
  v_org := public.auth_org_id();
  select s.issue_progress_threshold_pct into v_thr from public.work_order_stock_settings s where s.org_id = v_org;
  if v_thr is null then
    return jsonb_build_object('threshold_pct', null, 'progress_pct', null, 'items', '[]'::jsonb);
  end if;

  -- Progress = rate-weighted percent of allocated lines, done = greater of Confirmed accepted and validated live daily quantity, capped.
  select case when count(*) > 0 and bool_and(b.rate > 0) and sum(b.rate * l.quantity) > 0
              then round(100 * sum(b.rate * least(greatest(coalesce(acc.q, 0), coalesce(dly.q, 0)), l.quantity))
                         / sum(b.rate * l.quantity), 1) end
    into v_progress
    from public.work_order_lines l
    join public.boq_items b on b.id = l.boq_item_id and b.org_id = l.org_id
    left join lateral (
      select sum(al.quantity) q from public.work_order_acceptance_lines al
        join public.work_order_acceptances a on a.id = al.acceptance_id
       where a.work_order_id = l.work_order_id and a.org_id = l.org_id and a.status = 'Confirmed'
         and al.boq_item_id = l.boq_item_id) acc on true
    left join lateral (
      select sum(pl.quantity) q from public.dsr_progress_lines pl
        join public.daily_site_reports r on r.id = pl.report_id
       where pl.work_order_line_id = l.id and r.org_id = l.org_id
         and r.status = 'validated'   -- mut:draft
         and r.superseded_at is null and r.archived_at is null) dly on true
   where l.work_order_id = p_work_order_id and l.org_id = v_org;

  with issued as (   -- what reached the work order, as the completion report reads it (a move to the site store counts)
    select (e->>'item_id')::uuid as item_id, (e->>'issued')::numeric as q   -- mut:issued_basis_warn
      from jsonb_array_elements(p_rows) e
  ), allowed as (
    select distinct a.item_id from public.work_order_lines wl
      join public.boq_material_allowances a on a.boq_item_id = wl.boq_item_id and a.org_id = wl.org_id
     where wl.work_order_id = p_work_order_id and wl.org_id = v_org
  ), ids as (
    select item_id from issued union select item_id from allowed
  ), base as (
    select i.id as item_id, i.code, i.name, u.code as unit_code,
           public.mrq_plan_quantity(p_work_order_id, i.id) as planned, coalesce(x.q, 0) as net_issued
      from ids join public.stock_items i on i.id = ids.item_id and i.org_id = v_org
      join public.stock_units u on u.id = i.unit_id
      left join issued x on x.item_id = i.id
  ), calc as (
    select base.*, case when planned > 0 then round(100 * net_issued / planned, 1) end as issued_pct
      from base where planned > 0 or net_issued <> 0
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'item_id', item_id, 'item_code', code, 'item_name', name, 'unit_code', unit_code,
           'planned_qty', trim_scale(planned)::text, 'issued_qty', trim_scale(net_issued)::text,
           'issued_pct', issued_pct,
           'gap_pp', case when issued_pct is not null and v_progress is not null then issued_pct - v_progress end,
           'unplanned', planned <= 0,
           'warn', issued_pct is not null and v_progress is not null and issued_pct - v_progress > v_thr)   -- mut:gap
         order by code), '[]'::jsonb)
    into v_items from calc;
  return jsonb_build_object('threshold_pct', v_thr, 'progress_pct', v_progress, 'items', v_items);
end $$;
revoke all on function public.work_order_material_progress(uuid, jsonb) from public, anon, authenticated, service_role;

-- The report, with the comparison beside it: one read for a page that shows both.
create or replace function public.get_work_order_material_completion(p_work_order_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_catalog, pg_temp as $$
declare v_org uuid; v_cost boolean; v_out jsonb;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  if not exists (select 1 from public.work_orders w where w.id = p_work_order_id and w.org_id = v_org) then
    raise exception 'STK_NOT_FOUND: the work order is not in your organisation' using errcode = 'P0001';
  end if;
  v_cost := public.stock_can_see_cost();

  with bal as (
    select (e->>'item_id')::uuid as item_id, sum((e->>'received_qty')::numeric) as received, sum((e->>'moved_out_qty')::numeric) as moved,
           sum((e->>'on_site_qty')::numeric) as on_site, sum(coalesce((e->>'on_site_value')::numeric, 0)) as on_site_value
      from jsonb_array_elements(public.get_work_order_stock_balance(p_work_order_id, null)) e group by 1
  ), led as (
    select l.item_id,
           sum(case when l.kind = 'issue'  and d.wo_transfer_id is null then -l.qty_delta else 0 end) as issued,
           sum(case when l.kind = 'return' and d.wo_transfer_id is null then  l.qty_delta else 0 end) as returned,
           sum(case when l.kind = 'issue'  and d.wo_transfer_id is null then -l.value_delta else 0 end) as issued_value,
           sum(case when l.kind = 'return' and d.wo_transfer_id is null then  l.value_delta else 0 end) as returned_value,
           sum(case when l.kind = 'count' then l.qty_delta else 0 end) as counted,
           sum(case when l.kind = 'count' then l.value_delta else 0 end) as counted_value,
           sum(case when l.kind = 'count' and l.qty_delta > 0 then  l.qty_delta else 0 end) as count_gain,
           sum(case when l.kind = 'count' and l.qty_delta < 0 then -l.qty_delta else 0 end) as count_loss
      from public.stock_ledger l join public.stock_documents d on d.id = l.document_id
     where l.org_id = v_org and d.work_order_id = p_work_order_id group by l.item_id
  ), c as (
    select i.id as item_id, i.code as item_code, i.name as item_name, u.code as unit_code,
           coalesce(b.on_site, 0) - coalesce(le.counted, 0) + coalesce(le.issued, 0) - coalesce(le.returned, 0) as issued,   -- mut:issued_basis (what reached the work order: left, plus what was used, less returns and count differences)
           coalesce(le.issued, 0) as used, coalesce(le.returned, 0) as returned,
           coalesce(b.received, 0) - coalesce(le.count_gain, 0) as moved_in, coalesce(b.moved, 0) - coalesce(le.count_loss, 0) as moved_out,
           coalesce(le.counted, 0) as counted, coalesce(b.on_site, 0) as balance,
           coalesce(b.on_site_value, 0) - coalesce(le.counted_value, 0) + coalesce(le.issued_value, 0) - coalesce(le.returned_value, 0) as issued_value, coalesce(le.returned_value, 0) as returned_value, coalesce(b.on_site_value, 0) as balance_value
      from (select item_id from bal union select item_id from led) k
      join public.stock_items i on i.id = k.item_id and i.org_id = v_org
      join public.stock_units u on u.id = i.unit_id
      left join bal b on b.item_id = k.item_id
      left join led le on le.item_id = k.item_id
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(jsonb_build_object('item_id', c.item_id, 'item_code', c.item_code, 'item_name', c.item_name, 'unit_code', c.unit_code,
           'issued', trim_scale(c.issued)::text, 'used', trim_scale(c.used)::text, 'returned', trim_scale(c.returned)::text, 'moved_in', trim_scale(c.moved_in)::text,
           'moved_out', trim_scale(c.moved_out)::text, 'counted_difference', trim_scale(c.counted)::text, 'balance', trim_scale(c.balance)::text)
           || case when v_cost then jsonb_build_object('issued_value', c.issued_value::text, 'returned_value', c.returned_value::text, 'balance_value', c.balance_value::text)
                   else '{}'::jsonb end
           order by c.item_code) from c), '[]'::jsonb),
    'totals', coalesce((select jsonb_agg(jsonb_build_object('unit_code', x.unit_code, 'issued', trim_scale(x.issued)::text, 'used', trim_scale(x.used)::text, 'returned', trim_scale(x.returned)::text,
           'moved_in', trim_scale(x.moved_in)::text, 'moved_out', trim_scale(x.moved_out)::text, 'counted_difference', trim_scale(x.counted)::text,
           'balance', trim_scale(x.balance)::text) order by x.unit_code)
           from (select unit_code, sum(issued) issued, sum(used) used, sum(returned) returned, sum(moved_in) moved_in, sum(moved_out) moved_out, sum(counted) counted, sum(balance) balance
                   from c group by unit_code) x), '[]'::jsonb),
    'value_totals', case when v_cost then (select jsonb_build_object('issued', coalesce(sum(issued_value), 0)::text, 'returned', coalesce(sum(returned_value), 0)::text,
                                                                      'balance', coalesce(sum(balance_value), 0)::text) from c) end)
    into v_out;
  -- The banner above the report, from the rows just built: the page makes one read (#3344).
  v_out := v_out || jsonb_build_object('progress', public.work_order_material_progress(p_work_order_id, v_out->'rows'));
  return v_out;
end $$;
revoke all on function public.get_work_order_material_completion(uuid) from public, anon;
grant execute on function public.get_work_order_material_completion(uuid) to authenticated;

-- The comparison read keeps its answer by returning the completion read's 'progress' key: one formula, one answer.
create or replace function public.get_work_order_material_vs_progress(p_work_order_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_catalog, pg_temp as $function$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  return public.get_work_order_material_completion(p_work_order_id) -> 'progress';
end $function$;
revoke all on function public.get_work_order_material_vs_progress(uuid) from public, anon;
grant execute on function public.get_work_order_material_vs_progress(uuid) to authenticated;
