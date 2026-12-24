-- 3062_history_and_money_scope_once.sql: record history and the project manager money rule ask their access questions once per read.
-- The rows, the masked columns, the grants and every rule stay the same.
-- 1. record_changes (latest body: 3028) asked who the reader is again for every row, asked the work order money question for
--    every kind of record, and gave its rows in no order, so the newest 50 changes of a project needed an access check on all of
--    its changes. Rows now come newest first from the index, and the money question is asked for work orders only.
-- 2. The project manager money rule (2769) read the manager's whole list of projects again for each progress claim and each
--    work order change. The list is now read once.
-- Rollback: rollback/3062_history_and_money_scope_once_down.sql.
create or replace view public.record_changes with (security_barrier=true) as
select r.seq, r.id, r.org_id, r.entity_type, r.entity_id, r.parent_type, r.parent_id,
       r.op, r.actor_id,
       case when r.entity_type = 'work_order' and not coalesce(rights.money, false)
         then r.changes - array['order_value','tax_amount','tax_rate','currency','tax_template','tax_treatment','closing_value']
         else r.changes end as changes,
       case when r.entity_type = 'work_order' and not coalesce(rights.money, false)
         then null::text else r.currency end as currency,
       r.created_at
from public.record_changes_store r
cross join lateral (select case when r.entity_type <> 'work_order' then null
  when (select public.money_read_is_internal()) then true
  else (select public.is_active_member() and not public.actor_is_light()
      and public.auth_role() in ('Admin','Executive','Finance','Project Manager'))
    and exists (select 1 from public.work_orders w where w.id = r.entity_id
      -- project_money_in_scope(w.project_id), with the reader's projects read once
      and case when w.project_id is null then (select public.actor_sees_spend(null, null))
        else not (select public.actor_money_scoped()) or w.project_id = any (array(select public.actor_money_projects())) end) end as money) rights
where ((select public.money_read_is_internal())
   or (r.org_id = (select public.auth_org_id()) and (select public.is_active_member())
       and public.record_history_visible(r.entity_type, r.entity_id)))
  and (r.entity_type <> 'work_order' or r.op <> 'update' or coalesce(rights.money, false)
    or r.changes - array['order_value','tax_amount','tax_rate','currency','tax_template','tax_treatment','closing_value'] <> '{}'::jsonb)
order by r.seq desc;

alter policy progress_claims_money_scope on public.progress_claims using (
  (select public.money_read_is_internal())
  or case when project_id is null then (select public.actor_sees_spend(null, null))
     else not (select public.actor_money_scoped()) or project_id = any (array(select public.actor_money_projects())) end);
alter policy work_order_history_money_scope on public.work_order_history using (
  (select public.money_read_is_internal())
  or exists (select 1 from public.work_orders w where w.id = work_order_history.work_order_id
    and case when w.project_id is null then (select public.actor_sees_spend(null, null))
      else not (select public.actor_money_scoped()) or w.project_id = any (array(select public.actor_money_projects())) end));
