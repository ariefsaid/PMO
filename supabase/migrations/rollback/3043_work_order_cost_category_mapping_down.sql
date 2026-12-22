-- 3043_work_order_cost_category_mapping_down.sql — reverse 3043.
-- Guarded: retire the mapping and rollup clients and allow the rollback first; refuse to discard a populated map,
-- because its dated rows are the record of which category each past cost had (ruling 6). Audit events stay untouched.
-- One transaction, so the table lock below holds until the table is gone and no row lands after the check.
begin;
do $$ begin
  if current_setting('app.allow_3043_rollback', true) is distinct from 'yes' then
    raise exception 'Set app.allow_3043_rollback to yes after retiring cost category mapping clients';
  end if;
end $$;
do $$
begin
  -- Hold off every writer until the rollback commits.
  if to_regclass('public.work_order_cost_category_maps') is not null then
    lock table public.work_order_cost_category_maps in share row exclusive mode;
  end if;
  if to_regclass('public.work_order_cost_category_maps') is not null
     and exists (select 1 from public.work_order_cost_category_maps) then
    raise exception '3043 rollback refused: work_order_cost_category_maps has rows; preserve the dated mapping before rollback';
  end if;
end $$;
-- Drop the API before the table it returns, in one statement so a failure leaves no partial rollback.
do $$
begin
  execute 'drop function public.work_order_cost_category_rollup(uuid)';
  execute 'drop function public.set_work_order_cost_category_map(text,uuid,uuid,date)';
  execute 'drop table public.work_order_cost_category_maps';
end $$;
commit;
