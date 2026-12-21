-- 3039_work_order_cost_categories_down.sql — reverse 3039.
-- Guarded: refuse to discard a populated catalogue. Archived rows preserve historical identifiers;
-- export or explicitly resolve them before rolling back this foundation. Audit events stay untouched.
do $$
begin
  if to_regclass('public.work_order_cost_categories') is not null
     and exists (select 1 from public.work_order_cost_categories) then
    raise exception '3039 rollback refused: work_order_cost_categories has rows; preserve historical identifiers before rollback';
  end if;
end $$;

drop function if exists public.set_work_order_cost_category_archived_if_current(uuid, timestamptz, boolean);
drop function if exists public.rename_work_order_cost_category_if_current(uuid, timestamptz, text);
drop function if exists public.create_work_order_cost_category(text, text);
drop table if exists public.work_order_cost_categories;
drop function if exists public.work_order_cost_categories_touch_updated_at();
