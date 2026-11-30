-- 2875_work_order_material_completion_issued_used.sql — #3132. After a move to a work order's site store the completion report read issued 0 and had no used column.
-- Issued is now what reached the work order (read the way the stock balance does: left, plus what was used, less returns and count differences), used is what was
-- consumed (the old issued figure, the issue ledger entries), left is the balance. The warning that compares the issued share with progress reads the same issued figure.
-- Both reads keep their shipped guards and access; no table, grant or policy changes. Proven by supabase/tests/2101_work_order_material_completion.test.sql and 1341_work_order_material_vs_progress.test.sql.
-- ── REVERSE: rollback/2875_work_order_material_completion_issued_used_down.sql restores the 2101 body (with the office guard of 2440) and the 1341 issued basis.

-- drops: get_work_order_material_completion(uuid) | "coalesce(le.issued, 0) as issued, coalesce(le.returned, 0) as returned," | issued now means what reached the work order and used carries the old issue figure
-- drops: get_work_order_material_completion(uuid) | "coalesce(le.issued_value, 0) as issued_value, coalesce(le.returned_value, 0) as returned_value, coalesce(b.on_site_value, 0) as balance_value" | issued value follows the same basis; the used value is no longer shown
-- drops: get_work_order_material_completion(uuid) | "'issued', trim_scale(c.issued)::text, 'returned', trim_scale(c.returned)::text, 'moved_in', trim_scale(c.moved_in)::text," | the row gains a used field beside issued
-- drops: get_work_order_material_completion(uuid) | "'totals', coalesce((select jsonb_agg(jsonb_build_object('unit_code', x.unit_code, 'issued', trim_scale(x.issued)::text, 'returned', trim_scale(x.returned)::text," | the totals gain a used field beside issued
-- drops: get_work_order_material_completion(uuid) | "from (select unit_code, sum(issued) issued, sum(returned) returned, sum(moved_in) moved_in, sum(moved_out) moved_out, sum(counted) counted, sum(balance) balance" | the per-unit sums gain used
-- drops: get_work_order_material_vs_progress(uuid) | "select (e->>'item_id')::uuid as item_id, sum((e->>'issued_qty')::numeric) as q" | the issued share reads the completion report's issued figure
-- drops: get_work_order_material_vs_progress(uuid) | "from jsonb_array_elements(public.get_work_order_stock_balance(p_work_order_id, null)) e group by 1" | the completion report's rows are already one per material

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
  return v_out;
end $$;
revoke all on function public.get_work_order_material_completion(uuid) from public, anon;
grant execute on function public.get_work_order_material_completion(uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.get_work_order_material_vs_progress(p_work_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog', 'pg_temp'
AS $function$
declare v_org uuid; v_thr numeric; v_progress numeric; v_items jsonb;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  if not exists (select 1 from public.work_orders w where w.id = p_work_order_id and w.org_id = v_org) then   -- mut:org
    raise exception 'STK_NOT_FOUND: the work order is not in your organisation' using errcode = 'P0001';
  end if;
  select s.issue_progress_threshold_pct into v_thr from public.work_order_stock_settings s where s.org_id = v_org;
  if v_thr is null then
    return jsonb_build_object('threshold_pct', null, 'progress_pct', null, 'items', '[]'::jsonb);
  end if;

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

  with issued as (   -- what reached the work order, as the material completion report reads it (a move to the site store counts)
    select (e->>'item_id')::uuid as item_id, (e->>'issued')::numeric as q   -- mut:issued_basis_warn
      from jsonb_array_elements(public.get_work_order_material_completion(p_work_order_id)->'rows') e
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
end $function$;
