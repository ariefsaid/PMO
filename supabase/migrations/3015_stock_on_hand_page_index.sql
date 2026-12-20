-- 3015_stock_on_hand_page_index.sql — speed (#3014): get_stock_on_hand_page (2879) numbered every balance of the organisation with
-- row_number() over the whole set and then cut one page, so every open sorted all of it. This restates the function so the page rows come from
-- order by + offset/limit over a non-materialized join the planner can walk in item-code order through stock_items_org_code_natural_idx.
-- The summary figures keep their own aggregate over the same filtered set, which needs no sort.
-- Guards, security definer, search_path, output keys and values, filters, search, tag, page clamp and the full sort key list are exactly as in 2879.
-- Value on hand and average cost are computed as before. get_stock_on_hand is NOT edited.
-- Proven by supabase/tests/2879_stock_on_hand_page.test.sql. ── REVERSE: rollback/3015_stock_on_hand_page_index_down.sql.
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "declare v_org uuid; v_cost boolean; v_q text; v_size integer; v_out jsonb;" | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "with base as (" | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "w.code as w_code, w.name as w_name, w.kind as w_kind, vc.name as vendor_name, t.name as tag_name" | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "join public.stock_items i on i.id = b.item_id join public.stock_units u on u.id = i.unit_id join public.stock_warehouses w on w.id = b.warehouse_id" | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "), kept as (" | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "select * from base" | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "where (coalesce(p_tag, '') = '' or tag_name = p_tag)" | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "and (v_q = '' or strpos(lower(i_code || ' ' || i_name || ' ' || coalesce(tag_name, '')), v_q) > 0)" | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "from kept" | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "), pg as (" | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "select greatest(1, least(greatest(coalesce(p_page, 1), 1), ceil(s.total::numeric / v_size)::integer)) as page from stats s" | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "), sorted as (" | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "select k.*, row_number() over (order by k.i_code collate public.stock_natural, k.i_name collate \"und-x-icu\"," | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "k.w_code collate public.stock_natural, k.w_name collate \"und-x-icu\"," | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "k.item_id::text collate \"C\", k.warehouse_id::text collate \"C\") as rn" | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "from kept k" | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "select jsonb_build_object(" | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "'page', (select page from pg), 'total', (select total from stats), 'all_total', (select count(*) from base)," | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "'items', (select items from stats), 'warehouses', (select warehouses from stats), 'central', (select central from stats)," | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "'total_value', case when v_cost then trim_scale(coalesce((select value from stats), 0))::text end," | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "from (select w_name from base group by w_name having count(distinct warehouse_id) > 1) y)," | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "'rows', coalesce((" | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "select jsonb_agg(" | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "order by s.rn)" | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "from sorted s, pg" | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "where s.rn > (pg.page - 1) * v_size and s.rn <= pg.page * v_size), '[]'::jsonb))" | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "into v_out;" | the page rows now come from order by + offset/limit instead of row_number over the whole set
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer) | "return v_out;" | the page rows now come from order by + offset/limit instead of row_number over the whole set
create index if not exists stock_items_org_code_natural_idx on public.stock_items (org_id, code collate public.stock_natural);

create or replace function public.get_stock_on_hand_page(
  p_warehouse_id uuid default null, p_include_zero boolean default false, p_search text default null, p_tag text default null,
  p_page integer default 1, p_page_size integer default 25) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_cost boolean; v_q text; v_size integer; v_out jsonb; v_page integer; v_rows jsonb;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  v_cost := public.stock_can_see_cost();                                                                -- mut:page_cost
  v_q := lower(btrim(coalesce(p_search, '')));
  v_size := least(greatest(coalesce(p_page_size, 25), 1), 200);
  -- summary of the whole filtered set (no sort)
  with src as not materialized (
    select b.item_id, b.warehouse_id, b.qty_on_hand, b.value_on_hand,
           i.code as i_code, i.name as i_name, u.code as u_code, u.whole_only,
           w.code as w_code, w.name as w_name, w.kind as w_kind, vc.name as vendor_name, t.name as tag_name,
           ((coalesce(p_tag, '') = '' or t.name = p_tag)                                                 -- mut:page_tag
            and (v_q = '' or strpos(lower(i.code || ' ' || i.name || ' ' || coalesce(t.name, '')), v_q) > 0)) as keep   -- mut:page_search
      from public.stock_balances b
      join public.stock_items i on i.id = b.item_id and i.org_id = v_org
      join public.stock_units u on u.id = i.unit_id join public.stock_warehouses w on w.id = b.warehouse_id
      left join public.companies vc on vc.id = w.vendor_company_id and w.kind = 'vendor'
      left join public.stock_tags t on t.id = i.tag_id and t.org_id = v_org
     where b.org_id = v_org                                                                             -- mut:page_org
       and (p_warehouse_id is null or b.warehouse_id = p_warehouse_id)
       and (b.qty_on_hand > 0 or coalesce(p_include_zero, false))
  ), base as materialized (
    select * from src
  ), stats as (
    select count(*) as total, count(distinct item_id) as items, count(distinct warehouse_id) as warehouses,
           count(*) filter (where w_kind = 'central') as central, sum(value_on_hand) as value
      from base where keep
  )
  select greatest(1, least(greatest(coalesce(p_page, 1), 1), ceil(s.total::numeric / v_size)::integer)),
         jsonb_build_object(
           'total', s.total, 'all_total', (select count(*) from base),
           'items', s.items, 'warehouses', s.warehouses, 'central', s.central,
           'total_value', case when v_cost then trim_scale(coalesce(s.value, 0))::text end,
           'tags', (select coalesce(jsonb_agg(n order by n), '[]'::jsonb) from (select distinct tag_name as n from base where tag_name is not null) x),
           'shared_names', (select coalesce(jsonb_agg(w_name order by w_name), '[]'::jsonb)
                              from (select w_name from base group by w_name having count(distinct warehouse_id) > 1) y))
    into v_page, v_out
    from stats s;
  -- the page rows: order by + offset/limit, walked in item-code order through the index
  with src as not materialized (
    select b.item_id, b.warehouse_id, b.qty_on_hand, b.value_on_hand,
           i.code as i_code, i.name as i_name, u.code as u_code, u.whole_only,
           w.code as w_code, w.name as w_name, w.kind as w_kind, vc.name as vendor_name, t.name as tag_name,
           ((coalesce(p_tag, '') = '' or t.name = p_tag)                                                 -- mut:page_tag
            and (v_q = '' or strpos(lower(i.code || ' ' || i.name || ' ' || coalesce(t.name, '')), v_q) > 0)) as keep   -- mut:page_search
      from public.stock_balances b
      join public.stock_items i on i.id = b.item_id and i.org_id = v_org
      join public.stock_units u on u.id = i.unit_id join public.stock_warehouses w on w.id = b.warehouse_id
      left join public.companies vc on vc.id = w.vendor_company_id and w.kind = 'vendor'
      left join public.stock_tags t on t.id = i.tag_id and t.org_id = v_org
     where b.org_id = v_org                                                                             -- mut:page_org
       and (p_warehouse_id is null or b.warehouse_id = p_warehouse_id)
       and (b.qty_on_hand > 0 or coalesce(p_include_zero, false))
  ), pgrows as (
    select * from src
     where keep
     order by i_code collate public.stock_natural, i_name collate "und-x-icu",
              w_code collate public.stock_natural, w_name collate "und-x-icu",
              item_id::text collate "C", warehouse_id::text collate "C"
    offset ((v_page - 1) * v_size) limit v_size
  )
  select coalesce(jsonb_agg(
           jsonb_build_object('item_id', s.item_id, 'item_code', s.i_code, 'item_name', s.i_name, 'unit_code', s.u_code, 'whole_only', s.whole_only,
                              'warehouse_id', s.warehouse_id, 'warehouse_code', s.w_code, 'warehouse_name', s.w_name, 'warehouse_kind', s.w_kind,
                              'qty_on_hand', trim_scale(s.qty_on_hand)::text)
           || case when s.w_kind = 'vendor' then jsonb_build_object('vendor_name', s.vendor_name) else '{}'::jsonb end
           || case when s.tag_name is not null then jsonb_build_object('tag_name', s.tag_name) else '{}'::jsonb end
           || case when v_cost then jsonb_build_object('value_on_hand', s.value_on_hand::text,
                                                       'avg_cost', case when s.qty_on_hand > 0 then round(s.value_on_hand / s.qty_on_hand, 4)::text end)
                   else '{}'::jsonb end
           order by s.i_code collate public.stock_natural, s.i_name collate "und-x-icu",
                    s.w_code collate public.stock_natural, s.w_name collate "und-x-icu",
                    s.item_id::text collate "C", s.warehouse_id::text collate "C"), '[]'::jsonb)
    into v_rows
    from pgrows s;
  return v_out || jsonb_build_object('page', v_page, 'rows', v_rows);
end $$;
revoke all on function public.get_stock_on_hand_page(uuid, boolean, text, text, integer, integer) from public, anon;
grant execute on function public.get_stock_on_hand_page(uuid, boolean, text, text, integer, integer) to authenticated;
