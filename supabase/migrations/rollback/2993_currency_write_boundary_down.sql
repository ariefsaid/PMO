-- Reverses 2993: the four functions back to their text at head before 2993 (2667, 1180 and 1375 with the field-account guard and 2690's search_path); drops the code list.

create or replace function public.create_rented_equipment_asset(
  p_code text, p_name text, p_unit text, p_vendor uuid, p_rate numeric,
  p_basis text, p_currency text, p_from date, p_to date default null
) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := public.auth_org_id();
  v_asset uuid;
  v_term uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not ((public.auth_role() in ('Admin', 'Project Manager') and public.equipment_can_edit_terms(public.auth_role()))
          or public.actor_holds_job_role('equipment_officer')) then   -- mut:officer_register_rented
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_vendor is null or p_rate is null then raise exception 'a rented asset needs a vendor and a rate' using errcode = '22023'; end if;
  if p_rate::text in ('NaN','Infinity','-Infinity') or p_rate <= 0 or round(p_rate, 2) <> p_rate then raise exception 'rate must be positive with at most 2 decimals' using errcode = '22023'; end if;
  if p_basis is null or p_basis not in ('hour','day','month') then raise exception 'basis must be hour, day or month' using errcode = '22023'; end if;
  if p_currency is null or upper(p_currency) !~ '^[A-Z]{3}$' then raise exception 'currency must be a 3-letter code' using errcode = '22023'; end if;
  if p_from is null or (p_to is not null and p_to < p_from) then raise exception 'the rental period is invalid' using errcode = '22023'; end if;
  if not exists (select 1 from public.companies c where c.id = p_vendor and c.org_id = v_org) then
    raise exception 'vendor not found' using errcode = 'P0002';
  end if;
  insert into public.equipment_assets (org_id, code, name, default_unit, ownership, in_service_on)
    values (v_org, p_code, p_name, p_unit, 'rented', p_from) returning id into v_asset;
  insert into public.equipment_rental_terms (org_id, asset_id, vendor_id, rate, basis, currency, rented_from, rented_to)
    values (v_org, v_asset, p_vendor, p_rate, p_basis, upper(p_currency), p_from, p_to) returning id into v_term;
  perform public.log_audit('equipment_asset.ownership', v_org, auth.uid(), v_asset,
    jsonb_build_object('ownership', 'rented', 'in_service_on', p_from));
  perform public.log_audit('equipment_rental.create', v_org, auth.uid(), v_term,
    jsonb_build_object('asset_id', v_asset, 'vendor_id', p_vendor, 'rate', p_rate, 'basis', p_basis, 'currency', upper(p_currency), 'from', p_from, 'to', p_to));
  return v_asset;
end $$;

create or replace function public.save_equipment_rental_term(p_term jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := public.auth_org_id(); v_asset uuid; v_vendor uuid; v_rate numeric; v_basis text; v_cur text;
  v_from date; v_to date; v_id uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not public.equipment_can_edit_terms(public.auth_role()) then raise exception 'not authorized' using errcode = '42501'; end if;
  if p_term is null or jsonb_typeof(p_term) <> 'object' then raise exception 'term must be a JSON object' using errcode = '22023'; end if;
  begin
    v_asset := (p_term->>'asset_id')::uuid; v_vendor := (p_term->>'vendor_id')::uuid; v_rate := (p_term->>'rate')::numeric;
    v_from := (p_term->>'rented_from')::date; v_to := nullif(p_term->>'rented_to','')::date;
  exception when others then raise exception 'asset, vendor, rate or dates are malformed' using errcode = '22023';
  end;
  v_basis := p_term->>'basis'; v_cur := upper(coalesce(p_term->>'currency',''));
  if v_vendor is null or v_rate is null then raise exception 'a rented asset needs a vendor and a rate' using errcode = '22023'; end if;
  if v_rate::text in ('NaN','Infinity') or v_rate <= 0 or round(v_rate, 2) <> v_rate then raise exception 'rate must be positive with at most 2 decimals' using errcode = '22023'; end if;
  if v_basis is null or v_basis not in ('hour','day','month') then raise exception 'basis must be hour, day or month' using errcode = '22023'; end if;
  if v_cur !~ '^[A-Z]{3}$' then raise exception 'currency must be a 3-letter code' using errcode = '22023'; end if;
  if v_from is null or (v_to is not null and v_to < v_from) then raise exception 'the rental period is invalid' using errcode = '22023'; end if;
  if not exists (select 1 from public.equipment_assets a where a.id = v_asset and a.org_id = v_org and a.archived_at is null) then
    raise exception 'asset not found' using errcode = 'P0002';
  end if;
  -- 2667: the officer's terms right covers a rented asset; an owned asset becomes rented only through set_equipment_ownership.
  if not (public.auth_role() = 'Finance' or public.equipment_manager_rights(public.auth_role()))   -- mut:officer_owned_refused
     and exists (select 1 from public.equipment_assets a where a.id = v_asset and a.org_id = v_org and a.ownership = 'owned') then
    raise exception 'EQ_TERMS_OWNED: rental terms can only be entered on a rented machine; ask an Admin to change its ownership first' using errcode = '42501';
  end if;
  if not exists (select 1 from public.companies c where c.id = v_vendor and c.org_id = v_org) then
    raise exception 'vendor not found' using errcode = 'P0002';   -- SECURITY: the org re-assertion MUST stay
  end if;
  insert into public.equipment_rental_terms (org_id, asset_id, vendor_id, rate, basis, currency, rented_from, rented_to)
  values (v_org, v_asset, v_vendor, v_rate, v_basis, v_cur, v_from, v_to) returning id into v_id;   -- 23P01 on overlap
  update public.equipment_assets set ownership = 'rented' where id = v_asset and ownership <> 'rented';
  perform public.log_audit('equipment_rental.create', v_org, auth.uid(), v_id, jsonb_build_object('asset_id', v_asset, 'vendor_id', v_vendor,
    'rate', v_rate, 'basis', v_basis, 'currency', v_cur, 'from', v_from, 'to', v_to));
  return v_id;
end $$;

create or replace function public.tpi_create(p_work_order_id uuid, p_title text, p_test_kind text, p_planned_date date, p_vendor_id uuid,
    p_estimate numeric, p_estimate_currency text, p_note text, p_required_for text[], p_section_id uuid default null)
  returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := public.auth_org_id(); v_uid uuid := auth.uid();
  v_wo public.work_orders; v_id uuid := gen_random_uuid(); v_gates text[];
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if v_uid is null or v_org is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if public.auth_role() not in ('Admin','Project Manager','Finance','Engineer') then
    raise exception 'you cannot create an inspection' using errcode = '42501';
  end if;
  if p_section_id is not null then
    raise exception 'TPI_SECTION_UNAVAILABLE: work-order sections are not available yet' using errcode = '23514';
  end if;
  select * into v_wo from public.work_orders w where w.id = p_work_order_id and w.org_id = v_org;
  if not found or v_wo.status = 'Cancelled' then
    raise exception 'TPI_WO_SCOPE: the work order is not available for an inspection' using errcode = '23514';
  end if;
  if p_vendor_id is not null and not exists (select 1 from public.companies c where c.id = p_vendor_id and c.org_id = v_org) then
    raise exception 'TPI_VENDOR_SCOPE: the vendor is not available' using errcode = '23514';
  end if;
  if p_planned_date is null then raise exception 'TPI_PLANNED_DATE: a planned date is required' using errcode = '23514'; end if;
  if (p_estimate is null) is distinct from (p_estimate_currency is null) then
    raise exception 'TPI_ESTIMATE: an estimate needs its currency' using errcode = '23514';
  end if;
  select coalesce(array_agg(distinct g order by g), '{}') into v_gates from unnest(coalesce(p_required_for, '{}')) g;
  insert into public.third_party_inspections
    (id, org_id, work_order_id, project_id, title, test_kind, planned_date, vendor_id, estimate, estimate_currency, note, required_for, created_by)
  values (v_id, v_org, v_wo.id, v_wo.project_id, btrim(p_title), nullif(btrim(p_test_kind), ''), p_planned_date, p_vendor_id,
          p_estimate, upper(p_estimate_currency), nullif(btrim(p_note), ''), v_gates, v_uid);
  perform public.log_audit('third_party_inspection.create', v_org, v_uid, v_id, jsonb_build_object('work_order_id', v_wo.id));
  return v_id;
end $$;

create or replace function public.set_billing_plan_settings(p_target numeric, p_currency text, p_reminder_on boolean)
  returns public.org_billing_plan_settings
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org  uuid      := public.auth_org_id();
  v_cur  text      := nullif(upper(btrim(coalesce(p_currency, ''))), '');
  v_row  public.org_billing_plan_settings;
begin
  perform public.assert_not_light();
  -- SECURITY: membership, role and org re-assertions MUST stay: a SECURITY DEFINER body bypasses RLS.
  perform public.assert_is_active_member();
  if public.auth_role() is null or public.auth_role() not in ('Admin','Finance') then
    raise exception 'only Finance or an Admin can set the billing plan' using errcode = '42501';
  end if;
  if p_reminder_on is null then
    raise exception 'the reminder must be on or off' using errcode = '22023', detail = 'reminder-missing';
  end if;
  if p_target is not null then
    if not (p_target >= 0 and p_target < 1000000000000) then
      raise exception 'a monthly target is zero or more' using errcode = '23514', detail = 'target-invalid';
    end if;
    if v_cur is null or v_cur !~ '^[A-Z]{3}$' then
      raise exception 'a monthly target needs a currency' using errcode = '23514', detail = 'target-currency-missing';
    end if;
  end if;
  insert into public.org_billing_plan_settings (org_id, monthly_target, target_currency, done_not_claimed_reminder_on, updated_by, updated_at)
  values (v_org, round(p_target, 2), case when p_target is null then null else v_cur end, p_reminder_on, auth.uid(), now())
  on conflict (org_id) do update set
    monthly_target = excluded.monthly_target, target_currency = excluded.target_currency,
    done_not_claimed_reminder_on = excluded.done_not_claimed_reminder_on,
    updated_by = excluded.updated_by, updated_at = excluded.updated_at
  returning * into v_row;
  return v_row;
end; $$;

create or replace function public.set_billing_plan_month_target(p_month date, p_target numeric) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := public.auth_org_id();
  v_m   date;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if public.auth_role() is null or public.auth_role() not in ('Admin','Finance') then
    raise exception 'only Finance or an Admin can set the billing plan' using errcode = '42501';
  end if;
  if p_month is null then
    raise exception 'a month is required' using errcode = '22023', detail = 'month-missing';
  end if;
  v_m := date_trunc('month', p_month)::date;
  if p_target is null then
    delete from public.billing_plan_month_targets where org_id = v_org and month = v_m;
    return;
  end if;
  if not (p_target >= 0 and p_target < 1000000000000) then
    raise exception 'a monthly target is zero or more' using errcode = '23514', detail = 'target-invalid';
  end if;
  if not exists (select 1 from public.org_billing_plan_settings s where s.org_id = v_org and s.target_currency is not null) then
    raise exception 'set the target currency first' using errcode = '23514', detail = 'target-currency-missing';
  end if;
  insert into public.billing_plan_month_targets (org_id, month, target, updated_by, updated_at)
  values (v_org, v_m, round(p_target, 2), auth.uid(), now())
  on conflict (org_id, month) do update set target = excluded.target, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
end; $$;

drop function if exists public.is_iso_currency(text);
