-- 3077_purchase_lines_saved_as_one_set.test.sql: saving a purchase gives the same lines, amounts and refusals as before, and the purchase
-- is rewritten once for the save instead of once for each line. The earlier body of create_procurement_with_items (2760) is written out
-- below and run through the same steps; every outcome and every stored amount is compared.
begin;
create extension if not exists pgtap;
select plan(13);

insert into organizations (id, name, default_currency, default_timezone, hide_prices_from_requesters) values
  ('30770000-0000-0000-0000-00000000000a', 'RW Org A', 'IDR', 'Asia/Jakarta', false),
  ('30770000-0000-0000-0000-00000000000b', 'RW Org B', 'IDR', 'Asia/Jakarta', true);
insert into auth.users (id, email)
select ('30770000-0000-0000-0000-0000000000' || n)::uuid, 'rw77-' || n || '@example.com' from unnest(array['a1','a2','b1']) n;
insert into profiles (id, org_id, full_name, email, role, status)
select ('30770000-0000-0000-0000-0000000000' || n)::uuid,
       case when n = 'b1' then '30770000-0000-0000-0000-00000000000b' else '30770000-0000-0000-0000-00000000000a' end::uuid,
       'RW ' || n, 'rw77-' || n || '@example.com', 'Engineer', 'active'
  from unnest(array['a1','a2','b1']) n;
insert into stock_units (id, org_id, code, name) values
  ('30770000-0000-0000-0000-000000000c01', '30770000-0000-0000-0000-00000000000a', 'PCS', 'Pieces'),
  ('30770000-0000-0000-0000-000000000c02', '30770000-0000-0000-0000-00000000000b', 'PCS', 'Pieces');
insert into stock_items (id, org_id, code, name, unit_id) values
  ('30770000-0000-0000-0000-000000000101', '30770000-0000-0000-0000-00000000000a', 'RW-1', 'Item A', '30770000-0000-0000-0000-000000000c01'),
  ('30770000-0000-0000-0000-000000000201', '30770000-0000-0000-0000-00000000000b', 'RW-2', 'Item B', '30770000-0000-0000-0000-000000000c02');

create temp table res (arm text, step text, outcome text, msg text, snap text);
create temp table writes (arm text, n int);
grant all on res, writes to authenticated;
create or replace function pg_temp._as(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true) $$;
create or replace function pg_temp.pid(p_arm text, p_n int) returns uuid language sql as $$
  select ('30770000-0000-0000-a001-' || (case p_arm when 'n' then '1' else '2' end) || lpad(p_n::text, 11, '0'))::uuid $$;
create or replace function pg_temp.lid(p_arm text, p_n int) returns uuid language sql as $$
  select ('30770000-0000-0000-b001-' || (case p_arm when 'n' then '1' else '2' end) || lpad(p_n::text, 11, '0'))::uuid $$;
create or replace function pg_temp.line(p_arm text, p_n int, p_name text, p_qty numeric, p_rate numeric, p_stock uuid default null) returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('id', pg_temp.lid(p_arm, p_n), 'name', p_name, 'quantity', p_qty, 'rate', p_rate, 'stock_item_id', p_stock)) $$;
-- What is stored, read without row security: for each purchase its total and status, and its lines with their amounts.
create or replace function pg_temp.snap(p_ids uuid[]) returns text language sql security definer as $$
  select coalesce(string_agg(
    coalesce((select p.total_value::text || '/' || p.status::text from public.procurements p where p.id = x.id), 'none') || ' ['
    || coalesce((select string_agg(i.name || ':' || i.quantity || ':' || i.rate || ':' || i.amount, ',' order by i.name) from public.procurement_items i where i.procurement_id = x.id), '') || ']',
    ' ; ' order by x.n), '') from unnest(p_ids) with ordinality x(id, n) $$;
grant execute on function pg_temp._as(uuid), pg_temp.pid(text, int), pg_temp.lid(text, int), pg_temp.line(text, int, text, numeric, numeric, uuid), pg_temp.snap(uuid[]) to authenticated;
create or replace function pg_temp.try(p_arm text, p_step text, p_sql text, p_snap uuid[]) returns void language plpgsql as $$
declare v_out text := 'ok'; v_msg text := '';
begin
  begin execute p_sql; exception when others then v_out := sqlstate; v_msg := sqlerrm; end;
  insert into res values (p_arm, p_step, v_out, v_msg, pg_temp.snap(p_snap));
end $$;
grant execute on function pg_temp.try(text, text, text, uuid[]) to authenticated;
create or replace function pg_temp.count_write() returns trigger language plpgsql as $$
begin insert into pg_temp.writes values (current_setting('rw.arm', true), 1); return null; end $$;
grant execute on function pg_temp.count_write() to authenticated;
create trigger zz_count_purchase_writes after update on public.procurements for each row execute function pg_temp.count_write();

create or replace function pg_temp.save(p_arm text, p_pid uuid, p_title text, p_items jsonb) returns text language sql as $$
  select format($f$ select public.create_procurement_with_items(%L::uuid, %L::jsonb, %L::jsonb) $f$, p_pid, jsonb_build_object('title', p_title), p_items) $$;
grant execute on function pg_temp.save(text, uuid, text, jsonb) to authenticated;

create or replace function pg_temp.run(p_arm text) returns void language plpgsql as $$
declare a1 uuid := '30770000-0000-0000-0000-0000000000a1'; a2 uuid := '30770000-0000-0000-0000-0000000000a2'; b1 uuid := '30770000-0000-0000-0000-0000000000b1';
        p1 uuid := pg_temp.pid(p_arm, 1); p2 uuid := pg_temp.pid(p_arm, 2); p3 uuid := pg_temp.pid(p_arm, 3); p4 uuid := pg_temp.pid(p_arm, 4); p5 uuid := pg_temp.pid(p_arm, 5);
        l3 jsonb := jsonb_build_array(pg_temp.line(p_arm, 1, 'Cable', 2, 10.5), pg_temp.line(p_arm, 2, 'Pipe', 3, 20), pg_temp.line(p_arm, 3, 'Valve', 1, 99.99));
begin
  perform set_config('rw.arm', p_arm, true);
  perform pg_temp._as(a1);
  perform pg_temp.try(p_arm, '01 save three lines', pg_temp.save(p_arm, p1, 'Three lines', l3), array[p1]);
  perform pg_temp.try(p_arm, '02 save again, same request', pg_temp.save(p_arm, p1, 'Three lines', l3), array[p1]);
  perform pg_temp.try(p_arm, '03 save again, a line changed', pg_temp.save(p_arm, p1, 'Three lines',
    jsonb_build_array(pg_temp.line(p_arm, 1, 'Cable', 5, 10.5), pg_temp.line(p_arm, 2, 'Pipe', 3, 20), pg_temp.line(p_arm, 3, 'Valve', 1, 99.99))), array[p1]);
  perform pg_temp.try(p_arm, '04 save again, a line missing', pg_temp.save(p_arm, p1, 'Three lines', jsonb_build_array(pg_temp.line(p_arm, 1, 'Cable', 2, 10.5))), array[p1]);
  perform pg_temp.try(p_arm, '05 new purchase reusing a line id of another purchase', pg_temp.save(p_arm, p2, 'Reuse', jsonb_build_array(pg_temp.line(p_arm, 1, 'Cable', 2, 10.5))), array[p1, p2]);
  perform pg_temp.try(p_arm, '06 same line id twice in one request', pg_temp.save(p_arm, p2, 'Twice', jsonb_build_array(pg_temp.line(p_arm, 7, 'A', 1, 1), pg_temp.line(p_arm, 7, 'B', 1, 1))), array[p2]);
  perform pg_temp.try(p_arm, '07 stock item of this organisation', pg_temp.save(p_arm, p3, 'Stock', jsonb_build_array(pg_temp.line(p_arm, 8, 'Item', 4, 2.25, '30770000-0000-0000-0000-000000000101'), pg_temp.line(p_arm, 9, 'Free text', 1, 1))), array[p3]);
  perform pg_temp.try(p_arm, '08 stock item of another organisation', pg_temp.save(p_arm, p4, 'Foreign stock', jsonb_build_array(pg_temp.line(p_arm, 10, 'Item', 4, 2.25, '30770000-0000-0000-0000-000000000201'))), array[p4]);
  perform pg_temp.try(p_arm, '09 zero and rounded amounts', pg_temp.save(p_arm, p4, 'Rounded', jsonb_build_array(pg_temp.line(p_arm, 11, 'Zero', 0, 0), pg_temp.line(p_arm, 12, 'Round', 1.005, 2.345))), array[p4]);
  perform pg_temp.try(p_arm, '10 rounded request saved again', pg_temp.save(p_arm, p4, 'Rounded', jsonb_build_array(pg_temp.line(p_arm, 11, 'Zero', 0, 0), pg_temp.line(p_arm, 12, 'Round', 1.005, 2.345))), array[p4]);
  perform pg_temp.try(p_arm, '11 no lines', pg_temp.save(p_arm, p5, 'Empty', '[]'::jsonb), array[p5]);
  perform pg_temp.try(p_arm, '12 a line with an unknown key', pg_temp.save(p_arm, pg_temp.pid(p_arm, 6), 'Bad', jsonb_build_array(jsonb_build_object('id', pg_temp.lid(p_arm, 20), 'name', 'X', 'quantity', 1, 'rate', 1, 'colour', 'red'))), array[pg_temp.pid(p_arm, 6)]);
  perform pg_temp._as(a2);
  perform pg_temp.try(p_arm, '13 another person saves the same purchase', pg_temp.save(p_arm, p1, 'Three lines', l3), array[p1]);
  perform pg_temp._as(b1);
  perform pg_temp.try(p_arm, '14 line id of another organisation', pg_temp.save(p_arm, pg_temp.pid(p_arm, 30), 'Other org', jsonb_build_array(pg_temp.line(p_arm, 1, 'Cable', 2, 10.5))), array[p1, pg_temp.pid(p_arm, 30)]);
  perform pg_temp.try(p_arm, '15 prices hidden, save', pg_temp.save(p_arm, pg_temp.pid(p_arm, 31), 'Hidden', jsonb_build_array(pg_temp.line(p_arm, 31, 'Bolt', 10, 3), pg_temp.line(p_arm, 32, 'Nut', 10, 1))), array[pg_temp.pid(p_arm, 31)]);
  perform pg_temp.try(p_arm, '16 prices hidden, rates changed in the request', pg_temp.save(p_arm, pg_temp.pid(p_arm, 31), 'Hidden', jsonb_build_array(pg_temp.line(p_arm, 31, 'Bolt', 10, 9), pg_temp.line(p_arm, 32, 'Nut', 10, 9))), array[pg_temp.pid(p_arm, 31)]);
  perform pg_temp._as(a1);
  -- Lines edited and removed one by one, and moved to another purchase: the stored totals follow.
  perform pg_temp.try(p_arm, '20 line quantity changed', format($f$ update public.procurement_items set quantity = 10 where id = %L $f$, pg_temp.lid(p_arm, 1)), array[p1]);
  perform pg_temp.try(p_arm, '21 line description changed', format($f$ update public.procurement_items set description = 'x' where id = %L $f$, pg_temp.lid(p_arm, 2)), array[p1]);
  perform pg_temp.try(p_arm, '22 line removed', format($f$ delete from public.procurement_items where id = %L $f$, pg_temp.lid(p_arm, 3)), array[p1]);
  perform pg_temp.try(p_arm, '23 line moved to another purchase', format($f$ update public.procurement_items set procurement_id = %L where id = %L $f$, p3, pg_temp.lid(p_arm, 2)), array[p1, p3]);
end $$;
grant execute on function pg_temp.run(text) to authenticated;

set local role authenticated;
select pg_temp.run('n');
reset role;

-- The earlier body (2760): lines one at a time, each checked as it goes in.
create or replace function public.create_procurement_with_items(p_id uuid, p_header jsonb, p_items jsonb)
returns public.procurements language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid(); v_org uuid := public.auth_org_id();
  v_parent public.procurements%rowtype; v_item record; v_existing public.procurement_items%rowtype;
  v_project uuid; v_vendor uuid; v_category public.budget_category;
  v_intent public.procurement_create_intents%rowtype;
  v_shown boolean := public.actor_shown_prices();
  v_subcontract boolean;                                                                          -- 0449
  v_ptype uuid; v_rfrom date; v_rto date; v_ext uuid;                                              -- 1351
  v_wo uuid; v_disc uuid;                                                                          -- 1580
begin
  perform public.assert_not_light();
  if v_uid is null or v_org is null or not coalesce(public.is_active_member(), false)
     or not coalesce(public.org_feature_enabled(v_org, 'procurement'), false) then
    raise exception 'Procurement creation is not permitted' using errcode = '42501';
  end if;
  if p_id is null or jsonb_typeof(p_header) is distinct from 'object'
     or jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_typeof(p_header->'title') is distinct from 'string'
     or exists (select 1 from jsonb_object_keys(p_header) k where k not in ('title','project_id','vendor_id','budget_category','is_subcontract','purchase_type_id','rental_from','rental_to','extends_procurement_id','work_order_id','discipline_id'))   -- 0449, 1351, 1580
     or exists (select 1 from unnest(array['purchase_type_id','rental_from','rental_to','extends_procurement_id']) k
          where p_header ? k and jsonb_typeof(p_header->k) not in ('string','null'))                                                   -- 1351
     or exists (select 1 from unnest(array['work_order_id','discipline_id']) k
          where p_header ? k and jsonb_typeof(p_header->k) not in ('string','null'))                                                   -- 1580
     or (p_header ? 'is_subcontract' and jsonb_typeof(p_header->'is_subcontract') is distinct from 'boolean')                                      -- 0449
     or exists (select 1 from jsonb_array_elements(p_items) x where jsonb_typeof(x) <> 'object'
          or exists (select 1 from jsonb_object_keys(x) k where k not in ('id','name','description','quantity','rate','stock_item_id'))   -- 2550
          or jsonb_typeof(x->'id') is distinct from 'string' or jsonb_typeof(x->'name') is distinct from 'string'
          or jsonb_typeof(x->'quantity') is distinct from 'number' or jsonb_typeof(x->'rate') is distinct from 'number'
          or (x ? 'description' and jsonb_typeof(x->'description') not in ('string','null'))
          or (x ? 'stock_item_id' and jsonb_typeof(x->'stock_item_id') not in ('string','null'))) then   -- 2550
    raise exception 'Invalid procurement input' using errcode = '22023';
  end if;
  v_project := (p_header->>'project_id')::uuid; v_vendor := (p_header->>'vendor_id')::uuid;
  v_category := (p_header->>'budget_category')::public.budget_category;
  v_subcontract := coalesce((p_header->>'is_subcontract')::boolean, false);                       -- 0449
  v_ptype := (p_header->>'purchase_type_id')::uuid; v_rfrom := (p_header->>'rental_from')::date;     -- 1351
  v_rto := (p_header->>'rental_to')::date; v_ext := (p_header->>'extends_procurement_id')::uuid;      -- 1351
  v_wo := (p_header->>'work_order_id')::uuid; v_disc := (p_header->>'discipline_id')::uuid;           -- 1580
  if (v_project is not null and not exists (select 1 from public.projects where id=v_project and org_id=v_org))
     or (v_vendor is not null and not exists (select 1 from public.companies where id=v_vendor and org_id=v_org)) then
    raise exception 'Reference is not available' using errcode = '23503';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) x group by (x->>'id')::uuid having count(*) > 1) then
    raise exception 'Duplicate line ID' using errcode = '23505';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
  select * into v_intent from public.procurement_create_intents where procurement_id=p_id;
  if found and (v_intent.org_id is distinct from v_org or v_intent.actor_id is distinct from v_uid
      or (case when v_shown then v_intent.header else v_intent.header - 'vendor_id' end) is distinct from (case when v_shown then p_header else p_header - 'vendor_id' end) or (case when v_shown then v_intent.items else (select coalesce(jsonb_agg(x - 'rate' order by n), '[]'::jsonb) from jsonb_array_elements(v_intent.items) with ordinality t(x,n)) end) is distinct from (case when v_shown then p_items else (select coalesce(jsonb_agg(x - 'rate' order by n), '[]'::jsonb) from jsonb_array_elements(p_items) with ordinality t(x,n)) end)) then
    raise exception 'Saved procurement differs from request' using errcode = '23505';
  end if;
  insert into public.procurements (id,org_id,requested_by_id,title,project_id,vendor_id,budget_category,is_subcontract,purchase_type_id,rental_from,rental_to,extends_procurement_id,work_order_id,discipline_id)   -- 0449, 1351, 1580
  values (p_id,v_org,v_uid,p_header->>'title',v_project,v_vendor,v_category,v_subcontract,v_ptype,v_rfrom,v_rto,v_ext,v_wo,v_disc)                  -- 0449, 1351, 1580
  on conflict (id) do nothing;
  select * into v_parent from public.procurements where id=p_id for update;
  if v_parent.org_id is distinct from v_org or v_parent.requested_by_id is distinct from v_uid
     or v_parent.status <> 'Draft' then
    raise exception 'Procurement creation is not permitted' using errcode = '42501';
  end if;
  if v_parent.title is distinct from p_header->>'title' or v_parent.project_id is distinct from v_project
     or (v_shown and v_parent.vendor_id is distinct from v_vendor) or v_parent.budget_category is distinct from v_category
     or v_parent.is_subcontract is distinct from v_subcontract                                                          -- 0449
     or v_parent.purchase_type_id is distinct from v_ptype or v_parent.rental_from is distinct from v_rfrom
     or v_parent.rental_to is distinct from v_rto or v_parent.extends_procurement_id is distinct from v_ext
     or v_parent.work_order_id is distinct from v_wo or v_parent.discipline_id is distinct from v_disc then   -- 1351, 1580
    raise exception 'Saved procurement differs from request' using errcode = '23505';
  end if;
  for v_item in select * from jsonb_to_recordset(p_items) as x(id uuid,name text,description text,quantity numeric,rate numeric,stock_item_id uuid) loop   -- 2550
    insert into public.procurement_items (id,org_id,procurement_id,name,description,quantity,rate,stock_item_id)   -- 2550
    values (v_item.id,v_org,p_id,v_item.name,v_item.description,v_item.quantity,v_item.rate,v_item.stock_item_id)   -- 2550
    on conflict (id) do nothing;
    select * into v_existing from public.procurement_items where id=v_item.id;
    if v_existing.org_id is distinct from v_org or v_existing.procurement_id is distinct from p_id
       or v_existing.name is distinct from v_item.name or v_existing.description is distinct from v_item.description
       or v_existing.quantity is distinct from round(v_item.quantity,2) or (v_shown and v_existing.rate is distinct from round(v_item.rate,2))
       or v_existing.stock_item_id is distinct from v_item.stock_item_id then   -- 2550
      raise exception 'Saved procurement line differs from request' using errcode = '23505';
    end if;
  end loop;
  if exists (select 1 from public.procurement_items i where i.procurement_id=p_id and i.org_id=v_org
       and not exists (select 1 from jsonb_array_elements(p_items) x where (x->>'id')::uuid=i.id)) then
    raise exception 'Saved procurement lines differ from request' using errcode = '23505';
  end if;
  insert into public.procurement_create_intents (procurement_id,org_id,actor_id,header,items)
  values (p_id,v_org,v_uid,p_header,p_items) on conflict (procurement_id) do nothing;
  if not public.actor_shown_prices() then                                                         -- 2700
    v_parent.total_value := null; v_parent.approved_total_value := null; v_parent.vendor_id := null;   -- 2700
  end if;                                                                                          -- 2700
  return v_parent;
end
$$;
set local role authenticated;
select pg_temp.run('o');
reset role;

select is((select count(*)::int from res where arm = 'n'), 20, 'every step ran against the new body');
select is((select count(*)::int from res where arm = 'o'), 20, 'every step ran against the earlier body');
select is_empty($$select step, outcome, msg, snap from res where arm = 'n' except select step, outcome, msg, snap from res where arm = 'o'$$,
  'no step gives a different outcome, message or stored amount than the earlier body (new minus earlier)');
select is_empty($$select step, outcome, msg, snap from res where arm = 'o' except select step, outcome, msg, snap from res where arm = 'n'$$,
  'no step gives a different outcome, message or stored amount than the earlier body (earlier minus new)');
-- Known answers, so the comparison above cannot agree on a wrong value.
select is((select snap from res where arm = 'n' and step = '01 save three lines'), '180.99/Draft [Cable:2.00:10.50:21.00,Pipe:3.00:20.00:60.00,Valve:1.00:99.99:99.99]', 'three lines are stored with their amounts and the purchase total is 180.99');
select is((select outcome from res where arm = 'n' and step = '02 save again, same request'), 'ok', 'the same request saved again is accepted');
select is((select outcome from res where arm = 'n' and step = '05 new purchase reusing a line id of another purchase'), '23505', 'a line id that belongs to another purchase is refused');
select is((select outcome from res where arm = 'n' and step = '08 stock item of another organisation'), '23514', 'a stock item of another organisation is refused');
select is((select outcome from res where arm = 'n' and step = '13 another person saves the same purchase'), '23505', 'another person cannot save into the purchase');
select is((select snap from res where arm = 'n' and step = '23 line moved to another purchase'), '105.00/Draft [Cable:10.00:10.50:105.00] ; 70.00/Draft [Free text:1.00:1.00:1.00,Item:4.00:2.25:9.00,Pipe:3.00:20.00:60.00]', 'a moved line leaves its old purchase and joins the new one');
-- The purchase is rewritten once for a save of three lines, not three times.
select is((select count(*)::int from writes where arm = 'n') < (select count(*)::int from writes where arm = 'o'), true, 'saving lines rewrites the purchase fewer times than the earlier body');
select is((select proacl::text from pg_proc where oid = 'public.create_procurement_with_items(uuid, jsonb, jsonb)'::regprocedure), '{postgres=X/postgres,service_role=X/postgres,authenticated=X/postgres}', 'the function keeps its grants');
select is((select prosecdef and proconfig = array['search_path=public, pg_temp'] from pg_proc where oid = 'public.create_procurement_with_items(uuid, jsonb, jsonb)'::regprocedure), true, 'the function is still a definer function with the same search path');

select * from finish();
rollback;
