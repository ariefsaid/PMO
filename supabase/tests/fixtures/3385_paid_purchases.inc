-- 3385_paid_purchases.inc: after 322x_labour_seed.inc and 332x_cost_steps.inc, one purchase for each way in which the paid amount is worked out.
-- v1 to v7, vb and vc are on c1, with a known amount. v8, v9 and va are on c2, where the amount of two of them is unknown. Every name and amount is made up.
-- w: the last part of the id of the work order, or null. tax: the treatment. pc and ic: the currency of the payment and of the invoice. ok: the payment stands.
set local session_replication_role = replica;
create temp table paid_case (k text, p text, w text, origin text, billed numeric, treatment text, tax numeric, withheld numeric, ic text, paid numeric, pc text, ok boolean, expected numeric);
insert into paid_case values
  ('1', 'c1', null, null,       null, null,             0,      0, null,  400000.40, 'IDR', true, 400000.40),   -- no invoice
  ('2', 'c1', 'e1', null,  1110000.00, 'inclusive', 110000,     0, 'IDR', 555000.00, 'IDR', true, 500000.00),   -- tax inside the amount
  ('3', 'c1', 'e2', null,  1000000.00, 'exclusive', 110000,     0, 'IDR', 333333.33, 'IDR', true, 300300.30),   -- tax on top of the amount
  ('4', 'c1', 'e1', null,  1000000.00, 'exclusive', 110000, 20000, 'IDR', 1090000.00, 'IDR', true, 1000000.00), -- a part withheld
  ('5', 'c1', 'e1', null,   700000.00, 'exclusive',      0,     0, 'IDR', 700000.00, 'IDR', false, null),        -- the payment is cancelled: no row
  ('6', 'c1', 'e1', 'erp_link',  880000.00, 'exclusive',      0,     0, 'IDR', 880000.00, 'IDR', true, 880000.00),   -- from the ledger: paid, and not in the spending
  ('7', 'c1', null, null,   500000.00, 'exclusive',      0,     0, 'USD',      0.00, 'IDR', true, 0),            -- nothing paid: zero, whatever the invoice says
  ('8', 'c2', 'e5', null,   600000.00, 'exclusive',      0,     0, 'USD', 600000.00, 'IDR', true, null),         -- the invoice is in another currency
  ('9', 'c2', 'e5', null,   650000.00, 'exclusive',      0,     0, 'IDR',      null, 'IDR', true, null),         -- the amount of the payment is unknown
  ('a', 'c2', 'e5', null,        null, 'exclusive',      0,     0, 'IDR', 120000.00, 'IDR', true, 120000.00),   -- the amount of the invoice is unknown: as without an invoice
  ('b', 'c1', null, null,     -500.00, 'exclusive',      0,     0, 'IDR',   9000.00, 'IDR', true, 9000.00),      -- nothing to pay on the invoice: the payment whole
  ('c', 'c1', null, null,   200000.00, 'exclusive',  22000,     0, 'IDR', 222000.00, 'IDR', true, 200000.00);   -- the payment does not name its invoice
insert into procurements (id, org_id, code, title, status, total_value, approved_total_value, project_id, currency, budget_category, requested_by_id, work_order_id, vendor_id, origin)
  select pg_temp.lid('e0' || k), pg_temp.lid('a'), 'V' || k, 'Paid case ' || k, 'Paid', 1000, 1000, pg_temp.lid(p), 'IDR', (case when p = 'c1' then 'Materials' else 'Equipment' end)::budget_category,
         pg_temp.lid('a6'), case when w is not null then pg_temp.lid(w) end, pg_temp.lid('c9'), origin from paid_case;
insert into procurement_invoices (id, org_id, procurement_id, vi_number, invoice_date, status, amount, tax_treatment, tax_amount, withheld_amount, currency, work_order_id)
  select pg_temp.lid('e1' || k), pg_temp.lid('a'), pg_temp.lid('e0' || k), 'VI-V' || k, '2026-10-08', 'Paid', billed, treatment, tax, withheld, ic, case when w is not null then pg_temp.lid(w) end
    from paid_case where treatment is not null order by k desc;   -- stored from the last id to the first, so that the order of the table is not the order of the ids
-- a cancelled invoice beside the good one of v2, which does not count
insert into procurement_invoices (id, org_id, procurement_id, vi_number, invoice_date, status, amount, tax_treatment, tax_amount, currency, erp_docstatus, erp_cancelled_at)
  values (pg_temp.lid('e1e'), pg_temp.lid('a'), pg_temp.lid('e02'), 'VI-V2X', '2026-10-09', 'Paid', 99999999, 'exclusive', 0, 'USD', 2, now());
insert into payments (id, org_id, procurement_id, invoice_id, pay_number, date, status, amount, currency, erp_docstatus, erp_cancelled_at)
  select pg_temp.lid('e2' || k), pg_temp.lid('a'), pg_temp.lid('e0' || k), case when treatment is not null and k <> 'c' then pg_temp.lid('e1' || k) end, 'PAY-V' || k, '2026-10-20', 'Paid', paid, pc,
         case when not ok then 2 end, case when not ok then now() end from paid_case;
-- a cancelled and a planned payment beside the good one of v3, which do not count
insert into payments (id, org_id, procurement_id, invoice_id, pay_number, date, status, amount, currency, erp_docstatus, erp_cancelled_at) values
  (pg_temp.lid('e2e'), pg_temp.lid('a'), pg_temp.lid('e03'), pg_temp.lid('e13'), 'PAY-V3X', '2026-12-01', 'Paid', 77777, 'USD', 2, now()),
  (pg_temp.lid('e2f'), pg_temp.lid('a'), pg_temp.lid('e03'), pg_temp.lid('e13'), 'PAY-V3Y', '2026-12-02', 'Scheduled', 77777, 'USD', null, null);
set local session_replication_role = origin;
