-- The waiting list asks for the whole set who may decide the site reports, and works out the holders of equal payment requests once.
-- my_waiting_decisions asked daily_report_may_decide for each work order with a waiting report. The answer depends on the project, except for a site supervisor,
-- so 300 work orders of 30 projects asked the same question ten times. A Project Manager or an Executive paid most, because their own right is looked up last.
-- The rule now lives in daily_reports_may_decide, which takes a set and asks each project once. daily_report_may_decide asks it for one report, so there is one rule.
-- The list also compared each ordered purchase with each requester, 390,000 pairs in a large organisation. It now looks the requester up.
-- payment_request_step_holders_many worked out the list of people for each request. Requests with the same step, the same requester and the same kind of cost
-- have the same people, so each list is now made once.
-- The check of each person asked for the job role of a billing officer before it looked whether the person has that role at all. The order is now turned round, and the plan is kept.
-- These reads feed the home list, the waiting count and the Approvals page. Same rows, same order, same rights. No client role may call the new function.
-- Proof: supabase/tests/3382_waiting_rights_asked_for_the_set.test.sql. Rollback: rollback/3382_waiting_rights_asked_for_the_set_down.sql.
-- drops: billing_officer_key_held(uuid) | "select coalesce(public.holds_job_role(p_user, 'billing_officer')" | the same two conditions in the other order
-- drops: billing_officer_key_held(uuid) | "and exists (select 1 from public.profiles p where p.id = p_user and p.built_in_role = 'billing_officer'), false)" | the same two conditions in the other order
-- drops: daily_report_may_decide(uuid) | "select exists (" | the rule moved to daily_reports_may_decide, which this function asks for one report
-- drops: daily_report_may_decide(uuid) | "select from public.daily_site_reports d" | the rule moved to daily_reports_may_decide, which this function asks for one report
-- drops: daily_report_may_decide(uuid) | "where d.id = p_record and d.org_id = (select public.auth_org_id())" | the rule moved to daily_reports_may_decide, which this function asks for one report
-- drops: daily_report_may_decide(uuid) | "and d.author_id is distinct from (select auth.uid())" | the rule moved to daily_reports_may_decide, which this function asks for one report
-- drops: daily_report_may_decide(uuid) | "and not ((select auth.uid()) = any (d.entered_by_ids) or (select auth.uid()) = any (d.checked_by_ids))" | the rule moved to daily_reports_may_decide, which this function asks for one report
-- drops: daily_report_may_decide(uuid) | "and not exists (select 1 from public.people fp where fp.id = d.foreman_person_id and fp.profile_id = (select auth.uid()))" | the rule moved to daily_reports_may_decide, which this function asks for one report
-- drops: daily_report_may_decide(uuid) | "and (public.dsr_may_validate(d.project_id)" | the rule moved to daily_reports_may_decide, which this function asks for one report
-- drops: daily_report_may_decide(uuid) | "or public.dsr_supervisor_validates_wo(d.org_id, auth.uid(), d.work_order_id))" | the rule moved to daily_reports_may_decide, which this function asks for one report
-- drops: daily_report_may_decide(uuid) | ");" | the rule moved to daily_reports_may_decide, which this function asks for one report
-- drops: my_waiting_decisions() | "from (select distinct on (d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid), coalesce(d.foreman_person_id = any(v_persons), false), (v_uid = any (d.entered_by_ids || d.checked_by_ids)))" | the same groups, now asked as one set
-- drops: my_waiting_decisions() | "where public.daily_report_may_decide(g.id)" | the same groups, now asked as one set
-- drops: my_waiting_decisions() | "join dl_ok on dl_ok.requester is not distinct from pr.requested_by_id" | the same groups, now asked as one set
-- drops: payment_request_step_holders_many(uuid[],text[]) | "select w.*, t.ids from w join team t on t.org_id = w.org_id and t.step is not distinct from w.step" | the same people, worked out once for equal requests
-- drops: payment_request_step_holders_many(uuid[],text[]) | "select w.*, h.holder_ids from w join project h on h.request_id = w.id where w.step = 'project')" | the same people, worked out once for equal requests
-- drops: payment_request_step_holders_many(uuid[],text[]) | "select b.id, b.step, coalesce((select array_agg(distinct u order by u) from unnest(b.ids) u where u is distinct from b.requester_id" | the same people, worked out once for equal requests
-- drops: payment_request_step_holders_many(uuid[],text[]) | "and (b.project_id is not null" | the same people, worked out once for equal requests
-- drops: payment_request_step_holders_many(uuid[],text[]) | "or not exists (select 1 from public.profiles p where p.id = u and p.built_in_role = 'operational_manager'))), '{}')" | the same people, worked out once for equal requests
-- drops: payment_request_step_holders_many(uuid[],text[]) | "from base b;" | the same people, worked out once for equal requests

-- The reports of a set that the caller may decide. Each project is asked once, and a work order only when its project does not answer yes.
create function public.daily_reports_may_decide(p_records uuid[]) returns setof uuid
  language sql stable set search_path = public, pg_temp as $$
  with report as materialized (
    select d.id, d.org_id, d.project_id, d.work_order_id from public.daily_site_reports d
     where d.id = any (p_records) and d.org_id = (select public.auth_org_id())
       and d.author_id is distinct from (select auth.uid())
       and not ((select auth.uid()) = any (d.entered_by_ids) or (select auth.uid()) = any (d.checked_by_ids))   -- mut:dsr_decide_parties
       and not exists (select 1 from public.people fp where fp.id = d.foreman_person_id and fp.profile_id = (select auth.uid()))                          -- mut:dsr_foreman_never
  ), project as materialized (
    select x.project_id from (select distinct r.project_id from report r offset 0) x where public.dsr_may_validate(x.project_id)
  )
  select r.id from report r
   where r.project_id in (select p.project_id from project p)
      or public.dsr_supervisor_validates_wo(r.org_id, (select auth.uid()), r.work_order_id)            -- mut:ss_dsr_default
$$;
revoke all on function public.daily_reports_may_decide(uuid[]) from public, anon, authenticated, service_role;

create or replace function public.daily_report_may_decide(p_record uuid) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (select from public.daily_reports_may_decide(array[p_record]))
$$;

CREATE OR REPLACE FUNCTION public.my_waiting_decisions()
 RETURNS TABLE(kind text, record_id uuid, project_id uuid, title text, created_at timestamp with time zone, requester_name text, amount numeric, currency text, project_name text, purchase_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_org uuid := public.auth_org_id(); v_uid uuid := auth.uid(); v_role user_role := public.auth_role();
  v_persons uuid[] := (select coalesce(array_agg(pe.id), '{}'::uuid[]) from public.people pe where pe.profile_id = v_uid);   -- the caller's own person ids, read once
  v_kinds text[]; v_ids uuid[]; v_projects uuid[]; v_titles text[]; v_times timestamptz[];   -- the rows found, one array for each column
  v_has record;
begin
  perform public.assert_is_active_member();
  perform public.assert_not_light();   -- a light account decides nothing and sees no list (1209)
  if v_role is null or v_uid is null then return; end if;
  -- Which kinds have a record that waits at all. A kind without one is not planned. This is no rule about the caller: the helpers below are.
  select exists (select 1 from public.daily_site_reports d where d.org_id = v_org and d.status = 'submitted') as report,
         exists (select 1 from public.work_orders w where w.org_id = v_org and w.status = 'Draft') as issue,
         exists (select 1 from public.procurements pr where pr.org_id = v_org and pr.status = 'Ordered') as delivery,
         exists (select 1 from public.quantity_change_requests q where q.org_id = v_org and q.status = 'pending_approval') as quantity,
         exists (select 1 from public.subcontract_certificates c where c.org_id = v_org and c.status = 'submitted') as certificate,
         exists (select 1 from public.stock_transfers x where x.org_id = v_org and x.status = 'Sent') as transfer,
         exists (select 1 from public.equipment_plans e where e.org_id = v_org and e.status = 'Submitted') as equipment,
         exists (select 1 from public.stock_documents sd where sd.org_id = v_org and sd.status = 'Draft' and sd.kind in ('adjustment', 'count')) as writeoff,
         exists (select 1 from public.attendance_second_records asr where asr.org_id = v_org and asr.decided_at is null) as attendance,
         exists (select 1 from public.order_receiving_requests r where r.org_id = v_org and r.stock_document_id is null) as receiving,
         exists (select 1 from public.phone_check_ins q where q.org_id = v_org and q.status = 'pending') as check_in
    into v_has;
  -- Each decision helper below depends on the caller (constant for this call) and on a few columns of its row, not on the row's
  -- identity. It is therefore run once per distinct combination of those columns (on one representative row) instead of once per
  -- row; the helper stays the single rule, and the rows listed are the same.
  -- daily_report
  if v_has.report then
  select v_kinds || array_agg(x.kind), v_ids || array_agg(x.record_id), v_projects || array_agg(x.project_id), v_titles || array_agg(x.title), v_times || array_agg(x.created_at)
    into v_kinds, v_ids, v_projects, v_titles, v_times from (
  with dr_ok as materialized (                                       -- 3382: the whole set is asked once
  with dr as materialized (
    select g.* from (select distinct on (d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid), coalesce(d.foreman_person_id = any(v_persons), false), (v_uid = any (d.entered_by_ids || d.checked_by_ids)))      -- 2886: the supervisor's arm is per work order (mut:ss_queue_per_wo); INV-3: the foreman is part of the key
                   d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid) as is_author, coalesce(d.foreman_person_id = any(v_persons), false) as is_foreman, (v_uid = any (d.entered_by_ids || d.checked_by_ids)) as is_party, d.id
              from public.daily_site_reports d
             where d.org_id = v_org and d.status = 'submitted'
             order by d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid), coalesce(d.foreman_person_id = any(v_persons), false), (v_uid = any (d.entered_by_ids || d.checked_by_ids)), d.id) g
  )
    select g.project_id, g.work_order_id, g.is_author, g.is_foreman, g.is_party
      from dr g where g.id in (select public.daily_reports_may_decide(array(select x.id from dr x)))
  )
  select 'daily_report'::text, d.id, d.project_id,
         (coalesce(w.wo_number || ' · ', '') || w.title || ' · ' || to_char(d.work_date, 'YYYY-MM-DD'))::text,
         coalesce(d.submitted_at, d.updated_at)
    from public.daily_site_reports d
    join public.work_orders w on w.id = d.work_order_id
    join dr_ok on dr_ok.project_id = d.project_id and dr_ok.work_order_id = d.work_order_id and dr_ok.is_author = (d.author_id is not distinct from v_uid)
                  and dr_ok.is_foreman = coalesce(d.foreman_person_id = any(v_persons), false)   -- mut:dsr_waiting_foreman_key
                  and dr_ok.is_party = (v_uid = any (d.entered_by_ids || d.checked_by_ids))   -- mut:dsr_waiting_party_key
   where d.org_id = v_org and d.status = 'submitted'
  ) as x(kind, record_id, project_id, title, created_at);
  end if;
  -- work_order_issue: the gate's role set; a Project Manager only for the projects they manage; money rows follow the SoD predicate
  if v_has.issue then
  select v_kinds || array_agg(x.kind), v_ids || array_agg(x.record_id), v_projects || array_agg(x.project_id), v_titles || array_agg(x.title), v_times || array_agg(x.created_at)
    into v_kinds, v_ids, v_projects, v_titles, v_times from (
  with wo_ok as materialized (
    select g.non_positive, g.value_set, g.value_setter
      from (select distinct on ((coalesce(w.order_value, 0) <= 0), (w.order_value_set_at is not null), w.order_value_set_by)
                   (coalesce(w.order_value, 0) <= 0) as non_positive, (w.order_value_set_at is not null) as value_set,
                   w.order_value_set_by as value_setter, w.id
              from public.work_orders w
             where w.org_id = v_org and w.status = 'Draft'
             order by (coalesce(w.order_value, 0) <= 0), (w.order_value_set_at is not null), w.order_value_set_by, w.id) g
     where public.work_order_issue_may_decide(g.id)
  )
  select 'work_order_issue'::text, w.id, w.project_id, (coalesce(w.wo_number || ' · ', '') || w.title)::text, w.created_at
    from public.work_orders w
    join public.projects p on p.id = w.project_id
    join wo_ok on wo_ok.non_positive = (coalesce(w.order_value, 0) <= 0) and wo_ok.value_set = (w.order_value_set_at is not null)
              and wo_ok.value_setter is not distinct from w.order_value_set_by
   where w.org_id = v_org and w.status = 'Draft'
     and (v_role <> 'Project Manager' or p.project_manager_id = v_uid)
     and coalesce(w.order_value, 0) > 0 and w.order_value_set_by is not null and w.order_value_set_by is distinct from v_uid
  ) as x(kind, record_id, project_id, title, created_at);
  end if;
  -- delivery_record
  if v_has.delivery then
  select v_kinds || array_agg(x.kind), v_ids || array_agg(x.record_id), v_projects || array_agg(x.project_id), v_titles || array_agg(x.title), v_times || array_agg(x.created_at)
    into v_kinds, v_ids, v_projects, v_titles, v_times from (
  with dl_ok as materialized (
    select g.requester
      from (select distinct on (pr.requested_by_id) pr.requested_by_id as requester, pr.id
              from public.procurements pr
             where pr.org_id = v_org and pr.status = 'Ordered'
             order by pr.requested_by_id, pr.id) g
     where public.delivery_record_may_decide(g.id)
  )
  select 'delivery_record'::text, pr.id, pr.project_id, pr.title::text, pr.updated_at
    from public.procurements pr
    left join public.projects p on p.id = pr.project_id
    join dl_ok on coalesce(dl_ok.requester::text, '') = coalesce(pr.requested_by_id::text, '')   -- an equality can be hashed; a purchase without a requester keeps its own group   -- mut:dl_no_requester
   where pr.org_id = v_org and pr.status = 'Ordered'
     and (v_role <> 'Project Manager' or pr.requested_by_id = v_uid or p.project_manager_id = v_uid)
  ) as x(kind, record_id, project_id, title, created_at);
  end if;
  -- quantity_change
  if v_has.quantity then
  select v_kinds || array_agg(x.kind), v_ids || array_agg(x.record_id), v_projects || array_agg(x.project_id), v_titles || array_agg(x.title), v_times || array_agg(x.created_at)
    into v_kinds, v_ids, v_projects, v_titles, v_times from (
  select 'quantity_change'::text, q.id, q.project_id, coalesce(w.wo_number || ' · ', '') || w.title, coalesce(q.submitted_at, q.updated_at)
    from public.quantity_change_requests q
    join public.work_orders w on w.id = q.work_order_id
   where q.org_id = v_org and q.status = 'pending_approval' and public.quantity_change_may_decide(q.id)
  ) as x(kind, record_id, project_id, title, created_at);
  end if;
  -- certificate
  if v_has.certificate then
  select v_kinds || array_agg(x.kind), v_ids || array_agg(x.record_id), v_projects || array_agg(x.project_id), v_titles || array_agg(x.title), v_times || array_agg(x.created_at)
    into v_kinds, v_ids, v_projects, v_titles, v_times from (
  select 'certificate'::text, c.id, c.project_id, pr.title::text, coalesce(c.submitted_at, c.created_at)
    from public.subcontract_certificates c
    join public.procurements pr on pr.id = c.procurement_id
   where c.org_id = v_org and c.status = 'submitted' and public.certificate_may_decide(c.id)
     and public.actor_sees_spend(pr.project_id, pr.requested_by_id)
  ) as x(kind, record_id, project_id, title, created_at);
  end if;
  -- transfer_receipt: narrower than the gate on purpose (a senior role may receive any transfer; only those addressed to the caller or kept by them are waiting for them)
  if v_has.transfer then
  select v_kinds || array_agg(x.kind), v_ids || array_agg(x.record_id), v_projects || array_agg(x.project_id), v_titles || array_agg(x.title), v_times || array_agg(x.created_at)
    into v_kinds, v_ids, v_projects, v_titles, v_times from (
  select 'transfer_receipt'::text, x.id, w.project_id, (x.number || ' · ' || w.name)::text, x.sent_at
    from public.stock_transfers x
    join public.stock_warehouses w on w.id = x.to_warehouse_id
   where x.org_id = v_org and x.status = 'Sent' and x.sent_by is distinct from v_uid
     and public.transfer_receipt_may_decide(x.id)
     and (x.to_user_id = v_uid or exists (select 1 from public.stock_warehouse_keepers k
                                           where k.org_id = x.org_id and k.user_id = v_uid and k.warehouse_id = x.to_warehouse_id))
  ) as x(kind, record_id, project_id, title, created_at);
  end if;
  -- equipment_plan
  if v_has.equipment then
  select v_kinds || array_agg(x.kind), v_ids || array_agg(x.record_id), v_projects || array_agg(x.project_id), v_titles || array_agg(x.title), v_times || array_agg(x.created_at)
    into v_kinds, v_ids, v_projects, v_titles, v_times from (
  select 'equipment_plan'::text, e.id, e.project_id, (pj.name || ' · ' || to_char(e.plan_month, 'YYYY-MM'))::text, coalesce(e.submitted_at, e.created_at)
    from public.equipment_plans e
    join public.projects pj on pj.id = e.project_id
   where e.org_id = v_org and e.status = 'Submitted' and public.equipment_plan_approver_ok(e.id)
  ) as x(kind, record_id, project_id, title, created_at);
  end if;
  -- stock_writeoff: a Draft adjustment, or a count with a difference, that the caller may post (stock_assert_writeoff_approver, 0416:
  -- never its author, and rank 20 or above). A count with no difference is not listed: its author posts it (FR-STK-062).
  if v_has.writeoff then
  select v_kinds || array_agg(x.kind), v_ids || array_agg(x.record_id), v_projects || array_agg(x.project_id), v_titles || array_agg(x.title), v_times || array_agg(x.created_at)
    into v_kinds, v_ids, v_projects, v_titles, v_times from (
  select 'stock_writeoff'::text, sd.id, wh.project_id, (sd.number || ' · ' || wh.name)::text, sd.created_at
    from public.stock_documents sd
    join public.stock_warehouses wh on wh.id = sd.warehouse_id
   where sd.org_id = v_org and sd.status = 'Draft' and sd.kind in ('adjustment', 'count')
     and public.stock_writeoff_may_decide(sd.id)
     and (sd.kind = 'adjustment'
          or exists (select 1 from public.stock_document_lines sl
                       left join public.stock_balances sb on sb.item_id = sl.item_id and sb.warehouse_id = sd.warehouse_id
                      where sl.document_id = sd.id and sl.counted_quantity is distinct from coalesce(sb.qty_on_hand, 0)))
  ) as x(kind, record_id, project_id, title, created_at);
  end if;
  -- attendance_decision: a work order's day with a second time record that disagrees with the site report's figure and is not decided,
  -- for the people attendance_second_record_may_decide() names, never one who recorded either figure (attendance_second_record_decide, 1701).
  -- One row per report: the decision is made on the site report of that day, which is where the row opens.
  if v_has.attendance then
  select v_kinds || array_agg(x.kind), v_ids || array_agg(x.record_id), v_projects || array_agg(x.project_id), v_titles || array_agg(x.title), v_times || array_agg(x.created_at)
    into v_kinds, v_ids, v_projects, v_titles, v_times from (
  select 'attendance_decision'::text, dr.id, dr.project_id,
         (coalesce(aw.wo_number || ' · ', '') || aw.title || ' · ' || to_char(dr.work_date, 'YYYY-MM-DD'))::text,
         min(asr.recorded_at)
    from public.daily_site_reports dr
    join public.work_orders aw on aw.id = dr.work_order_id
    join public.attendance_second_records asr on asr.work_order_id = dr.work_order_id and asr.work_date = dr.work_date and asr.org_id = v_org
    join public.attendance_days ad on ad.worker_id = asr.worker_id and ad.work_order_id = asr.work_order_id and ad.work_date = asr.work_date
   where dr.org_id = v_org and dr.supersedes_id is null and dr.archived_at is null
     -- 3182: one row for each work order and date: the earliest original report of the day is the record that opens.
     and not exists (select 1 from public.daily_site_reports e where e.org_id = v_org and e.work_order_id = dr.work_order_id and e.work_date = dr.work_date
                      and e.supersedes_id is null and e.archived_at is null and (e.created_at, e.id) < (dr.created_at, dr.id))
     and asr.decided_at is null and ad.locked_at is null and ad.submitted_at is null
     and public.attendance_decision_may_decide(asr.id)
     and public.attendance_day_undecided(asr.worker_id, asr.work_order_id, asr.work_date)
   group by dr.id, dr.project_id, aw.wo_number, aw.title, dr.work_date
  ) as x(kind, record_id, project_id, title, created_at);
  end if;
  -- One decision job per order; the order receiving screen presents every pending count on it.
  if v_has.receiving then
  select v_kinds || array_agg(x.kind), v_ids || array_agg(x.record_id), v_projects || array_agg(x.project_id), v_titles || array_agg(x.title), v_times || array_agg(x.created_at)
    into v_kinds, v_ids, v_projects, v_titles, v_times from (
  select 'order_receiving'::text, po.id, p.project_id, (coalesce(po.po_number, p.title))::text, min(r.created_at)
    from public.order_receiving_requests r
    join public.purchase_orders po on po.id=r.po_id
    join public.procurements p on p.id=po.procurement_id
    join public.order_receiving_settings s on s.org_id=r.org_id and s.enabled
   where r.org_id=v_org and not public.order_receiving_approval_current(r.id) and r.stock_document_id is null and r.receiver_id<>v_uid
     and public.order_receiving_purchaser()
     and public.actor_sees_spend(p.project_id, p.requested_by_id)                                       -- mut:opm_recv_wait
     and not coalesce(public.domain_externally_owned(v_org,'procurement'),false)
     and not coalesce(public.domain_externally_owned(v_org,'inventory'),false)
   group by po.id,p.project_id,po.po_number,p.title
  ) as x(kind, record_id, project_id, title, created_at);
  end if;
  -- check_in: an outside-area phone clock-in waiting for the supervisor named to decide it (the same gate the Crews cards use)
  if v_has.check_in then
  select v_kinds || array_agg(x.kind), v_ids || array_agg(x.record_id), v_projects || array_agg(x.project_id), v_titles || array_agg(x.title), v_times || array_agg(x.created_at)
    into v_kinds, v_ids, v_projects, v_titles, v_times from (
  select 'check_in'::text, q.id, w.project_id, (pe.name || ' · ' || w.title)::text, q.checked_in_at
    from public.phone_check_ins q
    join public.work_orders w on w.id = q.work_order_id
    join public.people pe on pe.id = q.worker_id
   where q.org_id = v_org and q.status = 'pending' and public.phone_check_in_may_decide(q.id)
  ) as x(kind, record_id, project_id, title, created_at);
  end if;
  -- The payment requests and payment lists come from a function of their own (3244), which prepares its queries only when somebody needs them.
  return query
  select waiting.kind, waiting.record_id, waiting.project_id, waiting.title, waiting.created_at,
         waiting.requester_name, waiting.amount, waiting.currency, waiting.project_name, waiting.purchase_id
    from (
  select w.*, null::text, null::numeric, null::text, null::text, null::uuid, public.payment_request_rank(null, null)
    from unnest(v_kinds, v_ids, v_projects, v_titles, v_times) as w(kind, record_id, project_id, title, created_at)
  union all
  select q.* from public.payment_request_waiting_decisions(v_org, v_uid, v_role) q
    ) as waiting(kind, record_id, project_id, title, created_at, requester_name, amount, currency, project_name, purchase_id, rank)
   order by waiting.rank, waiting.created_at asc nulls last, waiting.kind asc, waiting.record_id asc;                                          -- mut:pr_wait_rank
end; $function$
;

CREATE OR REPLACE FUNCTION public.payment_request_step_holders_many(p_request_ids uuid[], p_steps text[])
 RETURNS TABLE(request_id uuid, step text, holder_ids uuid[])
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  return query
  with w as materialized (
    select distinct x.id, u.step, x.org_id, x.requester_id, x.project_id
      from unnest(p_request_ids, p_steps) u(id, step) join public.payment_requests x on x.id = u.id
  ), team as materialized (                                                                                   -- the people of a step are the same for every request
    select t.org_id, t.step, case t.step
        when 'fast_track' then public.payment_request_step_team(t.org_id, 'finance')
          || coalesce((select array_agg(p.id) from public.profiles p where p.org_id = t.org_id and p.role = 'Executive' and public.payment_request_person_may_hold(p.id)), '{}')
        else public.payment_request_step_team(t.org_id, t.step) end as ids
      from (select distinct w.org_id, w.step from w where w.step is distinct from 'project') t
  ), project as materialized (
    select h.request_id, h.holder_ids from public.payment_request_project_holders_many(array(select w.id from w where w.step = 'project')) h
  ), listed as (
    select w.id, w.step, w.requester_id, w.project_id is null as overhead, t.ids from w join team t on t.org_id = w.org_id and t.step is not distinct from w.step
    union all
    select w.id, w.step, w.requester_id, w.project_id is null, h.holder_ids from w join project h on h.request_id = w.id where w.step = 'project'
  ), base as (                 -- 3382: the list of each group is worked out once. A requester who is not in the list changes nothing, so only one who is in it makes a group apart.
    select array_agg(l.id) as request_ids, l.step, case when l.requester_id = any (l.ids) then l.requester_id end as requester_id, l.overhead, l.ids from listed l group by 2, 3, 4, 5
  ), made as materialized (select b.request_ids, b.step, coalesce((select array_agg(distinct u order by u) from unnest(b.ids) u where u is distinct from b.requester_id    -- mut:pr_holder_requester
                      and (not b.overhead                                                                                     -- mut:pr_holder_overhead
                           or not exists (select 1 from public.profiles p where p.id = u and p.built_in_role = 'operational_manager'))), '{}') as holder_ids
    from base b)
  select unnest(m.request_ids), m.step, m.holder_ids from made m;
end $function$
;

-- Without a search path of its own the planner puts this expression in place, and the list does not call it for each row (3382). It reads no table.
create or replace function public.payment_request_rank(p_status text, p_handling text) returns integer
  language sql immutable as $$
  select case when p_status = 'waiting' and p_handling = 'urgent' then 0 when p_status = 'waiting' and p_handling = 'fast_track' then 1 else 2 end   -- mut:rank
$$;

CREATE OR REPLACE FUNCTION public.billing_officer_key_held(p_user uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
begin   -- plpgsql keeps the plan for the connection; the same text in language sql was planned again for each statement that asks (3382)
  return coalesce(exists (select 1 from public.profiles p where p.id = p_user and p.built_in_role = 'billing_officer')              -- mut:bo_key_held
                  and public.holds_job_role(p_user, 'billing_officer'), false);
end $function$
;
