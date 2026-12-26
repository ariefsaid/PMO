-- The leave list and the material progress of a work order ask each access question once per read, not once per row (#3757).
-- leave_requests_visible() called leave_authority_for_request() and leave_waiting_names() for every request. Each call checked the caller
-- again and looked for the deciders again. It was the largest single cost of Home, Approvals and Leave. leave_request_rulings() answers
-- for all requests of the read together, with the same rule: the line manager, else the HR managers, else the Admins.
-- work_order_material_progress() worked out for every item whether the consumable plan of the work order is approved.
-- Who sees or decides which request does not change: 3100_leave_and_material_once_per_read.test.sql. Rollback: rollback/3100_leave_and_material_once_per_read_down.sql.
-- drops: leave_requests_visible() | "(r.status = 'Pending' and public.leave_authority_for_request(r.id)" | leave_request_rulings() answers the same question for all requests of the read (3100)
-- drops: leave_requests_visible() | "public.leave_waiting_names(r.id)" | leave_request_rulings() returns the same names for all requests of the read (3100)
-- drops: leave_requests_visible() | "from public.leave_requests r" | the same rows come from the set r, read once (3100)
-- drops: leave_requests_visible() | "where public.leave_enabled()" | the same check is asked once for the read (3100)
-- drops: work_order_material_progress(uuid,jsonb) | "declare v_org uuid; v_thr numeric; v_progress numeric; v_items jsonb;" | the same variables plus the approval answer (3100)
-- drops: work_order_material_progress(uuid,jsonb) | "public.mrq_plan_quantity(p_work_order_id, i.id) as planned, coalesce(x.q, 0) as net_issued" | the plan quantities are joined as one set, approval asked once (3100)
create function public.leave_request_rulings(p_ids uuid[])
 returns table(request_id uuid, can_decide boolean, waiting_names text[])
 language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
declare v_org uuid; v_uid uuid := auth.uid();
begin
  if coalesce(cardinality(p_ids), 0) = 0 then return; end if;
  if public.actor_is_light() then return; end if;
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  return query
  with act as materialized (   -- the active members of the organisation, as is_active_member() reads them
    select m.id, m.full_name, m.role, m.built_in_role
      from public.profiles m join auth.users u on u.id = m.id
     where m.org_id = v_org and m.status = 'active' and (u.banned_until is null or u.banned_until <= now())
  ), req as (
    select r.id, r.entered_by, w.profile_id as own_profile, w.manager_id
      from public.leave_requests r join public.people w on w.id = r.person_id and w.org_id = v_org
     where r.id = any (p_ids) and r.org_id = v_org
  )
  select q.id, coalesce(d.me, false),
         case when q.entered_by = v_uid or q.own_profile = v_uid or d.me then coalesce(d.names, '{}'::text[]) else '{}'::text[] end
    from req q
    left join lateral (
      select array_agg(c.full_name order by c.full_name, c.id) as names, bool_or(c.id = v_uid) as me
        from (select a.id, a.full_name, rank() over (order by t.tier) as rk
                from act a
                cross join lateral (select case when a.id = q.manager_id then 1 when a.built_in_role = 'hr_manager' then 2 when a.role = 'Admin' then 3 end as tier) t
               where t.tier is not null and a.id is distinct from q.own_profile and a.id is distinct from q.entered_by) c
       where c.rk = 1) d on true;
end $function$;
comment on function public.leave_request_rulings(uuid[]) is 'For each leave request of the caller''s organisation: whether the caller decides it, and the names it waits for (empty unless the caller entered it, is the person, or decides it). Called by leave_requests_visible().';
revoke all on function public.leave_request_rulings(uuid[]) from public, anon;
grant execute on function public.leave_request_rulings(uuid[]) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.leave_requests_visible()
 RETURNS TABLE(id uuid, person_id uuid, person_name text, leave_type_id uuid, type_name text, start_date date, end_date date, days integer, reason text, status text, decided_at timestamp with time zone, decision_note text, is_mine boolean, can_decide boolean, decided_by_name text, line_manager_name text, approver_role text, waiting_for_names text[])
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with r as materialized (select * from public.leave_requests where public.leave_enabled()),
       ruled as materialized (select * from public.leave_request_rulings(array(select r.id from r)))
  select r.id, r.person_id, w.name, r.leave_type_id, t.name, r.start_date, r.end_date, (r.end_date - r.start_date + 1),
         r.reason, r.status, r.decided_at, r.decision_note,
         (r.entered_by = (select auth.uid())
            or exists (select 1 from public.people me where me.id = r.person_id and me.profile_id = (select auth.uid()))),
         (r.status = 'Pending' and coalesce(u.can_decide, false)
            and r.entered_by <> (select auth.uid())
            and not exists (select 1 from public.people me where me.id = r.person_id and me.profile_id = (select auth.uid()))),
         (select d.full_name from public.profiles d where d.id = r.decided_by),
         null::text,
         null::text,
         coalesce(u.waiting_names, '{}'::text[])
    from r
    left join ruled u on u.request_id = r.id
    join public.people_directory w on w.id = r.person_id
    join public.leave_types t on t.id = r.leave_type_id
   order by (r.status = 'Pending') desc, r.start_date desc, r.id
$function$;

CREATE OR REPLACE FUNCTION public.work_order_material_progress(p_work_order_id uuid, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog', 'pg_temp'
AS $function$
declare v_org uuid; v_thr numeric; v_progress numeric; v_items jsonb; v_approved boolean := coalesce(public.cus_plan_is_approved(p_work_order_id), false);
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
  ), plan as (   -- the figures of mrq_plan_figure(), for all items together: the approved consumable plan first, else the allowances
    select distinct on (pl.item_id) pl.item_id, coalesce(pl.adjusted_qty, pl.generated_qty) as q
      from public.work_order_consumable_plan_lines pl
     where pl.work_order_id = p_work_order_id and v_approved   -- mut:approved_plan_first_set
     order by pl.item_id
  ), allowance as (
    select al.item_id, round(sum(al.planned_quantity * case when b.quantity > 0 then least(wl.quantity / b.quantity, 1) else 1 end), 3) as q
      from public.work_order_lines wl
      join public.boq_items b on b.id = wl.boq_item_id and b.org_id = wl.org_id
      join public.boq_material_allowances al on al.boq_item_id = b.id and al.org_id = wl.org_id
     where wl.work_order_id = p_work_order_id group by al.item_id
  ), base as (
    select i.id as item_id, i.code, i.name, u.code as unit_code,
           case when p.item_id is not null then p.q when a.item_id is not null then a.q else 0.000 end as planned, coalesce(x.q, 0) as net_issued
      from ids join public.stock_items i on i.id = ids.item_id and i.org_id = v_org
      join public.stock_units u on u.id = i.unit_id
      left join issued x on x.item_id = i.id
      left join plan p on p.item_id = i.id
      left join allowance a on a.item_id = i.id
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
