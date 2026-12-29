-- 3145_apply_billing_template_to_work_order_down.sql — reverse of 3145. Loses no data: lists already applied stay on their work orders.
-- The issue trigger takes its own copy again (body of 2600, search path of 2690) before the shared copy goes.
drop function if exists public.apply_billing_step_template_to_work_order(uuid, uuid);
create or replace function public.instantiate_work_order_billing_steps() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_tpl uuid; v_today date; v_first public.work_order_billing_steps; v_n int;
begin
  select s.default_template_id into v_tpl
    from public.org_billing_step_settings s
    join public.billing_step_templates t on t.id = s.default_template_id and t.org_id = s.org_id and t.archived_at is null
   where s.org_id = new.org_id;
  if v_tpl is null then return new; end if;
  v_today := public.native_org_today(new.org_id);
  insert into public.work_order_billing_steps
    (org_id, work_order_id, project_id, position, name, owner_role_key, target_days, optional, hidden_from_role_keys, claim_evidence_enabled, started_on)
  select new.org_id, new.id, new.project_id, t.position, t.name, t.owner_role_key, t.target_days, t.optional, t.hidden_from_role_keys, t.claim_evidence_enabled,
         case when t.position = (select min(t2.position) from public.billing_step_template_steps t2 where t2.template_id = v_tpl) then v_today end
    from public.billing_step_template_steps t where t.template_id = v_tpl and t.org_id = new.org_id;
  get diagnostics v_n = row_count;
  if v_n = 0 then return new; end if;
  insert into public.work_order_billing_step_documents (org_id, step_id, work_order_id, position, name, required)
  select new.org_id, ws.id, new.id, d.position, d.name, d.required
    from public.billing_step_template_steps t
    join public.work_order_billing_steps ws on ws.work_order_id = new.id and ws.position = t.position
    join public.billing_step_template_documents d on d.step_id = t.id
   where t.template_id = v_tpl;
  select * into v_first from public.work_order_billing_steps s where s.work_order_id = new.id and s.started_on is not null order by s.position limit 1;
  if v_first.id is not null then perform public.notify_wo_step_opened(v_first); end if;
  return new;
end; $$;
revoke all on function public.instantiate_work_order_billing_steps() from public, anon, authenticated;
drop function if exists public.copy_billing_step_template_to_work_order(uuid, uuid, uuid, uuid);
