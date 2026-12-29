-- 3157_caller_checked_once_per_statement.sql — #3071: four reads asked who the caller is once for each row of a growing table.
-- The projects list (delivery and commitment), the people for whom leave can be requested, the search for orders to receive
-- and the project budget comparison now ask once per statement: `(select f())` in place of `f()`. Each body is the live one with
-- only those calls wrapped. Rows, figures, security mode, search path and grants are unchanged.
-- Measured with 20,000 added rows in the table that each read filters; the six other reads measured gained 15 percent or less and stay as they are.
-- Reverse: rollback/3157_caller_checked_once_per_statement_down.sql

-- drops: get_projects_delivery(uuid[]) | "where pr.org_id = public.auth_org_id()" | the same condition, with the caller check read once
-- drops: get_projects_delivery(uuid[]) | "case when public.auth_role() in ('Admin','Executive','Project Manager','Finance')" | the same condition, with the caller check read once
-- drops: leave_requestable_people() | "select w.id, w.name, coalesce(w.profile_id = auth.uid(), false)" | the same condition, with the caller check read once
-- drops: leave_requestable_people() | "where public.is_active_member() and w.org_id = public.auth_org_id() and w.archived_at is null" | the same condition, with the caller check read once
-- drops: leave_requestable_people() | "and (coalesce(w.profile_id = auth.uid(), false) or public.actor_may_enter_leave_for_others() or w.manager_id = auth.uid())" | the same condition, with the caller check read once
-- drops: search_receiving_orders(text,integer,uuid) | "(select 1 from public.stock_warehouse_keepers k where k.org_id = public.auth_org_id() and k.user_id = auth.uid()) then return; end if;" | the same condition, with the caller check read once
-- drops: search_receiving_orders(text,integer,uuid) | "if not exists (select 1 from public.order_receiving_settings s where s.org_id = public.auth_org_id() and s.enabled) then return; end if;" | the same condition, with the caller check read once
-- drops: search_receiving_orders(text,integer,uuid) | "where po.org_id = public.auth_org_id() and po.status in ('Issued', 'Acknowledged') and po.erp_docstatus is null" | the same condition, with the caller check read once
-- drops: get_budget_comparison(uuid,text) | "and p.org_id = public.auth_org_id()" | the same condition, with the caller check read once
-- drops: get_budget_comparison(uuid,text) | "and public.is_active_member()" | the same condition, with the caller check read once
-- drops: get_budget_comparison(uuid,text) | "where v.org_id = public.auth_org_id()" | the same condition, with the caller check read once
-- drops: get_budget_comparison(uuid,text) | "where li.org_id = public.auth_org_id()" | the same condition, with the caller check read once
-- drops: get_budget_comparison(uuid,text) | "where d.org_id = public.auth_org_id()" | the same condition, with the caller check read once
-- drops: get_budget_comparison(uuid,text) | "where li.org_id = public.auth_org_id()" | the same condition, with the caller check read once
-- drops: get_budget_comparison(uuid,text) | "where public.org_reads_erp_ledger()" | the same condition, with the caller check read once
-- drops: get_budget_comparison(uuid,text) | "and not public.org_reads_erp_ledger()" | the same condition, with the caller check read once
-- drops: get_budget_comparison(uuid,text) | "and not public.org_reads_erp_ledger()" | the same condition, with the caller check read once
-- drops: get_budget_comparison(uuid,text) | "or not coalesce(public.auth_role()::text in ('Admin','Executive','Project Manager','Finance'), false) then null::numeric" | the same condition, with the caller check read once
-- drops: get_budget_comparison(uuid,text) | "where not public.org_reads_erp_ledger()" | the same condition, with the caller check read once

CREATE OR REPLACE FUNCTION public.get_projects_delivery(p_ids uuid[])
 RETURNS TABLE(project_id uuid, delivery_pct numeric, committed_spend numeric, budget numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with eff as materialized (
    select
      m.project_id,
      m.weight,
      coalesce(
        m.input_pct,
        count(t.id) filter (where t.status = 'Done') * 100.0 / nullif(count(t.id), 0),
        0
      ) as effective_pct,
      (m.input_pct is not null or count(t.id) > 0) as has_signal
    from project_milestones m
    left join lateral (
      select t.id, t.status from tasks t
       where t.milestone_id = m.id and t.archived_at is null
         and not exists (select 1 from public.tasks c where c.parent_task_id = t.id and c.archived_at is null and c.tombstoned_at is null)   -- #2807 leaf test, set-based
      union
      select t.id, t.status from task_groups g join tasks t on t.task_group_id = g.id   -- #2679: a task in an active group linked to m
       where g.milestone_id = m.id and g.archived_at is null and t.archived_at is null
         and not exists (select 1 from public.tasks c where c.parent_task_id = t.id and c.archived_at is null and c.tombstoned_at is null)   -- #2807 leaf test, set-based
    ) t on true
    where m.project_id = any(p_ids)
    group by m.id
  ),
  -- The 0396 body selected the requested projects without an explicit org filter: under the caller's RLS that
  -- is the caller's org, and under service_role it is the requested set (the commitment figure stays NULL there,
  -- exactly as the per-project function returned). Keep that row set: rows are returned for EVERY requested
  -- project; only the commitment figure needs the four money roles, so that gate sits on its own CTE.
  proj as (
    select p.id, p.currency
      from public.projects p
     where p.id = any(p_ids)
  ),
  -- The per-project commitment position is exactly `sum(procurement_open_commitment)` over the project's
  -- committed-status purchases, in the project currency. 0723 already computes that CASE for many purchases
  -- in one set-based call (proved row for row by supabase/tests/0651_committed_spend_equivalence.test.sql),
  -- so the delivery read reuses it instead of calling the position once per project.
  cprocs as (
    select pr.id, pr.project_id, pr.currency, pr.total_value, proj.currency as project_currency
      from public.procurements pr
      join proj on proj.id = pr.project_id
     where pr.org_id = (select public.auth_org_id())
       and (select public.auth_role()) in ('Admin','Executive','Project Manager','Finance')   -- the commitment figure is for the four money roles only
       and pr.status::text = any (public.committed_procurement_statuses())
  ),
  open_commitment as materialized (
    select o.procurement_id, o.amount
      from public.procurement_open_commitments((select array_agg(id) from cprocs)) o
  ),
  commitment_by_project as materialized (
    select p.project_id,
           -- project_pmo_commitment_position: the project-currency open commitment, ignoring other currencies.
           coalesce(sum(o.amount) filter (where p.currency = p.project_currency), 0) as amount,
           -- ...and complete only while every committed purchase is in the project currency and readable.
           coalesce(bool_and(coalesce(p.currency = p.project_currency, false) and p.total_value is not null
                             and p.total_value::text not in ('NaN','Infinity','-Infinity')), true) as complete
      from cprocs p
      left join open_commitment o on o.procurement_id = p.id
     group by p.project_id
  ),
  budgets as materialized (
    select v.project_id, sum(li.budgeted_amount) as budget
      from budget_versions v join budget_line_items li on li.budget_version_id = v.id
     where v.project_id = any(p_ids) and v.status = 'Active'
     group by v.project_id
  ),
  committed as (
    select
      proj.id as project_id,
      coalesce(bg.budget, 0) as budget,
      -- only the four money roles read the commitment figure
      case when (select public.auth_role()) in ('Admin','Executive','Project Manager','Finance')
                and coalesce(cm.complete, true) then coalesce(cm.amount, 0) else null end as committed_spend
    from proj
    left join budgets bg on bg.project_id = proj.id
    left join commitment_by_project cm on cm.project_id = proj.id
  )
  select
    c.project_id,
    case
      when bool_or(e.has_signal) then sum(e.weight * e.effective_pct) / nullif(sum(e.weight), 0)
      else null
    end as delivery_pct,
    c.committed_spend,
    c.budget
  from committed c
  left join eff e on e.project_id = c.project_id
  group by c.project_id, c.committed_spend, c.budget;
$function$;

CREATE OR REPLACE FUNCTION public.leave_requestable_people()
 RETURNS TABLE(id uuid, name text, is_self boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select w.id, w.name, coalesce(w.profile_id = (select auth.uid()), false)
    from public.people w
   where (select public.is_active_member()) and w.org_id = (select public.auth_org_id()) and w.archived_at is null
     and (coalesce(w.profile_id = (select auth.uid()), false) or (select public.actor_may_enter_leave_for_others()) or w.manager_id = (select auth.uid()))
   order by 3 desc, w.name
$function$;

CREATE OR REPLACE FUNCTION public.search_receiving_orders(p_query text DEFAULT NULL::text, p_offset integer DEFAULT 0, p_order_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, number text, title text, project_name text, supplier_name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_q text := lower(btrim(coalesce(p_query, '')));
begin
  perform public.assert_not_light(); perform public.assert_is_active_member();
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'invalid offset' using errcode = '22023'; end if;
  if char_length(v_q) > 200 then raise exception 'the search text is too long' using errcode = '22023'; end if;
  -- The same caller gate as list_receiving_orders().
  if not public.order_receiving_purchaser() and not public.actor_holds_job_role('storekeeper') and not exists
    (select 1 from public.stock_warehouse_keepers k where k.org_id = (select public.auth_org_id()) and k.user_id = (select auth.uid())) then return; end if;
  -- 3072: an organisation that has not turned order receiving on has no orders to list, so the read stops before it reads any order.
  if not exists (select 1 from public.order_receiving_settings s where s.org_id = (select public.auth_org_id()) and s.enabled) then return; end if;
  return query
    select po.id, coalesce(po.po_number, p.po_number, p.title)::text as number, p.title::text as title,
           pr.name::text as project_name, c.name::text as supplier_name
    from public.purchase_orders po join public.procurements p on p.id = po.procurement_id
      left join public.projects pr on pr.id = p.project_id and pr.org_id = po.org_id
      left join public.companies c on c.id = p.vendor_id and c.org_id = po.org_id
    where po.org_id = (select public.auth_org_id()) and po.status in ('Issued', 'Acknowledged') and po.erp_docstatus is null
      and p.status::text in ('Ordered', 'Received', 'Vendor Invoiced', 'Paid') and not p.is_subcontract and not p.record_only
      and exists(select 1 from public.order_receiving_settings s where s.org_id = po.org_id and s.enabled)
      and public.actor_sees_spend(p.project_id, p.requested_by_id)                                   -- mut:opm_recv_list
      and (p_order_id is null or po.id = p_order_id)
      -- literal match (position, not LIKE): a percent, underscore or backslash in the text is an ordinary character
      and (p_order_id is not null or v_q = ''
        or position(v_q in lower(coalesce(po.po_number, p.po_number, p.title))) > 0
        or position(v_q in lower(coalesce(p.title, ''))) > 0
        or position(v_q in lower(coalesce(pr.name, ''))) > 0
        or position(v_q in lower(coalesce(c.name, ''))) > 0)
    order by po.created_at desc, po.id desc
    offset case when p_order_id is null then p_offset else 0 end
    limit case when p_order_id is null then 26 else 1 end;
end $function$;

CREATE OR REPLACE FUNCTION public.get_budget_comparison(p_project_id uuid, p_fiscal_year text DEFAULT NULL::text)
 RETURNS TABLE(category budget_category, budget_total numeric, recorded numeric, recorded_as_of timestamp with time zone, mapped boolean, has_ledger boolean, remaining numeric, percent_used numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with visible_project as (
    -- Tenancy: the caller's own RLS-visible project in their active organization (RLS is the
    -- authority; these filters are defense in depth). No visible project ⇒ no rows at all.
    select p.id, p.start_date, p.end_date
      from public.projects p
     where p.id = p_project_id
       and p.org_id = (select public.auth_org_id())
       and (select public.is_active_member())
  ),
  active_version as (
    select v.id, v.budget_mode
      from public.budget_versions v
      join visible_project vp on vp.id = v.project_id
     where v.org_id = (select public.auth_org_id())
       and v.status = 'Active'
  ),
  -- All years: Σ the Active version's source lines per category, counted once (OD-BUDGET-1).
  all_years_budget as (
    select li.category, sum(li.budgeted_amount) as budget_total, true as has_relevant_budget
      from public.budget_line_items li
      join active_version v on v.id = li.budget_version_id
     where li.org_id = (select public.auth_org_id())
       and p_fiscal_year is null
     group by li.category
  ),
  -- Selected year, whole_project mode: the saved distribution rows are the approved authority.
  whole_year_budget as (
    select d.category, sum(d.amount) as budget_total, true as has_relevant_budget
      from public.budget_year_distributions d
      join active_version v on v.id = d.budget_version_id
     where d.org_id = (select public.auth_org_id())
       and v.budget_mode = 'whole_project'
       and p_fiscal_year is not null
       and d.fiscal_year = p_fiscal_year
     group by d.category
  ),
  -- Selected year, per_year mode: 0293 §3a verbatim — on-record is F-C ∨ F-A, never F-B.
  legacy_on_record as (
    select coalesce(p_fiscal_year, '') <> ''
           and (
             exists (
               select 1
                 from public.budget_versions v
                 join public.budget_line_items li on li.budget_version_id = v.id
                where v.project_id = p_project_id and v.status = 'Active'
                  and li.fiscal_year = p_fiscal_year                                     -- F-C
             )
             or exists (
               select 1
                 from public.budget_push_mirror_rows em
                 join public.budget_versions v on v.id = em.budget_version_id
                where v.project_id = p_project_id and v.status = 'Active'
                  and em.fiscal_year = p_fiscal_year
                  and em.push_state = 'pushed'                                           -- F-A
                  and em.budget_intent = 'ensure'
                  and (em.erp_account = '' or em.erp_docstatus is distinct from 2)
             )
           ) as on_record
  ),
  -- May an un-phased line attribute to the year? Only a SUCCEEDED push whose span witness still
  -- matches the project dates (a NULL witness pre-dates the rule and attributes per backward
  -- compat). A span is NEVER invented to fill a NULL witness, and a drifted witness stops the
  -- attribution — it is not moved and not split.
  legacy_attributed_null as (
    select 1
      from public.budget_push_mirror_rows em
      join public.budget_versions vv on vv.id = em.budget_version_id
      join public.projects proj on proj.id = vv.project_id
     where vv.project_id = p_project_id and vv.status = 'Active'
       and em.fiscal_year = p_fiscal_year
       and em.push_state = 'pushed'                                                      -- F-A
       and em.budget_intent = 'ensure'
       and (em.erp_account = '' or em.erp_docstatus is distinct from 2)
       and ( em.pushed_project_start_date is null                                        -- pre-issue push
             or ( em.pushed_project_start_date is not distinct from proj.start_date
                  and em.pushed_project_end_date is not distinct from proj.end_date ) )
  ),
  legacy_year_budget as (
    -- Per category: the year's canonical total plus the F-D suppression conjunction — "something is
    -- attributed here" AND "nothing is suppressed here". One un-placeable line makes the category's
    -- year total unknown (a partial total printed as THE budget is the understatement defect class).
    select li.category,
           sum(li.budgeted_amount) filter (
             where coalesce(li.fiscal_year = p_fiscal_year, false)
                or (li.fiscal_year is null and exists (select 1 from legacy_attributed_null))
           ) as budget_total,
           bool_or(
             coalesce(li.fiscal_year = p_fiscal_year, false)
             or (li.fiscal_year is null and exists (select 1 from legacy_attributed_null))
           )
           and bool_and(
             li.fiscal_year is not null                        -- phased ⇒ knowably in SOME year
             or exists (select 1 from legacy_attributed_null)  -- un-phased ⇒ only if attributable here
           ) as attribution_known,
           -- Presence follows relevant attribution evidence, not the numeric SUM. A phased line for
           -- this year or an un-phased line while a year is on record remains a visible unknown when
           -- F-D suppresses its amount; lines phased only to another year remain out of this scope.
           bool_or(
             coalesce(li.fiscal_year = p_fiscal_year, false)
             or (li.fiscal_year is null and (select r.on_record from legacy_on_record r))
           ) as has_relevant_budget
      from public.budget_line_items li
      join active_version v on v.id = li.budget_version_id and v.budget_mode = 'per_year'
     where li.org_id = (select public.auth_org_id())
       and p_fiscal_year is not null
     group by li.category
  ),
  budget as (
    -- Exactly one branch produces rows: all-years vs selected year, whole_project vs per_year mode.
    select a.category, a.budget_total, a.has_relevant_budget
      from all_years_budget a
     union all
    select w.category, w.budget_total, w.has_relevant_budget
      from whole_year_budget w
     union all
    select l.category,
           case when (select r.on_record from legacy_on_record r)
                     and coalesce(l.attribution_known, true)
                then l.budget_total end as budget_total,
           l.has_relevant_budget
      from legacy_year_budget l
  ),
  ledger_result as (
  select pm.category,
         b.budget_total,
         pm.actuals_to_date  as recorded,
         case when pm.mapped then pm.actuals_as_of end as recorded_as_of,
         pm.mapped,
         pm.has_rows         as has_ledger,
         case when b.budget_total is null or pm.actuals_to_date is null then null
              else b.budget_total - pm.actuals_to_date end as remaining,
         case when b.budget_total is null or b.budget_total = 0 or pm.actuals_to_date is null then null
              else pm.actuals_to_date / b.budget_total end as percent_used
    from visible_project vp
    join public.project_mapped_actuals(p_project_id, p_fiscal_year) pm on true
    left join budget b on b.category = pm.category
   -- A relevant but unknown amount still has a row: presence comes from the canonical ledger or
   -- selected-scope budget evidence, while unrelated legacy phases and silent categories stay absent.
   where (select public.org_reads_erp_ledger())
     and (b.budget_total is not null or pm.actuals_to_date is not null
          or pm.has_rows
          or coalesce(b.has_relevant_budget, false))
  ),
  -- No accounting system (0560/0700 basis): recorded is what PMO itself paid, pre-tax, per budget category (plus the
  -- internal hire charge). PMO reads its own purchases completely, so a budget category with none is a known 0; a
  -- paid purchase with no category is its own row (budget 0: a budget line cannot be uncategorised), as is a named
  -- category with spend but no budget line. A fiscal-year scope reads the year of the organization's PMO calendar
  -- (1043) that the label names: payments by their date, hire charges by their work month (1044). A label that names
  -- no such year, or no calendar, keeps recorded unknown. A role outside the helper's guard reads no recorded figure;
  -- that role list is the same one in project_pmo_spent_position (0700) and project_pmo_paid_by_category: keep the
  -- three in step.
  pmo_year as (
    select y.start_date, y.end_date
      from public.pmo_fiscal_year_by_name(p_fiscal_year, public.org_pmo_fiscal_start_month()) y
     where p_fiscal_year is not null
       and not (select public.org_reads_erp_ledger())
  ),
  pmo_paid as (
    select h.category, h.amount, h.n, h.as_of
      from public.project_pmo_paid_by_category(p_project_id, null::date, null::date) h
     where p_fiscal_year is null
       and not (select public.org_reads_erp_ledger())
    union all
    select h.category, h.amount, h.n, h.as_of
      from pmo_year y
      cross join lateral public.project_pmo_paid_by_category(p_project_id, y.start_date, y.end_date) h
  ),
  pmo_base as (
    select coalesce(b.category, h.category) as category,
           -- All years with an Active version is complete: a category with no budget line is budgeted 0, known (never NULL,
           -- which would make the strip's approved total unknown); a paid purchase with no category has no line either.
           case when (b.category is null and h.category is null)
                  or (p_fiscal_year is null and exists (select 1 from active_version))
                then coalesce(b.budget_total, 0::numeric)
                else b.budget_total end as budget_total,
           case when (p_fiscal_year is not null and not exists (select 1 from pmo_year))
                  or not coalesce((select public.auth_role())::text in ('Admin','Executive','Project Manager','Finance'), false) then null::numeric
                when h.n is null then 0::numeric
                else h.amount end as recorded,
           h.as_of as recorded_as_of,
           coalesce(h.n, 0) > 0 as has_ledger,
           b.has_relevant_budget,
           h.n
      from budget b
      full join pmo_paid h on h.category = b.category
  ),
  pmo_result as (
    select x.category,
           x.budget_total,
           x.recorded,
           x.recorded_as_of,
           true as mapped,
           x.has_ledger,
           case when x.budget_total is null or x.recorded is null then null
                else x.budget_total - x.recorded end as remaining,
           case when x.budget_total is null or x.budget_total = 0 or x.recorded is null then null
                else x.recorded / x.budget_total end as percent_used
      from pmo_base x
     where not (select public.org_reads_erp_ledger())
       and exists (select 1 from visible_project)
       and (x.n is not null or x.budget_total is not null or coalesce(x.has_relevant_budget, false))
  )
  select r.category, r.budget_total, r.recorded, r.recorded_as_of, r.mapped, r.has_ledger, r.remaining, r.percent_used
    from (select * from ledger_result union all select * from pmo_result) r
   order by r.category
$function$;
