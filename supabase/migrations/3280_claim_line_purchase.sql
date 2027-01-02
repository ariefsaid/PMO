-- 3280_claim_line_purchase.sql — a line of an expense claim can name the purchase that it paid, and daily profit counts that spending once.
-- The link is optional. It follows the line: who may write the line may write the link, in the same states of the claim. No new right.
--   The purchase is one of the same organisation and of the project of the claim, and the writer can read it. A wrong one is refused in words.
--   The project of a claim stays while a line names a purchase. The change is refused, so no link is lost without notice.
--   A purchase that a line names cannot be deleted (foreign key).
-- dp_lines_paid_by_purchase holds the daily profit rule, one time. dp_cost_expenses (3290) reads it.
-- Internal function. It filters on p_org and no client role may call it.
-- Test: supabase/tests/3280_claim_line_purchase.test.sql. Rollback: rollback/3280_claim_line_purchase_down.sql.

alter table public.expense_claim_lines add column procurement_id uuid,
  add constraint expense_claim_lines_procurement_fk foreign key (org_id, procurement_id) references public.procurements (org_id, id);
create index expense_claim_lines_procurement_idx on public.expense_claim_lines (org_id, procurement_id) where procurement_id is not null;
comment on column public.expense_claim_lines.procurement_id is 'The purchase that this line paid. Daily profit then counts the spending once. Null: the line paid no purchase of the app.';
grant insert (procurement_id), update (procurement_id) on public.expense_claim_lines to authenticated;

-- ── the guards ──────────────────────────────────────────────────────────────────────────────────────
-- Runs as the writer, after the organisation is stamped. The masked view gives the rows that the writer can read, also when prices are hidden.
create function public.check_expense_line_purchase() returns trigger
  language plpgsql set search_path = public, pg_temp as $$
declare v_found boolean; v_purchase_project uuid; v_claim_project uuid;
begin
  if new.procurement_id is null or (tg_op = 'UPDATE' and new.procurement_id is not distinct from old.procurement_id and new.claim_id = old.claim_id) then
    return new;
  end if;
  select c.project_id into v_claim_project from public.expense_claims c where c.id = new.claim_id and c.org_id = new.org_id;
  -- A claim that is hidden from the writer: the write rule of the table refuses the line.
  if not found then return new; end if;
  if public.actor_bypasses_rls() then
    select true, p.project_id into v_found, v_purchase_project from public.procurements p where p.id = new.procurement_id and p.org_id = new.org_id;
  else
    select true, p.project_id into v_found, v_purchase_project from public.procurements_masked p where p.id = new.procurement_id and p.org_id = new.org_id;  -- mut:clp_read
  end if;
  if v_found is not true then
    raise exception 'EXPL_PURCHASE_NOT_FOUND: this purchase does not exist, or you cannot open it' using errcode = '23514';
  end if;
  if v_claim_project is null or v_purchase_project is distinct from v_claim_project then  -- mut:clp_project
    raise exception 'EXPL_PURCHASE_PROJECT: choose a purchase of the project of this claim' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.check_expense_line_purchase() from public, anon, authenticated;
create trigger expense_claim_lines_zz_check_purchase before insert or update of procurement_id, claim_id on public.expense_claim_lines
  for each row execute function public.check_expense_line_purchase();

-- The edit of a line locks its claim (lock_expense_claim_line_edit), so a new link and a change of the project wait for each other.
create function public.check_expense_claim_project_purchases() returns trigger
  language plpgsql set search_path = public, pg_temp as $$
begin
  if new.project_id is distinct from old.project_id
     and exists (select 1 from public.expense_claim_lines l where l.claim_id = new.id and l.org_id = new.org_id and l.procurement_id is not null) then  -- mut:clp_claim_project
    raise exception 'EXPL_CLAIM_PROJECT: a line of this claim names a purchase of the current project; remove the purchase from the line before you change the project' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.check_expense_claim_project_purchases() from public, anon, authenticated;
create trigger expense_claims_zz_zcheck_purchases before update of project_id on public.expense_claims
  for each row execute function public.check_expense_claim_project_purchases();

-- ── the capture function takes the optional purchase of the first line ──────────────────────────────
-- drops: create_expense_capture(uuid,uuid,jsonb,jsonb) | "or (p_first_line - array['expenseDate','expenseType','description','amount']) <> '{}'::jsonb" | the same line, with the purchase of the first line
-- drops: create_expense_capture(uuid,uuid,jsonb,jsonb) | "or jsonb_typeof(p_first_line->'amount') <> 'number' then" | the same line, with the purchase of the first line
-- drops: create_expense_capture(uuid,uuid,jsonb,jsonb) | "or v_line.amount is distinct from v_line_amount then" | the same line, with the purchase of the first line
-- drops: create_expense_capture(uuid,uuid,jsonb,jsonb) | "insert into public.expense_claim_lines (id, claim_id, expense_date, expense_type, description, amount)" | the same line, with the purchase of the first line
-- drops: create_expense_capture(uuid,uuid,jsonb,jsonb) | "values (p_line_id, p_claim_id, v_line_date, v_line_type, v_line_description, v_line_amount);" | the same line, with the purchase of the first line
-- drops: create_expense_capture(uuid,uuid,jsonb,jsonb) | "if v_claim.org_id is distinct from public.auth_org_id()" | the same test, with the caller read once per statement.
-- drops: create_expense_capture(uuid,uuid,jsonb,jsonb) | "or v_claim.claimant_id is distinct from auth.uid()" | the same test, with the caller read once per statement.
create or replace function public.create_expense_capture(
  p_claim_id uuid,
  p_line_id uuid,
  p_header jsonb,
  p_first_line jsonb default null
) returns uuid
  language plpgsql
  security invoker
  set search_path = public, pg_temp
as $$
declare
  v_org_id uuid;
  v_title text;
  v_purpose text;
  v_project_id uuid;
  v_budget_category public.budget_category;
  v_advance_id uuid;
  v_line_date date;
  v_line_type public.expense_type;
  v_line_description text;
  v_line_amount numeric;
  v_line_purchase uuid;
  v_claim public.expense_claims%rowtype;
  v_line public.expense_claim_lines%rowtype;
  v_inserted integer;
begin
  if auth.uid() is null or public.auth_org_id() is null or not public.is_active_member() then
    raise exception 'active organization membership is required' using errcode = '42501';
  end if;
  if p_claim_id is null then
    raise exception 'stable claim ID is required' using errcode = '22023';
  end if;
  if p_header is null or jsonb_typeof(p_header) <> 'object'
     or (p_header - array['title','purpose','projectId','budgetCategory','advanceId']) <> '{}'::jsonb
     or not (p_header ? 'title')
     or jsonb_typeof(p_header->'title') <> 'string' then
    raise exception 'claim header keys are invalid' using errcode = '22023';
  end if;

  v_title := btrim(p_header->>'title');
  if v_title = '' then
    raise exception 'claim title is required' using errcode = '22023';
  end if;
  if p_header ? 'purpose' and jsonb_typeof(p_header->'purpose') not in ('string','null') then
    raise exception 'claim purpose must be text or null' using errcode = '22023';
  end if;
  v_purpose := nullif(btrim(p_header->>'purpose'), '');

  if p_header ? 'projectId' and jsonb_typeof(p_header->'projectId') not in ('string','null') then
    raise exception 'claim project ID must be text or null' using errcode = '22023';
  end if;
  v_project_id := nullif(p_header->>'projectId', '')::uuid;
  if p_header ? 'budgetCategory' and jsonb_typeof(p_header->'budgetCategory') not in ('string','null') then
    raise exception 'claim budget category must be text or null' using errcode = '22023';
  end if;
  v_budget_category := nullif(p_header->>'budgetCategory', '')::public.budget_category;
  if p_header ? 'advanceId' and jsonb_typeof(p_header->'advanceId') not in ('string','null') then
    raise exception 'claim advance ID must be text or null' using errcode = '22023';
  end if;
  v_advance_id := nullif(p_header->>'advanceId', '')::uuid;

  if p_first_line is null or jsonb_typeof(p_first_line) = 'null' then
    if p_line_id is not null then
      raise exception 'line ID must be null when no first line is supplied' using errcode = '22023';
    end if;
  else
    if p_line_id is null or jsonb_typeof(p_first_line) <> 'object'
       or (p_first_line - array['expenseDate','expenseType','description','amount','procurementId']) <> '{}'::jsonb
       or not (p_first_line ?& array['expenseDate','expenseType','description','amount'])
       or jsonb_typeof(p_first_line->'expenseDate') <> 'string'
       or jsonb_typeof(p_first_line->'expenseType') <> 'string'
       or jsonb_typeof(p_first_line->'description') <> 'string'
       or jsonb_typeof(p_first_line->'amount') <> 'number'
       or coalesce(jsonb_typeof(p_first_line->'procurementId'), 'null') not in ('string','null') then
      raise exception 'first expense line keys are invalid' using errcode = '22023';
    end if;
    v_line_date := (p_first_line->>'expenseDate')::date;
    v_line_type := (p_first_line->>'expenseType')::public.expense_type;
    v_line_description := p_first_line->>'description';
    v_line_amount := (p_first_line->>'amount')::numeric;
    v_line_purchase := nullif(p_first_line->>'procurementId', '')::uuid;
    if v_line_amount <> round(v_line_amount, 2) then
      raise exception 'expense amount must have at most two decimal places' using errcode = '22023';
    end if;
  end if;

  -- Serializes replay of one stable claim ID. A foreign collision remains hidden by RLS and is refused below.
  perform pg_advisory_xact_lock(hashtextextended('expense-capture:' || p_claim_id::text, 0));
  select * into v_claim from public.expense_claims where id = p_claim_id for update;
  if found then
    if v_claim.org_id is distinct from (select public.auth_org_id())
       or v_claim.claimant_id is distinct from (select auth.uid())
       or v_claim.kind is distinct from 'claim'::public.expense_kind
       or v_claim.status is distinct from 'Draft'::public.expense_claim_status then
      raise exception 'saved claim intent cannot be reused' using errcode = '42501';
    end if;
    if v_claim.title is distinct from v_title
       or v_claim.purpose is distinct from v_purpose
       or v_claim.project_id is distinct from v_project_id
       or v_claim.budget_category is distinct from v_budget_category
       or v_claim.advance_id is distinct from v_advance_id then
      raise exception 'saved claim intent conflicts with this retry' using errcode = '55000';
    end if;

    if p_first_line is null or jsonb_typeof(p_first_line) = 'null' then
      if exists (select 1 from public.expense_claim_lines where claim_id = p_claim_id) then
        raise exception 'saved claim intent conflicts with this retry' using errcode = '55000';
      end if;
    else
      select * into v_line from public.expense_claim_lines where id = p_line_id for update;
      if found then
        if v_line.claim_id is distinct from p_claim_id
           or v_line.expense_date is distinct from v_line_date
           or v_line.expense_type is distinct from v_line_type
           or v_line.description is distinct from v_line_description
           or v_line.amount is distinct from v_line_amount
           or v_line.procurement_id is distinct from v_line_purchase then  -- mut:clp_replay
          raise exception 'saved line intent conflicts with this retry' using errcode = '55000';
        end if;
      else
        if exists (select 1 from public.expense_claim_lines where claim_id = p_claim_id) then
          raise exception 'saved line intent conflicts with this retry' using errcode = '55000';
        end if;
        raise exception 'saved claim intent conflicts with this retry' using errcode = '55000';
      end if;
    end if;
    return p_claim_id;
  end if;

  insert into public.expense_claims (id, kind, title, purpose, project_id, budget_category, advance_id)
  values (p_claim_id, 'claim', v_title, v_purpose, v_project_id, v_budget_category, v_advance_id)
  on conflict (id) do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted <> 1 then
    raise exception 'saved claim intent cannot be reused' using errcode = '42501';
  end if;

  if p_first_line is not null then
    insert into public.expense_claim_lines (id, claim_id, expense_date, expense_type, description, amount, procurement_id)
    values (p_line_id, p_claim_id, v_line_date, v_line_type, v_line_description, v_line_amount, v_line_purchase);
  end if;
  return p_claim_id;
end;
$$;

revoke all on function public.create_expense_capture(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.create_expense_capture(uuid, uuid, jsonb, jsonb) to authenticated;

-- ── daily profit: the lines whose purchase carries the spending ─────────────────────────────────────
-- Returns the claim lines of these projects and days whose purchase has a cost that counts in any cost group on any day up to today.
-- Such a line adds nothing, also while its claim waits. Any other line counts on its expense date.
-- Which purchase has a counted cost is the rule of 3285, 3286, 3288 and 3289, read for a set of purchases. Only an amount in the currency of the
-- purchase, the project and the organisation counts, so a mark or an amount in another currency gives no counted cost:
--   goods        a receipt or a bill with an amount, or a payment when nothing was received
--   stock        the first posted issue of the same item after the receipt, for the same project or out of the same warehouse
--   fuel         under a stock price the goods rule. Under a price per litre a bill with its days, or the priced litres of the project
--   rental       a live bill on a day that it covers, when a project carries the machine on that day
--   certificate  its live bill, or the validated work of the vendor, which carries every purchase of that subcontract
-- The body names functions of 3285 and 3288. They are resolved at the call.
create function public.dp_lines_paid_by_purchase(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof uuid
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_today date := public.org_today(p_org);
  v_currency text; v_price boolean; v_fuel uuid[]; v_ids uuid[]; v_projects uuid[]; v_assets uuid[]; v_from date; v_done uuid[] := '{}';
begin
  select array_agg(distinct p.id), array_agg(distinct p.project_id) into v_ids, v_projects
    from public.expense_claims c join public.expense_claim_lines l on l.claim_id = c.id and l.org_id = p_org and l.expense_date between p_from and p_to
    join public.procurements p on p.id = l.procurement_id and p.org_id = p_org
   where c.org_id = p_org and c.project_id = any (p_projects) and c.kind = 'claim' and c.status in ('Approved', 'Paid', 'Submitted');
  if v_ids is null then return; end if;
  select o.default_currency, coalesce(s.fuel_method = 'price', false), coalesce(s.fuel_item_ids, '{}') into v_currency, v_price, v_fuel
    from public.organizations o left join public.daily_profit_settings s on s.org_id = o.id where o.id = p_org;

  -- goods, stock, certificates and subcontracts
  with buy as materialized (
    select p.id, p.project_id, p.vendor_id, p.is_subcontract, p.currency = v_currency as own, public.org_date(p_org, p.created_at) as made_on, coalesce(t.is_rental, false) as is_rental
      from public.procurements p join public.projects j on j.id = p.project_id and j.org_id = p_org and j.currency = v_currency  -- mut:dp_line_currency
      left join public.purchase_types t on t.id = p.purchase_type_id and t.org_id = p_org
     where p.org_id = p_org and p.id = any (v_ids) and p.origin is distinct from 'erp_link'
  ), bill as materialized (
    select b.* from public.dp_bills(p_org, v_projects) b where b.procurement_id = any (v_ids)
  ), receipt as materialized (
    select r.id, r.procurement_id, r.status = 'Complete' as complete, coalesce(r.receipt_date, public.org_date(p_org, r.created_at)) as day,
           exists (select 1 from public.procurement_receipt_lines l where l.receipt_id = r.id and l.org_id = p_org) as lined
      from public.procurement_receipts r where r.org_id = p_org and r.procurement_id = any (v_ids) and coalesce(r.erp_docstatus, 1) <> 2 and r.erp_cancelled_at is null
  ), payment as materialized (
    select y.procurement_id, y.invoice_id, y.currency, y.amount, coalesce(y.date, public.org_date(p_org, y.created_at)) as day
      from public.payments y where y.org_id = p_org and y.procurement_id = any (v_ids) and y.status = 'Paid' and coalesce(y.erp_docstatus, 1) <> 2 and y.erp_cancelled_at is null
  ), bill_sum as (
    select b.procurement_id, sum(b.pre_tax) filter (where not b.is_foreign) as pre_tax, bool_or(b.is_foreign) as has_foreign,
           bool_or(b.certificate_id is not null) as certified, bool_or(b.has_machine_days) as machine_days, bool_or(b.has_fuel_days) as fuel_days,
           bool_and(exists (select 1 from public.procurement_bill_match_lines m where m.invoice_id = b.invoice_id and m.org_id = p_org)) filter (where not b.is_foreign) as matched
      from bill b group by 1
  ), kind as materialized (
    select buy.*, s.pre_tax, coalesce(s.has_foreign, false) as has_foreign, coalesce(s.matched, false) as matched, buy.is_subcontract or coalesce(s.certified, false) as is_work,
           coalesce(s.machine_days, false) or (coalesce(s.fuel_days, false) and v_price) as by_days, q.first_day, q.has_receipt, q.lined, q.complete,
           exists (select 1 from public.stock_documents d where d.org_id = p_org and d.procurement_id = buy.id and d.kind = 'receive' and d.status = 'Posted') as into_stock
      from buy left join bill_sum s on s.procurement_id = buy.id
      cross join lateral (select min(r.day) as first_day, count(*) > 0 as has_receipt, coalesce(bool_or(r.lined), false) as lined, coalesce(bool_or(r.complete), false) as complete
                            from receipt r where r.procurement_id = buy.id) q
  ), came as materialized (   -- what came of each item up to today. Complete receipts without lines bring the whole order on the last complete day
    select k.id as buy_id, i.id as item_id, coalesce(i.rate, 0) as rate, coalesce(i.stock_item_id = any (v_fuel), false) as is_fuel, sum(l.quantity) as total,
           coalesce(sum(l.quantity) filter (where r.day <= v_today), 0) as quantity
      from kind k join receipt r on r.procurement_id = k.id join public.procurement_receipt_lines l on l.receipt_id = r.id and l.org_id = p_org
      join public.procurement_items i on i.id = l.item_id and i.org_id = p_org where k.lined group by 1, 2, 3, 4
    union all
    select k.id, i.id, coalesce(i.rate, 0), coalesce(i.stock_item_id = any (v_fuel), false), coalesce(i.quantity, 0), case when d.day <= v_today then coalesce(i.quantity, 0) else 0 end
      from kind k join public.procurement_items i on i.procurement_id = k.id and i.org_id = p_org
      cross join lateral (select max(r.day) as day from receipt r where r.procurement_id = k.id and r.complete) d where k.complete and not k.lined
  ), fuel_only as (           -- under a price per litre the litres carry a purchase of fuel items alone
    select i.procurement_id as id from public.procurement_items i
     where v_price and i.org_id = p_org and i.procurement_id = any (v_ids) group by 1 having bool_and(coalesce(i.stock_item_id = any (v_fuel), false))
  ), matched as (             -- the billed quantity of each item
    select m.item_id, sum(m.quantity) as quantity, min(b.bill_day) as bill_day from bill b join public.procurement_bill_match_lines m on m.invoice_id = b.invoice_id and m.org_id = p_org
     where not b.is_foreign and b.pre_tax <> 0 and m.quantity > 0 group by 1
  ), goods as (
    select k.id from kind k
     where not k.is_work and not k.is_rental and not k.into_stock and not k.by_days and not exists (select 1 from fuel_only f where f.id = k.id) and (
       -- nothing received: a payment, before tax
       (not k.has_receipt and exists (select 1 from payment y left join bill b on b.invoice_id = y.invoice_id and not b.is_foreign
          where y.procurement_id = k.id and y.day <= v_today and y.currency = v_currency and y.amount <> 0 and case when b.invoice_id is not null then b.pre_tax <> 0 when k.pre_tax is null then not k.has_foreign else k.pre_tax <> 0 end))
       -- what came and is on no bill, at the order price
       or (k.own and (k.pre_tax is null or k.matched) and exists (select 1 from came c left join matched m on m.item_id = c.item_id
          where c.buy_id = k.id and c.quantity > 0 and c.rate > 0 and c.total > coalesce(m.quantity, 0)))
       -- a bill: on what came, else on its own day
       or (k.own and k.pre_tax <> 0 and k.has_receipt and case when k.matched and (k.lined or k.complete)
             then exists (select 1 from matched m join public.procurement_items i on i.id = m.item_id and i.procurement_id = k.id and i.org_id = p_org left join came c on c.item_id = m.item_id
                           where c.quantity > 0 or (m.bill_day <= v_today and m.quantity > coalesce(c.total, 0)))
             when k.lined or k.complete then exists (select 1 from came c where c.buy_id = k.id and c.quantity > 0) else k.first_day <= v_today end)
       -- a bill in another currency than its purchase, and in the currency of the organisation
       or exists (select 1 from bill b where b.procurement_id = k.id and b.is_foreign and b.currency = v_currency and b.pre_tax <> 0 and coalesce(k.first_day, b.payment_day) <= v_today))
  ), stock as (               -- an issue or a count of the same item since the receipt  -- mut:dp_line_stock
    select distinct k.id from kind k join public.stock_documents d on d.org_id = p_org and d.procurement_id = k.id and d.kind = 'receive' and d.status = 'Posted'
      join public.stock_ledger l on l.document_id = d.id and l.org_id = p_org and not (v_price and l.item_id = any (v_fuel))
      join public.stock_ledger u on u.org_id = p_org and u.item_id = l.item_id and u.value_delta < 0 and u.occurred_on between d.occurred_on and v_today
      join public.stock_documents x on x.id = u.document_id and x.org_id = p_org and x.status = 'Posted' and x.kind in ('issue', 'count')
      left join public.work_orders wo on wo.id = x.work_order_id and wo.org_id = p_org
      join public.projects j on j.id = case when x.kind = 'count' then wo.project_id else x.project_id end and j.org_id = p_org and j.currency = v_currency
     where not k.is_work and not k.is_rental and not k.by_days and (j.id = k.project_id or u.warehouse_id = l.warehouse_id)
  ), litres as (              -- mut:dp_line_litres
    select k.id from kind k join fuel_only f on f.id = k.id
     where not k.is_work and not k.by_days and exists (
       select 1 from public.equipment_usage_entries e
         join lateral (select f.price_per_litre, f.currency from public.fuel_prices f where f.org_id = p_org and f.archived_at is null and f.starts_on <= e.work_date order by f.starts_on desc limit 1) q on q.currency = v_currency
        where e.org_id = p_org and e.project_id = k.project_id and e.status = 'Approved' and e.archived_at is null and e.fuel_litres * q.price_per_litre > 0
          and e.work_date between least(k.first_day, (select min(y.day) from payment y where y.procurement_id = k.id), k.made_on) and v_today)
  ), vendor_work as materialized (
    select distinct w.project_id, w.vendor_id from public.dp_vendor_work(p_org, (select array_agg(distinct k.project_id) from kind k where k.is_work), '-infinity', v_today) w where w.validated and w.amount > 0
  ), certificate as materialized (
    select w.certificate_id, min(w.work_date) as day from public.dp_certificate_work(p_org, (select array_agg(distinct b.certificate_id) from bill b where b.certificate_id is not null)) w group by 1
  ), work as (
    select k.id from kind k
     where k.is_work and ((k.is_subcontract and exists (select 1 from vendor_work w where w.project_id = k.project_id and w.vendor_id = k.vendor_id))
       or exists (select 1 from bill b left join certificate c on c.certificate_id = b.certificate_id
                   where b.procurement_id = k.id and b.currency = v_currency and b.pre_tax <> 0 and coalesce(c.day, b.payment_day) <= v_today and not (c.day is null and (b.has_machine_days or b.has_fuel_days))))
  )
  select coalesce(array_agg(x.id), '{}') into v_done from (select g.id from goods g union select s.id from stock s union select l.id from litres l union select w.id from work w) x;

  -- bills that name the days of machines or of fuel, whatever the kind of the purchase
  select array_agg(distinct s.asset_id), min(s.from_day) into v_assets, v_from from (
    select c.asset_id, c.cover_from as from_day from public.dp_bill_covers c join public.procurement_invoices i on i.id = c.invoice_id and i.procurement_id = any (v_ids) where c.org_id = p_org and c.asset_id is not null
    union all select h.asset_id, h.period_from from public.hourly_rental_checks h join public.procurement_invoices i on i.id = h.invoice_id and i.procurement_id = any (v_ids) where h.org_id = p_org) s;
  with live as materialized (
    select b.* from public.dp_live_bills(p_org, array(select i.id from public.procurement_invoices i where i.org_id = p_org and i.procurement_id = any (v_ids) and i.procurement_id <> all (v_done))) b
     where b.currency = v_currency and b.pre_tax <> 0
  ), covered as (
    select b.procurement_id, c.asset_id, c.cover_from as from_day, c.cover_to as to_day from live b join public.dp_bill_covers c on c.invoice_id = b.invoice_id and c.org_id = p_org and c.asset_id is not null
    union all select b.procurement_id, h.asset_id, h.period_from, h.period_to from live b join public.hourly_rental_checks h on h.invoice_id = b.invoice_id and h.org_id = p_org
  ), carried as materialized (   -- the days on which a project in the currency of the organisation carries the machine
    select e.asset_id, e.work_date as day from public.equipment_usage_entries e join public.projects j on j.id = e.project_id and j.org_id = p_org and j.currency = v_currency
     where e.org_id = p_org and e.asset_id = any (v_assets) and e.work_date between v_from and v_today and e.status = 'Approved' and e.archived_at is null and e.quantity > 0
    union select d.asset_id, d.day from public.dp_machine_days(p_org, v_assets, v_from, v_today) d join public.projects j on j.id = d.home_project_id and j.org_id = p_org and j.currency = v_currency
     where v_from <= v_today
       and not exists (select 1 from public.equipment_usage_entries e where e.org_id = p_org and e.asset_id = d.asset_id and e.work_date = d.day and e.status = 'Approved' and e.archived_at is null and e.quantity > 0)
  )
  select v_done || coalesce(array_agg(x.id), '{}') into v_done from (
    select v.procurement_id as id from covered v join carried c on c.asset_id = v.asset_id and c.day between v.from_day and v.to_day  -- mut:dp_line_rental_place
    union
    select b.procurement_id from live b join public.dp_bill_covers c on c.invoice_id = b.invoice_id and c.org_id = p_org and c.group_key = 'fuel' and c.cover_from <= v_today
      join public.procurements p on p.id = b.procurement_id and p.org_id = p_org join public.projects j on j.id = p.project_id and j.org_id = p_org and j.currency = v_currency where v_price) x;

  return query
  select l.id from public.expense_claims c join public.expense_claim_lines l on l.claim_id = c.id and l.org_id = p_org and l.expense_date between p_from and p_to
   where c.org_id = p_org and c.project_id = any (p_projects) and c.kind = 'claim' and l.procurement_id = any (v_done);
end $$;
comment on function public.dp_lines_paid_by_purchase(uuid, uuid[], date, date) is 'The claim lines that add nothing to daily profit, because the purchase that they name has a counted cost on any day up to today.';
revoke all on function public.dp_lines_paid_by_purchase(uuid, uuid[], date, date) from public, anon, authenticated;
grant execute on function public.dp_lines_paid_by_purchase(uuid, uuid[], date, date) to service_role;
