-- 3191_dsr_item_stages.sql: the stage names a person may pick on a daily site report line.
-- Stage names are not money. The function answers the line id, the stage name and its order. It never answers a weight, a rate, a catalogue id or a catalogue name.
-- Why: the catalogue tables are readable only by Admin, Finance, Executive and the project's own Project Manager. The people who enter and check reports cannot read them,
-- so their screens had no list to pick from.
-- Same source, name and date rule as dsr_line_rate: the weight set of the line's catalogue item with the latest start on or before the work date, and the stage is matched in lower case.
-- A listed stage matches by name in dsr_line_rate. It does not promise a rate: an item with stages and no rate for the variant lists its stages and prices nothing.
-- dsr_line_rate trims the name it is given but not the stored name, so a stored name with outer spaces could never match. Such a stage is not listed.
-- A line counts only when its contract item belongs to the project of the work order, and the weights only when they belong to the organisation of the work order.
-- Who: a person who may enter or check reports on the project of the work order, or who may read the catalogue today (Admin, Finance, Executive, the project's Project Manager).
-- A field account, an inactive member, another organisation and any other person are refused with 42501. The whole condition sits in one coalesce, so a null part never lets a caller through.
-- The new-report form has no saved report yet, so the parameters are the work order and the work date.
-- Mutation markers: dsr_stg_proj (the project of the contract item), dsr_stg_wtorg (the organisation of the weights), dsr_stg_trim (no outer spaces), dsr_stg_right (the right on the project), dsr_stg_org (the organisation of the work order), dsr_stg_date (the latest start on or before the date), dsr_stg_null (the coalesce around the whole condition, a second guard: the active-member check already refuses a caller with no role).
-- Test: supabase/tests/3191_dsr_item_stages.test.sql. Rollback: rollback/3191_dsr_item_stages_down.sql.

create function public.dsr_item_stages(p_work_order uuid, p_work_date date)
returns table (work_order_line_id uuid, stage text, "position" integer)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare w record;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if p_work_order is null or p_work_date is null then raise exception 'work order and date are required' using errcode = '22023'; end if;
  select x.id, x.project_id, x.org_id into w from public.work_orders x where x.id = p_work_order and x.org_id = (select public.auth_org_id());   -- mut:dsr_stg_org
  if w.id is null then raise exception 'work order not found' using errcode = 'P0002'; end if;
  if not coalesce(public.dsr_may_enter(w.project_id) or public.dsr_may_check(w.project_id)                                         -- mut:dsr_stg_right
       or (select public.auth_role()) in ('Admin', 'Finance', 'Executive')
       or ((select public.auth_role()) = 'Project Manager' and exists (select 1 from public.projects p where p.id = w.project_id and p.project_manager_id = (select auth.uid()))), false)   -- mut:dsr_stg_null
  then raise exception 'you cannot read stages on this project' using errcode = '42501'; end if;
  return query
    select l.id, sw.stage, sw.position
      from public.work_order_lines l
      join public.boq_items bi on bi.id = l.boq_item_id
      join public.rate_catalogue_stage_weights sw on sw.item_id = bi.catalogue_item_id
     where l.work_order_id = w.id and bi.catalogue_item_id is not null
       and bi.project_id = w.project_id                                                                                          -- mut:dsr_stg_proj
       and sw.org_id = w.org_id                                                                                                  -- mut:dsr_stg_wtorg
       and sw.stage = btrim(sw.stage)                                                                                            -- mut:dsr_stg_trim
       and sw.effective_from = (select max(s2.effective_from) from public.rate_catalogue_stage_weights s2                        -- mut:dsr_stg_date
                                 where s2.item_id = bi.catalogue_item_id and s2.org_id = w.org_id and s2.effective_from <= p_work_date)
     order by l.id, sw.position;
end $$;
revoke all on function public.dsr_item_stages(uuid, date) from public, anon;
grant execute on function public.dsr_item_stages(uuid, date) to authenticated;
