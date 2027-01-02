-- 3220_labour_count_setting.sql — an organisation without a ledger may count labour in project cost from a start date (ADR-0120, amendment).
--   labour_cost_settings: count_in_project_cost and count_from. Both are set, or neither.
--   org_has_erp_ledger: the rule of org_reads_erp_ledger for one organisation, so a job or a trigger without a signed-in user can ask it.
--   labour_project_cost_from: the one gate. It gives the start date only while cost in money is on, counting is on and no ledger is read.
--   labour_count_state, labour_count_apply: read and change the setting. Apply works the effect out again under a lock of the
--   organisation, and saves only when it is the effect that the person confirmed.
--   save_labour_cost_settings, set_labour_cost_enabled_if_current: cost in money stays on while labour counts.
-- Proven by supabase/tests/3220_labour_count_setting.test.sql. Reverse: rollback/3220_labour_count_setting_down.sql.
-- drops: save_labour_cost_settings(boolean) | "on conflict (org_id) do update set enabled = excluded.enabled, updated_at = now(), updated_by = auth.uid();" | the same line, with the caller asked once

alter table public.labour_cost_settings
  add column count_in_project_cost boolean not null default false,
  add column count_from date,
  add constraint labour_cost_settings_count_pair check (count_in_project_cost = (count_from is not null));

create function public.org_has_erp_ledger(p_org uuid) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return exists (
    select 1 from public.external_org_bindings b
     where b.org_id = p_org and b.status = 'active'
       and (b.external_tier = 'erpnext'
            or (b.external_tier = 'odoo' and b.activated_at is not null and nullif(b.config->>'ledger_basis_at', '') is not null)));
end $$;

create function public.labour_project_cost_from(p_org uuid) returns date
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return (select s.count_from from public.labour_cost_settings s
           where s.org_id = p_org and s.enabled and s.count_in_project_cost                                              -- mut:gate_on
             and not public.org_has_erp_ledger(p_org));                                                                  -- mut:gate_ledger
end $$;

-- Every writer of the setting takes this lock first, so a save, a confirm and a new connection cannot cross.
create function public.labour_count_lock(p_org uuid) returns void
language plpgsql set search_path = public, pg_temp as $$
declare
  v_end timestamptz := clock_timestamp() + coalesce(nullif(current_setting('lock_timeout')::interval, interval '0'), interval '5 seconds');
begin
  -- It asks again and again and never stands in the queue: a change of hours or rates takes the lock shared (3226), and would wait
  -- behind a queued request while it holds rows that the first in the queue needs.
  while not pg_try_advisory_xact_lock(hashtextextended('labour_count:' || p_org::text, 0)) loop                          -- mut:lock_no_queue
    if clock_timestamp() > v_end then raise exception 'the labour setting is in use' using errcode = '55P03'; end if;
    perform pg_sleep(0.05);
  end loop;
end $$;

create function public.labour_count_state_of(p_org uuid) returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return case when public.org_has_erp_ledger(p_org) then 'ledger'
              when not public.labour_cost_enabled(p_org) then 'money_off'
              when public.labour_project_cost_from(p_org) is not null then 'counted'
              else 'off' end;
end $$;

create function public.labour_count_state() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id();
begin
  perform public.assert_not_light();
  if not public.is_active_member() or coalesce(public.auth_role() not in ('Admin', 'Finance', 'Executive'), true) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return (select jsonb_build_object('state', public.labour_count_state_of(v_org), 'from', public.labour_project_cost_from(v_org),
                                    'changed_at', c.at, 'changed_by', p.full_name)
            from (values (1)) one(x)
            left join lateral (select h.at, h.actor_id from public.labour_cost_changes h
                                where h.org_id = v_org and h.kind in ('count_on', 'count_moved', 'count_off', 'count_auto_off')
                                order by h.at desc limit 1) c on true
            left join public.profiles p on p.id = c.actor_id and p.org_id = v_org);
end $$;

create function public.labour_count_apply(p_mode text, p_from date, p_fingerprint text, p_money_off boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := public.labour_cost_gate();
  v_before date;
  v_effect jsonb;
  v_detail jsonb;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.labour_count_lock(v_org);                                                                               -- mut:apply_lock
  v_effect := public.labour_count_effect(p_mode, p_from, p_money_off);
  if v_effect->>'fingerprint' is distinct from p_fingerprint then                                                        -- mut:apply_fingerprint
    raise exception 'LCM_EFFECT_CHANGED: the figures changed' using errcode = '40001';
  end if;
  v_before := public.labour_project_cost_from(v_org);
  if p_mode = 'move' and p_from = v_before then return; end if;

  update public.labour_cost_settings
     set count_in_project_cost = p_mode <> 'off', count_from = case when p_mode <> 'off' then p_from end, updated_at = now(), updated_by = (select auth.uid())
   where org_id = v_org;
  v_detail := jsonb_build_object('projects', (select count(*) from jsonb_array_elements(v_effect->'projects') p where (p->>'labour')::numeric <> 0))
    || case when p_mode <> 'off' then jsonb_build_object('count_from', p_from) else '{}'::jsonb end
    || case when v_before is not null then jsonb_build_object('previous_count_from', v_before) else '{}'::jsonb end;
  perform public.labour_record_change(v_org, auth.uid(), case p_mode when 'on' then 'count_on' when 'move' then 'count_moved' else 'count_off' end,
                                      null, null, null, v_detail);
  if p_money_off then perform public.save_labour_cost_settings(false); end if;
end $$;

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
  perform public.labour_count_lock(v_org);
  if not p_enabled and exists (select 1 from public.labour_cost_settings s where s.org_id = v_org and s.count_in_project_cost) then   -- mut:count_on
    raise exception 'LCM_COUNT_ON: labour counts in project cost' using errcode = '23514';
  end if;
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

-- The guard of a turn-off is in save_labour_cost_settings, which this one calls. It takes the lock before it locks the row.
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
  perform public.labour_count_lock(v_org);
  insert into public.labour_cost_settings (org_id, enabled, updated_by)
    values (v_org, false, auth.uid()) on conflict (org_id) do nothing;
  select enabled into v_current from public.labour_cost_settings where org_id = v_org for update;
  if v_current is distinct from p_expected then
    raise exception 'labour settings changed' using errcode = '40001';
  end if;
  perform public.save_labour_cost_settings(p_enabled);
end $function$;

revoke all on function public.org_has_erp_ledger(uuid), public.labour_project_cost_from(uuid), public.labour_count_lock(uuid),
  public.labour_count_state_of(uuid) from public, anon, authenticated;
revoke all on function public.labour_count_state(), public.labour_count_apply(text, date, text, boolean) from public, anon;
grant execute on function public.labour_count_state(), public.labour_count_apply(text, date, text, boolean) to authenticated;
