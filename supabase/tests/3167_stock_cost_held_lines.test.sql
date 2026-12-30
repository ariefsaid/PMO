-- #2340 A product with neither a category nor an expense account holds only its own cost lines. A held line is never lost, never booked
-- twice, and the stock check cannot read "matches" while one is held.
begin;
create extension if not exists pgtap;
select plan(44);

insert into organizations (id, name, default_currency, default_timezone) values
  ('31670000-0000-0000-0000-000000000001', 'Held Org',   'IDR', 'UTC'),
  ('31670000-0000-0000-0000-000000000002', 'Held Other', 'IDR', 'UTC');
insert into auth.users (id, email) values
  ('31670000-0000-0000-0000-0000000000a1', 'held-admin@example.com'),
  ('31670000-0000-0000-0000-0000000000a2', 'held-finance@example.com'),
  ('31670000-0000-0000-0000-0000000000a3', 'held-exec@example.com'),
  ('31670000-0000-0000-0000-0000000000a4', 'held-pm@example.com'),
  ('31670000-0000-0000-0000-0000000000b1', 'held-other@example.com');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31670000-0000-0000-0000-0000000000a1', '31670000-0000-0000-0000-000000000001', 'Held Admin',   'held-admin@example.com',   'Admin', 'active'),
  ('31670000-0000-0000-0000-0000000000a2', '31670000-0000-0000-0000-000000000001', 'Held Finance', 'held-finance@example.com', 'Finance', 'active'),
  ('31670000-0000-0000-0000-0000000000a3', '31670000-0000-0000-0000-000000000001', 'Held Exec',    'held-exec@example.com',    'Executive', 'active'),
  ('31670000-0000-0000-0000-0000000000a4', '31670000-0000-0000-0000-000000000001', 'Held PM',      'held-pm@example.com',      'Project Manager', 'active'),
  ('31670000-0000-0000-0000-0000000000b1', '31670000-0000-0000-0000-000000000002', 'Held Other',   'held-other@example.com',   'Admin', 'active');
insert into projects (id, org_id, code, name, status) values
  ('31670000-0000-0000-0000-0000000000c1', '31670000-0000-0000-0000-000000000001', 'HL-1', 'Held Project', 'Ongoing Project');
insert into external_domain_ownership (org_id, external_tier, domain, created_at) values
  ('31670000-0000-0000-0000-000000000001', 'odoo', 'inventory', now() - interval '30 days'),
  ('31670000-0000-0000-0000-000000000002', 'odoo', 'inventory', now() - interval '30 days');
insert into external_org_bindings (org_id, external_tier, site_url, secret_ref, status, config, activated_at) values
  ('31670000-0000-0000-0000-000000000001', 'odoo', 'fixture', 'fixture', 'active', '{"odoo_company_id":42}', now()),
  ('31670000-0000-0000-0000-000000000002', 'odoo', 'fixture', 'fixture', 'active', '{"odoo_company_id":43}', now());

create function public.hl_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function public.hl_row(p_line bigint, p_debit numeric, p_write text default '2026-11-15 08:00:00') returns jsonb language sql as $$
  select jsonb_build_object('analytic_line_id', p_line, 'company_id', 42, 'analytic_account_id', '600', 'picking_ref', 'WH/OUT/1', 'odoo_picking_id', 1,
    'odoo_return_of', null, 'odoo_product_id', 77, 'unit_amount', 1, 'debit', p_debit, 'credit', 0, 'account', '5100', 'posting_date', current_date,
    'fiscal_year', '2026', 'source_write_date', p_write) $$;
create function public.hl_held(p_line bigint, p_product bigint, p_name text, p_write text default '2026-11-15 08:00:00', p_company int default 42,
                               p_posting date default current_date) returns jsonb language sql as $$
  select jsonb_build_object('analytic_line_id', p_line, 'company_id', p_company, 'odoo_product_id', p_product, 'product_name', p_name,
    'posting_date', p_posting, 'source_write_date', p_write) $$;
create function public.hl_apply(p_rows jsonb, p_held jsonb, p_cursor text default 'c1') returns integer language plpgsql as $$
declare v int;
begin
  execute 'set local role service_role';
  v := public.apply_odoo_stock_cost_page_with_held('31670000-0000-0000-0000-000000000001', p_rows, p_held, p_cursor);
  execute 'reset role';
  return v;
end $$;
create function public.hl_check(p_status text, p_reason text default null) returns void language plpgsql as $$
begin
  execute 'set local role service_role';
  perform public.record_odoo_stock_cost_check('31670000-0000-0000-0000-000000000001', now(), '[]', p_status, p_reason);
  execute 'reset role';
end $$;
create function public.hl_last_check() returns text language sql as $$
  select status from public.odoo_stock_cost_checks where org_id = '31670000-0000-0000-0000-000000000001' order by checked_at desc, id desc limit 1 $$;

-- Access: written only through the feed's definer functions; Admin, Finance and Executive read their own organisation's names.
select is((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.odoo_stock_cost_held_lines'::regclass), true, 'row security is on and forced');
select ok(has_table_privilege('service_role', 'public.odoo_stock_cost_held_lines', 'select')
      and has_table_privilege('authenticated', 'public.odoo_stock_cost_held_lines', 'select')
      and not has_table_privilege('anon', 'public.odoo_stock_cost_held_lines', 'select')
      and not exists (select 1 from information_schema.role_table_grants g where g.table_schema = 'public' and g.table_name = 'odoo_stock_cost_held_lines'
                         and g.grantee in ('anon','authenticated','service_role') and g.privilege_type <> 'SELECT'), 'no client role, the service role included, writes the table');
select ok(has_function_privilege('service_role', 'public.apply_odoo_stock_cost_page_with_held(uuid,jsonb,jsonb,text)', 'execute')
      and not has_function_privilege('authenticated', 'public.apply_odoo_stock_cost_page_with_held(uuid,jsonb,jsonb,text)', 'execute')
      and not has_function_privilege('anon', 'public.apply_odoo_stock_cost_page_with_held(uuid,jsonb,jsonb,text)', 'execute'), 'only the service role applies a page');
select public.hl_as('31670000-0000-0000-0000-0000000000a1');
select throws_ok($$ select public.apply_odoo_stock_cost_page_with_held('31670000-0000-0000-0000-000000000001', '[]', '[]', '') $$, '42501', null, 'an Admin is refused');
reset role;

-- One page: the good line is booked, the other is held, the cursor moves with both.
select public.hl_check('matches');
select is(public.hl_apply(jsonb_build_array(public.hl_row(1, 100)), jsonb_build_array(public.hl_held(2, 78, 'Loose Sand')), 'c2'), 1, 'only the booked line counts as changed');
select is((select array_agg(analytic_line_id order by analytic_line_id) from odoo_stock_cost_lines where org_id = '31670000-0000-0000-0000-000000000001'), array[1::bigint], 'the good line is booked');
select is((select array_agg(analytic_line_id || ':' || product_name) from odoo_stock_cost_held_lines where org_id = '31670000-0000-0000-0000-000000000001'), array['2:Loose Sand'], 'the other line is held with its product''s name');
select is((select watermark_cursor from external_sync_watermarks where org_id = '31670000-0000-0000-0000-000000000001' and domain = 'ledger-stock-cost:odoo'), 'c2', 'the cursor moves in the same call');

-- The check: an earlier "matches" stops reading so at once; no other result can be recorded while a line is held.
select is(public.hl_last_check(), 'held', 'an earlier "matches" reads held as soon as a line is held');
select throws_ok($$ select public.hl_check('matches') $$, '22023', null, '"matches" is refused while a line is held');
reset role;
select throws_ok($$ select public.hl_check('differs') $$, '22023', null, '"differs" is refused while a line is held');
reset role;
select lives_ok($$ select public.hl_check('held') $$, '"held" is recorded');
select lives_ok($$ select public.hl_check('held', 'read-failed') $$, '"held" keeps the reason when Odoo''s totals could not be read');

-- All or nothing: a bad page changes neither the table nor the cursor, so the lines are read again.
select throws_like($$ select public.hl_apply(jsonb_build_array(public.hl_row(3, 5)), jsonb_build_array(public.hl_held(4, 78, 'Loose Sand', p_company => 43)), 'c3') $$, 'OSC_COMPANY%', 'a held line of another company refuses the page');
reset role;
select throws_ok($$ select public.hl_apply(jsonb_build_array(public.hl_row(3, 5)), jsonb_build_array(public.hl_held(3, 78, 'Loose Sand')), 'c3') $$, '22023', null, 'a line both booked and held refuses the page');
reset role;
select throws_ok($$ select public.hl_apply('[]', '{}', 'c3') $$, '22023', null, 'held lines must be a list');
reset role;
select throws_ok($$ select public.hl_apply('[]', jsonb_build_array(public.hl_held(4, 78, null)), 'c3') $$, '23502', null, 'a held line without a product name is refused');
reset role;
select is((select count(*)::int from odoo_stock_cost_lines where org_id = '31670000-0000-0000-0000-000000000001') || '/' ||
          (select count(*)::int from odoo_stock_cost_held_lines where org_id = '31670000-0000-0000-0000-000000000001') || '/' ||
          (select watermark_cursor from external_sync_watermarks where org_id = '31670000-0000-0000-0000-000000000001' and domain = 'ledger-stock-cost:odoo'),
  '1/1/c2', 'a refused page leaves the lines, the held lines and the cursor as they were');

-- Reading it again keeps one held row; a renamed product shows its new name.
select is(public.hl_apply('[]', jsonb_build_array(public.hl_held(2, 78, 'Washed Sand')), 'c2'), 0, 'holding the line again changes no cost');
select is((select array_agg(product_name) from odoo_stock_cost_held_lines where org_id = '31670000-0000-0000-0000-000000000001'), array['Washed Sand'], 'one held row, with the current name');
-- A line before the ownership start is not PMO's to count (D10), so it is not held either.
select public.hl_apply('[]', jsonb_build_array(public.hl_held(9, 78, 'Washed Sand', p_posting => current_date - 40)), 'c2');
select is((select count(*)::int from odoo_stock_cost_held_lines where analytic_line_id = 9), 0, 'a line before the inventory ownership start is not held');
select public.hl_apply('[]', jsonb_build_array(public.hl_held(10, 78, 'Washed Sand')), 'c2');
select public.hl_apply('[]', jsonb_build_array(public.hl_held(10, 78, 'Washed Sand', '2026-11-15 09:00:00', p_posting => current_date - 40)), 'c2');
select is((select count(*)::int from odoo_stock_cost_held_lines where analytic_line_id = 10), 0, 'a held line moved to before that start is released');
-- A line already booked in this version stays booked: its product losing its category later holds nothing.
select public.hl_apply('[]', jsonb_build_array(public.hl_held(1, 77, 'Cement')), 'c2');
select is((select count(*)::int from odoo_stock_cost_held_lines where analytic_line_id = 1), 0, 'a line that is already booked in this version is not held');
-- A newer version of a booked line is held; the booked figure stays until the product is corrected.
select public.hl_apply('[]', jsonb_build_array(public.hl_held(1, 77, 'Cement', '2026-11-15 09:00:00')), 'c2');
select is((select count(*)::int from odoo_stock_cost_held_lines where analytic_line_id = 1), 1, 'a newer version of a booked line is held');
select is((select sum(debit) from odoo_stock_cost_lines where org_id = '31670000-0000-0000-0000-000000000001' and not is_cancelled), 100::numeric, '... and the booked figure is unchanged');
select is(public.hl_apply(jsonb_build_array(public.hl_row(1, 130, '2026-11-15 09:00:00')), '[]', 'c2'), 1, 'corrected: the newer version replaces the booked one');

-- The product is corrected: booked once, released in the same call, and a second read adds nothing.
select is(public.hl_apply(jsonb_build_array(public.hl_row(2, 40)), '[]', 'c2'), 1, 'the corrected line is booked');
select is((select count(*)::int from odoo_stock_cost_held_lines where org_id = '31670000-0000-0000-0000-000000000001'), 0, 'and it is no longer held');
select is(public.hl_apply(jsonb_build_array(public.hl_row(2, 40)), '[]', 'c2'), 0, 'reading it again changes nothing');
select is((select count(*) || '/' || sum(debit) from odoo_stock_cost_lines where org_id = '31670000-0000-0000-0000-000000000001'), '2/170.00', 'each line is booked exactly once');
select throws_ok($$ select public.hl_check('held') $$, '22023', null, '"held" is refused when nothing is held');
reset role;
select lives_ok($$ select public.hl_check('matches') $$, '"matches" can be recorded again');

-- The census: a held line Odoo no longer has is released; one it still has stays held.
select public.hl_apply('[]', jsonb_build_array(public.hl_held(20, 80, 'Gravel', '2026-01-01 00:00:00'), public.hl_held(21, 81, 'Stone', '2026-01-01 00:00:00')), 'c2');
set local role service_role;
select throws_like($$ select public.finish_odoo_stock_cost_census('31670000-0000-0000-0000-000000000002', now(), 1) $$, 'stock cost census saw 0 lines, expected 1%', 'an incomplete census is still refused');
select public.mark_odoo_stock_cost_census_seen('31670000-0000-0000-0000-000000000001', '2026-11-16 10:00:00+00', array['1','2','20']);
select is(public.finish_odoo_stock_cost_census('31670000-0000-0000-0000-000000000001', '2026-11-16 10:00:00+00', 3), 0, 'the census cancels no booked line');
reset role;
select is((select array_agg(analytic_line_id) from odoo_stock_cost_held_lines where org_id = '31670000-0000-0000-0000-000000000001'), array[20::bigint], 'the line Odoo deleted is released, the other stays held');

-- The names on the Odoo ledger card: Admin, Finance and Executive of the organisation, for the whole ledger only.
select public.hl_as('31670000-0000-0000-0000-0000000000a1');
select is(get_odoo_ledger_health()->'stockHeld', '{"lines":1,"productCount":1,"products":["Gravel"]}'::jsonb, 'an Admin reads the held product');
reset role;
select public.hl_as('31670000-0000-0000-0000-0000000000a2');
select is(get_odoo_ledger_health()#>>'{stockHeld,products,0}', 'Gravel', 'Finance reads the held product');
select is(get_odoo_ledger_health('31670000-0000-0000-0000-0000000000c1')->'stockHeld', 'null'::jsonb, 'a project''s own read carries no organisation notice');
reset role;
select public.hl_as('31670000-0000-0000-0000-0000000000a3');
select is(get_odoo_ledger_health()#>>'{stockHeld,products,0}', 'Gravel', 'an Executive reads the held product');
reset role;
select public.hl_as('31670000-0000-0000-0000-0000000000a4');
select is(get_odoo_ledger_health('31670000-0000-0000-0000-0000000000c1')->'stockHeld', 'null'::jsonb, 'a Project Manager reads no held product');
select is((select count(*)::int from odoo_stock_cost_held_lines), 0, 'a Project Manager selects no held line');
reset role;
select public.hl_as('31670000-0000-0000-0000-0000000000b1');
select is((select count(*)::int from odoo_stock_cost_held_lines), 0, 'another organisation''s Admin selects no held line');
select is(get_odoo_ledger_health()->'stockHeld', 'null'::jsonb, 'nothing held reads null');
reset role;
-- Once Odoo no longer owns the inventory the feed stops, so an old hold is not a notice any more.
delete from external_domain_ownership where org_id = '31670000-0000-0000-0000-000000000001';
select public.hl_as('31670000-0000-0000-0000-0000000000a1');
select is(get_odoo_ledger_health()->'stockHeld', 'null'::jsonb, 'no notice when Odoo does not own the inventory');
reset role;

select * from finish();
rollback;
