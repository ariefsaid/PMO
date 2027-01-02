-- Reverse of 3220_labour_count_setting.sql: the two writers as they were before, then no setting.
CREATE OR REPLACE FUNCTION public.save_labour_cost_settings(p_enabled boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_org uuid := public.labour_cost_gate(); v_was boolean;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if p_enabled is null then raise exception 'enabled is required' using errcode = '22023'; end if;
  select s.enabled into v_was from public.labour_cost_settings s where s.org_id = v_org for update;
  insert into public.labour_cost_settings (org_id, enabled, updated_by) values (v_org, p_enabled, auth.uid())
    on conflict (org_id) do update set enabled = excluded.enabled, updated_at = now(), updated_by = (select auth.uid());
  perform public.log_audit('labour_cost_settings.set', v_org, auth.uid(), v_org, jsonb_build_object('enabled', p_enabled));
  if p_enabled is distinct from coalesce(v_was, false) then
    perform public.labour_record_change(v_org, auth.uid(), case when p_enabled then 'money_on' else 'money_off' end, null, null, null, '{}');
  end if;
  if p_enabled and not exists (select 1 from public.labour_cost_classes c where c.org_id = v_org) then
    insert into public.labour_cost_classes (org_id, code, name)
      values (v_org, 'direct', 'Direct'), (v_org, 'indirect', 'Indirect'), (v_org, 'guard', 'Guard');
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public.set_labour_cost_enabled_if_current(p_expected boolean, p_enabled boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid;
  v_current boolean;
begin
  perform public.assert_not_light();
  v_org := public.labour_cost_gate();
  perform public.assert_is_active_member();
  if p_enabled is null then raise exception 'enabled is required' using errcode = '22023'; end if;
  if p_expected is null then raise exception 'expected enabled is required' using errcode = '22023'; end if;
  insert into public.labour_cost_settings (org_id, enabled, updated_by)
    values (v_org, false, auth.uid()) on conflict (org_id) do nothing;
  select enabled into v_current from public.labour_cost_settings where org_id = v_org for update;
  if v_current is distinct from p_expected then
    raise exception 'labour settings changed' using errcode = '40001';
  end if;
  perform public.save_labour_cost_settings(p_enabled);
end $function$;

drop function public.labour_count_apply(text, date, text, boolean);
drop function public.labour_count_state();
drop function public.labour_count_state_of(uuid);
drop function public.labour_project_cost_from(uuid);
drop function public.labour_count_lock(uuid);
drop function public.org_has_erp_ledger(uuid);
alter table public.labour_cost_settings
  drop constraint labour_cost_settings_count_pair,
  drop column count_from,
  drop column count_in_project_cost;
