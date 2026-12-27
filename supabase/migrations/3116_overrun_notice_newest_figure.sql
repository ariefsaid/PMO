-- The overrun notice of a contract line kept the figure of the first crossing while the quantity went on rising.
-- It now holds the newest figure and contract quantity. The project manager is still told once for each crossing.
-- Test: supabase/tests/1126_quantity_overrun.test.sql. Rollback: rollback/3116_overrun_notice_newest_figure_down.sql.
-- drops: qcr_evaluate_items(uuid[]) | "r record; v_kind text; v_over boolean; v_figure numeric; v_inserted integer; v_pm uuid; v_code text; v_proj text;" | the insert now updates the figure on conflict and says whether the row is new
-- drops: qcr_evaluate_items(uuid[]) | "insert into public.quantity_overrun_notices (boq_item_id, kind, org_id, figure, contract_quantity)" | the insert now updates the figure on conflict and says whether the row is new
-- drops: qcr_evaluate_items(uuid[]) | "on conflict (boq_item_id, kind) do nothing;" | the insert now updates the figure on conflict and says whether the row is new
-- drops: qcr_evaluate_items(uuid[]) | "get diagnostics v_inserted = row_count;" | the insert now updates the figure on conflict and says whether the row is new
-- drops: qcr_evaluate_items(uuid[]) | "if v_inserted = 1 then" | the insert now updates the figure on conflict and says whether the row is new
CREATE OR REPLACE FUNCTION public.qcr_evaluate_items(p_items uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  r record; v_kind text; v_over boolean; v_figure numeric; v_inserted boolean; v_pm uuid; v_code text; v_proj text;
begin
  if p_items is null or cardinality(p_items) = 0 then return; end if;
  for r in select f.* from public.qcr_figures(p_items) f loop
    foreach v_kind in array array['progress','forecast'] loop
      v_over := case v_kind when 'progress' then r.over_progress else r.over_forecast end;
      v_figure := case v_kind when 'progress' then r.progress_quantity else r.forecast_quantity end;
      if not v_over then
        delete from public.quantity_overrun_notices n where n.boq_item_id = r.boq_item_id and n.kind = v_kind;
        continue;
      end if;
      insert into public.quantity_overrun_notices as n (boq_item_id, kind, org_id, figure, contract_quantity)
      values (r.boq_item_id, v_kind, r.org_id, v_figure, r.contract_quantity)
      -- 3116: the notice keeps the newest figure. Only a new row tells the project manager; an unchanged figure writes nothing.
      on conflict (boq_item_id, kind) do update set figure = excluded.figure, contract_quantity = excluded.contract_quantity
        where (n.figure, n.contract_quantity) is distinct from (excluded.figure, excluded.contract_quantity)
      returning (n.xmax = 0) into v_inserted;
      if v_inserted then
        select p.project_manager_id, b.item_code, p.name into v_pm, v_code, v_proj
          from public.boq_items b join public.projects p on p.id = b.project_id where b.id = r.boq_item_id;
        begin
          perform public.notify_workflow_user(r.org_id, v_pm,
            'Contract quantity exceeded',
            format('%s on %s: %s %s the contract quantity of %s. Raise a quantity change request.',
                   v_code, v_proj, case v_kind when 'progress' then 'reported progress of' else 'the forecast of' end,
                   v_figure, r.contract_quantity),
            'warning', 'project', r.project_id, v_proj);
        exception when others then null;  -- a notification never blocks the money write that triggered the check
        end;
      end if;
    end loop;
  end loop;
end; $function$;
