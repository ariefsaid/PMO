-- Refuse rollback if the contract is absent; a later replacement needs its own rollback.
do $$ begin
  if to_regprocedure('public.set_three_way_match_settings_guarded(boolean,numeric,numeric,jsonb)') is null then
    raise exception '3027 guarded settings writer is missing';
  end if;
  if (select prosrc from pg_proc where oid = 'public.set_three_way_match_settings(boolean,numeric,numeric)'::regprocedure) is distinct from $oldbody$
declare v_org uuid := public.auth_org_id(); v_uid uuid := auth.uid();
        v_old public.org_three_way_match_settings; v_row public.org_three_way_match_settings;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if public.auth_role() is distinct from 'Admin' then
    raise exception 'only an Admin sets the three-way match' using errcode = '42501';
  end if;
  if p_enabled is null
     or p_quantity_tolerance_pct is null or not (p_quantity_tolerance_pct >= 0 and p_quantity_tolerance_pct <= 100)
     or p_amount_tolerance_pct is null or not (p_amount_tolerance_pct >= 0 and p_amount_tolerance_pct <= 100) then
    raise exception 'the three-way match needs on or off and tolerances from 0 to 100 percent' using errcode = '22023';
  end if;
  perform 1 from public.organizations where id = v_org for update;
  select * into v_old from public.org_three_way_match_settings where org_id = v_org for update;
  insert into public.org_three_way_match_settings
    (org_id, enabled, quantity_tolerance_pct, amount_tolerance_pct, enabled_at, updated_by, updated_at)
  values (v_org, p_enabled, round(p_quantity_tolerance_pct, 2), round(p_amount_tolerance_pct, 2),
          case when p_enabled then now() end, v_uid, now())
  on conflict (org_id) do update set
    enabled = excluded.enabled,
    quantity_tolerance_pct = excluded.quantity_tolerance_pct,
    amount_tolerance_pct = excluded.amount_tolerance_pct,
    enabled_at = case when excluded.enabled and not org_three_way_match_settings.enabled then excluded.enabled_at
                      else org_three_way_match_settings.enabled_at end,
    updated_by = excluded.updated_by, updated_at = excluded.updated_at
  returning * into v_row;
  perform public.log_audit('three_way_match.settings', v_org, v_uid, v_org, jsonb_build_object(
    'from', case when v_old.org_id is null then null else jsonb_build_object('enabled', v_old.enabled,
              'quantity_tolerance_pct', v_old.quantity_tolerance_pct, 'amount_tolerance_pct', v_old.amount_tolerance_pct) end,
    'to', jsonb_build_object('enabled', v_row.enabled,
              'quantity_tolerance_pct', v_row.quantity_tolerance_pct, 'amount_tolerance_pct', v_row.amount_tolerance_pct)));
  return v_row;
end $oldbody$
     or (select prosrc from pg_proc where oid = 'public.set_three_way_match_settings_guarded(boolean,numeric,numeric,jsonb)'::regprocedure) is distinct from $guardbody$
declare
  v_org uuid := public.auth_org_id();
  v_old public.org_three_way_match_settings;
  v_qty numeric;
  v_amount numeric;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if public.auth_role() is distinct from 'Admin' then
    raise exception 'only an Admin sets the three-way match' using errcode = '42501';
  end if;
  if p_expected is not null then
    if jsonb_typeof(p_expected) <> 'object'
       or not (p_expected ?& array['enabled', 'quantity_tolerance_pct', 'amount_tolerance_pct'])
       or (p_expected - array['enabled', 'quantity_tolerance_pct', 'amount_tolerance_pct']) <> '{}'::jsonb
       or jsonb_typeof(p_expected->'enabled') <> 'boolean'
       or jsonb_typeof(p_expected->'quantity_tolerance_pct') not in ('string', 'number')
       or jsonb_typeof(p_expected->'amount_tolerance_pct') not in ('string', 'number') then
      raise exception 'invalid expected settings snapshot' using errcode = '22023';
    end if;
    begin
      v_qty := (p_expected->>'quantity_tolerance_pct')::numeric;
      v_amount := (p_expected->>'amount_tolerance_pct')::numeric;
    exception when invalid_text_representation or numeric_value_out_of_range then
      raise exception 'invalid expected settings snapshot' using errcode = '22023';
    end;
    if v_qty not between 0 and 100 or v_amount not between 0 and 100 then
      raise exception 'invalid expected settings snapshot' using errcode = '22023';
    end if;
  end if;
  -- Both RPCs lock the organisation before inspecting the settings, including when no row exists.
  perform 1 from public.organizations where id = v_org for update;
  select * into v_old from public.org_three_way_match_settings where org_id = v_org for update;
  if (p_expected is null and v_old.org_id is not null)
     or (p_expected is not null and (v_old.org_id is null
       or v_old.enabled is distinct from (p_expected->>'enabled')::boolean
       or v_old.quantity_tolerance_pct is distinct from v_qty
       or v_old.amount_tolerance_pct is distinct from v_amount)) then
    raise exception 'three-way match settings changed' using errcode = '40001', detail = 'three-way-match-stale';
  end if;
  -- Reuse the established writer for validation, enabled_at, actor and audit.
  return public.set_three_way_match_settings(p_enabled, p_quantity_tolerance_pct, p_amount_tolerance_pct);
end $guardbody$ then
    raise exception '3027 settings writers changed; review rollback';
  end if;
end $$;
drop function public.set_three_way_match_settings_guarded(boolean, numeric, numeric, jsonb);
create or replace function public.set_three_way_match_settings(
  p_enabled boolean, p_quantity_tolerance_pct numeric, p_amount_tolerance_pct numeric)
  returns public.org_three_way_match_settings
  language plpgsql security definer set search_path = public, pg_catalog, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_uid uuid := auth.uid();
        v_old public.org_three_way_match_settings; v_row public.org_three_way_match_settings;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if public.auth_role() is distinct from 'Admin' then
    raise exception 'only an Admin sets the three-way match' using errcode = '42501';
  end if;
  if p_enabled is null
     or p_quantity_tolerance_pct is null or not (p_quantity_tolerance_pct >= 0 and p_quantity_tolerance_pct <= 100)
     or p_amount_tolerance_pct is null or not (p_amount_tolerance_pct >= 0 and p_amount_tolerance_pct <= 100) then
    raise exception 'the three-way match needs on or off and tolerances from 0 to 100 percent' using errcode = '22023';
  end if;
  select * into v_old from public.org_three_way_match_settings where org_id = v_org for update;
  insert into public.org_three_way_match_settings
    (org_id, enabled, quantity_tolerance_pct, amount_tolerance_pct, enabled_at, updated_by, updated_at)
  values (v_org, p_enabled, round(p_quantity_tolerance_pct, 2), round(p_amount_tolerance_pct, 2),
          case when p_enabled then now() end, v_uid, now())
  on conflict (org_id) do update set
    enabled = excluded.enabled,
    quantity_tolerance_pct = excluded.quantity_tolerance_pct,
    amount_tolerance_pct = excluded.amount_tolerance_pct,
    enabled_at = case when excluded.enabled and not org_three_way_match_settings.enabled then excluded.enabled_at
                      else org_three_way_match_settings.enabled_at end,
    updated_by = excluded.updated_by, updated_at = excluded.updated_at
  returning * into v_row;
  perform public.log_audit('three_way_match.settings', v_org, v_uid, v_org, jsonb_build_object(
    'from', case when v_old.org_id is null then null else jsonb_build_object('enabled', v_old.enabled,
              'quantity_tolerance_pct', v_old.quantity_tolerance_pct, 'amount_tolerance_pct', v_old.amount_tolerance_pct) end,
    'to', jsonb_build_object('enabled', v_row.enabled,
              'quantity_tolerance_pct', v_row.quantity_tolerance_pct, 'amount_tolerance_pct', v_row.amount_tolerance_pct)));
  return v_row;
end $$;
