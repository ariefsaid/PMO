-- 3310_claim_amounts_in_spending_list.sql — the spending list of the budget page shows the counted part of a paid claim.
-- The fault: when a claim line names a purchase that counts in project cost, 3306 counts the claim without that line. The list showed the whole claim,
-- so it did not add up to Spent. The list needs the part of each claim that Spent leaves out.
--   claim_lines_carried_in_cost ... the line ids of the paid claims of one project that a counted purchase carries. It gives no amount.
--                                   It is a definer function, because the purchase rule reads payments that the caller may not read.
--   project_claim_carried_amounts . per claim, the sum of those lines. An invoker function: the amounts come from expense_claim_lines under the
--                                   row rules of the caller, so a person gets an amount only for a claim that the person can already read.
-- The read follows the rule of the project finances read (get_project_finances): a person outside it is refused with 42501. An organisation that
-- reads its ledger from an accounting system, and a null project, get no row.
-- Tests: supabase/tests/3310_claim_amounts_in_spending_list.test.sql. Rollback: rollback/3310_claim_amounts_in_spending_list_down.sql.

create function public.claim_lines_carried_in_cost(p_project uuid) returns table(line_id uuid)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_role public.user_role := public.auth_role();
begin
  if p_project is null then return; end if;
  perform public.assert_not_light();
  if not public.is_active_member() then
    raise exception 'your account is not an active member of this organisation' using errcode = '42501';
  end if;
  if v_role is null or v_role not in ('Admin','Finance','Executive','Project Manager') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_project and p.org_id = v_org) or not public.project_money_in_scope(p_project) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return query select k.line_id from public.claim_lines_in_project_cost(array[p_project], array['Paid']) k;
end $$;
comment on function public.claim_lines_carried_in_cost(uuid) is 'The claim lines of the paid claims of one project that add nothing to its cost, because the purchase that they name counts there. Line ids only. The read follows the rule of the project finances read.';
revoke all on function public.claim_lines_carried_in_cost(uuid) from public, anon;
grant execute on function public.claim_lines_carried_in_cost(uuid) to authenticated, service_role;

create function public.project_claim_carried_amounts(p_project uuid) returns table(claim_id uuid, amount text)
  language sql stable security invoker set search_path = public, pg_temp as $$
  select l.claim_id, sum(l.amount)::text
    from public.expense_claim_lines l
   where l.id in (select k.line_id from public.claim_lines_carried_in_cost(p_project) k)
   group by l.claim_id
$$;
comment on function public.project_claim_carried_amounts(uuid) is 'Per paid claim of one project, as exact text, the part that a counted purchase carries. It reads the claim lines under the row rules of the caller.';
revoke all on function public.project_claim_carried_amounts(uuid) from public, anon;
grant execute on function public.project_claim_carried_amounts(uuid) to authenticated, service_role;
