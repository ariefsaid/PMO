-- 3293_dp_erp_only_total.sql — daily profit: the cost that exists only in the connected accounting system (REQ-44). Internal.
-- One total for the period, of the accounts that the organisation named, with the latest posting date read. No account and no name comes back.
-- No row comes back without a connected ledger, without a named account, without a linked ledger project, or without a posting in the period.
-- The ledger project of a project is found as erp_journal_cost_lines finds it: one tier keeps the link in the organisation binding, the other
-- in external_project_bindings. A ledger project that two projects share is left out, because its cost belongs to neither alone (INV-3).
-- Test: supabase/tests/3292_dp_reads.test.sql. Rollback: rollback/3293_dp_erp_only_total_down.sql.
--
-- The empty body of 3271 goes:
-- drops: dp_erp_only_total(uuid,uuid,date,date) | "begin return; end" | the empty answer is replaced by the figures

create or replace function public.dp_erp_only_total(p_org uuid, p_project uuid, p_from date, p_to date) returns table (amount numeric, as_of date)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare v_accounts text[];
begin
  select s.erp_only_accounts into v_accounts from public.daily_profit_settings s where s.org_id = p_org;
  if coalesce(cardinality(v_accounts), 0) = 0 or not public.org_reads_erp_ledger() then return; end if;
  return query
  with links as (
    select m.value as container, m.key as project_id
      from public.external_org_bindings b cross join lateral jsonb_each_text(coalesce(b.config -> 'project_map', '{}'::jsonb)) m
     where b.org_id = p_org and b.external_tier = 'erpnext' and b.status = 'active'
    union all
    select pb.external_container_id, pb.project_id::text
      from public.external_project_bindings pb join public.external_org_bindings b on b.org_id = pb.org_id and b.external_tier = pb.external_tier and b.status = 'active'
     where pb.org_id = p_org and pb.external_tier = 'odoo' and pb.disconnected_at is null
  ),
  mine as (select l.container from links l where l.container <> '' group by l.container having count(*) = 1 and min(l.project_id) = p_project::text)
  select round(sum(coalesce(g.debit, 0) - coalesce(g.credit, 0)), 2), max(g.posting_date)
    from public.erp_gl_entry_mirror g
   where g.org_id = p_org and g.project in (select m.container from mine m) and g.account = any (v_accounts)
     and g.posting_date between p_from and p_to and not g.is_cancelled and coalesce(g.erp_docstatus, 1) <> 2
  having count(*) > 0;
end $$;
