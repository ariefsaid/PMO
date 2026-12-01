-- 2879_stock_on_hand_page.sql — speed (#3014, #1130): the stock on-hand screen read EVERY item-and-location balance (3,831 rows, 1.23 MB, about 2 s to
-- transfer on a phone) to show 25 of them and to print six summary figures. get_stock_on_hand_page returns the one page the screen shows, with the
-- same row fields as get_stock_on_hand plus the item's tag word, and the summary of the whole filtered set (counts, value, tag options, location names
-- shared by two locations). Search, tag and order are decided here, in the order the screen sorted them in the browser (item code, item name, location
-- code, location name; codes compare numerically). get_stock_on_hand is NOT edited: its other callers read it unchanged.
-- Who may call it, which organisation's rows it reads, who sees cost, and the light-account refusal are exactly as in get_stock_on_hand
-- (1300 + the 1451 guard): authenticated only, an active member, not a light account, own organisation, value keys only for stock_can_see_cost().
-- The tag word is what any active member already reads (stock_items and stock_tags are both org-and-active-member selectable).
-- Proven by supabase/tests/2879_stock_on_hand_page.test.sql. ── REVERSE: rollback/2879_stock_on_hand_page_down.sql.
create collation if not exists public.stock_natural (provider = icu, locale = 'und-u-kn-true');   -- "ITEM-9" before "ITEM-10", as the screen's numeric compare did

create function public.get_stock_on_hand_page(
  p_warehouse_id uuid default null, p_include_zero boolean default false, p_search text default null, p_tag text default null,
  p_page integer default 1, p_page_size integer default 25) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_cost boolean; v_q text; v_size integer; v_out jsonb;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  v_cost := public.stock_can_see_cost();                                                                -- mut:page_cost
  v_q := lower(btrim(coalesce(p_search, '')));
  v_size := least(greatest(coalesce(p_page_size, 25), 1), 200);
  with base as (
    select b.item_id, b.warehouse_id, b.qty_on_hand, b.value_on_hand,
           i.code as i_code, i.name as i_name, u.code as u_code, u.whole_only,
           w.code as w_code, w.name as w_name, w.kind as w_kind, vc.name as vendor_name, t.name as tag_name
      from public.stock_balances b
      join public.stock_items i on i.id = b.item_id join public.stock_units u on u.id = i.unit_id join public.stock_warehouses w on w.id = b.warehouse_id
      left join public.companies vc on vc.id = w.vendor_company_id and w.kind = 'vendor'
      left join public.stock_tags t on t.id = i.tag_id and t.org_id = v_org
     where b.org_id = v_org                                                                             -- mut:page_org
       and (p_warehouse_id is null or b.warehouse_id = p_warehouse_id)
       and (b.qty_on_hand > 0 or coalesce(p_include_zero, false))
  ), kept as (
    select * from base
     where (coalesce(p_tag, '') = '' or tag_name = p_tag)                                                -- mut:page_tag
       and (v_q = '' or strpos(lower(i_code || ' ' || i_name || ' ' || coalesce(tag_name, '')), v_q) > 0)   -- mut:page_search
  ), stats as (
    select count(*) as total, count(distinct item_id) as items, count(distinct warehouse_id) as warehouses,
           count(*) filter (where w_kind = 'central') as central, sum(value_on_hand) as value
      from kept
  ), pg as (
    select greatest(1, least(greatest(coalesce(p_page, 1), 1), ceil(s.total::numeric / v_size)::integer)) as page from stats s
  ), sorted as (
    select k.*, row_number() over (order by k.i_code collate public.stock_natural, k.i_name collate "und-x-icu",
                                            k.w_code collate public.stock_natural, k.w_name collate "und-x-icu",
                                            k.item_id::text collate "C", k.warehouse_id::text collate "C") as rn
      from kept k
  )
  select jsonb_build_object(
           'page', (select page from pg), 'total', (select total from stats), 'all_total', (select count(*) from base),
           'items', (select items from stats), 'warehouses', (select warehouses from stats), 'central', (select central from stats),
           'total_value', case when v_cost then trim_scale(coalesce((select value from stats), 0))::text end,
           'tags', (select coalesce(jsonb_agg(n order by n), '[]'::jsonb) from (select distinct tag_name as n from base where tag_name is not null) x),
           'shared_names', (select coalesce(jsonb_agg(w_name order by w_name), '[]'::jsonb)
                              from (select w_name from base group by w_name having count(distinct warehouse_id) > 1) y),
           'rows', coalesce((
             select jsonb_agg(
                      jsonb_build_object('item_id', s.item_id, 'item_code', s.i_code, 'item_name', s.i_name, 'unit_code', s.u_code, 'whole_only', s.whole_only,
                                         'warehouse_id', s.warehouse_id, 'warehouse_code', s.w_code, 'warehouse_name', s.w_name, 'warehouse_kind', s.w_kind,
                                         'qty_on_hand', trim_scale(s.qty_on_hand)::text)
                      || case when s.w_kind = 'vendor' then jsonb_build_object('vendor_name', s.vendor_name) else '{}'::jsonb end
                      || case when s.tag_name is not null then jsonb_build_object('tag_name', s.tag_name) else '{}'::jsonb end
                      || case when v_cost then jsonb_build_object('value_on_hand', s.value_on_hand::text,
                                                                  'avg_cost', case when s.qty_on_hand > 0 then round(s.value_on_hand / s.qty_on_hand, 4)::text end)
                              else '{}'::jsonb end
                      order by s.rn)
               from sorted s, pg
              where s.rn > (pg.page - 1) * v_size and s.rn <= pg.page * v_size), '[]'::jsonb))
    into v_out;
  return v_out;
end $$;
revoke all on function public.get_stock_on_hand_page(uuid, boolean, text, text, integer, integer) from public, anon;
grant execute on function public.get_stock_on_hand_page(uuid, boolean, text, text, integer, integer) to authenticated;
