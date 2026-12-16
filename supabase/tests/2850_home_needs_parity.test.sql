-- 2846_waiting_for_you_count.test.sql
-- The badge's ONE count read (#3043): per role, my_waiting_for_you_count() sums exactly the population
-- the Approvals inbox builds from its list reads — every arm's SoD, rank and routing rule holds, the
-- 200-row list caps hold, another organisation's rows never count, and a light or inactive account
-- fails the read (never a quiet 0). Arms that ARE existing database reads (leave, BAST, mrq, the
-- eleven kinds) are counted through those functions, so their rules stay proven by their own tests;
-- here their wiring into the sum is proven, and the client-mirrored arms (timesheets, expense,
-- invoice, imprest, procurement) are proven rule by rule.
begin;
select no_plan();

-- Independent oracle: replay the old hook selections under the SAME caller/RLS, then apply the
-- client selectors procedurally. Never derive this population from my_home_needs or its counts.
-- The final projection contains the row fields approvalItem actually reads; unused old embeds
-- remain in these input selections so membership, nullable joins and list caps match the client.
create function pg_temp.old_client_composition() returns setof jsonb
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  viewer uuid := auth.uid();
  access_level user_role := public.auth_role();
  claim_rows jsonb;
  hint_rows jsonb;
  entry jsonb;
  hint jsonb;
  row_record record;
  ownership text;
  eligible boolean;
begin
  -- listTimesheetsAwaitingApproval: inner owner, Submitted, neq owner, manager filter, no cap.
  for row_record in
    select t.*, jsonb_build_object('full_name', o.full_name, 'manager_id', o.manager_id) as owner,
      coalesce(lines.rows, '[]'::jsonb) as entries
    from public.timesheets t join public.profiles o on o.id = t.user_id
    left join lateral (
      select jsonb_agg(to_jsonb(e) || jsonb_build_object(
        'project', case when p.id is null then null else jsonb_build_object('name', p.name, 'short_name', p.short_name, 'code', p.code) end,
        'work_order', case when w.id is null then null else jsonb_build_object('wo_number', w.wo_number, 'title', w.title) end)) as rows
      from public.timesheet_entries e left join public.projects p on p.id = e.project_id
      left join public.work_orders w on w.id = e.work_order_id where e.timesheet_id = t.id
    ) lines on true
    where t.status = 'Submitted' and t.user_id <> viewer
      and case access_level when 'Admin' then true when 'Executive' then o.manager_id = viewer or o.manager_id is null else o.manager_id = viewer end
    order by t.id
  loop
    return next jsonb_build_object('key', 'timesheets:' || row_record.id, 'kind', 'timesheets',
      'createdAt', row_record.week_start_date, 'row', to_jsonb(row_record));
  end loop;

  if access_level in ('Admin', 'Executive', 'Finance', 'Project Manager') then
    -- expenseClaim.list reads LIMIT+1 to discover truncation, then retains the first 200 BEFORE
    -- claimsAwaitingViewer excludes the claimant and applies the independently fetched hints.
    select coalesce(jsonb_agg(to_jsonb(e) || jsonb_build_object('claimant', to_jsonb(c),
      'rejecter', to_jsonb(rejecter), 'project', to_jsonb(p), 'float', to_jsonb(f))
      order by e.created_at desc, e.id desc), '[]') into claim_rows
    from (select * from public.expense_claims where status = 'Submitted'
          order by created_at desc, id desc limit 201) e
    left join public.profiles c on c.id = e.claimant_id
    left join public.profiles rejecter on rejecter.id = e.rejected_by
    left join public.projects p on p.id = e.project_id
    left join public.imprest_floats f on f.id = e.imprest_float_id;
    select coalesce(jsonb_agg(x.value order by x.n), '[]') into claim_rows
    from jsonb_array_elements(claim_rows) with ordinality x(value, n) where x.n <= 200;
    begin
      select coalesce(jsonb_agg(to_jsonb(r)), '[]') into hint_rows from public.get_expense_claim_approval_routes(
        array(select (c->>'id')::uuid from jsonb_array_elements(claim_rows) c)) r;
    exception when others then hint_rows := '[]'::jsonb; end;
    for entry in select value from jsonb_array_elements(claim_rows) loop
      if entry->>'claimant_id' = viewer::text then continue; end if;
      select value into hint from jsonb_array_elements(hint_rows) where value->>'claim_id' = entry->>'id';
      eligible := hint is null or hint->>'route' = 'flat';
      if hint->>'route' = 'admin' then eligible := access_level = 'Admin';
      elsif hint is not null and hint->>'route' <> 'flat' then
        select exists(select from jsonb_array_elements(hint->'approvers') a where a->>'id' = viewer::text) into eligible;
      end if;
      if eligible then
        return next jsonb_build_object('key', 'expense:' || (entry->>'id'), 'kind', 'expense',
          'createdAt', entry->'created_at', 'row', jsonb_build_object('claim', entry, 'route', hint));
      end if;
    end loop;

    -- listAwaitingImprest + availablePlanActions: cap the old left-embedded list first.
    for row_record in
      select p.*, to_jsonb(f) as float from public.imprest_plans p
      left join public.imprest_floats f on f.id = p.float_id
      where p.status = 'Submitted' order by p.submitted_at limit 200
    loop
      if row_record.float is null or row_record.float = 'null'::jsonb then continue; end if;
      if row_record.author_id = viewer or row_record.float->>'custodian_id' = viewer::text then continue; end if;
      return next jsonb_build_object('key', 'imprest:plan:' || row_record.id, 'kind', 'imprest',
        'createdAt', coalesce(row_record.submitted_at::text, ''), 'row', to_jsonb(row_record));
    end loop;
    -- availableReplenishmentActions: Requested can be approved; Approved can be paid only by
    -- someone other than its approver, requester and custodian. The old list cap is still first.
    for row_record in
      select r.*, to_jsonb(f) as float from public.imprest_replenishments r
      left join public.imprest_floats f on f.id = r.float_id
      where r.status in ('Requested', 'Approved') order by r.requested_at limit 200
    loop
      if access_level not in ('Admin', 'Finance') then continue; end if;
      if row_record.float is null or row_record.float = 'null'::jsonb then continue; end if;
      if row_record.requested_by = viewer or row_record.float->>'custodian_id' = viewer::text then continue; end if;
      if row_record.status = 'Approved' and row_record.approved_by = viewer then continue; end if;
      return next jsonb_build_object('key', 'imprest:rep:' || row_record.id, 'kind', 'imprest',
        'createdAt', coalesce(row_record.requested_at::text, ''), 'row', to_jsonb(row_record));
    end loop;
  end if;

  -- useInvoicesAwaitingViewer: select the active ownership mode's Draft list, then the client
  -- affordance checks BOTH the legacy author scalar and every embedded append-only author.
  if access_level in ('Admin', 'Finance') then
    select external_tier into ownership from public.external_domain_ownership where domain = 'revenue';
    if ownership is null or ownership = 'odoo' then
      for row_record in
        select s.*, public.retention_held(s) as retention_held,
          case when c.id is null then null else coalesce(nullif(btrim(c.short_name), ''), c.name) end as customer_name,
          coalesce(a.ids, '{}'::uuid[]) as author_user_ids
        from public.sales_invoices s left join public.companies c on c.id = s.customer_id
        left join lateral (select array_agg(user_id) as ids from public.sales_invoice_authors where sales_invoice_id = s.id) a on true
        where s.status = 'Draft' and s.paired_erp_invoice_id is null
          and (ownership is not null or s.pmo_native is true)
        order by s.invoice_date desc, s.created_at desc, s.id
      loop
        if ownership = 'odoo' and row_record.pmo_native is true then continue; end if;
        if row_record.author_user_id is null and cardinality(row_record.author_user_ids) = 0 then continue; end if;
        if row_record.author_user_id = viewer or viewer = any(row_record.author_user_ids) then continue; end if;
        return next jsonb_build_object('key', 'invoice:' || row_record.id, 'kind', 'invoice',
          'createdAt', row_record.created_at, 'row', to_jsonb(row_record));
      end loop;
    end if;
  end if;
end $$;

-- Normalize only representation differences (nullable embeds and timestamp JSON formatting),
-- preserving every field the home's approvalItem uses: identity, age, title, person, money and link.
create function pg_temp.home_display_row(e jsonb) returns jsonb
language sql immutable as $$
  select jsonb_build_object('key', e->'key', 'kind', e->'kind',
    'createdAt', nullif(e->>'createdAt', '')::timestamptz,
    'display', case e->>'kind'
      when 'timesheets' then jsonb_build_object('id', e#>'{row,id}', 'week', e#>'{row,week_start_date}', 'owner', e#>>'{row,owner,full_name}')
      when 'expense' then jsonb_build_object('id', e#>'{row,claim,id}', 'title', e#>'{row,claim,title}', 'amount', e#>'{row,claim,amount}',
        'currency', coalesce(e#>>'{row,claim,float,currency}', e#>>'{row,claim,currency}'), 'claimant', e#>>'{row,claim,claimant,full_name}')
      when 'imprest' then jsonb_build_object('id', e#>'{row,id}', 'float', e#>'{row,float_id}', 'number', e#>>'{row,number}', 'month', e#>>'{row,month}')
      when 'invoice' then jsonb_build_object('id', e#>'{row,id}', 'number', e#>'{row,pmo_number}', 'customer', e#>'{row,customer_name}',
        'amount', e#>'{row,amount}', 'tax', e#>'{row,tax_amount}', 'treatment', e#>'{row,tax_treatment}', 'currency', e#>'{row,currency}')
    end)
$$;

create function pg_temp.non_null_money_paths(payload jsonb) returns setof text
language sql immutable as $$
  with recursive nodes(path, key, value) as (
    select array[]::text[], null::text, payload
    union all
    select n.path || child.key, child.key, child.value from nodes n
    cross join lateral (
      select o.key, o.value from jsonb_each(case when jsonb_typeof(n.value) = 'object' then n.value else '{}'::jsonb end) o
      union all
      select a.ordinality::text, a.value from jsonb_array_elements(case when jsonb_typeof(n.value) = 'array' then n.value else '[]'::jsonb end) with ordinality a
    ) child
  )
  select array_to_string(path, '.') from nodes
  where key ~* '(amount|total|value)' and value <> 'null'::jsonb
$$;

-- ── organisations and people ──────────────────────────────────────────────
insert into organizations (id, name, default_currency, leave_requests_enabled, leave_approver_role) values
  ('28500000-0000-0000-0000-00000000000a','2838 org A','USD',true,'Admin'),
  ('28500000-0000-0000-0000-00000000000b','2838 org B','USD',false,'Admin'),
  ('28500000-0000-0000-0000-00000000000c','2838 org C','USD',false,'Admin');
insert into auth.users (id, email) values
  ('28500000-0000-0000-0000-0000000000a1','wfc-a-admin@example.test'),
  ('28500000-0000-0000-0000-0000000000a2','wfc-a-exec@example.test'),
  ('28500000-0000-0000-0000-0000000000a3','wfc-a-pm@example.test'),
  ('28500000-0000-0000-0000-0000000000a4','wfc-a-fin@example.test'),
  ('28500000-0000-0000-0000-0000000000a5','wfc-a-eng@example.test'),
  ('28500000-0000-0000-0000-0000000000a6','wfc-a-gone@example.test'),
  ('28500000-0000-0000-0000-0000000000a7','wfc-a-light@example.test'),
  ('28500000-0000-0000-0000-0000000000b1','wfc-b-admin@example.test'),
  ('28500000-0000-0000-0000-0000000000b2','wfc-b-eng@example.test'),
  ('28500000-0000-0000-0000-0000000000b3','wfc-b-pm@example.test'),
  ('28500000-0000-0000-0000-0000000000c1','wfc-c-admin@example.test'),
  ('28500000-0000-0000-0000-0000000000c2','wfc-c-eng@example.test'),
  ('28500000-0000-0000-0000-0000000000c3','wfc-c-pm@example.test');
insert into profiles (id, org_id, full_name, email, role, status, manager_id) values
  ('28500000-0000-0000-0000-0000000000a1','28500000-0000-0000-0000-00000000000a','A Admin','wfc-a-admin@example.test','Admin','active',null),
  ('28500000-0000-0000-0000-0000000000a2','28500000-0000-0000-0000-00000000000a','A Exec','wfc-a-exec@example.test','Executive','active',null),
  ('28500000-0000-0000-0000-0000000000a3','28500000-0000-0000-0000-00000000000a','A PM','wfc-a-pm@example.test','Project Manager','active',null),
  ('28500000-0000-0000-0000-0000000000a4','28500000-0000-0000-0000-00000000000a','A Finance','wfc-a-fin@example.test','Finance','active',null),
  ('28500000-0000-0000-0000-0000000000a5','28500000-0000-0000-0000-00000000000a','A Eng','wfc-a-eng@example.test','Engineer','active','28500000-0000-0000-0000-0000000000a3'),
  ('28500000-0000-0000-0000-0000000000a6','28500000-0000-0000-0000-00000000000a','A Gone','wfc-a-gone@example.test','Engineer','disabled',null),
  ('28500000-0000-0000-0000-0000000000a7','28500000-0000-0000-0000-00000000000a','A Light','wfc-a-light@example.test','Engineer','active',null),
  ('28500000-0000-0000-0000-0000000000b1','28500000-0000-0000-0000-00000000000b','B Admin','wfc-b-admin@example.test','Admin','active',null),
  ('28500000-0000-0000-0000-0000000000b2','28500000-0000-0000-0000-00000000000b','B Eng','wfc-b-eng@example.test','Engineer','active',null),
  ('28500000-0000-0000-0000-0000000000b3','28500000-0000-0000-0000-00000000000b','B PM','wfc-b-pm@example.test','Project Manager','active',null),
  ('28500000-0000-0000-0000-0000000000c1','28500000-0000-0000-0000-00000000000c','C Admin','wfc-c-admin@example.test','Admin','active',null),
  ('28500000-0000-0000-0000-0000000000c2','28500000-0000-0000-0000-00000000000c','C Eng','wfc-c-eng@example.test','Engineer','active',null),
  ('28500000-0000-0000-0000-0000000000c3','28500000-0000-0000-0000-00000000000c','C PM','wfc-c-pm@example.test','Project Manager','active',null);
update profiles set built_in_role = 'foreman' where id = '28500000-0000-0000-0000-0000000000a7';

-- people + leave types (org A's leave arm has one seeded Pending request)
insert into people (id, org_id, code, name, profile_id, created_by) values
  ('28500000-0000-0000-0000-0000000000d1','28500000-0000-0000-0000-00000000000a','ENG-A5','A Eng (person)','28500000-0000-0000-0000-0000000000a5','28500000-0000-0000-0000-0000000000a1'),
  ('28500000-0000-0000-0000-0000000000d2','28500000-0000-0000-0000-00000000000a','PM-A3','A PM (person)','28500000-0000-0000-0000-0000000000a3','28500000-0000-0000-0000-0000000000a1');
insert into leave_types (id, org_id, name) values
  ('28500000-0000-0000-0000-0000000000d3','28500000-0000-0000-0000-00000000000a','Annual');

-- org A project + budget (imprest floats and the work order need a project)
insert into projects (id, org_id, name, status, currency) values
  ('28500000-0000-0000-0000-00000000000c','28500000-0000-0000-0000-00000000000a','2838 project','Ongoing Project','USD');

-- ── org A seeds ───────────────────────────────────────────────────────────
-- timesheets: the manager queue — plus the ADMIN'S OWN Submitted sheet (d8), so the arm's
-- self-exclusion is provable: deleting `user_id <> v_uid` turns the Admin assertion red (11 vs 10).
insert into timesheets (id, org_id, user_id, week_start_date, status) values
  ('28500000-0000-0000-0000-0000000000d5','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000a5','2026-11-23','Submitted'),  -- PM's report; Admin too; Exec not
  ('28500000-0000-0000-0000-0000000000d6','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000a3','2026-11-23','Submitted'),  -- unmanaged; Executive's queue; never the PM's own
  ('28500000-0000-0000-0000-0000000000d7','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000a5','2026-11-16','Approved'),     -- decided; nobody's queue
  ('28500000-0000-0000-0000-0000000000d8','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000a1','2026-11-23','Submitted');  -- the Admin's own sheet: queued, yet never in their count
-- expense claims: flat routes (no project), rank + claimant SoD
insert into expense_claims (id, org_id, title, claimant_id, status) values
  ('28500000-0000-0000-0000-0000000000a8','28500000-0000-0000-0000-00000000000a','e1','28500000-0000-0000-0000-0000000000a5','Submitted'),
  ('28500000-0000-0000-0000-0000000000a9','28500000-0000-0000-0000-00000000000a','e2','28500000-0000-0000-0000-0000000000a5','Submitted'),
  ('28500000-0000-0000-0000-0000000000aa','28500000-0000-0000-0000-00000000000a','e3','28500000-0000-0000-0000-0000000000a1','Submitted'),  -- the Admin's own claim
  ('28500000-0000-0000-0000-0000000000ab','28500000-0000-0000-0000-00000000000a','e4','28500000-0000-0000-0000-0000000000a5','Draft');       -- not Submitted: nobody
-- leave (org A): Pending; the arm counts the visible read's can_decide rows for the viewer
insert into leave_requests (id, org_id, person_id, leave_type_id, start_date, end_date, status, entered_by) values
  ('28500000-0000-0000-0000-0000000000d4','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000d1','28500000-0000-0000-0000-0000000000d3','2026-12-01','2026-12-02','Pending','28500000-0000-0000-0000-0000000000a5');
-- medical releases: the fixed decider decides, never the enterer, never the person
insert into medical_releases (id, org_id, person_id, release_date, status, entered_by, decider_id) values
  ('28500000-0000-0000-0000-0000000000d8','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000d1','2026-12-01','Pending','28500000-0000-0000-0000-0000000000a5','28500000-0000-0000-0000-0000000000a3'),
  ('28500000-0000-0000-0000-0000000000d9','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000d2','2026-12-01','Approved','28500000-0000-0000-0000-0000000000a5','28500000-0000-0000-0000-0000000000a3');
-- site cash: one float custodied by the Executive (so Finance's pay arm is exercised, not custodian-blocked)
insert into imprest_floats (id, org_id, project_id, custodian_id, float_amount, currency, created_by) values
  ('28500000-0000-0000-0000-0000000000f1','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-00000000000c','28500000-0000-0000-0000-0000000000a2',1000,'USD','28500000-0000-0000-0000-0000000000a1');
insert into imprest_plans (id, org_id, float_id, month, status, author_id, submitted_at) values
  ('28500000-0000-0000-0000-0000000000e5','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000f1','2026-12-01','Submitted','28500000-0000-0000-0000-0000000000a5','2026-11-20 08:00Z'),
  ('28500000-0000-0000-0000-0000000000e6','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000f1','2026-11-01','Submitted','28500000-0000-0000-0000-0000000000a1','2026-11-21 08:00Z'),  -- the Admin's own plan
  ('28500000-0000-0000-0000-0000000000e7','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000f1','2026-10-01','Draft','28500000-0000-0000-0000-0000000000a5',null);
insert into imprest_replenishments (id, org_id, float_id, kind, number, status, amount, requested_by, requested_at, approved_by, approved_at) values
  ('28500000-0000-0000-0000-0000000000ec','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000f1','replenishment','R-1','Requested',100,'28500000-0000-0000-0000-0000000000a5','2026-11-20 08:00Z',null,null),
  ('28500000-0000-0000-0000-0000000000ed','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000f1','replenishment','R-2','Approved',100,'28500000-0000-0000-0000-0000000000a5','2026-11-19 08:00Z','28500000-0000-0000-0000-0000000000a1','2026-11-21 08:00Z'),  -- Admin approved it: not theirs to pay
  ('28500000-0000-0000-0000-0000000000ee','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000f1','replenishment','R-3','Requested',100,'28500000-0000-0000-0000-0000000000a4','2026-11-18 08:00Z',null,null);  -- the custodian's own request
-- customer invoices: PMO-native drafts (no external revenue ownership in org A)
insert into sales_invoices (id, org_id, status, pmo_native, author_user_id, tax_treatment, tax_amount, amount, currency, native_lines) values
  ('28500000-0000-0000-0000-0000000000f1','28500000-0000-0000-0000-00000000000a','Draft',true,'28500000-0000-0000-0000-0000000000a5','exclusive',0,100,'USD','[]'::jsonb),
  ('28500000-0000-0000-0000-0000000000f2','28500000-0000-0000-0000-00000000000a','Draft',true,'28500000-0000-0000-0000-0000000000a1','exclusive',0,100,'USD','[]'::jsonb),  -- the Admin authored it
  ('28500000-0000-0000-0000-0000000000f3','28500000-0000-0000-0000-00000000000a','Draft',true,null,'exclusive',0,100,'USD','[]'::jsonb),                                      -- unattributable: nobody
  ('28500000-0000-0000-0000-0000000000f4','28500000-0000-0000-0000-00000000000a','Draft',true,'28500000-0000-0000-0000-0000000000a4','exclusive',0,100,'USD','[]'::jsonb);   -- Finance in the author set
insert into sales_invoice_authors (org_id, sales_invoice_id, user_id) values
  ('28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000f1','28500000-0000-0000-0000-0000000000a5'),
  ('28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000f2','28500000-0000-0000-0000-0000000000a1'),
  ('28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000f4','28500000-0000-0000-0000-0000000000a1'),
  ('28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000f4','28500000-0000-0000-0000-0000000000a4');
-- client acceptance: a Draft BAST on an Issued work order, prepared by the Engineer
insert into work_orders (id, org_id, project_id, title, status, tax_treatment, tax_amount) values
  ('28500000-0000-0000-0000-0000000000db','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-00000000000c','2838 work order','Issued','exclusive',0);
insert into work_order_acceptances (id, org_id, project_id, work_order_id, acceptance_date, status, prepared_by) values
  ('28500000-0000-0000-0000-000000000dc1','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-00000000000c','28500000-0000-0000-0000-0000000000db','2026-11-27','Draft','28500000-0000-0000-0000-0000000000a5');

-- ── org B seeds: the 200-cap, the cap/self order, and Odoo-owned revenue ─────────────
-- 201 Submitted claims by b2 (oldest first) PLUS the Admin's own claim as the NEWEST row: the
-- inbox caps the claimant-agnostic list at 200 FIRST, so the Admin's own claim sits INSIDE the cap
-- and one of b2's claims falls out; the self-SoD applies only after. 199 others for the Admin —
-- never 200.
insert into expense_claims (id, org_id, title, claimant_id, status, created_at)
select ('28500000-0000-0000-0000-0000000b' || lpad(g::text, 4, '0'))::uuid, '28500000-0000-0000-0000-00000000000b', 'cap ' || g,
       '28500000-0000-0000-0000-0000000000b2', 'Submitted', '2026-01-01 00:00Z'::timestamptz + (g || ' minutes')::interval
  from generate_series(1, 201) g;
insert into expense_claims (id, org_id, title, claimant_id, status, created_at) values
  ('28500000-0000-0000-0000-0000000000bf','28500000-0000-0000-0000-00000000000b','own newest','28500000-0000-0000-0000-0000000000b1','Submitted','2026-03-01 00:00Z');
insert into external_domain_ownership (org_id, domain, external_tier) values
  ('28500000-0000-0000-0000-00000000000b','revenue','odoo');
insert into sales_invoices (id, org_id, status, pmo_native, author_user_id, tax_treatment, tax_amount, amount, currency, native_lines) values
  ('28500000-0000-0000-0000-0000000000f6','28500000-0000-0000-0000-00000000000b','Draft',true,'28500000-0000-0000-0000-0000000000b2','exclusive',0,100,'USD','[]'::jsonb),   -- a PMO copy: the ERP tier owns drafts
  ('28500000-0000-0000-0000-0000000000f5','28500000-0000-0000-0000-00000000000b','Draft',false,'28500000-0000-0000-0000-0000000000b2','exclusive',0,100,'USD','[]'::jsonb);  -- the ERP's own draft
insert into sales_invoice_authors (org_id, sales_invoice_id, user_id) values
  ('28500000-0000-0000-0000-00000000000b','28500000-0000-0000-0000-0000000000f5','28500000-0000-0000-0000-0000000000b2');

-- ── org C seeds: the procurement routing mirror ───────────────────────────
select public.seed_purchase_types('28500000-0000-0000-0000-00000000000c');
insert into projects (id, org_id, name, status, currency, deputy_manager_id) values
  ('28500000-0000-0000-0000-00000000000d','28500000-0000-0000-0000-00000000000c','2838 C project','Ongoing Project','USD','28500000-0000-0000-0000-0000000000c3');
insert into budget_versions (id, org_id, project_id, version, name, status, currency) values
  ('28500000-0000-0000-0000-0000000000bd','28500000-0000-0000-0000-00000000000c','28500000-0000-0000-0000-00000000000d',1,'budget','Draft','USD');
insert into budget_line_items (org_id, budget_version_id, category, budgeted_amount) values
  ('28500000-0000-0000-0000-00000000000c','28500000-0000-0000-0000-0000000000bd','Materials',1000);
update budget_versions set status = 'Active' where id = '28500000-0000-0000-0000-0000000000bd';
insert into procurements (id, org_id, title, status, total_value, project_id, currency, budget_category, requested_by_id, purchase_type_id)
select x.id::uuid, '28500000-0000-0000-0000-00000000000c', x.title, 'Requested', x.amount, x.project::uuid, 'USD', 'Materials', x.requester::uuid, t.id
  from (values
    ('28500000-0000-0000-0000-0000000000e8','within budget, deputy named',500::numeric,'28500000-0000-0000-0000-00000000000d','28500000-0000-0000-0000-0000000000c2'),
    ('28500000-0000-0000-0000-0000000000e9','over budget',2000,'28500000-0000-0000-0000-00000000000d','28500000-0000-0000-0000-0000000000c2'),
    ('28500000-0000-0000-0000-0000000000ea','own request',300,'28500000-0000-0000-0000-00000000000d','28500000-0000-0000-0000-0000000000c3'),
    ('28500000-0000-0000-0000-0000000000eb','no project, flat',100,null,'28500000-0000-0000-0000-0000000000c2'),
    ('28500000-0000-0000-0000-0000000000e0','legacy requester absent',100,null,null)
  ) x(id, title, amount, project, requester)
  join purchase_types t on t.org_id = '28500000-0000-0000-0000-00000000000c' and t.name = 'Goods';

-- ── the calls ─────────────────────────────────────────────────────────────
-- The grants: exactly authenticated may execute this read — never anon, never the public role.
-- (Privilege inspection of another role needs the connection owner, so this runs before the JWT blocks.)
select is(has_function_privilege('anon', 'public.my_home_needs(user_role,boolean)', 'execute'), false, 'anon cannot execute the waiting count');
select is(has_function_privilege('authenticated', 'public.my_home_needs(user_role,boolean)', 'execute'), true, 'authenticated can execute the waiting count');

set local role authenticated;

-- Org A: every arm's rule holds, per role. Expected sums (float custodied by the Executive):
--   Admin:  timesheets 2 (t1 + unmanaged t2; own d8 sheet excluded) + expense 2 (rank; own e3
--           excluded) + imprest 3 (i1 + r1 + r3; own i2 and r2's pay excluded) + invoice 1 (v1; v2
--           own, v3 unattributable, v4 in the author set) + BAST 1 + leave can_decide (the read's
--           own rule)
--   Exec:   timesheets 2 (the unmanaged owners t2 and t4) + expense 3 + imprest 0 (they custody the float)
--   PM:     timesheets 1 (t1; own t2 excluded) + expense 3 + imprest 2 + medical 1
--   Finance:expense 3 + imprest 4 (i1, i2, r1, r2 pay) + invoice 2 + BAST 1
--   Engineer: nothing (requester/author/claimant SoD everywhere + rank gates)
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is(jsonb_array_length(public.my_home_needs()->'sources'->'approvals')::bigint,
  2 + 2 + 3 + 1 + 1 + (select count(*) from public.leave_requests_visible() where can_decide),
  'Admin: queue + rank + SoD arms plus the leave read''s own can_decide rows — their own queued sheet d8 never counts');

set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(jsonb_array_length(public.my_home_needs()->'sources'->'approvals')::bigint, (2 + 3 + 0)::bigint, 'Executive: both unmanaged sheets + flat claims; the float they custody keeps every site-cash row away');

set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select is(jsonb_array_length(public.my_home_needs()->'sources'->'approvals')::bigint, (1 + 3 + 2 + 1)::bigint, 'PM: line-manager queue + claims + plans + the medical release they decide');

set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select is(jsonb_array_length(public.my_home_needs()->'sources'->'approvals')::bigint, (3 + 4 + 2 + 1)::bigint, 'Finance: claims + both plans + r1 + r2 pay + native drafts + BAST; their own claim e3 and r3 stay away');

set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select is(jsonb_array_length(public.my_home_needs()->'sources'->'approvals')::bigint,
  (select count(*) from public.leave_requests_visible() where can_decide),
  'Engineer: own requests, claims and sheets never count; rank keeps the rest away');

-- Org B: the 200-row expense cap holds and the ERP tier owns the invoice arm.
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(jsonb_array_length(public.my_home_needs()->'sources'->'approvals')::bigint, (199 + 1)::bigint, 'Org B Admin: cap FIRST (claimant-agnostic 200 newest), own newest claim dropped after — 199 of 201 others + the Odoo draft, never the PMO copy');

set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000b3","role":"authenticated"}';
select is(jsonb_array_length(public.my_home_needs()->'sources'->'approvals')::bigint, 200::bigint, 'Org B PM: the cap includes the Admin''s own claim (claimant-agnostic), no invoice role');

-- Org C: the procurement mirror. For each caller, the arm equals the route read's own predicate —
-- the rank gate, the requester SoD and the route kinds — with the route read called under the same
-- JWT. An Engineer never counts a procurement at all.
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select is(jsonb_array_length(public.my_home_needs()->'sources'->'approvals')::bigint, (
  with wanted as (
    select p.id from public.procurements p
     where p.org_id = '28500000-0000-0000-0000-00000000000c'
       and p.status = 'Requested' and p.requested_by_id is distinct from '28500000-0000-0000-0000-0000000000c1'
     order by p.id),
  routes as (select r.* from public.get_procurement_approval_routes(array(select id from wanted)) r)
  select count(*)::bigint from wanted w left join routes rr on rr.procurement_id = w.id
   where rr.route is null or rr.route = 'flat'
      or (rr.route = 'admin' and exists (select 1 from jsonb_array_elements(rr.approvers) a where a->>'id' = '28500000-0000-0000-0000-0000000000c1'))
      or (rr.route in ('project','org') and exists (select 1 from jsonb_array_elements(rr.approvers) a where a->>'id' = '28500000-0000-0000-0000-0000000000c1'))
), 'Org C Admin: the count equals the route read''s predicate (routing + requester SoD)');

set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000c3","role":"authenticated"}';
select is(jsonb_array_length(public.my_home_needs()->'sources'->'approvals')::bigint, (
  with wanted as (
    select p.id from public.procurements p
     where p.org_id = '28500000-0000-0000-0000-00000000000c'
       and p.status = 'Requested' and p.requested_by_id is distinct from '28500000-0000-0000-0000-0000000000c3'
     order by p.id),
  routes as (select r.* from public.get_procurement_approval_routes(array(select id from wanted)) r)
  select count(*)::bigint from wanted w left join routes rr on rr.procurement_id = w.id
   where rr.route is null or rr.route = 'flat'
      or (rr.route = 'admin' and exists (select 1 from jsonb_array_elements(rr.approvers) a where a->>'id' = '28500000-0000-0000-0000-0000000000c3'))
      or (rr.route in ('project','org') and exists (select 1 from jsonb_array_elements(rr.approvers) a where a->>'id' = '28500000-0000-0000-0000-0000000000c3'))
), 'Org C PM: same mirror for a named deputy; their own request never counts');

set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000c2","role":"authenticated"}';
select is(jsonb_array_length(public.my_home_needs()->'sources'->'approvals')::bigint, 0::bigint, 'Org C Engineer: the badge never counts procurement for a role that cannot raise or decide it');

-- Isolation: org A's rows never reach org B or C.
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is(jsonb_array_length(public.my_home_needs()->'sources'->'approvals')::bigint, 200::bigint, 'Org B Admin: exactly org B''s 199 capped claims + 1 ERP draft — no org A kind leaks in');
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select is_empty($sql$
  select e from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e
  where not exists (select 1 from public.procurements p
    where p.org_id = '28500000-0000-0000-0000-00000000000c' and e->>'key' = 'procurement:' || p.id)
$sql$, 'Org C receives only its own procurement records, including the legacy requester-absent fixture');

-- A light account and an offboarded member FAIL the read, as their list reads do — never a quiet 0.
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a7","role":"authenticated"}';
select throws_ok('select public.my_home_needs()', '42501');
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a6","role":"authenticated"}';
select throws_ok('select public.my_home_needs()', '42501');

-- Module-disabled parity: with leave switched off, the read it mirrors returns nothing, so the
-- count's leave arm adds nothing — the Admin's number drops to the non-leave arms alone.
reset role;  -- the settings write is an operator action; organizations RLS keeps members read-only
update organizations set leave_requests_enabled = false where id = '28500000-0000-0000-0000-00000000000a';
set local role authenticated;
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is(jsonb_array_length(public.my_home_needs()->'sources'->'approvals')::bigint, 9::bigint, 'Leave off: the module-disabled arm adds nothing — 2+2+3+1+1, no leave rows');

set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is(public.my_home_needs()->'failed', '[]'::jsonb, 'Admin: every source answered');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='material' order by 1$actual$, $legacy$select 'material:' || request_id as key from public.mrq_waiting_for_me() order by 1$legacy$, 'Admin: material rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='work_order_acceptance' order by 1$actual$, $legacy$select 'work_order_acceptance:' || id as key from public.acceptances_awaiting_my_confirmation() order by 1$legacy$, 'Admin: work_order_acceptance rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='leave' order by 1$actual$, $legacy$select 'leave:' || id as key from public.leave_requests_visible() where can_decide order by 1$legacy$, 'Admin: leave rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='medical_release' order by 1$actual$, $legacy$select 'medical_release:' || id as key from public.medical_releases_visible() where status='Pending' and can_decide order by 1$legacy$, 'Admin: medical_release rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind' in (select distinct kind from public.my_waiting_decisions()) order by 1$actual$, $legacy$select kind || ':' || record_id from public.my_waiting_decisions() order by 1$legacy$, 'Admin: all database-listed decision rows agree');
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(public.my_home_needs()->'failed', '[]'::jsonb, 'Executive: every source answered');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='material' order by 1$actual$, $legacy$select 'material:' || request_id as key from public.mrq_waiting_for_me() order by 1$legacy$, 'Executive: material rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='work_order_acceptance' order by 1$actual$, $legacy$select 'work_order_acceptance:' || id as key from public.acceptances_awaiting_my_confirmation() order by 1$legacy$, 'Executive: work_order_acceptance rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='leave' order by 1$actual$, $legacy$select 'leave:' || id as key from public.leave_requests_visible() where can_decide order by 1$legacy$, 'Executive: leave rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='medical_release' order by 1$actual$, $legacy$select 'medical_release:' || id as key from public.medical_releases_visible() where status='Pending' and can_decide order by 1$legacy$, 'Executive: medical_release rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind' in (select distinct kind from public.my_waiting_decisions()) order by 1$actual$, $legacy$select kind || ':' || record_id from public.my_waiting_decisions() order by 1$legacy$, 'Executive: all database-listed decision rows agree');
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select is(public.my_home_needs()->'failed', '[]'::jsonb, 'PM: every source answered');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='material' order by 1$actual$, $legacy$select 'material:' || request_id as key from public.mrq_waiting_for_me() order by 1$legacy$, 'PM: material rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='work_order_acceptance' order by 1$actual$, $legacy$select 'work_order_acceptance:' || id as key from public.acceptances_awaiting_my_confirmation() order by 1$legacy$, 'PM: work_order_acceptance rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='leave' order by 1$actual$, $legacy$select 'leave:' || id as key from public.leave_requests_visible() where can_decide order by 1$legacy$, 'PM: leave rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='medical_release' order by 1$actual$, $legacy$select 'medical_release:' || id as key from public.medical_releases_visible() where status='Pending' and can_decide order by 1$legacy$, 'PM: medical_release rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind' in (select distinct kind from public.my_waiting_decisions()) order by 1$actual$, $legacy$select kind || ':' || record_id from public.my_waiting_decisions() order by 1$legacy$, 'PM: all database-listed decision rows agree');
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select is(public.my_home_needs()->'failed', '[]'::jsonb, 'Finance: every source answered');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='material' order by 1$actual$, $legacy$select 'material:' || request_id as key from public.mrq_waiting_for_me() order by 1$legacy$, 'Finance: material rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='work_order_acceptance' order by 1$actual$, $legacy$select 'work_order_acceptance:' || id as key from public.acceptances_awaiting_my_confirmation() order by 1$legacy$, 'Finance: work_order_acceptance rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='leave' order by 1$actual$, $legacy$select 'leave:' || id as key from public.leave_requests_visible() where can_decide order by 1$legacy$, 'Finance: leave rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='medical_release' order by 1$actual$, $legacy$select 'medical_release:' || id as key from public.medical_releases_visible() where status='Pending' and can_decide order by 1$legacy$, 'Finance: medical_release rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind' in (select distinct kind from public.my_waiting_decisions()) order by 1$actual$, $legacy$select kind || ':' || record_id from public.my_waiting_decisions() order by 1$legacy$, 'Finance: all database-listed decision rows agree');
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select is(public.my_home_needs()->'failed', '[]'::jsonb, 'Engineer: every source answered');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='material' order by 1$actual$, $legacy$select 'material:' || request_id as key from public.mrq_waiting_for_me() order by 1$legacy$, 'Engineer: material rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='work_order_acceptance' order by 1$actual$, $legacy$select 'work_order_acceptance:' || id as key from public.acceptances_awaiting_my_confirmation() order by 1$legacy$, 'Engineer: work_order_acceptance rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='leave' order by 1$actual$, $legacy$select 'leave:' || id as key from public.leave_requests_visible() where can_decide order by 1$legacy$, 'Engineer: leave rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='medical_release' order by 1$actual$, $legacy$select 'medical_release:' || id as key from public.medical_releases_visible() where status='Pending' and can_decide order by 1$legacy$, 'Engineer: medical_release rows agree with legacy source');
select results_eq($actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind' in (select distinct kind from public.my_waiting_decisions()) order by 1$actual$, $legacy$select kind || ':' || record_id from public.my_waiting_decisions() order by 1$legacy$, 'Engineer: all database-listed decision rows agree');

set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select results_eq(
  $actual$select pg_temp.home_display_row(e) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='timesheets' order by e->>'key'$actual$,
  $legacy$select pg_temp.home_display_row(e) from pg_temp.old_client_composition() e where e->>'kind'='timesheets' order by e->>'key'$legacy$,
  'AC-S21-DIFF Admin timesheets: rows match old client SELECTs and selectors');
select results_eq(
  $actual$select pg_temp.home_display_row(e) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='expense' order by e->>'key'$actual$,
  $legacy$select pg_temp.home_display_row(e) from pg_temp.old_client_composition() e where e->>'kind'='expense' order by e->>'key'$legacy$,
  'AC-S21-DIFF Admin expense: rows match old client SELECTs and selectors');
select results_eq(
  $actual$select pg_temp.home_display_row(e) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='imprest' order by e->>'key'$actual$,
  $legacy$select pg_temp.home_display_row(e) from pg_temp.old_client_composition() e where e->>'kind'='imprest' order by e->>'key'$legacy$,
  'AC-S21-DIFF Admin imprest: rows match old client SELECTs and selectors');
select results_eq(
  $actual$select pg_temp.home_display_row(e) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='invoice' order by e->>'key'$actual$,
  $legacy$select pg_temp.home_display_row(e) from pg_temp.old_client_composition() e where e->>'kind'='invoice' order by e->>'key'$legacy$,
  'AC-S21-DIFF Admin invoice: rows match old client SELECTs and selectors');
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select results_eq(
  $actual$select pg_temp.home_display_row(e) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='timesheets' order by e->>'key'$actual$,
  $legacy$select pg_temp.home_display_row(e) from pg_temp.old_client_composition() e where e->>'kind'='timesheets' order by e->>'key'$legacy$,
  'AC-S21-DIFF Executive timesheets: rows match old client SELECTs and selectors');
select results_eq(
  $actual$select pg_temp.home_display_row(e) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='expense' order by e->>'key'$actual$,
  $legacy$select pg_temp.home_display_row(e) from pg_temp.old_client_composition() e where e->>'kind'='expense' order by e->>'key'$legacy$,
  'AC-S21-DIFF Executive expense: rows match old client SELECTs and selectors');
select results_eq(
  $actual$select pg_temp.home_display_row(e) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='imprest' order by e->>'key'$actual$,
  $legacy$select pg_temp.home_display_row(e) from pg_temp.old_client_composition() e where e->>'kind'='imprest' order by e->>'key'$legacy$,
  'AC-S21-DIFF Executive imprest: rows match old client SELECTs and selectors');
select results_eq(
  $actual$select pg_temp.home_display_row(e) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='invoice' order by e->>'key'$actual$,
  $legacy$select pg_temp.home_display_row(e) from pg_temp.old_client_composition() e where e->>'kind'='invoice' order by e->>'key'$legacy$,
  'AC-S21-DIFF Executive invoice: rows match old client SELECTs and selectors');
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a3","role":"authenticated"}';
select results_eq(
  $actual$select pg_temp.home_display_row(e) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='timesheets' order by e->>'key'$actual$,
  $legacy$select pg_temp.home_display_row(e) from pg_temp.old_client_composition() e where e->>'kind'='timesheets' order by e->>'key'$legacy$,
  'AC-S21-DIFF PM timesheets: rows match old client SELECTs and selectors');
select results_eq(
  $actual$select pg_temp.home_display_row(e) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='expense' order by e->>'key'$actual$,
  $legacy$select pg_temp.home_display_row(e) from pg_temp.old_client_composition() e where e->>'kind'='expense' order by e->>'key'$legacy$,
  'AC-S21-DIFF PM expense: rows match old client SELECTs and selectors');
select results_eq(
  $actual$select pg_temp.home_display_row(e) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='imprest' order by e->>'key'$actual$,
  $legacy$select pg_temp.home_display_row(e) from pg_temp.old_client_composition() e where e->>'kind'='imprest' order by e->>'key'$legacy$,
  'AC-S21-DIFF PM imprest: rows match old client SELECTs and selectors');
select results_eq(
  $actual$select pg_temp.home_display_row(e) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='invoice' order by e->>'key'$actual$,
  $legacy$select pg_temp.home_display_row(e) from pg_temp.old_client_composition() e where e->>'kind'='invoice' order by e->>'key'$legacy$,
  'AC-S21-DIFF PM invoice: rows match old client SELECTs and selectors');
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select results_eq(
  $actual$select pg_temp.home_display_row(e) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='timesheets' order by e->>'key'$actual$,
  $legacy$select pg_temp.home_display_row(e) from pg_temp.old_client_composition() e where e->>'kind'='timesheets' order by e->>'key'$legacy$,
  'AC-S21-DIFF Finance timesheets: rows match old client SELECTs and selectors');
select results_eq(
  $actual$select pg_temp.home_display_row(e) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='expense' order by e->>'key'$actual$,
  $legacy$select pg_temp.home_display_row(e) from pg_temp.old_client_composition() e where e->>'kind'='expense' order by e->>'key'$legacy$,
  'AC-S21-DIFF Finance expense: rows match old client SELECTs and selectors');
select results_eq(
  $actual$select pg_temp.home_display_row(e) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='imprest' order by e->>'key'$actual$,
  $legacy$select pg_temp.home_display_row(e) from pg_temp.old_client_composition() e where e->>'kind'='imprest' order by e->>'key'$legacy$,
  'AC-S21-DIFF Finance imprest: rows match old client SELECTs and selectors');
select results_eq(
  $actual$select pg_temp.home_display_row(e) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='invoice' order by e->>'key'$actual$,
  $legacy$select pg_temp.home_display_row(e) from pg_temp.old_client_composition() e where e->>'kind'='invoice' order by e->>'key'$legacy$,
  'AC-S21-DIFF Finance invoice: rows match old client SELECTs and selectors');
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select results_eq(
  $actual$select pg_temp.home_display_row(e) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='timesheets' order by e->>'key'$actual$,
  $legacy$select pg_temp.home_display_row(e) from pg_temp.old_client_composition() e where e->>'kind'='timesheets' order by e->>'key'$legacy$,
  'AC-S21-DIFF Engineer timesheets: rows match old client SELECTs and selectors');
select results_eq(
  $actual$select pg_temp.home_display_row(e) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='expense' order by e->>'key'$actual$,
  $legacy$select pg_temp.home_display_row(e) from pg_temp.old_client_composition() e where e->>'kind'='expense' order by e->>'key'$legacy$,
  'AC-S21-DIFF Engineer expense: rows match old client SELECTs and selectors');
select results_eq(
  $actual$select pg_temp.home_display_row(e) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='imprest' order by e->>'key'$actual$,
  $legacy$select pg_temp.home_display_row(e) from pg_temp.old_client_composition() e where e->>'kind'='imprest' order by e->>'key'$legacy$,
  'AC-S21-DIFF Engineer imprest: rows match old client SELECTs and selectors');
select results_eq(
  $actual$select pg_temp.home_display_row(e) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='invoice' order by e->>'key'$actual$,
  $legacy$select pg_temp.home_display_row(e) from pg_temp.old_client_composition() e where e->>'kind'='invoice' order by e->>'key'$legacy$,
  'AC-S21-DIFF Engineer invoice: rows match old client SELECTs and selectors');

set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select ok(exists(select from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'key' = 'procurement:28500000-0000-0000-0000-0000000000e0'), 'legacy requester-absent purchase remains in the same client population');
select is((select (e->'row'->>'total_value')::numeric from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e
  where e->>'key' = 'procurement:28500000-0000-0000-0000-0000000000e0'), 100::numeric,
  'The requester-absent purchase retains its masked-view value in the home queue');
select is(public.my_home_needs(null, true)->'sources', jsonb_build_object('approvals', public.my_home_needs()->'sources'->'approvals'), 'queue-only read preserves rows without other home sources');

set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select results_eq(
  $actual$select pg_temp.home_display_row(e) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='timesheets' order by e->>'key'$actual$,
  $legacy$select pg_temp.home_display_row(e) from pg_temp.old_client_composition() e where e->>'kind'='timesheets' order by e->>'key'$legacy$,
  'AC-S21-DIFF Other-org Admin (capped claims and Odoo) timesheets: rows match old client SELECTs and selectors');
select results_eq(
  $actual$select pg_temp.home_display_row(e) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='expense' order by e->>'key'$actual$,
  $legacy$select pg_temp.home_display_row(e) from pg_temp.old_client_composition() e where e->>'kind'='expense' order by e->>'key'$legacy$,
  'AC-S21-DIFF Other-org Admin (capped claims and Odoo) expense: rows match old client SELECTs and selectors');
select results_eq(
  $actual$select pg_temp.home_display_row(e) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='imprest' order by e->>'key'$actual$,
  $legacy$select pg_temp.home_display_row(e) from pg_temp.old_client_composition() e where e->>'kind'='imprest' order by e->>'key'$legacy$,
  'AC-S21-DIFF Other-org Admin (capped claims and Odoo) imprest: rows match old client SELECTs and selectors');
select results_eq(
  $actual$select pg_temp.home_display_row(e) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'kind'='invoice' order by e->>'key'$actual$,
  $legacy$select pg_temp.home_display_row(e) from pg_temp.old_client_composition() e where e->>'kind'='invoice' order by e->>'key'$legacy$,
  'AC-S21-DIFF Other-org Admin (capped claims and Odoo) invoice: rows match old client SELECTs and selectors');

-- Compare the queue for two callers with the same presentation settings.
reset role;
update organizations set hide_prices_from_requesters = true
 where id in ('28500000-0000-0000-0000-00000000000b', '28500000-0000-0000-0000-00000000000c');
update profiles set built_in_role = 'project_manager'
 where id in ('28500000-0000-0000-0000-0000000000b3', '28500000-0000-0000-0000-0000000000c3');
delete from built_in_role_capabilities where role_key = 'project_manager' and capability = 'sees_prices';
insert into procurements (id, org_id, title, status, total_value, currency, requested_by_id) values
  ('28500000-0000-0000-0000-0000000000bc', '28500000-0000-0000-0000-00000000000b',
   'Other request', 'Requested', 250, 'USD', '28500000-0000-0000-0000-0000000000b2');
-- Independent reference: the earlier composition read the display rows and the route inputs separately.
create function pg_temp.previous_procurement_rows() returns table (key text, total_value text)
language sql stable security invoker as $$
  with ids as materialized (
    select array_agg(p.id) as value from public.procurements p
    where p.org_id = public.auth_org_id() and p.status = 'Requested'
      and p.requested_by_id is distinct from auth.uid()
  ), routes as materialized (
    select r.* from ids cross join lateral public.get_procurement_approval_routes(ids.value) r
    where cardinality(ids.value) > 0
  ), wanted as materialized (
    select p.id, p.total_value from public.procurements_masked p
    where p.org_id = public.auth_org_id() and p.status = 'Requested'
      and p.requested_by_id is distinct from auth.uid()
  )
  select 'procurement:' || w.id, w.total_value::text from wanted w
  left join routes r on r.procurement_id = w.id
  where r.route is null or r.route = 'flat'
    or (r.route = 'admin' and (public.auth_role() = 'Admin' or exists (
      select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = auth.uid()::text)))
    or (r.route in ('project', 'org') and exists (
      select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = auth.uid()::text));
$$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000c3","role":"authenticated"}';
select is(public.actor_may_see_prices_now(), false, 'The first caller has the expected presentation settings');
select ok(exists(select from public.procurements_masked where id = '28500000-0000-0000-0000-0000000000eb'),
  'The first caller has an eligible source row');
select ok(exists(select from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e
  where e->>'key' = 'procurement:28500000-0000-0000-0000-0000000000eb'), 'Home includes the first caller source row');
select is((select e->'row'->>'total_value' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e
  where e->>'key' = 'procurement:28500000-0000-0000-0000-0000000000eb'), null::text,
  'Home preserves the first caller source value');
select results_eq(
  $actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e
    where e->>'kind' = 'procurement' order by 1$actual$,
  $expected$select 'procurement:' || p.id from public.procurements_masked p where p.status = 'Requested'
    and p.requested_by_id is distinct from auth.uid() order by 1$expected$,
  'Home matches the first caller source rows');
select results_eq(
  $actual$select e->>'key', e->'row'->>'total_value' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e
    where e->>'kind' = 'procurement' order by 1$actual$,
  $expected$select * from pg_temp.previous_procurement_rows() order by 1$expected$,
  'Home matches the previous answer for the first caller');
select ok(not exists(select from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e
  where e->>'key' = 'procurement:28500000-0000-0000-0000-0000000000bc'), 'Home includes only the first caller organization');
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000b3","role":"authenticated"}';
select is(public.actor_may_see_prices_now(), false, 'The second caller has the expected presentation settings');
select ok(exists(select from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e
  where e->>'key' = 'procurement:28500000-0000-0000-0000-0000000000bc'), 'Home includes the second caller source row');
select is((select e->'row'->>'total_value' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e
  where e->>'key' = 'procurement:28500000-0000-0000-0000-0000000000bc'), null::text,
  'Home preserves the second caller source value');
select results_eq(
  $actual$select e->>'key' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e
    where e->>'kind' = 'procurement' order by 1$actual$,
  $expected$select 'procurement:' || p.id from public.procurements_masked p where p.status = 'Requested'
    and p.requested_by_id is distinct from auth.uid() order by 1$expected$,
  'Home matches the second caller source rows');
select results_eq(
  $actual$select e->>'key', e->'row'->>'total_value' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e
    where e->>'kind' = 'procurement' order by 1$actual$,
  $expected$select * from pg_temp.previous_procurement_rows() order by 1$expected$,
  'Home matches the previous answer for the second caller');
select ok(not exists(select from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e
  where e->>'key' = 'procurement:28500000-0000-0000-0000-0000000000eb'), 'Home includes only the second caller organization');
reset role;
select set_config('request.jwt.claims', '{}', true);
update organizations set hide_prices_from_requesters = false
 where id in ('28500000-0000-0000-0000-00000000000b', '28500000-0000-0000-0000-00000000000c');
set local role authenticated;
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000c3","role":"authenticated"}';
select is(public.actor_may_see_prices_now(), true, 'The first caller can read source values in this setting');
select is((select (e->'row'->>'total_value')::numeric from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e
  where e->>'key' = 'procurement:28500000-0000-0000-0000-0000000000eb'), 100::numeric,
  'Home preserves the first caller source row and value in this setting');
select results_eq(
  $actual$select e->>'key', e->'row'->>'total_value' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e
    where e->>'kind' = 'procurement' order by 1$actual$,
  $expected$select * from pg_temp.previous_procurement_rows() order by 1$expected$,
  'Home matches the previous answer for the first caller in this setting');
select ok(not exists(select from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e
  where e->>'key' = 'procurement:28500000-0000-0000-0000-0000000000bc'), 'The first caller retains its organization scope');
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000b3","role":"authenticated"}';
select is(public.actor_may_see_prices_now(), true, 'The second caller can read source values in this setting');
select is((select (e->'row'->>'total_value')::numeric from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e
  where e->>'key' = 'procurement:28500000-0000-0000-0000-0000000000bc'), 250::numeric,
  'Home preserves the second caller source row and value in this setting');
select results_eq(
  $actual$select e->>'key', e->'row'->>'total_value' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e
    where e->>'kind' = 'procurement' order by 1$actual$,
  $expected$select * from pg_temp.previous_procurement_rows() order by 1$expected$,
  'Home matches the previous answer for the second caller in this setting');
select ok(not exists(select from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e
  where e->>'key' = 'procurement:28500000-0000-0000-0000-0000000000eb'), 'The second caller retains its organization scope');
reset role;
select set_config('request.jwt.claims', '{}', true);
update profiles set built_in_role = null
 where id in ('28500000-0000-0000-0000-0000000000b3', '28500000-0000-0000-0000-0000000000c3');
insert into built_in_role_capabilities (role_key, capability) values ('project_manager', 'sees_prices');
delete from procurements where id = '28500000-0000-0000-0000-0000000000bc';

-- Hidden-price full member: the home offers their own queues, with no company money sources.
reset role;
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a1","role":"authenticated"}';
update organizations set hide_prices_from_requesters = true where id = '28500000-0000-0000-0000-00000000000a';
update profiles set built_in_role = 'quantity_surveyor' where id = '28500000-0000-0000-0000-0000000000a5';
-- Give the hidden-price member a real, eligible approval row, so recursive row checks are non-vacuous.
insert into auth.users (id, email) values ('28500000-0000-0000-0000-0000000000a8', 'home-proof-report@example.test');
insert into profiles (id, org_id, role, email, full_name, status, manager_id) values
  ('28500000-0000-0000-0000-0000000000a8','28500000-0000-0000-0000-00000000000a','Engineer','home-proof-report@example.test','Proof report','active','28500000-0000-0000-0000-0000000000a5');
insert into timesheets (id, org_id, user_id, week_start_date, status) values
  ('28500000-0000-0000-0000-0000000000d0','28500000-0000-0000-0000-00000000000a','28500000-0000-0000-0000-0000000000a8','2026-10-12','Submitted');
set local role authenticated;
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a5","role":"authenticated"}';
select is(public.actor_may_see_prices_now(), false, 'fixture is a full member without price right');
select is((public.my_home_needs()->'sources') ?| array['dashboard','salesInvoices','supplierTotals','workOrders','budgetReview','pmBudgetPositions'], false, 'hidden-price member receives no money sources');
select cmp_ok(jsonb_array_length(public.my_home_needs()->'sources'->'approvals'), '>', 0, 'hidden-price recursive checks inspect a nonempty eligible approval population');
select is_empty($sql$select * from pg_temp.non_null_money_paths(public.my_home_needs())$sql$,
  'AC-S21-PRICE full snapshot has no non-null amount/total/value key at any object or array depth');
select is_empty($sql$select * from pg_temp.non_null_money_paths(public.my_home_needs('Engineer', true))$sql$,
  'AC-S21-PRICE queue-only snapshot has no non-null amount/total/value key at any object or array depth');
select throws_ok($sql$select public.my_home_needs('Finance')$sql$, '42501', 'Home role is unavailable', 'presentation parameter cannot select a higher access home');

-- The two site-cash caps precede self-exclusion, exactly as the old client list.
reset role;
insert into imprest_plans (org_id, float_id, month, status, author_id, submitted_at)
select '28500000-0000-0000-0000-00000000000a', '28500000-0000-0000-0000-0000000000f1',
       ('1990-01-01'::date + make_interval(months => g))::date, 'Submitted',
       case when g = 0 then '28500000-0000-0000-0000-0000000000a1'::uuid else '28500000-0000-0000-0000-0000000000a5'::uuid end,
       '1990-01-01'::timestamptz + make_interval(days => g)
  from generate_series(0, 201) g;
insert into imprest_replenishments (org_id, float_id, kind, number, status, amount, requested_by, requested_at)
select '28500000-0000-0000-0000-00000000000a', '28500000-0000-0000-0000-0000000000f1', 'replenishment',
       'CAP-' || g, 'Requested', 1,
       case when g = 0 then '28500000-0000-0000-0000-0000000000a1'::uuid else '28500000-0000-0000-0000-0000000000a5'::uuid end,
       '1990-01-01'::timestamptz + make_interval(days => g)
  from generate_series(0, 201) g;
set local role authenticated;
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is((select count(*) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'key' like 'imprest:plan:%'), 199::bigint, 'plan cap precedes author exclusion');
select is((select count(*) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e where e->>'key' like 'imprest:rep:%'), 199::bigint, 'replenishment cap precedes requester exclusion');

-- AC-S21-004: preserve the sole-member exception; adding a second active member removes it.
reset role;
update work_order_acceptances set prepared_by = '28500000-0000-0000-0000-0000000000a1'
 where id = '28500000-0000-0000-0000-000000000dc1';
update profiles set status = 'disabled'
 where org_id = '28500000-0000-0000-0000-00000000000a' and id <> '28500000-0000-0000-0000-0000000000a1';
set local role authenticated;
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is((public.my_home_needs()->'counts'->>'work_order_acceptance')::int, 1, 'sole Admin preparer sees own BAST');
reset role;
update profiles set status = 'active' where id = '28500000-0000-0000-0000-0000000000a4';
set local role authenticated;
select is(coalesce((public.my_home_needs()->'counts'->>'work_order_acceptance')::int, 0), 0, 'second active member excludes own BAST');
reset role;
update profiles set status = 'disabled' where id = '28500000-0000-0000-0000-0000000000a1';
update work_order_acceptances set prepared_by = '28500000-0000-0000-0000-0000000000a4'
 where id = '28500000-0000-0000-0000-000000000dc1';
set local role authenticated;
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000a4","role":"authenticated"}';
select is((public.my_home_needs()->'counts'->>'work_order_acceptance')::int, 1, 'sole Finance preparer sees own BAST');
reset role;
update profiles set status = 'active' where id = '28500000-0000-0000-0000-0000000000a1';
set local role authenticated;
select is(coalesce((public.my_home_needs()->'counts'->>'work_order_acceptance')::int, 0), 0, 'second active member excludes Finance own BAST');
-- Optional route hints have the same fallback as the old two client adapters.
reset role;
create or replace function public.get_procurement_approval_routes(p_ids uuid[])
returns table (procurement_id uuid, route text, reason text, approvers jsonb,
               request_amount numeric, line_budget numeric, line_used numeric)
language plpgsql stable security invoker as $$ begin raise exception 'test route hint unavailable'; end $$;
create or replace function public.get_expense_claim_approval_routes(p_ids uuid[])
returns table (claim_id uuid, route text, reason text, approvers jsonb,
               request_amount numeric, line_budget numeric, line_used numeric, is_exception boolean)
language plpgsql stable security invoker as $$ begin raise exception 'test route hint unavailable'; end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select is((public.my_home_needs()->'counts'->>'procurement')::int, 5, 'unavailable procurement hints preserve the legacy unrouted population');
select is((public.my_home_needs()->'failed') ? 'procurement', false, 'an optional route hint failure is not a failed procurement list');
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is((public.my_home_needs()->'counts'->>'expense')::int, 199, 'unavailable expense hints preserve the same capped claimant-excluded population');
select is((public.my_home_needs()->'failed') ? 'expense', false, 'an optional route hint failure is not a failed expense list');
-- 3013: a waiting procurement names its project (display identity only); a purchase without one stays null.
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select is((select e->'row'->'project'->>'name' from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e
  where e->>'key' = 'procurement:28500000-0000-0000-0000-0000000000e8'), '2838 C project', 'Org C Admin: the waiting procurement row carries its project name');
select is((select count(*) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e
  where e->>'kind' = 'procurement' and e->'row'->'project' = 'null'::jsonb and e->>'key' = 'procurement:28500000-0000-0000-0000-0000000000eb'), 1::bigint, 'Org C Admin: a purchase with no project carries a null project');
select is((select jsonb_object_keys(e->'row'->'project') from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e
  where e->>'key' = 'procurement:28500000-0000-0000-0000-0000000000e8' order by 1 limit 1), 'code', 'the project object is only name, short_name and code');
select is((select count(*) from (select jsonb_object_keys(e->'row'->'project') from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e
  where e->>'key' = 'procurement:28500000-0000-0000-0000-0000000000e8') k), 3::bigint, 'the project object holds exactly three keys');
set local request.jwt.claims = '{"sub":"28500000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is((select count(*) from jsonb_array_elements(public.my_home_needs()->'sources'->'approvals') e
  where e->'row'->'project'->>'name' = '2838 C project'), 0::bigint, 'Org B Admin never sees org C''s project name');

select * from finish();
rollback;
