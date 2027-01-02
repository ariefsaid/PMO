-- 3225_labour_count_effect.sql — what a change of labour in project cost does, before anybody confirms it (ADR-0120, amendment).
--   labour_count_effect: each project with approved hours or an active budget, closed and archived ones too, with its cost now and after.
--     cost_after is not a second sum. The function saves the change, reads project_pmo_positions, and takes the change back in the same
--     statement. The figures are therefore the figures after the confirm, to the cent. labour is the difference, with its sign.
--     Null is unknown. fingerprint names the figures: labour_count_apply saves only while they are the same.
--   labour_count_double_check: the paid purchases and claims of the category Labor since the start date. They may be the same labour.
--     count and total cover all of them, rows holds at most 200. A payment without a date counts, and its day is null.
-- Proven by supabase/tests/3225_labour_count_effect.test.sql. Reverse: rollback/3225_labour_count_effect_down.sql.

create function public.labour_count_effect(p_mode text, p_from date, p_money_off boolean) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := public.labour_cost_gate();
  v_state text;
  v_before date;
  v_to date := case when p_mode <> 'off' then p_from end;
  v_ids uuid[];
  v_now jsonb;
  v_after jsonb;
  v_unpriced jsonb;
  v_projects jsonb;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if p_mode is null or p_mode not in ('on', 'move', 'off') or p_money_off is null or (p_mode <> 'off' and (p_from is null or not isfinite(p_from) or p_money_off)) then
    raise exception 'mode is on or move with a start date, or off' using errcode = '22023';
  end if;
  -- Before the first read: after a wait for somebody's change, every figure is from after that change. And before the row, as a confirm.
  perform public.labour_count_lock(v_org);                                                                               -- mut:effect_lock
  v_state := public.labour_count_state_of(v_org);
  if v_state in ('ledger', 'money_off') then                                                                             -- mut:count_blocked
    raise exception 'LCM_COUNT_BLOCKED: labour cannot count in project cost' using errcode = '23514', detail = jsonb_build_object('reason', v_state)::text;
  end if;
  if (v_state = 'counted') = (p_mode = 'on') then                                                                        -- mut:effect_mode
    raise exception 'LCM_EFFECT_CHANGED: the setting changed' using errcode = '40001';
  end if;
  v_before := public.labour_project_cost_from(v_org);

  -- Each table is read once. A search for each project reads the attendance days again and again.
  v_ids := array(
    select p.id from public.projects p
     where p.org_id = v_org and p.id in (
       select b.project_id from public.budget_versions b where b.org_id = v_org and b.status = 'Active'
       union
       select e.project_id from public.timesheet_entries e join public.timesheets t on t.id = e.timesheet_id and t.status = 'Approved'
        where e.org_id = v_org and e.hours > 0
       union
       select a.project_id from public.attendance_days a left join public.people w on w.id = a.worker_id
        where a.org_id = v_org and a.status = 'present' and a.approved_at is not null and w.kind is distinct from 'vendor'
       union
       select w.project_id from public.headcount_days h join public.work_orders w on w.id = h.work_order_id left join public.crews c on c.id = h.crew_id
        where h.org_id = v_org and h.approved_at is not null and c.kind is distinct from 'vendor'));
  select coalesce(jsonb_object_agg(x.project_id, x.spent), '{}') into v_now from public.project_pmo_positions(v_ids) x;
  if p_mode = 'off' then
    select coalesce(jsonb_object_agg(k.project_id, k.unpriced_hours), '{}') into v_unpriced from public.project_labour_cost(v_ids, null, null) k;
  end if;

  begin
    update public.labour_cost_settings set count_in_project_cost = v_to is not null, count_from = v_to where org_id = v_org;
    select coalesce(jsonb_object_agg(x.project_id, x.spent), '{}') into v_after from public.project_pmo_positions(v_ids) x;
    if p_mode <> 'off' then
      select coalesce(jsonb_object_agg(k.project_id, k.unpriced_hours), '{}') into v_unpriced from public.project_labour_cost(v_ids, null, null) k;
    end if;
    raise exception using errcode = 'LCM00', message = 'take the change back';                                           -- mut:effect_saves_nothing
  exception when sqlstate 'LCM00' then null;
  end;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id, 'name', p.name, 'closed', p.status in ('Close Out', 'Loss Tender', 'Declined'), 'archived', p.archived_at is not null, 'currency', p.currency,
           'cost_now', round(x.cost_now, 2)::text, 'labour', round(x.cost_after - x.cost_now, 2)::text, 'cost_after', round(x.cost_after, 2)::text,
           'left_after', round(b.budget - x.cost_after, 2)::text, 'unpriced_hours', coalesce(v_unpriced->>p.id::text, '0')) order by p.name, p.id), '[]')
    into v_projects
    from public.projects p
   cross join lateral (select (v_now->>p.id::text)::numeric as cost_now, (v_after->>p.id::text)::numeric as cost_after) x
    left join lateral (select case when count(l.id) = count(l.budgeted_amount) then coalesce(sum(l.budgeted_amount), 0) end as budget
                         from public.budget_versions v left join public.budget_line_items l on l.budget_version_id = v.id and l.org_id = v.org_id
                        where v.project_id = p.id and v.org_id = v_org and v.status = 'Active' and v.currency = p.currency group by v.id limit 1) b on true
   where p.id = any (v_ids);

  return jsonb_build_object('mode', p_mode, 'from', v_to, 'currency', (select o.default_currency from public.organizations o where o.id = v_org), 'projects', v_projects,
    'fingerprint', md5(jsonb_build_array(p_mode, v_to, p_money_off, v_before,
      (select coalesce(jsonb_agg(e - 'name' order by e->>'id'), '[]') from jsonb_array_elements(v_projects) e))::text));
end $$;

create function public.labour_count_double_check(p_from date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.labour_cost_gate();
begin
  perform public.assert_not_light();
  if p_from is null then raise exception 'a start date is required' using errcode = '22023'; end if;
  return (
    with found as materialized (
      select 'purchase'::text as kind, pr.id, pr.project_id, p.name as project_name, pr.title, v.name as party, paid.on_day as paid_on,
             case when paid.undated then public.procurement_paid_pre_tax(pr) else public.procurement_paid_pre_tax_between(pr, p_from, null) end as amount
        from public.procurements pr
        join public.projects p on p.id = pr.project_id and p.org_id = v_org and p.currency = pr.currency
        join public.organizations o on o.id = v_org and o.default_currency = p.currency
        left join public.companies v on v.id = pr.vendor_id and v.org_id = v_org
       cross join lateral (select count(*) as n, bool_or(y.date is null) as undated, max(y.date) as on_day
                             from public.payments y
                            where y.procurement_id = pr.id and y.org_id = v_org and y.status = 'Paid' and coalesce(y.erp_docstatus, 1) <> 2
                              and y.erp_cancelled_at is null and (y.date is null or y.date >= p_from)) paid                 -- mut:double_window
       where pr.org_id = v_org and pr.budget_category = 'Labor' and pr.origin is distinct from 'erp_link' and paid.n > 0
         and not public.purchase_costs_as_stock(pr.id)
      union all
      select 'claim', c.id, c.project_id, p.name, c.title, null, d.on_day, c.amount
        from public.expense_claims c
        join public.projects p on p.id = c.project_id and p.org_id = v_org and p.currency = c.currency
        join public.organizations o on o.id = v_org and o.default_currency = p.currency
       cross join lateral (select coalesce(c.paid_on, (c.paid_at at time zone o.default_timezone)::date) as on_day) d
       where c.org_id = v_org and c.kind = 'claim' and c.status = 'Paid' and c.budget_category = 'Labor' and (d.on_day is null or d.on_day >= p_from)
    ), known as (select * from found where amount <> 0)
    select jsonb_build_object('count', (select count(*) from known), 'total', (select round(coalesce(sum(amount), 0), 2)::text from known),
      'rows', coalesce((select jsonb_agg(jsonb_build_object('kind', r.kind, 'id', r.id, 'project_id', r.project_id, 'project_name', r.project_name, 'title', r.title,
                                                            'party', r.party, 'paid_on', r.paid_on, 'amount', round(r.amount, 2)::text) order by r.paid_on desc nulls last, r.id)
                          from (select * from known order by paid_on desc nulls last, id limit 200) r), '[]')));
end $$;

revoke all on function public.labour_count_effect(text, date, boolean), public.labour_count_double_check(date) from public, anon;
grant execute on function public.labour_count_effect(text, date, boolean), public.labour_count_double_check(date) to authenticated;
