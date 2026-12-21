-- Keep event projections consistent with the work-order panel's money scope.
-- Reversal requires the explicit guard in rollback/3028_work_order_record_history_down.sql.
alter table public.record_changes rename to record_changes_store;
revoke all on public.record_changes_store from public, anon, authenticated;

create view public.record_changes with (security_barrier=true) as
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
revoke all on public.record_changes from public, anon, authenticated;
grant select on public.record_changes to authenticated;
grant select, insert, update, delete on public.record_changes to service_role;

-- Preserve owner-side maintenance and capture writes through the historical relation name.
create function public.record_changes_write() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    insert into public.record_changes_store
      (seq,id,org_id,entity_type,entity_id,parent_type,parent_id,op,actor_id,changes,currency,created_at)
      overriding system value
    values (coalesce(new.seq,nextval('public.record_changes_seq_seq')),coalesce(new.id,gen_random_uuid()),
      new.org_id,new.entity_type,new.entity_id,new.parent_type,new.parent_id,new.op,new.actor_id,
      coalesce(new.changes,'{}'::jsonb),new.currency,coalesce(new.created_at,now()))
    returning * into new;
    return new;
  elsif tg_op = 'UPDATE' then
    update public.record_changes_store set org_id=new.org_id,entity_type=new.entity_type,entity_id=new.entity_id,
      parent_type=new.parent_type,parent_id=new.parent_id,op=new.op,actor_id=new.actor_id,
      changes=new.changes,currency=new.currency,created_at=new.created_at where id=old.id;
    return new;
  else
    delete from public.record_changes_store where id=old.id;
    return old;
  end if;
end $$;
revoke all on function public.record_changes_write() from public, anon, authenticated, service_role;
create trigger record_changes_write instead of insert or update or delete on public.record_changes
  for each row execute function public.record_changes_write();
