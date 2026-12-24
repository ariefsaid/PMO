-- 3077: saving a purchase puts its lines in as one set and checks them as one set. The purchase total is added up and the purchase
-- rewritten once for the save, not once for each line. Same rows, amounts and refusals. Test: tests/3077_purchase_lines_saved_as_one_set.test.sql.
-- Rollback: rollback/3077_purchase_lines_saved_as_one_set_down.sql.
-- drops: create_procurement_with_items(uuid,jsonb,jsonb) | "v_parent public.procurements%rowtype; v_item record; v_existing public.procurement_items%rowtype;" | The lines went in and were checked one at a time. Now one insert and one check for the whole set (3077).
-- drops: create_procurement_with_items(uuid,jsonb,jsonb) | "for v_item in select * from jsonb_to_recordset(p_items) as x(id uuid,name text,description text,quantity numeric,rate numeric,stock_item_id uuid) loop" | The lines went in and were checked one at a time. Now one insert and one check for the whole set (3077).
-- drops: create_procurement_with_items(uuid,jsonb,jsonb) | "values (v_item.id,v_org,p_id,v_item.name,v_item.description,v_item.quantity,v_item.rate,v_item.stock_item_id)" | The lines went in and were checked one at a time. Now one insert and one check for the whole set (3077).
-- drops: create_procurement_with_items(uuid,jsonb,jsonb) | "select * into v_existing from public.procurement_items where id=v_item.id;" | The lines went in and were checked one at a time. Now one insert and one check for the whole set (3077).
-- drops: create_procurement_with_items(uuid,jsonb,jsonb) | "if v_existing.org_id is distinct from v_org or v_existing.procurement_id is distinct from p_id" | The lines went in and were checked one at a time. Now one insert and one check for the whole set (3077).
-- drops: create_procurement_with_items(uuid,jsonb,jsonb) | "or v_existing.name is distinct from v_item.name or v_existing.description is distinct from v_item.description" | The lines went in and were checked one at a time. Now one insert and one check for the whole set (3077).
-- drops: create_procurement_with_items(uuid,jsonb,jsonb) | "or v_existing.quantity is distinct from round(v_item.quantity,2) or (v_shown and v_existing.rate is distinct from round(v_item.rate,2))" | The lines went in and were checked one at a time. Now one insert and one check for the whole set (3077).
-- drops: create_procurement_with_items(uuid,jsonb,jsonb) | "or v_existing.stock_item_id is distinct from v_item.stock_item_id then" | The lines went in and were checked one at a time. Now one insert and one check for the whole set (3077).
-- drops: create_procurement_with_items(uuid,jsonb,jsonb) | "end loop;" | The lines went in and were checked one at a time. Now one insert and one check for the whole set (3077).

create or replace function public.create_procurement_with_items(p_id uuid, p_header jsonb, p_items jsonb)
returns public.procurements language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid(); v_org uuid := public.auth_org_id();
  v_parent public.procurements%rowtype;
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
  -- The lines go in as one set and are checked as one set, so the purchase total is added up once for the save (3077).
  insert into public.procurement_items (id,org_id,procurement_id,name,description,quantity,rate,stock_item_id)
  select x.id,v_org,p_id,x.name,x.description,x.quantity,x.rate,x.stock_item_id
    from jsonb_to_recordset(p_items) as x(id uuid,name text,description text,quantity numeric,rate numeric,stock_item_id uuid)
  on conflict (id) do nothing;
  if exists (select 1 from jsonb_to_recordset(p_items) as x(id uuid,name text,description text,quantity numeric,rate numeric,stock_item_id uuid)
       left join public.procurement_items e on e.id = x.id
      where e.org_id is distinct from v_org or e.procurement_id is distinct from p_id
         or e.name is distinct from x.name or e.description is distinct from x.description
         or e.quantity is distinct from round(x.quantity,2) or (v_shown and e.rate is distinct from round(x.rate,2))
         or e.stock_item_id is distinct from x.stock_item_id) then
    raise exception 'Saved procurement line differs from request' using errcode = '23505';
  end if;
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
end $$;
