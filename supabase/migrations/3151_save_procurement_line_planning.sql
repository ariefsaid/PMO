-- 3151_save_procurement_line_planning.sql — #2996: a purchase's line planning is saved in one all-or-nothing call.
--
-- The screen wrote each line's category and date, then the order's date, then the work orders, in separate requests, so a
-- failure part way left some lines saved. This function calls the same three functions, in the same order, in one transaction.
-- It holds no rule of its own about who may write or which value is valid: set_procurement_line_planning,
-- set_procurement_needed_by and set_cost_attribution judge every value and raise their own refusals, which roll back the batch.
-- SECURITY INVOKER on purpose: the caller runs exactly what the caller could already run. Nothing is widened.
-- p_planning    [{item_id, category_id, needed_by}]          a null clears the value
-- p_attribution [{item_id, work_order_id, discipline_id}]    a null clears the value
-- p_order       {procurement_id, needed_by, lines}           null = the order date is not part of this save
-- A line that lacks one of its keys is refused, because the single-line functions write both values and would clear it.
-- Proven by supabase/tests/3151_save_procurement_line_planning.test.sql.
-- Rollback: supabase/migrations/rollback/3151_save_procurement_line_planning_down.sql
create function public.save_procurement_line_planning(p_planning jsonb, p_attribution jsonb default '[]'::jsonb, p_order jsonb default null)
  returns boolean language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_line jsonb;
begin
  for v_line in select * from jsonb_array_elements(coalesce(p_planning, '[]'::jsonb)) loop
    if not v_line ?& array['item_id', 'category_id', 'needed_by'] then
      raise exception 'a planning line names its item, category and date' using errcode = '22023';
    end if;
    perform public.set_procurement_line_planning((v_line ->> 'item_id')::uuid, (v_line ->> 'category_id')::uuid, (v_line ->> 'needed_by')::date);
  end loop;

  if p_order is not null then
    if not p_order ?& array['procurement_id', 'needed_by'] then
      raise exception 'an order date names its purchase and date' using errcode = '22023';
    end if;
    perform public.set_procurement_needed_by((p_order ->> 'procurement_id')::uuid, (p_order ->> 'needed_by')::date, p_order -> 'lines');
  end if;

  for v_line in select * from jsonb_array_elements(coalesce(p_attribution, '[]'::jsonb)) loop
    if not v_line ?& array['item_id', 'work_order_id', 'discipline_id'] then
      raise exception 'an attribution line names its item, work order and discipline' using errcode = '22023';
    end if;
    perform public.set_cost_attribution('procurement_item', array[(v_line ->> 'item_id')::uuid],
                                        (v_line ->> 'work_order_id')::uuid, (v_line ->> 'discipline_id')::uuid);
  end loop;
  return true;
end $$;
revoke all on function public.save_procurement_line_planning(jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.save_procurement_line_planning(jsonb, jsonb, jsonb) to authenticated;
