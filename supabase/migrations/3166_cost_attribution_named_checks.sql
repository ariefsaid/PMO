-- 3166_cost_attribution_named_checks.sql — #2744: the trigger function check_cost_attribution calls one named function for each rule instead
-- of holding the rules inline, so a later change restates one small check. No behaviour change: same refusals, codes, texts, order, results.
-- The trigger keeps every read of `new`, because only it knows which columns the row has.
-- The check functions run only inside their hub: no app user can call them.
-- Reverse: rollback/3166_cost_attribution_named_checks_down.sql

-- A cash advance names no work order and no discipline.
create function public.cost_check_advance(p_kind public.expense_kind, p_work_order uuid, p_discipline uuid) returns void
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
begin
  if p_kind = 'advance' and (p_work_order is not null or p_discipline is not null) then
    raise exception 'COST_ADVANCE: a cash advance is not a cost; name the work order on the claim that settles it' using errcode = '23514';
  end if;
end $$;
revoke all on function public.cost_check_advance(public.expense_kind, uuid, uuid) from public, anon, authenticated, service_role;

-- The project that a stock document belongs to. Null when its kind or its location has none.
create function public.cost_stock_document_project(p_org uuid, p_kind text, p_project uuid, p_warehouse uuid, p_to_warehouse uuid) returns uuid
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare v_project uuid;
begin
  if p_kind in ('issue', 'return') then
    v_project := p_project;
  elsif p_kind = 'transfer' then
    select w.project_id into v_project from public.stock_warehouses w
     where w.id = p_to_warehouse and w.org_id = p_org and w.kind in ('site', 'yard', 'staging');
  elsif p_kind in ('receive', 'count') then                                                    -- mut:receive_branch
    select w.project_id into v_project from public.stock_warehouses w
     where w.id = p_warehouse and w.org_id = p_org and w.kind in ('site', 'yard', 'staging');   -- mut:receive_central
  end if;
  return v_project;
end $$;
revoke all on function public.cost_stock_document_project(uuid, text, uuid, uuid, uuid) from public, anon, authenticated, service_role;

-- The work order is on the record's project and takes new costs.
create function public.cost_check_work_order(p_org uuid, p_work_order uuid, p_project uuid, p_newly_named boolean) returns void
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
declare v_wo_org uuid; v_wo_project uuid; v_wo_status public.work_order_status;
begin
  if p_project is null then
    raise exception 'COST_WO_NO_PROJECT: this record has no project, so it cannot name a work order' using errcode = '23514';
  end if;
  select w.org_id, w.project_id, w.status into v_wo_org, v_wo_project, v_wo_status
    from public.work_orders w where w.id = p_work_order;
  if v_wo_org is distinct from p_org or v_wo_project is distinct from p_project then           -- mut:receive_project
    raise exception 'COST_WO_PROJECT: the work order belongs to another project' using errcode = '23514';
  end if;
  -- A cancelled work order takes no NEW costs; a row already on it keeps it (it was valid when written).
  if v_wo_status = 'Cancelled' and p_newly_named then
    raise exception 'COST_WO_CANCELLED: the work order is cancelled' using errcode = '23514';
  end if;
end $$;
revoke all on function public.cost_check_work_order(uuid, uuid, uuid, boolean) from public, anon, authenticated, service_role;

-- The discipline is on the organisation's list and not archived.
create function public.cost_check_discipline(p_org uuid, p_discipline uuid) returns void
  language plpgsql volatile security invoker set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.cost_disciplines d
                  where d.id = p_discipline and d.org_id = p_org and d.archived_at is null) then
    raise exception 'COST_DISCIPLINE: the discipline is not on this organisation''s list' using errcode = '23514';
  end if;
end $$;
revoke all on function public.cost_check_discipline(uuid, uuid) from public, anon, authenticated, service_role;

-- drops: check_cost_attribution() | "v_wo_org uuid; v_wo_project uuid; v_wo_status public.work_order_status;" | moved into the named check functions above
-- drops: check_cost_attribution() | "if new.kind = 'advance' and (new.work_order_id is not null or new.discipline_id is not null) then" | moved into the named check functions above
-- drops: check_cost_attribution() | "raise exception 'COST_ADVANCE: a cash advance is not a cost; name the work order on the claim that settles it' using errcode = '23514';" | moved into the named check functions above
-- drops: check_cost_attribution() | "if new.kind in ('issue', 'return') then" | moved into the named check functions above
-- drops: check_cost_attribution() | "v_project := new.project_id;" | moved into the named check functions above
-- drops: check_cost_attribution() | "elsif new.kind = 'transfer' then" | moved into the named check functions above
-- drops: check_cost_attribution() | "select w.project_id into v_project from public.stock_warehouses w" | moved into the named check functions above
-- drops: check_cost_attribution() | "where w.id = new.to_warehouse_id and w.org_id = new.org_id and w.kind in ('site', 'yard', 'staging');" | moved into the named check functions above
-- drops: check_cost_attribution() | "elsif new.kind in ('receive', 'count') then" | moved into the named check functions above
-- drops: check_cost_attribution() | "select w.project_id into v_project from public.stock_warehouses w" | moved into the named check functions above
-- drops: check_cost_attribution() | "where w.id = new.warehouse_id and w.org_id = new.org_id and w.kind in ('site', 'yard', 'staging');" | moved into the named check functions above
-- drops: check_cost_attribution() | "if v_project is null then" | moved into the named check functions above
-- drops: check_cost_attribution() | "raise exception 'COST_WO_NO_PROJECT: this record has no project, so it cannot name a work order' using errcode = '23514';" | moved into the named check functions above
-- drops: check_cost_attribution() | "end if;" | moved into the named check functions above
-- drops: check_cost_attribution() | "select w.org_id, w.project_id, w.status into v_wo_org, v_wo_project, v_wo_status" | moved into the named check functions above
-- drops: check_cost_attribution() | "from public.work_orders w where w.id = new.work_order_id;" | moved into the named check functions above
-- drops: check_cost_attribution() | "if v_wo_org is distinct from new.org_id or v_wo_project is distinct from v_project then" | moved into the named check functions above
-- drops: check_cost_attribution() | "raise exception 'COST_WO_PROJECT: the work order belongs to another project' using errcode = '23514';" | moved into the named check functions above
-- drops: check_cost_attribution() | "end if;" | moved into the named check functions above
-- drops: check_cost_attribution() | "if v_wo_status = 'Cancelled' and (tg_op = 'INSERT' or new.work_order_id is distinct from old.work_order_id) then" | moved into the named check functions above
-- drops: check_cost_attribution() | "raise exception 'COST_WO_CANCELLED: the work order is cancelled' using errcode = '23514';" | moved into the named check functions above
-- drops: check_cost_attribution() | "end if;" | moved into the named check functions above
-- drops: check_cost_attribution() | "end if;" | moved into the named check functions above
-- drops: check_cost_attribution() | "if not exists (select 1 from public.cost_disciplines d" | moved into the named check functions above
-- drops: check_cost_attribution() | "where d.id = new.discipline_id and d.org_id = new.org_id and d.archived_at is null) then" | moved into the named check functions above
-- drops: check_cost_attribution() | "raise exception 'COST_DISCIPLINE: the discipline is not on this organisation''s list' using errcode = '23514';" | moved into the named check functions above
-- drops: check_cost_attribution() | "end if;" | moved into the named check functions above
-- drops: check_cost_attribution() | "end if;" | moved into the named check functions above
CREATE OR REPLACE FUNCTION public.check_cost_attribution()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_project uuid;
begin
  if tg_table_name = 'expense_claims' then
    -- Nested, never `and`: plpgsql does not short-circuit, and only this table has a `kind` field on every row type here.
    perform public.cost_check_advance(new.kind, new.work_order_id, new.discipline_id);
  end if;
  if new.work_order_id is not null then
    case tg_table_name
      when 'timesheet_entries', 'equipment_usage_entries', 'expense_claims', 'procurements' then   -- 1580: a purchase's own header
        v_project := new.project_id;
      when 'stock_documents' then
        v_project := public.cost_stock_document_project(new.org_id, new.kind, new.project_id, new.warehouse_id, new.to_warehouse_id);
      else
        select p.project_id into v_project from public.procurements p
         where p.id = new.procurement_id and p.org_id = new.org_id;
    end case;
    perform public.cost_check_work_order(new.org_id, new.work_order_id, v_project,
      tg_op = 'INSERT' or new.work_order_id is distinct from old.work_order_id);
  end if;
  if new.discipline_id is not null and (tg_op = 'INSERT' or new.discipline_id is distinct from old.discipline_id) then
    perform public.cost_check_discipline(new.org_id, new.discipline_id);
  end if;
  return new;
end $function$;
