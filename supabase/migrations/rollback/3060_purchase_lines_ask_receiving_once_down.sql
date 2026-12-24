alter policy receiving_blind_lines on public.procurement_items
  using (not (select public.order_receiving_line_blind(procurement_items.procurement_id)));
do $$
declare d text := pg_get_viewdef('public.procurement_items_masked'::regclass);
  n text := regexp_replace(d, 'NOT \(\( SELECT order_receiving_blind\(\) AS order_receiving_blind\) AND (\( SELECT order_receiving_line_blind\(x\.procurement_id\) AS order_receiving_line_blind\))\)', 'NOT \1');
begin
  if n = d then raise exception 'procurement_items_masked does not hold the guarded receiving check'; end if;
  execute 'create or replace view public.procurement_items_masked with (security_invoker = false, security_barrier = true) as ' || n;
end $$;
