begin;
create extension if not exists pgtap;
select plan(21);

insert into organizations (id, name, default_currency, default_timezone) values
  ('26800000-0000-0000-0000-0000000000a2', 'CBS Org B', 'IDR', 'UTC');
insert into auth.users (id, email) values
  ('26800000-0000-0000-0000-0000000000b1', 'cbs-fin1@example.com'),
  ('26800000-0000-0000-0000-0000000000b2', 'cbs-fin2@example.com'),
  ('26800000-0000-0000-0000-0000000000b3', 'cbs-admin@example.com'),
  ('26800000-0000-0000-0000-0000000000b4', 'cbs-pm@example.com'),
  ('26800000-0000-0000-0000-0000000000b5', 'cbs-pm2@example.com'),
  ('26800000-0000-0000-0000-0000000000b6', 'cbs-eng@example.com'),
  ('26800000-0000-0000-0000-0000000000b8', 'cbs-fadmin@example.com'),
  ('26800000-0000-0000-0000-0000000000b9', 'cbs-ffin@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('26800000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000001', 'CBS Finance 1', 'cbs-fin1@example.com', 'Finance', 'active'),
  ('26800000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000001', 'CBS Finance 2', 'cbs-fin2@example.com', 'Finance', 'active'),
  ('26800000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-000000000001', 'CBS Admin', 'cbs-admin@example.com', 'Admin', 'active'),
  ('26800000-0000-0000-0000-0000000000b4', '00000000-0000-0000-0000-000000000001', 'CBS PM', 'cbs-pm@example.com', 'Project Manager', 'active'),
  ('26800000-0000-0000-0000-0000000000b5', '00000000-0000-0000-0000-000000000001', 'CBS PM 2', 'cbs-pm2@example.com', 'Project Manager', 'active'),
  ('26800000-0000-0000-0000-0000000000b6', '00000000-0000-0000-0000-000000000001', 'CBS Engineer', 'cbs-eng@example.com', 'Engineer', 'active'),
  ('26800000-0000-0000-0000-0000000000b8', '26800000-0000-0000-0000-0000000000a2', 'CBS Foreign Admin', 'cbs-fadmin@example.com', 'Admin', 'active'),
  ('26800000-0000-0000-0000-0000000000b9', '26800000-0000-0000-0000-0000000000a2', 'CBS Foreign Finance', 'cbs-ffin@example.com', 'Finance', 'active');
insert into companies (id, org_id, name, type) values
  ('26800000-0000-0000-0000-0000000000cc', '00000000-0000-0000-0000-000000000001', 'CBS Client', 'Client'),
  ('26800000-0000-0000-0000-0000000000cd', '26800000-0000-0000-0000-0000000000a2', 'CBS Foreign Client', 'Client');
insert into projects (id, org_id, name, status, currency, contract_value, tax_treatment, tax_amount, tax_rate,
                      tax_base_numerator, tax_base_denominator, subject_to_vat, client_id, project_manager_id) values
  ('26800000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000001', 'CBS managed', 'Ongoing Project', 'IDR', 90000000, 'exclusive', 0, null, 1, 1, false, '26800000-0000-0000-0000-0000000000cc', '26800000-0000-0000-0000-0000000000b4'),
  ('26800000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-000000000001', 'CBS second', 'Ongoing Project', 'IDR', 90000000, 'exclusive', 0, null, 1, 1, false, '26800000-0000-0000-0000-0000000000cc', '26800000-0000-0000-0000-0000000000b5'),
  ('26800000-0000-0000-0000-0000000000c3', '26800000-0000-0000-0000-0000000000a2', 'CBS foreign', 'Ongoing Project', 'IDR', 90000000, 'exclusive', 0, null, 1, 1, false, '26800000-0000-0000-0000-0000000000cd', null);
insert into boq_items (id, org_id, project_id, item_code, description, unit, quantity, rate) values
  ('26800000-0000-0000-0000-000000000e01', '00000000-0000-0000-0000-000000000001', '26800000-0000-0000-0000-0000000000c1', 'TRENCH', 'Trench', 'm', 1000, 10000),
  ('26800000-0000-0000-0000-000000000e02', '00000000-0000-0000-0000-000000000001', '26800000-0000-0000-0000-0000000000c2', 'TRENCH', 'Trench', 'm', 1000, 10000);
insert into project_documents (id, org_id, project_id, category, title, status, author_id, file_path) values
  ('26800000-0000-0000-0000-000000000f01', '00000000-0000-0000-0000-000000000001', '26800000-0000-0000-0000-0000000000c1', 'Contract', 'CBS measurement sheet', 'Approved',
   '26800000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000001/26800000-0000-0000-0000-0000000000c1/26800000-0000-0000-0000-000000000f01/doc.pdf');


update profiles set built_in_role = case when role='Project Manager' then 'project_manager' when role='Finance' then 'billing_officer' else built_in_role end where id::text like '26800000%';
set local session_replication_role = replica;
-- Live JOB-BQ11 contract state: allocated work, assessed quantity and an approved attachment.
insert into work_orders(id,org_id,project_id,title,status,wo_number,order_value,tax_treatment,tax_amount,currency)
values ('26800000-0000-0000-0000-000000003001','00000000-0000-0000-0000-000000000001','26800000-0000-0000-0000-0000000000c1','Survey order','Issued','S23-WO',500000,'exclusive',0,'IDR');
insert into work_order_lines(org_id,work_order_id,boq_item_id,quantity)
values ('00000000-0000-0000-0000-000000000001','26800000-0000-0000-0000-000000003001','26800000-0000-0000-0000-000000000e01',10);
insert into project_progress_entries(id,org_id,project_id,month,pct_complete)
values ('26800000-0000-0000-0000-000000003002','00000000-0000-0000-0000-000000000001','26800000-0000-0000-0000-0000000000c1',date_trunc('month',current_date)::date,60);
insert into progress_assessment_quantities(org_id,entry_id,boq_item_id,quantity_to_date)
values ('00000000-0000-0000-0000-000000000001','26800000-0000-0000-0000-000000003002','26800000-0000-0000-0000-000000000e01',6);
insert into progress_claims (id,org_id,project_id,kind,currency,gross_amount,created_by) values
('26800000-0000-0000-0000-000000001001','00000000-0000-0000-0000-000000000001','26800000-0000-0000-0000-0000000000c1','progress','IDR',200000,'26800000-0000-0000-0000-0000000000b1');
update progress_claims set work_order_id='26800000-0000-0000-0000-000000003001' where id='26800000-0000-0000-0000-000000001001';
insert into progress_claim_lines(org_id,claim_id,boq_item_id,quantity,rate,amount,item_code,description,unit)
values ('00000000-0000-0000-0000-000000000001','26800000-0000-0000-0000-000000001001','26800000-0000-0000-0000-000000000e01',4,50000,200000,'SURVEY','Route survey','km');
insert into claim_billing_stages (id,org_id,claim_id,project_id,position,name,client_side,started_on,completed_on,completed_by,owner_role) values
('26800000-0000-0000-0000-000000002001','00000000-0000-0000-0000-000000000001','26800000-0000-0000-0000-000000001001','26800000-0000-0000-0000-0000000000c1',1,'Joint survey report',false,current_date,current_date,'26800000-0000-0000-0000-0000000000b1',null),
('26800000-0000-0000-0000-000000002002','00000000-0000-0000-0000-000000000001','26800000-0000-0000-0000-000000001001','26800000-0000-0000-0000-0000000000c1',2,'Client approval',true,current_date,null,null,'Project Manager');
insert into claim_billing_stage_documents(org_id,stage_id,claim_id,position,name,required,document_id,attached_by,attached_at) values
('00000000-0000-0000-0000-000000000001','26800000-0000-0000-0000-000000002001','26800000-0000-0000-0000-000000001001',1,'Survey report',true,'26800000-0000-0000-0000-000000000f01','26800000-0000-0000-0000-0000000000b1',now());
set local session_replication_role = origin;
-- Home snapshot: caller privileges and the existing queues remain the authority.
-- Rollback: rollback/2850_home_needs_down.sql.
create or replace function public.s23_previous_home(p_home_role user_role default null, p_waits_only boolean default false)
returns jsonb language plpgsql stable security invoker set search_path = public, pg_temp as $$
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
      'title', r.title, 'createdAt', r.created_at))), '[]') into v_part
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
      select array_agg(p.id) into v_ids from public.procurements p
      where p.org_id = v_org and p.status = 'Requested' and p.requested_by_id is distinct from v_uid;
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
        where p.org_id = v_org and p.status = 'Requested' and p.requested_by_id is distinct from v_uid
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
        order by e.created_at desc, e.id desc limit 200
      ) w;
      -- The expense hook likewise treats an unavailable route hint as a null route.
      begin
        v_routes := '[]'::jsonb;
        if cardinality(v_ids) > 0 then
          select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_routes
          from public.get_expense_claim_approval_routes(v_ids) r;
        end if;
      exception when others then v_routes := '[]'::jsonb; end;
      -- Cap the same claimant-agnostic list BEFORE applying the self exclusion.
      with wanted as materialized (
        select e.* from public.expense_claims e where e.org_id = v_org and e.status = 'Submitted'
        order by e.created_at desc, e.id desc limit 200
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
        where p.org_id = v_org and p.status = 'Submitted' order by p.submitted_at limit 200
      ), reps as (
        select r.id, r.float_id, r.number, r.requested_at, r.status, r.requested_by, r.approved_by, f.custodian_id
        from public.imprest_replenishments r join public.imprest_floats f on f.id = r.float_id
        where r.org_id = v_org and r.status in ('Requested', 'Approved') order by r.requested_at limit 200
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
    from (select * from public.my_waiting_billing_steps() limit 200) r;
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
    begin
      v_sources := v_sources || jsonb_build_object('dashboard', public.get_executive_dashboard());
    exception when others then v_failed := v_failed || '"dashboard"'::jsonb; end;
    begin
      -- The 1116 pairing rule as set joins, avoiding one retention lookup per invoice.
      select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'status', s.status, 'currency', s.currency,
        'invoice_date', s.invoice_date, 'erp_due_date', s.erp_due_date, 'received_date', s.received_date,
        'erp_outstanding_amount', s.erp_outstanding_amount, 'erp_payment_terms_days', c.erp_payment_terms_days,
        'retention_held', coalesce(greatest(cr.held, 0), 0)) order by s.id), '[]') into v_part
      from public.sales_invoices s
      left join public.companies c on c.id = s.customer_id
      left join public.sales_invoices pmo on pmo.paired_erp_invoice_id = s.id and pmo.org_id = s.org_id
      left join public.claim_retention cr on cr.claim_id = coalesce(pmo.id, s.id) and cr.org_id = s.org_id
      where s.org_id = v_org and s.status in ('Submitted', 'Unpaid') and s.paired_erp_invoice_id is null;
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
      ), billed_work as (
        select si.project_id, si.currency, sum(w.net + w.recovery) as revenue,
          bool_or(w.net is null or w.recovery is null
            or w.net::text in ('NaN','Infinity','-Infinity')
            or w.recovery::text in ('NaN','Infinity','-Infinity')) as incomplete
        from public.sales_invoice_work_billed w
        join public.sales_invoices si on si.id = w.id and si.org_id = w.org_id
        join owned p on p.id = si.project_id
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
          and t.tombstoned_at is null and t.archived_at is null;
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
      where t.org_id = v_org and t.assignee_id = v_uid and t.tombstoned_at is null;
      v_sources := v_sources || jsonb_build_object('myTasks', v_part);
    exception when others then v_failed := v_failed || '"myTasks"'::jsonb; end;
    begin
      select jsonb_build_object('rows', coalesce(jsonb_agg(to_jsonb(e)), '[]')) into v_part from (
        select e.id, e.claimant_id, e.status from public.expense_claims e
        where e.org_id = v_org and e.status = 'Rejected' order by e.created_at desc, e.id desc limit 200
      ) e;
      v_sources := v_sources || jsonb_build_object('expenseClaims', v_part);
    exception when others then v_failed := v_failed || '"expenseClaims"'::jsonb; end;
  end if;
  return jsonb_build_object('sources', v_sources, 'failed', v_failed, 'counts', v_counts);
end $$;

-- 3378: the project manager's Home read is limited by the work it does, not by the clock, so a busy machine cannot turn it red.
-- The same read runs before and after 10,000 invoices arrive on 500 projects of another manager. Its work must stay the same.
-- invoice_rows counts sales_invoices rows touched anywhere in the call. blocks is the EXPLAIN buffer count of the whole call.
-- MUTATION NOTE: remove "join owned p on p.id = si.project_id" from owned_invoices in my_home_needs:
-- 'S23 PM snapshot does not touch the invoices of other managers' must go red. The row counter control must stay green.
create function pg_temp.invoice_rows_touched() returns bigint language sql volatile as $$
  select coalesce(sum(coalesce(seq_tup_read,0) + coalesce(idx_tup_fetch,0)),0)::bigint
  from pg_stat_xact_user_tables where schemaname='public' and relname='sales_invoices' $$;
create function pg_temp.work_of(p_sql text, out invoice_rows bigint, out blocks bigint) language plpgsql volatile as $$
declare plan_json json; rows_before bigint;
begin
  execute p_sql;   -- warm run: catalogue reads and plan building stay out of the measured run
  rows_before:=pg_temp.invoice_rows_touched();
  execute 'explain (analyze, buffers, format json) '||p_sql into plan_json;
  invoice_rows:=pg_temp.invoice_rows_touched()-rows_before;
  blocks:=(plan_json->0->'Plan'->>'Shared Hit Blocks')::bigint+(plan_json->0->'Plan'->>'Shared Read Blocks')::bigint;
end $$;
create temp table s23_work(step text primary key, invoice_rows bigint, blocks bigint);
grant all on s23_work to authenticated;
grant execute on function pg_temp.invoice_rows_touched(), pg_temp.work_of(text) to authenticated;

-- The other manager's projects and the 20 invoices of the measured manager exist in both runs. Only the 10,000 invoices are new.
set local session_replication_role=replica;
insert into projects(id,org_id,pmo_project_number,name,status,currency,contract_value,tax_treatment,tax_amount,tax_rate,
                     tax_base_numerator,tax_base_denominator,subject_to_vat,client_id,project_manager_id)
select md5('s23-work-project-'||n)::uuid,'00000000-0000-0000-0000-000000000001','S23-WORK-'||n,'S23 work '||n,'Ongoing Project','IDR',90000000,
       'exclusive',0,null,1,1,false,'26800000-0000-0000-0000-0000000000cc','26800000-0000-0000-0000-0000000000b5'
from generate_series(1,500) n;
insert into sales_invoices(id,org_id,project_id,status,pmo_native,tax_treatment,tax_amount,amount,currency,native_lines)
select md5('s23-work-own-'||n)::uuid,'00000000-0000-0000-0000-000000000001','26800000-0000-0000-0000-0000000000c1',
       'Paid',true,'exclusive',0,100,'IDR','[]'::jsonb
from generate_series(1,20) n;
set local session_replication_role=origin;
-- Fresh statistics make the planner choose the same way on a new CI database and on a used one.
analyze public.projects; analyze public.sales_invoices;
select set_config('request.jwt.claims','{"sub":"26800000-0000-0000-0000-0000000000b4","role":"authenticated"}',true);
set local role authenticated;
insert into s23_work select 'before',w.* from pg_temp.work_of('select public.my_home_needs()') w;
reset role;

set local session_replication_role=replica;
insert into sales_invoices(id,org_id,project_id,status,pmo_native,tax_treatment,tax_amount,amount,currency,native_lines)
select md5('s23-work-other-'||n)::uuid,'00000000-0000-0000-0000-000000000001',md5('s23-work-project-'||(n%500+1))::uuid,
       'Paid',true,'exclusive',0,100,'IDR','[]'::jsonb
from generate_series(1,10000) n;
set local session_replication_role=origin;
analyze public.sales_invoices;
set local role authenticated;
insert into s23_work select 'after',w.* from pg_temp.work_of('select public.my_home_needs()') w;
insert into s23_work select 'unscoped',w.* from pg_temp.work_of('select sum(net + recovery) from public.sales_invoice_work_billed') w;
reset role;

select diag(format('S23 work, %s: %s invoice rows, %s blocks',step,invoice_rows,blocks)) from s23_work order by step;
select cmp_ok((select invoice_rows from s23_work where step='unscoped'),'>=',10000::bigint,
  'S23 the row counter sees a read of every invoice in the organization');
select cmp_ok((select invoice_rows from s23_work where step='after'),'>=',20::bigint,
  'S23 PM snapshot reads the invoices of the manager''s own project');
select cmp_ok((select a.invoice_rows-b.invoice_rows from s23_work a, s23_work b where a.step='after' and b.step='before'),'<',1000::bigint,
  'S23 PM snapshot does not touch the invoices of other managers');
select cmp_ok((select a.blocks-b.blocks from s23_work a, s23_work b where a.step='after' and b.step='before'),'<',10000::bigint,
  'S23 PM snapshot adds less than one block of work for each invoice of other managers');

-- Take the volume away again, so every check below sees the original records.
set local session_replication_role=replica;
delete from sales_invoices where id in (select md5('s23-work-own-'||n)::uuid from generate_series(1,20) n
  union all select md5('s23-work-other-'||n)::uuid from generate_series(1,10000) n);
delete from projects where id in (select md5('s23-work-project-'||n)::uuid from generate_series(1,500) n);
set local session_replication_role=origin;
analyze public.projects; analyze public.sales_invoices;

select set_config('request.jwt.claims','{"sub":"26800000-0000-0000-0000-0000000000b4","role":"authenticated"}',true);
set local role authenticated;
create function pg_temp.check_home() returns setof text language plpgsql as $$
declare result jsonb;
begin
 result:=public.my_home_needs();
 return next is(jsonb_array_length(result->'sources'->'billingSteps'),1,'S23 owner receives the waiting billing step');
 return next is(result,public.s23_previous_home(),'S23 complete snapshot equals previous body with live stages and attachment');
end $$;
select * from pg_temp.check_home();
select set_config('request.jwt.claims','{"sub":"26800000-0000-0000-0000-0000000000b9","role":"authenticated"}',true);
select is(public.my_home_needs()->'sources'->'billingSteps','[]'::jsonb,'S23 another organization sees no billing pointer');
reset role;
select set_config('request.jwt.claims','{}',true);
insert into auth.users(id,email) values ('26800000-0000-0000-0000-0000000000b7','s23-executive@example.test');
insert into profiles(id,org_id,full_name,email,role,status) values
('26800000-0000-0000-0000-0000000000b7','00000000-0000-0000-0000-000000000001','S23 Executive','s23-executive@example.test','Executive','active');
update organizations set hide_prices_from_requesters=true where id='00000000-0000-0000-0000-000000000001';
update profiles set built_in_role='quantity_surveyor' where id='26800000-0000-0000-0000-0000000000b6';
-- Materialize already-billed records without exercising the unrelated invoice write workflow.
set local session_replication_role=replica;
-- Use the document ledger for the added financial fixture, so billed revenue is observable in margin.
delete from external_org_bindings where org_id='00000000-0000-0000-0000-000000000001';
insert into sales_invoices(id,org_id,project_id,status,pmo_native,tax_treatment,tax_amount,amount,currency,native_lines)
select ('26800000-0000-0000-0000-00000000400'||n)::uuid,
       case when n=3 then '26800000-0000-0000-0000-0000000000a2' else '00000000-0000-0000-0000-000000000001' end::uuid,
       ('26800000-0000-0000-0000-0000000000c'||n)::uuid,
       'Paid',true,'exclusive',0,n*123456,'IDR','[]'::jsonb
from generate_series(1,3) n;
set local session_replication_role=origin;

create function pg_temp.billed_role_parity() returns setof text language plpgsql as $$
declare actor record; actual jsonb; expected jsonb;
begin
 for actor in select * from (values
   ('b4','owning PM'),('b5','another PM'),('b1','Finance'),('b3','Admin'),
   ('b7','Executive'),('b6','hidden-price role'),('b9','foreign-org Finance')
 ) x(suffix,label) loop
   perform set_config('request.jwt.claims',jsonb_build_object('sub','26800000-0000-0000-0000-0000000000'||actor.suffix,'role','authenticated')::text,true);
   actual:=public.my_home_needs(); expected:=public.s23_previous_home();
   -- 3015: the company home reads the executive dashboard itself, so the snapshot no longer carries it.
   expected:=jsonb_set(jsonb_set(expected,'{sources}',(expected->'sources')-'dashboard'),'{failed}',
     coalesce((select jsonb_agg(f) from jsonb_array_elements(expected->'failed') f where f<>'"dashboard"'::jsonb),'[]'::jsonb));
   -- 3018 wraps the existing invoice rows with computed summaries; compare the rows
   -- against the earlier snapshot while retaining parity checks for every other source.
   if jsonb_typeof(actual->'sources'->'salesInvoices') = 'object' then
     actual:=jsonb_set(actual,'{sources,salesInvoices}',actual->'sources'->'salesInvoices'->'rows');
   end if;
   return next is(actual,expected,'S23 billed full snapshot parity: '||actor.label);
   if actor.suffix in ('b4','b5') then
     return next is((select array_agg(p->>'id') from jsonb_array_elements(actual->'sources'->'pmProjects') p),
       array['26800000-0000-0000-0000-0000000000c'||case when actor.suffix='b4' then '1' else '2' end],
       'S23 billed project population belongs only to '||actor.label);
     return next is((actual->'sources'->'pmProjects'->0->>'realized_margin')::numeric,
       case when actor.suffix='b4' then 123456 else 246912 end::numeric,
       'S23 billed margin includes only the invoice of '||actor.label);
   elsif actor.suffix='b6' then
     return next is(public.actor_may_see_prices_now(),false,'S23 hidden-price actor has no price right');
     return next is((actual->'sources') ? 'pmProjects',false,'S23 hidden-price actor receives no PM financial rows');
   end if;
 end loop;
end $$;
set local role authenticated;
select * from pg_temp.billed_role_parity();
reset role;
select is((select count(*)::integer from sales_invoice_work_billed where id in
 ('26800000-0000-0000-0000-000000004001','26800000-0000-0000-0000-000000004002','26800000-0000-0000-0000-000000004003')
 and status='Paid' and not is_down_payment),3,'S23 eligible billed fixtures cover owned, same-org other, and foreign projects');
select * from finish();
rollback;
