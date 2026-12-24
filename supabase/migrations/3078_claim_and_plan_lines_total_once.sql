-- 3078: the amount of an expense claim and the total of a site float plan are added up once for a statement, not once for each line.
-- A save of N lines used to read the claim (or plan) N times and rewrite it N times. The triggers now run once per statement over the
-- changed lines and add up each touched parent once. Same amounts, same refusals:
--   * claim: a missing claim is refused (P0002) except when the statement deletes lines, a claim that is not Draft or Rejected is refused
--     (42501), and only a claim of kind 'claim' has its amount rewritten. The claim is locked first, as before.
--   * a statement that moves a line to another parent adds up the parent that receives it, as the earlier per-line trigger did.
-- Function names, definer status, search paths and grants are unchanged. The row trigger on each line table is replaced by one statement
-- trigger for each of insert, update and delete. Test: tests/3078_claim_and_plan_lines_total_once.test.sql.
-- Rollback: rollback/3078_claim_and_plan_lines_total_once_down.sql.
-- drops: sync_expense_claim_amount() | "v_claim uuid := coalesce(new.claim_id, old.claim_id);" | The claim (or plan) was read and rewritten once for each line. Now once for each statement and parent (3078).
-- drops: sync_expense_claim_amount() | "v_status text;" | The claim (or plan) was read and rewritten once for each line. Now once for each statement and parent (3078).
-- drops: sync_expense_claim_amount() | "select c.status into v_status from public.expense_claims c where c.id=v_claim for update;" | The claim (or plan) was read and rewritten once for each line. Now once for each statement and parent (3078).
-- drops: sync_expense_claim_amount() | "if not found and tg_op='DELETE' then return null; end if;" | The claim (or plan) was read and rewritten once for each line. Now once for each statement and parent (3078).
-- drops: sync_expense_claim_amount() | "if not found then" | The claim (or plan) was read and rewritten once for each line. Now once for each statement and parent (3078).
-- drops: sync_expense_claim_amount() | "if v_status not in ('Draft','Rejected') then" | The claim (or plan) was read and rewritten once for each line. Now once for each statement and parent (3078).
-- drops: sync_expense_claim_amount() | "set amount = coalesce((select sum(l.amount) from public.expense_claim_lines l where l.claim_id = v_claim), 0)" | The claim (or plan) was read and rewritten once for each line. Now once for each statement and parent (3078).
-- drops: sync_expense_claim_amount() | "where c.id = v_claim and c.kind = 'claim';" | The claim (or plan) was read and rewritten once for each line. Now once for each statement and parent (3078).
-- drops: sync_imprest_plan_total() | "declare v_plan uuid := coalesce(new.plan_id, old.plan_id);" | The claim (or plan) was read and rewritten once for each line. Now once for each statement and parent (3078).
-- drops: sync_imprest_plan_total() | "set total = coalesce((select sum(l.planned_amount) from public.imprest_plan_lines l where l.plan_id = v_plan), 0)" | The claim (or plan) was read and rewritten once for each line. Now once for each statement and parent (3078).
-- drops: sync_imprest_plan_total() | "where p.id = v_plan;" | The claim (or plan) was read and rewritten once for each line. Now once for each statement and parent (3078).
create or replace function public.sync_expense_claim_amount() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_ids uuid[];
  v_claim record;
begin
  if tg_op = 'INSERT' then
    select array_agg(distinct claim_id) into v_ids from new_rows;
  elsif tg_op = 'DELETE' then
    select array_agg(distinct claim_id) into v_ids from old_rows;
  else
    select array_agg(distinct claim_id) into v_ids from new_rows;
  end if;
  if v_ids is null then return null; end if;
  -- Lock and check each claim the statement wrote to, in one order.
  for v_claim in select c.id, c.status from public.expense_claims c where c.id = any (v_ids) order by c.id for update loop
    if v_claim.status not in ('Draft','Rejected') then
      raise exception 'expense claim content is frozen after submission' using errcode='42501';
    end if;
  end loop;
  if tg_op <> 'DELETE' and exists (select 1 from unnest(v_ids) x(id) where not exists (select 1 from public.expense_claims c where c.id = x.id)) then
    raise exception 'expense claim not found' using errcode='P0002';
  end if;
  update public.expense_claims c
     set amount = s.total
    from (select x.id, coalesce((select sum(l.amount) from public.expense_claim_lines l where l.claim_id = x.id), 0) as total
            from unnest(v_ids) x(id)) s
   where c.id = s.id and c.kind = 'claim';
  return null;
end; $$;

drop trigger expense_claim_lines_sync_amount on public.expense_claim_lines;
create trigger expense_claim_lines_sync_amount_ins after insert on public.expense_claim_lines
  referencing new table as new_rows for each statement execute function public.sync_expense_claim_amount();
create trigger expense_claim_lines_sync_amount_upd after update on public.expense_claim_lines
  referencing new table as new_rows for each statement execute function public.sync_expense_claim_amount();
create trigger expense_claim_lines_sync_amount_del after delete on public.expense_claim_lines
  referencing old table as old_rows for each statement execute function public.sync_expense_claim_amount();

create or replace function public.sync_imprest_plan_total() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_ids uuid[];
begin
  if tg_op = 'INSERT' then
    select array_agg(distinct plan_id) into v_ids from new_rows;
  elsif tg_op = 'DELETE' then
    select array_agg(distinct plan_id) into v_ids from old_rows;
  else
    select array_agg(distinct plan_id) into v_ids from new_rows;
  end if;
  if v_ids is null then return null; end if;
  update public.imprest_plans p
     set total = s.total
    from (select x.id, coalesce((select sum(l.planned_amount) from public.imprest_plan_lines l where l.plan_id = x.id), 0) as total
            from unnest(v_ids) x(id)) s
   where p.id = s.id;
  return null;
end; $$;

drop trigger imprest_plan_lines_sync_total on public.imprest_plan_lines;
create trigger imprest_plan_lines_sync_total_ins after insert on public.imprest_plan_lines
  referencing new table as new_rows for each statement execute function public.sync_imprest_plan_total();
create trigger imprest_plan_lines_sync_total_upd after update on public.imprest_plan_lines
  referencing new table as new_rows for each statement execute function public.sync_imprest_plan_total();
create trigger imprest_plan_lines_sync_total_del after delete on public.imprest_plan_lines
  referencing old table as old_rows for each statement execute function public.sync_imprest_plan_total();
