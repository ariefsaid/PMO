-- Restores the 0345 and 0422 row triggers and the 2690 bodies of sync_expense_claim_amount and sync_imprest_plan_total.
drop trigger expense_claim_lines_sync_amount_ins on public.expense_claim_lines;
drop trigger expense_claim_lines_sync_amount_upd on public.expense_claim_lines;
drop trigger expense_claim_lines_sync_amount_del on public.expense_claim_lines;
drop trigger imprest_plan_lines_sync_total_ins on public.imprest_plan_lines;
drop trigger imprest_plan_lines_sync_total_upd on public.imprest_plan_lines;
drop trigger imprest_plan_lines_sync_total_del on public.imprest_plan_lines;
create or replace function public.sync_expense_claim_amount() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_claim uuid := coalesce(new.claim_id, old.claim_id);
  v_status text;
begin
  select c.status into v_status from public.expense_claims c where c.id=v_claim for update;
  if not found and tg_op='DELETE' then return null; end if;
  if not found then
    raise exception 'expense claim not found' using errcode='P0002';
  end if;
  if v_status not in ('Draft','Rejected') then
    raise exception 'expense claim content is frozen after submission' using errcode='42501';
  end if;
  update public.expense_claims c
     set amount = coalesce((select sum(l.amount) from public.expense_claim_lines l where l.claim_id = v_claim), 0)
   where c.id = v_claim and c.kind = 'claim';
  return null;
end; $$;
create trigger expense_claim_lines_sync_amount after insert or delete or update on public.expense_claim_lines
  for each row execute function public.sync_expense_claim_amount();
create or replace function public.sync_imprest_plan_total() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_plan uuid := coalesce(new.plan_id, old.plan_id);
begin
  update public.imprest_plans p
     set total = coalesce((select sum(l.planned_amount) from public.imprest_plan_lines l where l.plan_id = v_plan), 0)
   where p.id = v_plan;
  return null;
end; $$;
create trigger imprest_plan_lines_sync_total after insert or delete or update on public.imprest_plan_lines
  for each row execute function public.sync_imprest_plan_total();
