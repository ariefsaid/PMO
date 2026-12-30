-- 3179_stock_on_hand_views.sql (#2995): the stock on-hand screen read every balance (refused past 5,000) and every tagged item for the below-level view,
-- the location-type filter and the site count. get_stock_on_hand_page now answers all three with one page.
-- New arguments, after the six older ones, which keep their place, name and default, so an older app gets its answer unchanged:
--   p_kind      one location type.   p_below   only pairs at or below their reorder level, by the rule of get_stock_below_reorder, a never-stocked pair at 0.
--   p_sort      item (default), warehouse, quantity, average, value.   p_sort_dir   asc (default) or desc.
-- New keys: site (site, yard and staging balances), views (the total of each view), and in the below-level view the level and quantity of each row.
-- Guards, security definer, search_path, grants, cost keys, search, tag and page clamp are exactly as in 3017. get_stock_on_hand and
-- get_stock_below_reorder are NOT edited. Proven by supabase/tests/3179_stock_on_hand_views.test.sql and 2879_stock_on_hand_page.test.sql.
-- ── REVERSE: rollback/3179_stock_on_hand_views_down.sql.
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer,text,boolean,text,text) | "select b.item_id, b.warehouse_id, b.qty_on_hand, b.value_on_hand," | balances are read together with their reorder level and the never-stocked pairs
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer,text,boolean,text,text) | "select b.item_id, b.warehouse_id, b.qty_on_hand, b.value_on_hand," | balances are read together with their reorder level and the never-stocked pairs (second copy, in the page rows)
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer,text,boolean,text,text) | "and (v_q = '' or strpos(lower(i.code || ' ' || i.name || ' ' || coalesce(t.name, '')), v_q) > 0)) as keep" | the same condition, followed by the location type
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer,text,boolean,text,text) | "and (v_q = '' or strpos(lower(i.code || ' ' || i.name || ' ' || coalesce(t.name, '')), v_q) > 0)) as keep" | the same condition, followed by the location type (second copy, in the page rows)
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer,text,boolean,text,text) | "from public.stock_balances b" | balances are read together with their reorder level and the never-stocked pairs
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer,text,boolean,text,text) | "from public.stock_balances b" | balances are read together with their reorder level and the never-stocked pairs (second copy, in the page rows)
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer,text,boolean,text,text) | "where b.org_id = v_org" | the organisation filter now sits inside each source of pairs
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer,text,boolean,text,text) | "where b.org_id = v_org" | the organisation filter now sits inside each source of pairs (second copy, in the page rows)
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer,text,boolean,text,text) | "and (p_warehouse_id is null or b.warehouse_id = p_warehouse_id)" | balances are read together with their reorder level and the never-stocked pairs
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer,text,boolean,text,text) | "and (p_warehouse_id is null or b.warehouse_id = p_warehouse_id)" | balances are read together with their reorder level and the never-stocked pairs (second copy, in the page rows)
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer,text,boolean,text,text) | "and (b.qty_on_hand > 0 or coalesce(p_include_zero, false))" | the same condition, now one arm of the view
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer,text,boolean,text,text) | "and (b.qty_on_hand > 0 or coalesce(p_include_zero, false))" | the same condition, now one arm of the view (second copy, in the page rows)
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer,text,boolean,text,text) | "), base as materialized (" | the views are counted over every pair first, then the open view is cut from it
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer,text,boolean,text,text) | "count(*) filter (where w_kind = 'central') as central, sum(value_on_hand) as value" | the same line, followed by the site count
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer,text,boolean,text,text) | "'items', s.items, 'warehouses', s.warehouses, 'central', s.central," | the same line, followed by the site count
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer,text,boolean,text,text) | "order by i_code collate public.stock_natural, i_name collate \"und-x-icu\"," | the page rows keep the order of the page read, which now has a sort
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer,text,boolean,text,text) | "offset ((v_page - 1) * v_size) limit v_size" | the page rows keep the order of the page read, which now has a sort
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer,text,boolean,text,text) | "|| case when v_cost then jsonb_build_object('value_on_hand', s.value_on_hand::text," | a never-stocked pair has no value and no average, so its row carries neither key
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer,text,boolean,text,text) | "order by s.i_code collate public.stock_natural, s.i_name collate \"und-x-icu\"," | the page rows keep the order of the page read, which now has a sort
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer,text,boolean,text,text) | "s.w_code collate public.stock_natural, s.w_name collate \"und-x-icu\"," | the page rows keep the order of the page read, which now has a sort
-- drops: get_stock_on_hand_page(uuid,boolean,text,text,integer,integer,text,boolean,text,text) | "s.item_id::text collate \"C\", s.warehouse_id::text collate \"C\"), '[]'::jsonb)" | the page rows keep the order of the page read, which now has a sort
drop function public.get_stock_on_hand_page(uuid, boolean, text, text, integer, integer);
create function public.get_stock_on_hand_page(
  p_warehouse_id uuid default null, p_include_zero boolean default false, p_search text default null, p_tag text default null,
  p_page integer default 1, p_page_size integer default 25,
  p_kind text default null, p_below boolean default false, p_sort text default null, p_sort_dir text default null) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_cost boolean; v_q text; v_size integer; v_out jsonb; v_page integer; v_rows jsonb;
  v_below boolean := coalesce(p_below, false); v_sort text := coalesce(p_sort, 'item'); v_desc boolean := coalesce(p_sort_dir = 'desc', false);
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  v_cost := public.stock_can_see_cost();                                                                -- mut:page_cost
  v_q := lower(btrim(coalesce(p_search, '')));
  v_size := least(greatest(coalesce(p_page_size, 25), 1), 200);
  -- An unknown sort, and a cost sort asked by a reader who sees no cost, is the default order: the order must not tell what the keys withhold.
  if v_sort not in ('item', 'warehouse', 'quantity', 'average', 'value') or (v_sort in ('average', 'value') and not v_cost) then   -- mut:page_sort_cost
    v_sort := 'item'; v_desc := false;
  end if;
  -- summary of the whole filtered set (no sort)
  with src as not materialized (
    select b.item_id, b.warehouse_id, b.qty_on_hand, b.value_on_hand, b.stocked,
           i.code as i_code, i.name as i_name, u.code as u_code, u.whole_only,
           w.code as w_code, w.name as w_name, w.kind as w_kind, vc.name as vendor_name, t.name as tag_name,
           ((coalesce(p_tag, '') = '' or t.name = p_tag)                                                 -- mut:page_tag
            and (v_q = '' or strpos(lower(i.code || ' ' || i.name || ' ' || coalesce(t.name, '')), v_q) > 0)   -- mut:page_search
            and (coalesce(p_kind, '') = '' or w.kind = p_kind)) as keep,                                 -- mut:page_kind
           coalesce(b.qty_on_hand <= b.reorder_level and i.archived_at is null and w.archived_at is null, false) as low
      from (select h.item_id, h.warehouse_id, h.qty_on_hand, h.value_on_hand, r.reorder_level, r.reorder_quantity, true as stocked
              from public.stock_balances h left join public.stock_reorder_levels r on r.item_id = h.item_id and r.warehouse_id = h.warehouse_id and r.org_id = v_org
             where h.org_id = v_org                                                                     -- mut:page_org
            union all
            select r.item_id, r.warehouse_id, 0, null, r.reorder_level, r.reorder_quantity, false       -- mut:page_never
              from public.stock_reorder_levels r
             where r.org_id = v_org and not exists (select 1 from public.stock_balances h where h.item_id = r.item_id and h.warehouse_id = r.warehouse_id)) b
      join public.stock_items i on i.id = b.item_id and i.org_id = v_org
      join public.stock_units u on u.id = i.unit_id join public.stock_warehouses w on w.id = b.warehouse_id
      left join public.companies vc on vc.id = w.vendor_company_id and w.kind = 'vendor'
      left join public.stock_tags t on t.id = i.tag_id and t.org_id = v_org
     where (p_warehouse_id is null or b.warehouse_id = p_warehouse_id)
  ), pairs as materialized (
    select * from src
  ), base as (
    select * from pairs where case when v_below then low else stocked and (qty_on_hand > 0 or coalesce(p_include_zero, false)) end   -- mut:page_below
  ), stats as (
    select count(*) as total, count(distinct item_id) as items, count(distinct warehouse_id) as warehouses,
           count(*) filter (where w_kind = 'central') as central, sum(value_on_hand) as value,
           count(*) filter (where w_kind in ('site', 'yard', 'staging')) as site
      from base where keep
  )
  select greatest(1, least(greatest(coalesce(p_page, 1), 1), ceil(s.total::numeric / v_size)::integer)),
         jsonb_build_object(
           'total', s.total, 'all_total', (select count(*) from base),
           'items', s.items, 'warehouses', s.warehouses, 'central', s.central, 'site', s.site,
           -- how many rows each view holds under the same location, type, tag and search
           'views', (select jsonb_build_object('all', count(*) filter (where stocked and qty_on_hand > 0), 'zero', count(*) filter (where stocked), 'below', count(*) filter (where low))
                       from pairs where keep),
           'total_value', case when v_cost then trim_scale(coalesce(s.value, 0))::text end,
           'tags', (select coalesce(jsonb_agg(n order by n), '[]'::jsonb) from (select distinct tag_name as n from base where tag_name is not null) x),
           'shared_names', (select coalesce(jsonb_agg(w_name order by w_name), '[]'::jsonb)
                              from (select w_name from base group by w_name having count(distinct warehouse_id) > 1) y))
    into v_page, v_out
    from stats s;
  -- the page rows: order by + offset/limit; the default order is walked in item-code order through the index
  with src as not materialized (
    select b.item_id, b.warehouse_id, b.qty_on_hand, b.value_on_hand, b.reorder_level, b.reorder_quantity, b.stocked,
           i.code as i_code, i.name as i_name, u.code as u_code, u.whole_only,
           w.code as w_code, w.name as w_name, w.kind as w_kind, vc.name as vendor_name, t.name as tag_name,
           ((coalesce(p_tag, '') = '' or t.name = p_tag)                                                 -- mut:page_tag
            and (v_q = '' or strpos(lower(i.code || ' ' || i.name || ' ' || coalesce(t.name, '')), v_q) > 0)   -- mut:page_search
            and (coalesce(p_kind, '') = '' or w.kind = p_kind)) as keep,                                 -- mut:page_kind
           coalesce(b.qty_on_hand <= b.reorder_level and i.archived_at is null and w.archived_at is null, false) as low
      from (select h.item_id, h.warehouse_id, h.qty_on_hand, h.value_on_hand, r.reorder_level, r.reorder_quantity, true as stocked
              from public.stock_balances h left join public.stock_reorder_levels r on r.item_id = h.item_id and r.warehouse_id = h.warehouse_id and r.org_id = v_org
             where h.org_id = v_org                                                                     -- mut:page_org
            union all
            select r.item_id, r.warehouse_id, 0, null, r.reorder_level, r.reorder_quantity, false       -- mut:page_never
              from public.stock_reorder_levels r
             where r.org_id = v_org and v_below and not exists (select 1 from public.stock_balances h where h.item_id = r.item_id and h.warehouse_id = r.warehouse_id)) b
      join public.stock_items i on i.id = b.item_id and i.org_id = v_org
      join public.stock_units u on u.id = i.unit_id join public.stock_warehouses w on w.id = b.warehouse_id
      left join public.companies vc on vc.id = w.vendor_company_id and w.kind = 'vendor'
      left join public.stock_tags t on t.id = i.tag_id and t.org_id = v_org
     where (p_warehouse_id is null or b.warehouse_id = p_warehouse_id)
  ), pgrows as (
    select o.*, row_number() over () as rn from (
    select * from src
     where keep
       and case when v_below then low else stocked and (qty_on_hand > 0 or coalesce(p_include_zero, false)) end   -- mut:page_below
     -- for the default sort these four keys are constant null, so the order below them is the whole order
     order by case when v_sort in ('quantity', 'average', 'value') then
                case when v_desc then -1 else 1 end * case v_sort when 'quantity' then qty_on_hand when 'value' then value_on_hand
                                                       else case when qty_on_hand > 0 then round(value_on_hand / qty_on_hand, 4) end end end nulls last,
              case when v_sort = 'warehouse' and not v_desc then w_name || ' ' || w_code end collate public.stock_natural nulls last,
              case when v_sort = 'warehouse' and v_desc then w_name || ' ' || w_code end collate public.stock_natural desc nulls last,
              case when v_sort = 'item' and v_desc then i_code end collate public.stock_natural desc nulls last,
              i_code collate public.stock_natural, i_name collate "und-x-icu",
              w_code collate public.stock_natural, w_name collate "und-x-icu",
              item_id::text collate "C", warehouse_id::text collate "C"
    offset ((v_page - 1) * v_size) limit v_size) o
  )
  select coalesce(jsonb_agg(
           jsonb_build_object('item_id', s.item_id, 'item_code', s.i_code, 'item_name', s.i_name, 'unit_code', s.u_code, 'whole_only', s.whole_only,
                              'warehouse_id', s.warehouse_id, 'warehouse_code', s.w_code, 'warehouse_name', s.w_name, 'warehouse_kind', s.w_kind,
                              'qty_on_hand', trim_scale(s.qty_on_hand)::text)
           || case when s.w_kind = 'vendor' then jsonb_build_object('vendor_name', s.vendor_name) else '{}'::jsonb end
           || case when s.tag_name is not null then jsonb_build_object('tag_name', s.tag_name) else '{}'::jsonb end
           || case when v_below then jsonb_build_object('reorder_level', trim_scale(s.reorder_level)::text, 'reorder_quantity', trim_scale(s.reorder_quantity)::text) else '{}'::jsonb end
           || case when v_cost and s.stocked then jsonb_build_object('value_on_hand', s.value_on_hand::text,
                                                       'avg_cost', case when s.qty_on_hand > 0 then round(s.value_on_hand / s.qty_on_hand, 4)::text end)
                   else '{}'::jsonb end
           order by s.rn), '[]'::jsonb)
    into v_rows
    from pgrows s;
  return v_out || jsonb_build_object('page', v_page, 'rows', v_rows);
end $$;
revoke all on function public.get_stock_on_hand_page(uuid, boolean, text, text, integer, integer, text, boolean, text, text) from public, anon;
grant execute on function public.get_stock_on_hand_page(uuid, boolean, text, text, integer, integer, text, boolean, text, text) to authenticated;
