-- Restores the 3028 view and the 2769 money rules.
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
cross join lateral (select case when public.money_read_is_internal() then true
  else public.is_active_member() and not public.actor_is_light()
    and public.auth_role() in ('Admin','Executive','Finance','Project Manager')
    and exists (select 1 from public.work_orders w where w.id = r.entity_id
      and public.project_money_in_scope(w.project_id)) end as money) rights
where (public.money_read_is_internal()
   or (r.org_id = public.auth_org_id() and public.is_active_member()
       and public.record_history_visible(r.entity_type, r.entity_id)))
  and (r.entity_type <> 'work_order' or r.op <> 'update' or coalesce(rights.money, false)
    or r.changes - array['order_value','tax_amount','tax_rate','currency','tax_template','tax_treatment','closing_value'] <> '{}'::jsonb);
alter policy progress_claims_money_scope on public.progress_claims using ((select public.money_read_is_internal()) or public.project_money_in_scope(project_id));
alter policy work_order_history_money_scope on public.work_order_history using ((select public.money_read_is_internal())
  or exists (select 1 from public.work_orders w where w.id = work_order_history.work_order_id and public.project_money_in_scope(w.project_id)));
