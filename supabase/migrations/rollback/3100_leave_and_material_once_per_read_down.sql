CREATE OR REPLACE FUNCTION public.leave_requests_visible()
 RETURNS TABLE(id uuid, person_id uuid, person_name text, leave_type_id uuid, type_name text, start_date date, end_date date, days integer, reason text, status text, decided_at timestamp with time zone, decision_note text, is_mine boolean, can_decide boolean, decided_by_name text, line_manager_name text, approver_role text, waiting_for_names text[])
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select r.id, r.person_id, w.name, r.leave_type_id, t.name, r.start_date, r.end_date, (r.end_date - r.start_date + 1),
         r.reason, r.status, r.decided_at, r.decision_note,
         (r.entered_by = (select auth.uid())
            or exists (select 1 from public.people me where me.id = r.person_id and me.profile_id = (select auth.uid()))),
         (r.status = 'Pending' and public.leave_authority_for_request(r.id)
            and r.entered_by <> (select auth.uid())
            and not exists (select 1 from public.people me where me.id = r.person_id and me.profile_id = (select auth.uid()))),
         (select d.full_name from public.profiles d where d.id = r.decided_by),
         null::text,
         null::text,
         public.leave_waiting_names(r.id)
    from public.leave_requests r
    join public.people_directory w on w.id = r.person_id
    join public.leave_types t on t.id = r.leave_type_id
   where public.leave_enabled()
   order by (r.status = 'Pending') desc, r.start_date desc, r.id
$function$
;
CREATE OR REPLACE FUNCTION public.work_order_material_progress(p_work_order_id uuid, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog', 'pg_temp'
AS $function$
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
end $function$
;
drop function if exists public.leave_request_rulings(uuid[]);
