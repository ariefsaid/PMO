-- Payment requests, second story: the requests and the payment lists that wait for the caller.
-- my_waiting_decisions is restated from 3186 with two more kinds, payment_request and payment_list. The waiting count, the Home list and the chips
-- read this one function. Urgent requests come first, fast track requests next (payment_request_rank, 3235). Both kinds are empty while payment requests are off in the organisation.
-- ONE ROW FOR ONE DECISION. A request without an order makes a purchase, and both wait for the same approver. A person who holds the waiting project step
-- or fast track step of the request sees the request only, when that decision approves the purchase too (payment_request_approves_purchase). A person
-- who sees only the purchase keeps the purchase. The row of the request names that purchase (purchase_id), and the count (3118), the Home list (3180),
-- the Approvals list (2911) and the Approvals page leave it out.
-- changes, so the function is dropped and made again with the same grants. The other kinds leave the new columns null.
-- Test: supabase/tests/3244_payment_request_waiting_rows.test.sql. Rollback: rollback/3244_payment_request_waiting_rows_down.sql.
-- drops: my_waiting_decisions() | "order by waiting.created_at asc nulls last, waiting.kind asc, waiting.record_id asc;" | the urgent and the fast track requests come first; the rest keeps its order
-- drops: my_waiting_decisions() | "select waiting.kind, waiting.record_id, waiting.project_id, waiting.title, waiting.created_at" | the same columns, and five more for a payment request
-- drops: my_waiting_decisions() | ") as waiting(kind, record_id, project_id, title, created_at)" | the same five columns are named w, and payment_request_waiting_decisions adds its own rows
-- drops: my_waiting_for_you_count() | "v_total := v_total + (select count(*) from public.my_waiting_decisions());" | the same read, which now also gives the purchases to leave out
-- drops: my_home_needs(user_role,boolean) | "'title', r.title, 'createdAt', r.created_at))), '[]') into v_part" | the same row with the facts of a request, and the purchases to leave out
-- drops: approvals_inbox(user_role) | "select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_part from public.my_waiting_decisions() r;" | the same read, which now also gives the purchases to leave out
-- drops: approvals_inbox(user_role) | "into v_part, v_ids;" | the same line with the purchases to leave out
-- drops: approvals_inbox(user_role) | "v_window date := ((now() at time zone 'UTC')::date - 90);" | the 90 days end on the day of the organisation, as check-org-today requires

-- The requests and the lists that wait for the caller, with what a row shows. One set for the whole read. It is a function of its own, so a connection
-- prepares these queries only when payment requests are on and, for the requests, only when the caller is on a waiting step.
create function public.payment_request_waiting_decisions(p_org uuid, p_uid uuid, p_role user_role)
  returns table (kind text, record_id uuid, project_id uuid, title text, created_at timestamptz,
                 requester_name text, amount numeric, currency text, project_name text, purchase_id uuid, rank integer)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if public.payment_request_off_reason(p_org) is not null then return; end if;                                                              -- mut:pr_wait_off
  -- payment_list: a list that was sent to the caller
  if p_role in ('Executive', 'Admin') then                                                                                                 -- mut:pr_wait_list
    return query
    select 'payment_list'::text, pl.id, null::uuid, pl.title::text, pl.sent_at, null::text, null::numeric, null::text, null::text, null::uuid, public.payment_request_rank(null, null)
      from public.payment_lists pl
     where pl.org_id = p_org and pl.status = 'sent' and pl.decider_id = p_uid;
  end if;
  if not exists (select 1 from public.payment_request_steps s where s.org_id = p_org and s.status = 'waiting' and p_uid = any (s.holder_ids)) then return; end if;
  -- payment_request: one row for each request, also when the caller holds two of its steps. The step names its holders, and each of them must still be
  -- one. purchase_id is the purchase that the project step or the fast track step decides together with the request.
  return query
  with held as materialized (
    select s.request_id, min(s.opened_at) filter (where public.payment_request_decider(s.request_id, s.step) = 'holder') as opened_at,      -- mut:pr_wait_decide
           bool_or(s.step in ('project', 'fast_track')) as with_purchase                                                                   -- mut:pr_one_row_step
      from public.payment_request_steps s
     where s.org_id = p_org and s.status = 'waiting' and p_uid = any (s.holder_ids)                                                         -- mut:pr_wait_holder
       and s.request_id in (select r.id from public.payment_requests r where r.org_id = p_org and r.status = 'waiting')                     -- mut:pr_wait_status
     group by s.request_id)
  select 'payment_request'::text, q.id, q.project_id, concat_ws(' · ', q.number, q.description)::text, h.opened_at, pf.full_name,
         case when q.id in (select public.payment_request_priced())                                                                        -- mut:pr_wait_amount
              then q.amount + case when q.tax_treatment = 'exclusive' then coalesce(q.tax_amount, 0) else 0 end end,
         q.currency, pj.name,
         case when h.with_purchase and public.payment_request_approves_purchase(q.purchase_made_by_request, p.total_value, q.amount) then q.procurement_id end,   -- mut:pr_one_row_approves
         public.payment_request_rank(q.status, q.handling)
    from held h
    join public.payment_requests q on q.id = h.request_id
    left join public.profiles pf on pf.id = q.requester_id
    left join public.projects pj on pj.id = q.project_id
    left join public.procurements p on p.id = q.procurement_id
   where h.opened_at is not null;
end $$;
revoke all on function public.payment_request_waiting_decisions(uuid, uuid, user_role) from public, anon, authenticated, service_role;

drop function public.my_waiting_decisions();
create function public.my_waiting_decisions()
  returns table (kind text, record_id uuid, project_id uuid, title text, created_at timestamptz,
                 requester_name text, amount numeric, currency text, project_name text, purchase_id uuid)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_uid uuid := auth.uid(); v_role user_role := public.auth_role();
  v_persons uuid[] := (select coalesce(array_agg(pe.id), '{}'::uuid[]) from public.people pe where pe.profile_id = v_uid);   -- the caller's own person ids, read once
begin
  perform public.assert_is_active_member();
  perform public.assert_not_light();   -- a light account decides nothing and sees no list (1209)
  if v_role is null or v_uid is null then return; end if;
  return query
  -- Each decision helper below depends on the caller (constant for this call) and on a few columns of its row, not on the row's
  -- identity. It is therefore run once per distinct combination of those columns (on one representative row) instead of once per
  -- row; the helper stays the single rule, and the rows listed are the same.
  with dr_ok as materialized (
    select g.project_id, g.work_order_id, g.is_author, g.is_foreman, g.is_party
      from (select distinct on (d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid), coalesce(d.foreman_person_id = any(v_persons), false), (v_uid = any (d.entered_by_ids || d.checked_by_ids)))      -- 2886: the supervisor's arm is per work order (mut:ss_queue_per_wo); INV-3: the foreman is part of the key
                   d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid) as is_author, coalesce(d.foreman_person_id = any(v_persons), false) as is_foreman, (v_uid = any (d.entered_by_ids || d.checked_by_ids)) as is_party, d.id
              from public.daily_site_reports d
             where d.org_id = v_org and d.status = 'submitted'
             order by d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid), coalesce(d.foreman_person_id = any(v_persons), false), (v_uid = any (d.entered_by_ids || d.checked_by_ids)), d.id) g
     where public.daily_report_may_decide(g.id)
  ), wo_ok as materialized (
    select g.non_positive, g.value_set, g.value_setter
      from (select distinct on ((coalesce(w.order_value, 0) <= 0), (w.order_value_set_at is not null), w.order_value_set_by)
                   (coalesce(w.order_value, 0) <= 0) as non_positive, (w.order_value_set_at is not null) as value_set,
                   w.order_value_set_by as value_setter, w.id
              from public.work_orders w
             where w.org_id = v_org and w.status = 'Draft'
             order by (coalesce(w.order_value, 0) <= 0), (w.order_value_set_at is not null), w.order_value_set_by, w.id) g
     where public.work_order_issue_may_decide(g.id)
  ), dl_ok as materialized (
    select g.requester
      from (select distinct on (pr.requested_by_id) pr.requested_by_id as requester, pr.id
              from public.procurements pr
             where pr.org_id = v_org and pr.status = 'Ordered'
             order by pr.requested_by_id, pr.id) g
     where public.delivery_record_may_decide(g.id)
  )
  select waiting.kind, waiting.record_id, waiting.project_id, waiting.title, waiting.created_at,
         waiting.requester_name, waiting.amount, waiting.currency, waiting.project_name, waiting.purchase_id
    from (
  select w.*, null::text, null::numeric, null::text, null::text, null::uuid, public.payment_request_rank(null, null) from (
  -- daily_report
  select 'daily_report'::text, d.id, d.project_id,
         (coalesce(w.wo_number || ' · ', '') || w.title || ' · ' || to_char(d.work_date, 'YYYY-MM-DD'))::text,
         coalesce(d.submitted_at, d.updated_at)
    from public.daily_site_reports d
    join public.work_orders w on w.id = d.work_order_id
    join dr_ok on dr_ok.project_id = d.project_id and dr_ok.work_order_id = d.work_order_id and dr_ok.is_author = (d.author_id is not distinct from v_uid)
                  and dr_ok.is_foreman = coalesce(d.foreman_person_id = any(v_persons), false)   -- mut:dsr_waiting_foreman_key
                  and dr_ok.is_party = (v_uid = any (d.entered_by_ids || d.checked_by_ids))   -- mut:dsr_waiting_party_key
   where d.org_id = v_org and d.status = 'submitted'
  union all
  -- work_order_issue: the gate's role set; a Project Manager only for the projects they manage; money rows follow the SoD predicate
  select 'work_order_issue'::text, w.id, w.project_id, (coalesce(w.wo_number || ' · ', '') || w.title)::text, w.created_at
    from public.work_orders w
    join public.projects p on p.id = w.project_id
    join wo_ok on wo_ok.non_positive = (coalesce(w.order_value, 0) <= 0) and wo_ok.value_set = (w.order_value_set_at is not null)
              and wo_ok.value_setter is not distinct from w.order_value_set_by
   where w.org_id = v_org and w.status = 'Draft'
     and (v_role <> 'Project Manager' or p.project_manager_id = v_uid)
     and coalesce(w.order_value, 0) > 0 and w.order_value_set_by is not null and w.order_value_set_by is distinct from v_uid
  union all
  -- delivery_record
  select 'delivery_record'::text, pr.id, pr.project_id, pr.title::text, pr.updated_at
    from public.procurements pr
    left join public.projects p on p.id = pr.project_id
    join dl_ok on dl_ok.requester is not distinct from pr.requested_by_id
   where pr.org_id = v_org and pr.status = 'Ordered'
     and (v_role <> 'Project Manager' or pr.requested_by_id = v_uid or p.project_manager_id = v_uid)
  union all
  -- quantity_change
  select 'quantity_change'::text, q.id, q.project_id, coalesce(w.wo_number || ' · ', '') || w.title, coalesce(q.submitted_at, q.updated_at)
    from public.quantity_change_requests q
    join public.work_orders w on w.id = q.work_order_id
   where q.org_id = v_org and q.status = 'pending_approval' and public.quantity_change_may_decide(q.id)
  union all
  -- certificate
  select 'certificate'::text, c.id, c.project_id, pr.title::text, coalesce(c.submitted_at, c.created_at)
    from public.subcontract_certificates c
    join public.procurements pr on pr.id = c.procurement_id
   where c.org_id = v_org and c.status = 'submitted' and public.certificate_may_decide(c.id)
     and public.actor_sees_spend(pr.project_id, pr.requested_by_id)
  union all
  -- transfer_receipt: narrower than the gate on purpose (a senior role may receive any transfer; only those addressed to the caller or kept by them are waiting for them)
  select 'transfer_receipt'::text, x.id, w.project_id, (x.number || ' · ' || w.name)::text, x.sent_at
    from public.stock_transfers x
    join public.stock_warehouses w on w.id = x.to_warehouse_id
   where x.org_id = v_org and x.status = 'Sent' and x.sent_by is distinct from v_uid
     and public.transfer_receipt_may_decide(x.id)
     and (x.to_user_id = v_uid or exists (select 1 from public.stock_warehouse_keepers k
                                           where k.org_id = x.org_id and k.user_id = v_uid and k.warehouse_id = x.to_warehouse_id))
  union all
  -- equipment_plan
  select 'equipment_plan'::text, e.id, e.project_id, (pj.name || ' · ' || to_char(e.plan_month, 'YYYY-MM'))::text, coalesce(e.submitted_at, e.created_at)
    from public.equipment_plans e
    join public.projects pj on pj.id = e.project_id
   where e.org_id = v_org and e.status = 'Submitted' and public.equipment_plan_approver_ok(e.id)
  union all
  -- stock_writeoff: a Draft adjustment, or a count with a difference, that the caller may post (stock_assert_writeoff_approver, 0416:
  -- never its author, and rank 20 or above). A count with no difference is not listed: its author posts it (FR-STK-062).
  select 'stock_writeoff'::text, sd.id, wh.project_id, (sd.number || ' · ' || wh.name)::text, sd.created_at
    from public.stock_documents sd
    join public.stock_warehouses wh on wh.id = sd.warehouse_id
   where sd.org_id = v_org and sd.status = 'Draft' and sd.kind in ('adjustment', 'count')
     and public.stock_writeoff_may_decide(sd.id)
     and (sd.kind = 'adjustment'
          or exists (select 1 from public.stock_document_lines sl
                       left join public.stock_balances sb on sb.item_id = sl.item_id and sb.warehouse_id = sd.warehouse_id
                      where sl.document_id = sd.id and sl.counted_quantity is distinct from coalesce(sb.qty_on_hand, 0)))
  union all
  -- attendance_decision: a work order's day with a second time record that disagrees with the site report's figure and is not decided,
  -- for the people attendance_second_record_may_decide() names, never one who recorded either figure (attendance_second_record_decide, 1701).
  -- One row per report: the decision is made on the site report of that day, which is where the row opens.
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
  union all
  -- One decision job per order; the order receiving screen presents every pending count on it.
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
  union all
  -- check_in: an outside-area phone clock-in waiting for the supervisor named to decide it (the same gate the Crews cards use)
  select 'check_in'::text, q.id, w.project_id, (pe.name || ' · ' || w.title)::text, q.checked_in_at
    from public.phone_check_ins q
    join public.work_orders w on w.id = q.work_order_id
    join public.people pe on pe.id = q.worker_id
   where q.org_id = v_org and q.status = 'pending' and public.phone_check_in_may_decide(q.id)
    ) as w(kind, record_id, project_id, title, created_at)
  union all
  select q.* from public.payment_request_waiting_decisions(v_org, v_uid, v_role) q
    ) as waiting(kind, record_id, project_id, title, created_at, requester_name, amount, currency, project_name, purchase_id, rank)
   order by waiting.rank, waiting.created_at asc nulls last, waiting.kind asc, waiting.record_id asc;                                          -- mut:pr_wait_rank
end; $$;

revoke all on function public.my_waiting_decisions() from public, anon;
grant execute on function public.my_waiting_decisions() to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.my_waiting_for_you_count()
 RETURNS integer
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_uid uuid := auth.uid();
  v_role user_role := public.auth_role();
  v_rev_tier text;
  v_total integer := 0;
  v_decisions integer;
  v_asked uuid[];         -- 3244: the purchases that the viewer decides through such a request
begin
  -- A light account or an inactive member sees no waiting list (1209, 2765): the reads behind the
  -- badge fail for them today, so the count fails too — never a quiet 0 where today there is none.
  -- (The assert_* helpers are definer-only; this invoker read checks the same facts directly.)
  if not public.is_active_member() or public.actor_is_light() then
    raise exception 'the waiting count is only readable by an active, full member of their organisation'
      using errcode = '42501';
  end if;
  if v_org is null or v_uid is null or v_role is null then return 0; end if;

  -- material requests: one open step the viewer may act on (requester excluded, stand-ins, pins,
  -- job roles — all inside the function; counted, not restated)
  v_total := v_total + (select count(*) from public.mrq_waiting_for_me());

  -- the eleven database-listed kinds (daily_report, work_order_issue, delivery_record,
  -- transfer_receipt, quantity_change, certificate, equipment_plan, check_in, stock_writeoff,
  -- attendance_decision, order_receiving)
  select count(*), coalesce(array_agg(d.purchase_id) filter (where d.purchase_id is not null), '{}') into v_decisions, v_asked from public.my_waiting_decisions() d;
  v_total := v_total + v_decisions;

  -- client acceptance (BAST): Admin/Finance on a Draft acceptance of an Issued work order; the
  -- preparer waits unless they are the sole active member — the RPC's own rule, counted not restated
  v_total := v_total + (select count(*) from public.acceptances_awaiting_my_confirmation());

  -- leave: Pending requests the viewer has leave authority over, never their own entry; the
  -- function itself returns nothing while the organisation has not switched leave on
  v_total := v_total + (select count(*) from public.leave_requests_visible() where can_decide);

  -- medical releases: Pending releases the database says the viewer decides
  v_total := v_total + (
    select count(*) from public.medical_releases_visible() where status = 'Pending' and can_decide
  );

  -- timesheets: Submitted sheets whose owner's line manager is the viewer; an Executive also takes
  -- unmanaged owners; an Admin takes all but their own (the manager queue's exact predicate,
  -- `canDecideTimesheet` + the awaiting read's owner filter)
  v_total := v_total + (
    select count(*)
      from public.timesheets t
      join public.profiles o on o.id = t.user_id
     where t.org_id = v_org
       and t.status = 'Submitted'
       and t.user_id <> v_uid
       and (o.manager_id = v_uid
            or v_role = 'Admin'
            or (v_role = 'Executive' and o.manager_id is null))
  );

  -- procurement: Requested, not the viewer's own request, and routed to the viewer — or unrouted
  -- (`mayDecideRoutedApproval`: no route or `flat` adds no restriction). An `admin` route waits for
  -- an Admin, or for a named approver who is not an Admin (DD-APR-4 names stay decidable). Only the
  -- roles the badge reads procurement for at all count it (`can('transition','procurement')` — the
  -- FE skips this kind for everyone else). The inbox list is a keyset scan (unbounded), so no cap
  -- here either.
  if v_role in ('Admin', 'Executive', 'Project Manager', 'Finance') then
    v_total := v_total + (
      with wanted as (
        select p.id
          from public.procurements p
         where p.org_id = v_org
           and p.status = 'Requested'
           and p.requested_by_id <> v_uid
           and p.id <> all (v_asked)                                                       -- mut:pr_one_row_count
         order by p.id
      ), routes as (
        select r.* from public.get_procurement_approval_routes(array(select id from wanted)) r
      )
      select count(*)
        from wanted w
        left join routes r on r.procurement_id = w.id
       where r.route is null
          or r.route = 'flat'
          or (r.route = 'admin' and (v_role = 'Admin'
              or exists (select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = v_uid::text)))
          or (r.route in ('project', 'org')
              and exists (select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = v_uid::text))
    );
  end if;

  -- expense claims: Submitted, the viewer outranks them (Admin·Executive·PM·Finance), they are not
  -- the claimant, and the route says the viewer decides (`isAwaitingViewer`). An `admin` route waits
  -- for an Admin ONLY (DD-APR-5) — deliberately narrower than the procurement arm above. The inbox
  -- reads every Submitted claim, so this count has no limit either (3118).
  v_total := v_total + (
    with wanted as (
      select e.id, e.claimant_id
        from public.expense_claims e
       where e.org_id = v_org
         and e.status = 'Submitted'
    ), routes as (
      select r.* from public.get_expense_claim_approval_routes(array(select id from wanted)) r
    )
    select count(*)
      from wanted w
      left join routes r on r.claim_id = w.id
     where w.claimant_id <> v_uid
       and v_role in ('Admin', 'Executive', 'Project Manager', 'Finance')
       and (r.route is null
            or r.route = 'flat'
            or (r.route = 'admin' and v_role = 'Admin')
            or (r.route <> 'admin'
                and exists (select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = v_uid::text)))
  );

  -- site-cash plans: Submitted plans the viewer outranks but neither authored nor custodies
  -- (`availablePlanActions` approvePlan). The list reads every one, and so does this count (3118).
  v_total := v_total + (
    select count(*)
      from (
        select p.id, p.author_id, f.custodian_id
          from public.imprest_plans p
          join public.imprest_floats f on f.id = p.float_id
         where p.org_id = v_org
           and p.status = 'Submitted'
      ) x
     where v_role in ('Admin', 'Executive', 'Project Manager', 'Finance')
       and x.author_id <> v_uid
       and x.custodian_id is distinct from v_uid
  );

  -- site-cash replenishments: Requested (approve/reject) or Approved (pay) for Admin·Finance, never
  -- the custodian or the requester; paying also excludes whoever approved it
  -- (`availableReplenishmentActions`). The list reads every one, and so does this count (3118).
  v_total := v_total + (
    select count(*)
      from (
        select r.status, r.requested_by, r.approved_by, f.custodian_id
          from public.imprest_replenishments r
          join public.imprest_floats f on f.id = r.float_id
         where r.org_id = v_org
           and r.status in ('Requested', 'Approved')
      ) x
     where v_role in ('Admin', 'Finance')
       and x.requested_by <> v_uid
       and x.custodian_id is distinct from v_uid
       and (x.status = 'Requested' or x.approved_by is distinct from v_uid)
  );

  -- customer invoices: Admin·Finance (revenue write). A draft nobody recorded as authored by the
  -- viewer — the append-only authors set union the legacy scalar, failing closed on an
  -- unattributable draft (`submit_sales_invoice`, 0113/0114). PMO mode counts PMO-native drafts; a
  -- revenue tier owned by Odoo counts the ERP's drafts; any other external tier keeps its drafts
  -- out of PMO entirely (`useInvoicesAwaitingViewer`). Pairing counts through the ERP invoice only.
  select external_tier into v_rev_tier
    from public.external_domain_ownership
   where domain = 'revenue'
   limit 1;
  if v_role in ('Admin', 'Finance') then
    if v_rev_tier is null then
      -- native: the PMO raises this org's invoices
      v_total := v_total + (
        select count(*)
          from public.sales_invoices s
         where s.org_id = v_org
           and s.status = 'Draft'
           and s.pmo_native is true
           and s.paired_erp_invoice_id is null
           and (s.author_user_id is not null
                or exists (select 1 from public.sales_invoice_authors a where a.sales_invoice_id = s.id))
           and s.author_user_id is distinct from v_uid
           and not exists (select 1 from public.sales_invoice_authors a
                            where a.sales_invoice_id = s.id and a.user_id = v_uid)
      );
    elsif v_rev_tier = 'odoo' then
      -- Odoo raises them; only the ERP's own drafts (never a PMO copy) wait here
      v_total := v_total + (
        select count(*)
          from public.sales_invoices s
         where s.org_id = v_org
           and s.status = 'Draft'
           and s.pmo_native is not true
           and s.paired_erp_invoice_id is null
           and (s.author_user_id is not null
                or exists (select 1 from public.sales_invoice_authors a where a.sales_invoice_id = s.id))
           and s.author_user_id is distinct from v_uid
           and not exists (select 1 from public.sales_invoice_authors a
                            where a.sales_invoice_id = s.id and a.user_id = v_uid)
      );
    end if;
    -- any other external tier: drafts are decided elsewhere → adds nothing
  end if;

  return v_total;
end $function$;

CREATE OR REPLACE FUNCTION public.my_home_needs(p_home_role user_role DEFAULT NULL::user_role, p_waits_only boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_uid uuid := auth.uid();
  v_role user_role := public.auth_role();
  v_sources jsonb := '{}'::jsonb;
  v_failed jsonb := '[]'::jsonb;
  v_entries jsonb := '[]'::jsonb;
  v_part jsonb;
  v_counts jsonb;
  v_tier text;
  v_home_role user_role := coalesce(p_home_role, public.auth_role());
  v_day date;
  v_projects uuid[];
  v_routes jsonb;
  v_ids uuid[];
  v_asked uuid[] := '{}';   -- 3244: the purchases that the caller decides through a payment request
begin
  if not public.is_active_member() or public.actor_is_light() or v_org is null or v_uid is null then
    raise exception 'Home queues require an active full member' using errcode = '42501';
  end if;
  -- Presentation may differ from the real role only for the existing demo Admin view-as control.
  if v_home_role is distinct from v_role and not (v_role = 'Admin' and exists (
    select 1 from public.organizations o where o.id = v_org and o.lifecycle_state = 'demo'
  )) then
    raise exception 'Home role is unavailable' using errcode = '42501';
  end if;

  -- Each source is isolated just as it was when it had its own HTTP request.
  begin
    select coalesce(jsonb_agg(jsonb_build_object('key', r.kind || ':' || r.record_id,
      'kind', r.kind, 'createdAt', r.created_at, 'row', jsonb_build_object(
      'kind', r.kind, 'recordId', r.record_id, 'projectId', r.project_id,
      'title', r.title, 'createdAt', r.created_at) || case when r.kind = 'payment_request' then jsonb_build_object('requesterName', r.requester_name,
      'amount', r.amount, 'currency', r.currency, 'projectName', r.project_name, 'purchaseId', r.purchase_id) else '{}' end)), '[]'),
      coalesce(array_agg(r.purchase_id) filter (where r.purchase_id is not null), '{}') into v_part, v_asked
    from public.my_waiting_decisions() r;
    v_entries := v_entries || v_part;
  exception when others then v_failed := v_failed || '"database"'::jsonb; end;

  begin
    select coalesce(jsonb_agg(jsonb_build_object('key', 'material:' || r.request_id,
      'kind', 'material', 'createdAt', r.submitted_at, 'row', jsonb_build_object(
      'requestId', r.request_id, 'stepPosition', r.step_position, 'label', r.label))), '[]') into v_part
    from public.mrq_waiting_for_me() r;
    v_entries := v_entries || v_part;
  exception when others then v_failed := v_failed || '"material"'::jsonb; end;

  -- Keep 1570's deliberate sole-active-member exception (also used by 2846).
  begin
    select coalesce(jsonb_agg(jsonb_build_object('key', 'work_order_acceptance:' || r.id,
      'kind', 'work_order_acceptance', 'createdAt', r.prepared_at, 'row', to_jsonb(r))), '[]') into v_part
    from public.acceptances_awaiting_my_confirmation() r;
    v_entries := v_entries || v_part;
  exception when others then v_failed := v_failed || '"work_order_acceptance"'::jsonb; end;

  begin
    select coalesce(jsonb_agg(jsonb_build_object('key', 'leave:' || r.id, 'kind', 'leave',
      'createdAt', r.start_date, 'row', to_jsonb(r))), '[]') into v_part
    from public.leave_requests_visible() r where r.can_decide;
    v_entries := v_entries || v_part;
  exception when others then v_failed := v_failed || '"leave"'::jsonb; end;

  begin
    select coalesce(jsonb_agg(jsonb_build_object('key', 'medical_release:' || r.id,
      'kind', 'medical_release', 'createdAt', r.release_date, 'row', to_jsonb(r))), '[]') into v_part
    from public.medical_releases_visible() r where r.status = 'Pending' and r.can_decide;
    v_entries := v_entries || v_part;
  exception when others then v_failed := v_failed || '"medical_release"'::jsonb; end;

  begin
    select coalesce(jsonb_agg(jsonb_build_object('key', 'timesheets:' || t.id,
      'kind', 'timesheets', 'createdAt', t.week_start_date, 'row', jsonb_build_object(
      'id', t.id, 'week_start_date', t.week_start_date, 'owner', jsonb_build_object('full_name', o.full_name)))
      order by t.week_start_date desc, t.id), '[]') into v_part
    from public.timesheets t join public.profiles o on o.id = t.user_id
    where t.org_id = v_org and t.status = 'Submitted' and t.user_id <> v_uid
      and (o.manager_id = v_uid or v_role = 'Admin' or (v_role = 'Executive' and o.manager_id is null));
    v_entries := v_entries || v_part;
  exception when others then v_failed := v_failed || '"timesheets"'::jsonb; end;

  if v_role in ('Admin', 'Executive', 'Project Manager', 'Finance') then
    begin
      if public.actor_may_see_prices_now() then
        select array_agg(p.id) into v_ids from public.procurements p
        where p.org_id = v_org and p.status = 'Requested' and p.requested_by_id is distinct from v_uid;
      else
        select array_agg(p.id) into v_ids from public.procurements_masked p
        where p.org_id = v_org and p.status = 'Requested' and p.requested_by_id is distinct from v_uid;
      end if;
      v_ids := array(select x from unnest(v_ids) x where x <> all (v_asked));   -- mut:pr_one_row_home
      -- Route hints degrade to unrouted rows on their own failure, as attachApprovalRoutes does.
      begin
        v_routes := '[]'::jsonb;
        if cardinality(v_ids) > 0 then
          select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_routes
          from public.get_procurement_approval_routes(v_ids) r;
        end if;
      exception when others then v_routes := '[]'::jsonb; end;
      with wanted as materialized (
        select p.id, p.title, p.total_value, p.currency, p.created_at, p.requested_by_id
        from public.procurements_masked p
        -- Both candidate sources retain the view's caller visibility and these predicates.
        where p.org_id = v_org and p.status = 'Requested' and p.requested_by_id is distinct from v_uid
          and p.id = any(v_ids)
      ), routes as materialized (
        select r.* from jsonb_to_recordset(v_routes) as r(procurement_id uuid, route text, approvers jsonb)
      )
      select coalesce(jsonb_agg(jsonb_build_object('key', 'procurement:' || w.id,
        'kind', 'procurement', 'createdAt', w.created_at, 'row', to_jsonb(w) ||
        jsonb_build_object('requested_by', jsonb_build_object('full_name', p.full_name))) order by w.id), '[]') into v_part
      from wanted w left join routes r on r.procurement_id = w.id
      left join public.profiles p on p.id = w.requested_by_id
      where r.route is null or r.route = 'flat'
        or (r.route = 'admin' and (v_role = 'Admin' or exists (
          select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = v_uid::text)))
        or (r.route in ('project', 'org') and exists (
          select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = v_uid::text));
      v_entries := v_entries || v_part;
    exception when others then v_failed := v_failed || '"procurement"'::jsonb; end;

    begin
      select array_agg(w.id) into v_ids from (
        select e.id from public.expense_claims e where e.org_id = v_org and e.status = 'Submitted'
        order by e.created_at desc, e.id desc
      ) w;
      -- The expense hook likewise treats an unavailable route hint as a null route.
      begin
        v_routes := '[]'::jsonb;
        if cardinality(v_ids) > 0 then
          select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_routes
          from public.get_expense_claim_approval_routes(v_ids) r;
        end if;
      exception when others then v_routes := '[]'::jsonb; end;
      with wanted as materialized (
        select e.* from public.expense_claims e where e.org_id = v_org and e.status = 'Submitted'
        order by e.created_at desc, e.id desc
      ), routes as materialized (
        select r.* from jsonb_to_recordset(v_routes) as r(claim_id uuid, route text, approvers jsonb)
      )
      select coalesce(jsonb_agg(jsonb_build_object('key', 'expense:' || w.id, 'kind', 'expense',
        'createdAt', w.created_at, 'row', jsonb_build_object('claim', jsonb_build_object(
        'id', w.id, 'title', w.title, 'amount', w.amount, 'currency', w.currency,
        'claimant', jsonb_build_object('full_name', p.full_name), 'float', jsonb_build_object('currency', f.currency))))
        order by w.created_at desc, w.id desc), '[]') into v_part
      from wanted w left join routes r on r.claim_id = w.id
      left join public.profiles p on p.id = w.claimant_id
      left join public.imprest_floats f on f.id = w.imprest_float_id
      where w.claimant_id <> v_uid and (r.route is null or r.route = 'flat'
        or (r.route = 'admin' and v_role = 'Admin')
        or (r.route <> 'admin' and exists (
          select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = v_uid::text)));
      v_entries := v_entries || v_part;
    exception when others then v_failed := v_failed || '"expense"'::jsonb; end;

    begin
      with plans as (
        select p.id, p.float_id, p.month, p.submitted_at, p.author_id, f.custodian_id
        from public.imprest_plans p join public.imprest_floats f on f.id = p.float_id
        where p.org_id = v_org and p.status = 'Submitted' order by p.submitted_at
      ), reps as (
        select r.id, r.float_id, r.number, r.requested_at, r.status, r.requested_by, r.approved_by, f.custodian_id
        from public.imprest_replenishments r join public.imprest_floats f on f.id = r.float_id
        where r.org_id = v_org and r.status in ('Requested', 'Approved') order by r.requested_at
      ), eligible as (
        select 'imprest:plan:' || p.id as key, p.submitted_at as created_at,
          jsonb_build_object('id', p.id, 'float_id', p.float_id, 'month', p.month) as row
        from plans p where p.author_id <> v_uid and p.custodian_id is distinct from v_uid
        union all
        select 'imprest:rep:' || r.id, r.requested_at,
          jsonb_build_object('id', r.id, 'float_id', r.float_id, 'number', r.number)
        from reps r where v_role in ('Admin', 'Finance') and r.requested_by <> v_uid
          and r.custodian_id is distinct from v_uid
          and (r.status = 'Requested' or r.approved_by is distinct from v_uid)
      )
      select coalesce(jsonb_agg(jsonb_build_object('key', key, 'kind', 'imprest',
        'createdAt', created_at, 'row', row)), '[]') into v_part from eligible;
      v_entries := v_entries || v_part;
    exception when others then v_failed := v_failed || '"imprest"'::jsonb; end;
  end if;

  if v_role in ('Admin', 'Finance') then
    begin
      select external_tier into v_tier from public.external_domain_ownership where domain = 'revenue' limit 1;
      with authors as materialized (
        select a.sales_invoice_id, bool_or(a.user_id = v_uid) as self_authored
        from public.sales_invoice_authors a group by a.sales_invoice_id
      )
      select coalesce(jsonb_agg(jsonb_build_object('key', 'invoice:' || s.id, 'kind', 'invoice',
        'createdAt', s.created_at, 'row', jsonb_build_object('id', s.id, 'pmo_number', s.pmo_number,
        'customer_name', c.name, 'amount', s.amount, 'tax_amount', s.tax_amount,
        'tax_treatment', s.tax_treatment, 'currency', s.currency)) order by s.invoice_date desc, s.id), '[]') into v_part
      from public.sales_invoices s left join authors a on a.sales_invoice_id = s.id
      left join public.companies c on c.id = s.customer_id
      where s.org_id = v_org and s.status = 'Draft' and s.paired_erp_invoice_id is null
        and ((v_tier is null and s.pmo_native is true) or (v_tier = 'odoo' and s.pmo_native is not true))
        and (s.author_user_id is not null or a.sales_invoice_id is not null)
        and s.author_user_id is distinct from v_uid and not coalesce(a.self_authored, false);
      v_entries := v_entries || v_part;
    exception when others then v_failed := v_failed || '"invoice"'::jsonb; end;
  end if;

  select coalesce(jsonb_object_agg(kind, n), '{}') into v_counts from (
    select e->>'kind' as kind, count(*) as n from jsonb_array_elements(v_entries) e group by e->>'kind'
  ) c;
  v_sources := jsonb_build_object('approvals', v_entries);
  -- The Engineer's separate decision card needs only this population; its personal sections keep their own bounded reads.
  if p_waits_only then
    return jsonb_build_object('sources', v_sources, 'failed', v_failed, 'counts', v_counts);
  end if;
  v_day := public.org_today(v_org);
  v_sources := v_sources || jsonb_build_object('organizationDay', v_day);
  begin
    select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_part from public.my_manpower_to_fill() r;
    v_sources := v_sources || jsonb_build_object('manpower', v_part);
  exception when others then v_failed := v_failed || '"manpower"'::jsonb; end;
  if v_home_role <> 'Engineer' then
  begin
    select coalesce(jsonb_agg(jsonb_build_object('stageId', r.stage_id, 'claimId', r.claim_id,
      'projectId', r.project_id, 'projectName', r.project_name, 'stepName', r.step_name,
      'dueOn', r.due_on, 'daysOver', r.days_over)), '[]') into v_part
    from public.my_waiting_billing_steps() r;
    v_sources := v_sources || jsonb_build_object('billingSteps', v_part);
  exception when others then v_failed := v_failed || '"billingSteps"'::jsonb; end;
  else
    v_sources := v_sources || jsonb_build_object('billingSteps', '[]'::jsonb);
  end if;
  begin
    select coalesce(jsonb_agg(jsonb_build_object('stepId', r.step_id, 'workOrderId', r.work_order_id,
      'projectId', r.project_id, 'projectName', r.project_name, 'workOrderLabel', r.work_order_label,
      'stepName', r.step_name, 'startedOn', r.started_on, 'targetDays', r.target_days)), '[]') into v_part
    from public.my_waiting_work_order_steps() r;
    v_sources := v_sources || jsonb_build_object('woSteps', v_part);
  exception when others then v_failed := v_failed || '"woSteps"'::jsonb; end;
  begin
    select coalesce(jsonb_agg(jsonb_build_object('itemId', r.item_id, 'workOrderId', r.work_order_id,
      'projectId', r.project_id, 'projectName', r.project_name, 'workOrderLabel', r.work_order_label,
      'itemName', r.item_name, 'dueOn', r.due_on)), '[]') into v_part
    from public.my_waiting_closeout_items() r;
    v_sources := v_sources || jsonb_build_object('closeout', v_part);
  exception when others then v_failed := v_failed || '"closeout"'::jsonb; end;
  begin
    select coalesce(jsonb_agg(jsonb_build_object('workOrderId', r.work_order_id, 'projectId', r.project_id,
      'workOrderLabel', r.wo_label, 'itemCount', r.item_count)), '[]') into v_part
    from public.my_open_ahead_alerts() r;
    v_sources := v_sources || jsonb_build_object('materialAlerts', v_part);
  exception when others then v_failed := v_failed || '"materialAlerts"'::jsonb; end;

  if v_home_role in ('Admin', 'Executive', 'Finance') then
    -- The company home reads the executive dashboard itself; the at-risk facts use that read.
    begin
      -- Aggregate every visible open invoice. Only the optional row payload is bounded.
      with base as materialized (
        select s.id, s.status, s.currency, s.invoice_date, s.erp_due_date, s.received_date,
          s.erp_outstanding_amount as outstanding, c.erp_payment_terms_days as terms,
          coalesce(greatest(cr.held, 0), 0) as held,
          row_number() over (order by s.id) as rn
        from public.sales_invoices s
        left join public.companies c on c.id = s.customer_id
        left join public.sales_invoices pmo on pmo.paired_erp_invoice_id = s.id and pmo.org_id = s.org_id
        left join public.claim_retention cr on cr.claim_id = coalesce(pmo.id, s.id) and cr.org_id = s.org_id
        where s.org_id = v_org and s.status in ('Submitted', 'Unpaid') and s.paired_erp_invoice_id is null
      ), amounts as (
        select *, case when outstanding is null or outstanding::text in ('NaN', 'Infinity', '-Infinity') then null
          else floor(outstanding * 100 + 0.5) end as cents,
          case when held::text in ('NaN', 'Infinity', '-Infinity') then 0 else floor(held * 100 + 0.5) end as held_cents,
          case when received_date is not null then received_date + coalesce(terms, 30)
            when erp_due_date is not null then erp_due_date
            when invoice_date is not null then invoice_date + coalesce(terms, 30) end as due_date
        from base
      ), facts as materialized (
        select *, case when cents is null then null else greatest(0, least(held_cents, cents)) end as held_capped,
          -- 3115: a credit note or a settled balance (zero or below) is never overdue.
          case when due_date < v_day and (cents is null or cents > 0) and not (held_cents > 0 and cents is not null and cents - greatest(0, least(held_cents, cents)) = 0)
            then v_day - due_date end as days
        from amounts
      ), currencies as (
        select currency, sum(outstanding) filter (where cents is not null) as owed,
          count(*) filter (where cents is not null) as known,
          sum((cents - held_capped) / 100) filter (where days is not null and cents is not null) as overdue,
          count(*) filter (where days is not null and cents is not null) as overdue_known,
          sum(case when days is null then outstanding else held_capped / 100 end)
            filter (where cents is not null and (days is null or held_capped > 0)) as not_due,
          count(*) filter (where cents is not null and (days is null or held_capped > 0)) as not_due_known
        from facts group by currency
      )
      select jsonb_build_object(
        'rows', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'status', status, 'currency', currency,
          'invoice_date', invoice_date, 'erp_due_date', erp_due_date, 'received_date', received_date,
          'erp_outstanding_amount', outstanding, 'erp_payment_terms_days', terms, 'retention_held', held) order by id)
          from facts where rn <= 2000), '[]'::jsonb),
        'overdue', jsonb_build_object('count', count(*) filter (where days is not null),
          'unknownBalances', count(*) filter (where days is not null and cents is null), 'oldestDays', max(days),
          'knownTotals', coalesce((select jsonb_agg(jsonb_build_object('currency', currency, 'amount', overdue) order by currency)
            from currencies where overdue_known > 0), '[]'::jsonb)),
        'owed', jsonb_build_object('unknown', count(*) filter (where cents is null),
          'totals', coalesce((select jsonb_agg(jsonb_build_object('currency', currency, 'amount', owed) order by currency)
            from currencies where known > 0), '[]'::jsonb)),
        'receivables', jsonb_build_object('count', count(*) filter (where cents is null or cents > 0), 'overdueCount', count(*) filter (where days is not null),
          'unknownBalances', count(*) filter (where cents is null), 'oldestDays', max(days),
          'overdue', coalesce((select jsonb_agg(jsonb_build_object('currency', currency, 'amount', overdue) order by currency)
            from currencies where overdue_known > 0), '[]'::jsonb),
          'notDue', coalesce((select jsonb_agg(jsonb_build_object('currency', currency, 'amount', not_due) order by currency)
            from currencies where not_due_known > 0), '[]'::jsonb))) into v_part from facts;
      v_sources := v_sources || jsonb_build_object('salesInvoices', v_part);
    exception when others then v_failed := v_failed || '"salesInvoices"'::jsonb; end;
    begin
      select coalesce(jsonb_agg(jsonb_build_object('currency', r.currency, 'invoiceCount', r.invoice_count,
        'unknownCount', r.unknown_count, 'knownCount', r.known_count, 'knownTotal', r.known_total,
        'notDueCount', r.not_due_count, 'notDueTotal', r.not_due_total, 'overdueKnownCount', r.overdue_known_count,
        'overdueTotal', r.overdue_total, 'overdueCount', r.overdue_count, 'oldestDays', r.oldest_days)), '[]') into v_part
      from public.get_supplier_payables_totals(v_day) r;
      v_sources := v_sources || jsonb_build_object('supplierTotals', v_part);
    exception when others then v_failed := v_failed || '"supplierTotals"'::jsonb; end;
    begin
      v_part := public.get_unbilled_work_orders(8)::jsonb;
      v_sources := v_sources || jsonb_build_object('workOrders', jsonb_build_object(
        'totals', v_part->'totals', 'incompleteCount', v_part->'incomplete_count'));
    exception when others then v_failed := v_failed || '"workOrders"'::jsonb; end;
    begin
      v_sources := v_sources || jsonb_build_object('budgetReview', public.get_finance_budget_review());
    exception when others then v_failed := v_failed || '"budgetReview"'::jsonb; end;
  end if;

  if v_home_role = 'Project Manager' then
    begin
      -- The 2799 project rows and figures, with one grouped actuals read instead of
      -- invoking project_mapped_actuals once for every owned project.
      with owned as materialized (
        select p.*, o.default_currency
        from public.projects p join public.organizations o on o.id = p.org_id
        where p.org_id = v_org and p.project_manager_id = v_uid
      ), flag as materialized (
        select public.org_reads_erp_ledger() as erp,
          coalesce(public.holds_spend_approval_authority(v_role), false) as holds
      ), active_versions as materialized (
        select v.* from public.budget_versions v join owned p on p.id = v.project_id
        where v.status = 'Active'
      ), latest_budget as (
        select distinct on (v.project_id) v.project_id, v.currency
        from active_versions v order by v.project_id, v.version desc, v.created_at desc, v.id desc
      ), budget_lines as materialized (
        select v.project_id, li.category, li.budgeted_amount
        from active_versions v join public.budget_line_items li on li.budget_version_id = v.id
      ), budgets as (
        select project_id, sum(budgeted_amount) as amount from budget_lines group by project_id
      ), pma as materialized (
        select a.* from (select null::text as fiscal_year where (select erp from flag)) gated
        cross join lateral public.project_mapped_actuals_all(gated.fiscal_year) a
        join owned p on p.id = a.project_id
      ), actuals as (
        select project_id, count(*) as n, bool_and(mapped and actuals_to_date is not null) as all_ok,
          sum(actuals_to_date) as spent,
          count(*) filter (where mapped and actuals_to_date is not null)::int as coverage_count,
          count(*) filter (where mapped)::int as coverage_total
        from pma group by project_id
      ), category_coverage as (
        select r.project_id, count(r.category) as n, count(ok.category) as n_ok
        from (select distinct project_id, category from budget_lines) r
        left join pma ok on ok.project_id = r.project_id and ok.category = r.category
          and ok.mapped and ok.actuals_to_date is not null
        group by r.project_id
      ), pmo_spent as materialized (
        select s.project_id, s.spent, s.spent_complete
        from public.project_pmo_positions(coalesce((select array_agg(id) from owned), '{}')) s
        where not (select erp from flag)
      ), owned_invoices as materialized (
        select si.* from public.sales_invoices si join owned p on p.id = si.project_id
        where si.org_id = v_org and si.status in ('Submitted','Unpaid','Paid')
          and coalesce(si.erp_docstatus, 1) <> 2 and si.erp_cancelled_at is null
      ), billed_work as (
        select si.project_id, si.currency, sum(w.net + w.recovery) as revenue,
          bool_or(w.net is null or w.recovery is null
            or w.net::text in ('NaN','Infinity','-Infinity')
            or w.recovery::text in ('NaN','Infinity','-Infinity')) as incomplete
        from public.sales_invoice_work_billed w
        join owned_invoices si on si.id = w.id and si.org_id = w.org_id
        where si.org_id = v_org and si.status in ('Submitted','Unpaid','Paid')
          and coalesce(si.erp_docstatus, 1) <> 2 and si.erp_cancelled_at is null and not w.is_down_payment
        group by si.project_id, si.currency
      ), billed as (
        select p.id, max(bw.revenue) filter (where bw.currency = p.currency) as revenue,
          coalesce(bool_or(bw.incomplete) filter (where bw.currency = p.currency), false)
            or coalesce(bool_or(bw.currency <> p.currency), false) as incomplete
        from owned p left join billed_work bw on bw.project_id = p.id group by p.id, p.currency
      ), rows as (
        select p.id, p.name, p.short_name, coalesce(nullif(btrim(c.short_name), ''), c.name) as client_name,
          p.contract_value, p.currency, p.status, b.amount as budget, lb.currency as budget_currency,
          case when f.erp then p.default_currency else p.currency end as actual_currency,
          case when not f.erp then ps.spent_complete
            when lb.project_id is null then coalesce(a.n > 0 and a.all_ok, false) and f.holds
            else coalesce(cc.n > 0 and cc.n = cc.n_ok, false) end as actual_complete,
          case when f.erp then case when p.default_currency = p.currency then a.spent end
            else ps.spent end as spent,
          f.erp as ledger_owned,
          case when f.erp then coalesce(a.coverage_count, 0) else 1 end as actual_coverage_count,
          case when f.erp then coalesce(a.coverage_total, 0) else 1 end as actual_coverage_total,
          bw.revenue as billed_revenue, bw.incomplete as billed_incomplete
        from owned p cross join flag f left join public.companies c on c.id = p.client_id
        left join latest_budget lb on lb.project_id = p.id
        left join budgets b on b.project_id = p.id
        left join actuals a on a.project_id = p.id
        left join category_coverage cc on cc.project_id = p.id
        left join pmo_spent ps on ps.project_id = p.id
        left join billed bw on bw.id = p.id
      )
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'short_name', p.short_name, 'client_name', p.client_name,
        'contract_value', p.contract_value, 'currency', p.currency, 'status', p.status,
        'budget', p.budget, 'budget_currency', p.budget_currency, 'spent', p.spent,
        'actual_currency', p.actual_currency, 'actual_complete', p.actual_complete,
        'actual_coverage_count', p.actual_coverage_count, 'actual_coverage_total', p.actual_coverage_total,
        'realized_margin', case when p.spent is null or not p.actual_complete or p.actual_currency <> p.currency or p.billed_incomplete
          then null else coalesce(p.billed_revenue, 0) - p.spent end,
        'realized_margin_pct', case when p.spent is null or not p.actual_complete or p.actual_currency <> p.currency
          or p.billed_incomplete or coalesce(p.billed_revenue, 0) <= 0 then null
          else (p.billed_revenue - p.spent) / p.billed_revenue end,
        'contract_remaining', case when p.spent is null or not p.actual_complete or p.actual_currency <> p.currency
          then null else p.contract_value - p.spent end
      ) order by p.name), '[]') into v_part from rows p;
      v_sources := v_sources || jsonb_build_object('pmProjects', v_part);
      select array_agg((p->>'id')::uuid) into v_projects from jsonb_array_elements(v_part) p;
    exception when others then v_failed := v_failed || '"pmProjects"'::jsonb; end;
    if v_projects is not null then
      begin
        select coalesce(jsonb_object_agg(r.project_id, jsonb_build_object(
          'projectId', r.project_id, 'ledgerBasis', r.ledger_basis, 'currency', r.currency,
          'budgetCurrency', r.budget_currency, 'activeBudgetAmount', r.active_budget_amount,
          'spent', r.spent, 'openCommitment', r.open_commitment, 'consumption', r.consumption,
          'complete', r.complete, 'usedRatio', r.used_ratio, 'usedPercent', r.used_percent,
          'consumptionVariance', r.consumption_variance, 'riskEligible', r.risk_eligible, 'atRisk', r.at_risk)), '{}') into v_part
        from public.project_budget_positions(v_projects) r;
        v_sources := v_sources || jsonb_build_object('pmBudgetPositions', v_part);
      exception when others then v_failed := v_failed || '"pmBudgetPositions"'::jsonb; end;
      begin
        select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'project_id', t.project_id,
          'status', t.status, 'end_date', t.end_date) order by t.id), '[]') into v_part
        from public.tasks t where t.org_id = v_org and t.project_id = any(v_projects)
          and t.tombstoned_at is null and t.archived_at is null and public.task_is_late(t.status, t.end_date, v_day);
        v_sources := v_sources || jsonb_build_object('projectTasks', v_part);
      exception when others then v_failed := v_failed || '"projectTasks"'::jsonb; end;
    else
      v_sources := v_sources || jsonb_build_object('pmBudgetPositions', '{}'::jsonb, 'projectTasks', '[]'::jsonb);
    end if;
  end if;
  if v_home_role = 'Engineer' then
    begin
      with sheets as materialized (
        select * from public.timesheets t where t.org_id = v_org and t.user_id = v_uid
      ), entries as (
        select e.timesheet_id, jsonb_agg(to_jsonb(e) || jsonb_build_object('project',
          jsonb_build_object('name', p.name, 'short_name', p.short_name, 'code', p.code))) as rows
        from public.timesheet_entries e join sheets s on s.id = e.timesheet_id
        left join public.projects p on p.id = e.project_id group by e.timesheet_id
      )
      select coalesce(jsonb_agg(to_jsonb(s) || jsonb_build_object('entries', coalesce(e.rows, '[]'::jsonb),
        'rejecter', case when r.id is null then null else jsonb_build_object('full_name', r.full_name) end)
        order by s.week_start_date desc, s.id), '[]') into v_part
      from sheets s left join entries e on e.timesheet_id = s.id left join public.profiles r on r.id = s.rejected_by;
      v_sources := v_sources || jsonb_build_object('ownTimesheets', v_part);
    exception when others then v_failed := v_failed || '"ownTimesheets"'::jsonb; end;
    begin
      select coalesce(jsonb_agg(to_jsonb(t) || jsonb_build_object('project_name', p.name,
        'project_short_name', p.short_name, 'work_order', case when w.id is null then null else
        jsonb_build_object('wo_number', w.wo_number, 'title', w.title) end) order by t.created_at, t.id), '[]') into v_part
      from public.tasks t left join public.projects p on p.id = t.project_id
      left join public.work_orders w on w.id = t.work_order_id
      where t.org_id = v_org and t.assignee_id = v_uid and t.tombstoned_at is null and public.task_is_open(t.status);
      v_sources := v_sources || jsonb_build_object('myTasks', v_part);
    exception when others then v_failed := v_failed || '"myTasks"'::jsonb; end;
    begin
      select jsonb_build_object('rows', coalesce(jsonb_agg(to_jsonb(e)), '[]')) into v_part from (
        select e.id, e.claimant_id, e.status from public.expense_claims e
        where e.org_id = v_org and e.status = 'Rejected' order by e.created_at desc, e.id desc
      ) e;
      v_sources := v_sources || jsonb_build_object('expenseClaims', v_part);
    exception when others then v_failed := v_failed || '"expenseClaims"'::jsonb; end;
  end if;
  return jsonb_build_object('sources', v_sources, 'failed', v_failed, 'counts', v_counts);
end $function$;

create or replace function public.approvals_inbox(p_view_role user_role default null)
returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_org uuid := public.auth_org_id();
  v_uid uuid := auth.uid();
  v_role user_role := public.auth_role();
  v_view user_role := coalesce(p_view_role, public.auth_role());
  v_out jsonb := '{}'::jsonb;
  v_failed jsonb := '[]'::jsonb;
  v_part jsonb;
  v_ids uuid[];
  v_asked uuid[] := '{}';   -- 3244: the purchases that the caller decides through a payment request
  v_hide boolean;
  v_tier text;
  v_window date := public.org_today(v_org) - 90;
begin
  if not public.is_active_member() or public.actor_is_light() or v_org is null or v_uid is null or v_role is null then
    raise exception 'the approvals inbox is only readable by an active, full member of their organisation'
      using errcode = '42501';
  end if;

  -- ── kinds that are already database functions: their rows, untouched ───────────────────────
  begin
    select coalesce(jsonb_agg(to_jsonb(r)), '[]'), coalesce(array_agg(r.purchase_id) filter (where r.purchase_id is not null), '{}') into v_part, v_asked from public.my_waiting_decisions() r;
    v_out := v_out || jsonb_build_object('decisions', v_part);
  exception when others then v_failed := v_failed || '"decisions"'::jsonb; end;

  begin
    v_out := v_out || jsonb_build_object('standing', public.my_decision_standing());
  exception when others then v_failed := v_failed || '"standing"'::jsonb; end;

  begin
    select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_part from public.mrq_waiting_for_me() r;
    v_out := v_out || jsonb_build_object('material', v_part);
  exception when others then v_failed := v_failed || '"material"'::jsonb; end;

  if v_role in ('Admin', 'Finance') then
    begin
      select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_part from public.acceptances_awaiting_my_confirmation() r;
      v_out := v_out || jsonb_build_object('acceptances', v_part);
    exception when others then v_failed := v_failed || '"acceptances"'::jsonb; end;
  end if;

  begin
    select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_part from public.leave_requests_visible() r;
    v_out := v_out || jsonb_build_object('leave', v_part);
  exception when others then v_failed := v_failed || '"leave"'::jsonb; end;

  begin
    select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_part from public.medical_releases_visible() r;
    v_out := v_out || jsonb_build_object('medical', v_part,
      'medicalCanEnter', public.medical_release_can_enter());
  exception when others then v_failed := v_failed || '"medical"'::jsonb; end;

  -- ── timesheets the viewer manages (the manager queue) ──────────────────────────────────────
  -- Submitted, never the viewer's own, narrowed by the viewer role the way the page narrowed it.
  begin
    select coalesce(jsonb_agg(to_jsonb(t) || jsonb_build_object(
      'owner', jsonb_build_object('full_name', o.full_name, 'manager_id', o.manager_id),
      'entries', coalesce((select jsonb_agg(to_jsonb(e) || jsonb_build_object(
          'project', (select jsonb_build_object('name', pr.name, 'short_name', pr.short_name, 'code', pr.code)
                        from public.projects pr where pr.id = e.project_id),
          'work_order', (select jsonb_build_object('wo_number', w.wo_number, 'title', w.title)
                           from public.work_orders w where w.id = e.work_order_id)))
        from public.timesheet_entries e where e.timesheet_id = t.id), '[]'::jsonb)) order by t.id), '[]') into v_part
      from public.timesheets t
      join public.profiles o on o.id = t.user_id
     where t.status = 'Submitted' and t.user_id <> v_uid
       and (v_view = 'Admin'
            or (v_view = 'Executive' and (o.manager_id = v_uid or o.manager_id is null))
            or (v_view is distinct from 'Executive' and o.manager_id = v_uid));
    v_out := v_out || jsonb_build_object('timesheets', v_part);
  exception when others then v_failed := v_failed || '"timesheets"'::jsonb; end;

  -- Approved sheets within the correction window, with the ERP mirror and the in-flight push state.
  begin
    select coalesce(jsonb_agg(x.j order by x.week_start_date desc), '[]') into v_part from (
      select t.week_start_date, to_jsonb(t) || jsonb_build_object(
        'owner', jsonb_build_object('full_name', o.full_name, 'manager_id', o.manager_id),
        'entries', coalesce((select jsonb_agg(to_jsonb(e) || jsonb_build_object(
            'project', (select jsonb_build_object('name', pr.name, 'short_name', pr.short_name, 'code', pr.code)
                          from public.projects pr where pr.id = e.project_id)))
          from public.timesheet_entries e where e.timesheet_id = t.id), '[]'::jsonb),
        'mirror', (select jsonb_build_object('ts_number', m.ts_number, 'push_state', m.push_state,
                     'erp_cancelled_at', m.erp_cancelled_at, 'post_submit_unknown_at', m.post_submit_unknown_at)
                     from public.timesheet_erp_mirror m where m.timesheet_id = t.id limit 1),
        'push_command_state', (select max(c.state::text) from public.external_command_outbox c
                                where c.domain = 'timesheets' and c.pmo_record_id = t.id::text
                                  and c.state::text in ('pending', 'committing', 'committed', 'quarantined', 'held'))) as j
        from public.timesheets t
        join public.profiles o on o.id = t.user_id
       where t.status = 'Approved' and t.user_id <> v_uid and t.week_start_date >= v_window
         and (v_view = 'Admin'
              or (v_view = 'Executive' and (o.manager_id = v_uid or o.manager_id is null))
              or (v_view is distinct from 'Executive' and o.manager_id = v_uid))
       order by t.week_start_date desc
       limit 100
    ) x;
    v_out := v_out || jsonb_build_object('reopenable', v_part);
  exception when others then v_failed := v_failed || '"reopenable"'::jsonb; end;

  -- ── ERP pushes that failed or are held (the "needs attention" strip): mirror rows with their sheet's week and owner ─────
  begin
    select coalesce(jsonb_agg(jsonb_build_object(
        'timesheet_id', m.timesheet_id, 'push_state', m.push_state, 'push_error', m.push_error, 'ts_number', m.ts_number,
        'week_start_date', coalesce(t.week_start_date::text, ''), 'approved_by', t.approved_by,
        'owner_name', coalesce(o.full_name, 'Unknown')) order by m.id), '[]') into v_part
      from public.timesheet_erp_mirror m
      left join public.timesheets t on t.id = m.timesheet_id
      left join public.profiles o on o.id = t.user_id
     where m.push_state in ('failed', 'held');
    v_out := v_out || jsonb_build_object('pushes', v_part);
  exception when others then v_failed := v_failed || '"pushes"'::jsonb; end;

  -- ── procurement cases waiting for a decision, with their routing hints ─────────────────────
  if v_role in ('Admin', 'Executive', 'Project Manager', 'Finance') then
    begin
      -- The page read the masked view unless the organisation had switched price hiding off.
      v_hide := coalesce(public.get_hide_prices_enabled(), true);
      execute format($q$
        select coalesce(jsonb_agg(to_jsonb(p) || jsonb_build_object(
          'project', (select jsonb_build_object('name', pr.name, 'short_name', pr.short_name, 'code', pr.code)
                        from public.projects pr where pr.id = p.project_id),
          'vendor', (select jsonb_build_object('name', c.name) from public.companies c where c.id = p.vendor_id),
          'requested_by', (select jsonb_build_object('full_name', pf.full_name) from public.profiles pf where pf.id = p.requested_by_id),
          'open_commitment', public.%1$s(p)) order by p.id), '[]'::jsonb),
               coalesce(array_agg(p.id order by p.id), '{}'::uuid[])
          from public.%2$s p where p.status = 'Requested'
           and p.id <> all ($1)   -- mut:pr_one_row_list
      $q$, case when v_hide then 'procurement_open_commitment_masked' else 'procurement_open_commitment' end,
           case when v_hide then 'procurements_masked' else 'procurements' end)
        into v_part, v_ids using v_asked;
      v_out := v_out || jsonb_build_object('procurements', v_part);
      -- A failed route read leaves the rows unrouted (attachApprovalRoutes did the same).
      begin
        select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_part from public.get_procurement_approval_routes(v_ids) r;
      exception when others then v_part := '[]'::jsonb; end;
      v_out := v_out || jsonb_build_object('procurementRoutes', v_part);
    exception when others then v_failed := v_failed || '"procurements"'::jsonb; end;

    -- ── expense claims: the newest 200 Submitted (the list's own cap), then their routes ────
    begin
      select coalesce(jsonb_agg(to_jsonb(w) || jsonb_build_object(
          'rejecter', (select jsonb_build_object('full_name', pf.full_name) from public.profiles pf where pf.id = w.rejected_by),
          'claimant', (select jsonb_build_object('full_name', pf.full_name) from public.profiles pf where pf.id = w.claimant_id),
          'project', (select jsonb_build_object('name', pr.name, 'short_name', pr.short_name) from public.projects pr where pr.id = w.project_id),
          'float', (select jsonb_build_object('currency', f.currency, 'custodian_id', f.custodian_id)
                      from public.imprest_floats f where f.id = w.imprest_float_id))
        order by w.created_at desc, w.id desc), '[]'::jsonb),
        coalesce(array_agg(w.id), '{}'::uuid[]) into v_part, v_ids
      from (select e.* from public.expense_claims e where e.status = 'Submitted'
             order by e.created_at desc, e.id desc limit 200) w;
      v_out := v_out || jsonb_build_object('expenses', v_part);
      begin
        select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_part from public.get_expense_claim_approval_routes(v_ids) r;
      exception when others then v_part := '[]'::jsonb; end;
      v_out := v_out || jsonb_build_object('expenseRoutes', v_part);
    exception when others then v_failed := v_failed || '"expenses"'::jsonb; end;

    -- ── site cash: Submitted plans, Requested/Approved replenishments (oldest 200 each) ──────
    begin
      select coalesce(jsonb_agg(to_jsonb(w) || jsonb_build_object(
          'float', (select jsonb_build_object('custodian_id', f.custodian_id, 'currency', f.currency,
                      'project', (select jsonb_build_object('name', pr.name) from public.projects pr where pr.id = f.project_id))
                      from public.imprest_floats f where f.id = w.float_id))
        order by w.submitted_at, w.id), '[]') into v_part
      from (select p.* from public.imprest_plans p where p.status = 'Submitted' order by p.submitted_at limit 200) w;
      v_out := v_out || jsonb_build_object('imprestPlans', v_part);
      select coalesce(jsonb_agg(to_jsonb(w) || jsonb_build_object(
          'float', (select jsonb_build_object('custodian_id', f.custodian_id, 'currency', f.currency,
                      'project', (select jsonb_build_object('name', pr.name) from public.projects pr where pr.id = f.project_id))
                      from public.imprest_floats f where f.id = w.float_id))
        order by w.requested_at, w.id), '[]') into v_part
      from (select r.* from public.imprest_replenishments r where r.status in ('Requested', 'Approved') order by r.requested_at limit 200) w;
      v_out := v_out || jsonb_build_object('imprestReplenishments', v_part);
    exception when others then v_failed := v_failed || '"imprest"'::jsonb; end;
  end if;

  -- ── customer invoices: Draft, unpaired. PMO-native mode lists the native ones, an Odoo-owned
  -- revenue tier lists all of them (the page narrows by mode); any other tier lists none. ──────
  if v_role in ('Admin', 'Finance') then
    begin
      select external_tier into v_tier from public.external_domain_ownership where domain = 'revenue' limit 1;
      v_out := v_out || jsonb_build_object('invoiceTier', coalesce(v_tier, 'native'));
      if v_tier is null or v_tier = 'odoo' then
        select coalesce(jsonb_agg(to_jsonb(s) || jsonb_build_object(
            'retention_held', public.retention_held(s),
            'companies', (select jsonb_build_object('erp_payment_terms_days', c.erp_payment_terms_days, 'name', c.name, 'short_name', c.short_name)
                            from public.companies c where c.id = s.customer_id),
            'sales_invoice_authors', coalesce((select jsonb_agg(jsonb_build_object('user_id', a.user_id))
                            from public.sales_invoice_authors a where a.sales_invoice_id = s.id), '[]'::jsonb),
            'project', (select jsonb_build_object('subject_to_vat', pr.subject_to_vat, 'receipt_withholding_article', pr.receipt_withholding_article)
                          from public.projects pr where pr.id = s.project_id))
          order by s.invoice_date desc, s.created_at desc, s.id), '[]') into v_part
        from public.sales_invoices s
        where s.status = 'Draft' and s.paired_erp_invoice_id is null and (v_tier = 'odoo' or s.pmo_native is true);
      else
        v_part := '[]'::jsonb;
      end if;
      v_out := v_out || jsonb_build_object('invoices', v_part);
    exception when others then v_failed := v_failed || '"invoices"'::jsonb; end;
  end if;

  return v_out || jsonb_build_object('failed', v_failed);
end $$;
