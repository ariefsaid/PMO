-- 2993_currency_write_boundary.sql — new currency writes are checked at the database (#3561, #3562, #3563 under #3551).
-- What changes, for NEW writes only (no table check is added; stored rows and their currencies are untouched):
--   * is_iso_currency(text): the current ISO 4217 codes (SIX list one, published 2026-09-17), without XXX and XTS. Retired codes such as HRK are refused.
--   * create_rented_equipment_asset and save_equipment_rental_term refuse a code that is not on the list. Any listed currency stays allowed:
--     a foreign rental is legitimate, and no organisation-currency rule is added. A rate change still copies the term's own currency.
--   * tpi_create refuses an estimate with more than 2 decimals, below zero or NaN (the column would round it), and a code not on the list.
--     The work order's currency is NOT compared: no such rule exists, the estimate keeps the existing default behaviour.
--   * set_billing_plan_settings refuses a code not on the list, and refuses to change the currency of an existing target (default or month
--     target) while an amount remains (detail target-currency-locked). An unchanged currency, a reminder-only save and a first target are unaffected.
--     Clearing the default target now keeps the currency while month targets remain, instead of orphaning them.
--   * set_billing_plan_settings and set_billing_plan_month_target (restated from 1375 with the field-account guard and search_path) take one
--     org-scoped transaction lock before they read, so two concurrent writers cannot both pass the currency check. Proven by 2993_billing_target_currency_race.
-- The restated bodies are the newest ones (2667, 1180, 1375) plus the first-statement field-account guard 1461/1480 added to the live bodies
-- (assert_not_light) and the search_path 2690 set. Grants stay as they are: create or replace does not touch them. No role or RLS change.
-- drops: set_billing_plan_settings(numeric,text,boolean) | "values (v_org, round(p_target, 2), case when p_target is null then null else v_cur end, p_reminder_on, auth.uid(), now())" | the stored currency keeps the existing label while month targets remain
-- Proven by supabase/tests/2993_iso_currency_rentals, 2993_estimate_precision, 2993_billing_target_currency_lock and 2993_billing_target_currency_race (.test.sql). Reverse: rollback/2993_currency_write_boundary_down.sql

create or replace function public.is_iso_currency(p text) returns boolean
  language sql immutable parallel safe set search_path = public, pg_temp as $$
  select coalesce(p = any (array[
  'AED', 'AFN', 'ALL', 'AMD', 'AOA', 'ARS', 'AUD', 'AWG', 'AZN', 'BAM', 'BBD', 'BDT',
  'BHD', 'BIF', 'BMD', 'BND', 'BOB', 'BOV', 'BRL', 'BSD', 'BTN', 'BWP', 'BYN', 'BZD',
  'CAD', 'CDF', 'CHE', 'CHF', 'CHW', 'CLF', 'CLP', 'CNY', 'COP', 'COU', 'CRC', 'CUP',
  'CVE', 'CZK', 'DJF', 'DKK', 'DOP', 'DZD', 'EGP', 'ERN', 'ETB', 'EUR', 'FJD', 'FKP',
  'GBP', 'GEL', 'GHS', 'GIP', 'GMD', 'GNF', 'GTQ', 'GYD', 'HKD', 'HNL', 'HTG', 'HUF',
  'IDR', 'ILS', 'INR', 'IQD', 'IRR', 'ISK', 'JMD', 'JOD', 'JPY', 'KES', 'KGS', 'KHR',
  'KMF', 'KPW', 'KRW', 'KWD', 'KYD', 'KZT', 'LAK', 'LBP', 'LKR', 'LRD', 'LSL', 'LYD',
  'MAD', 'MDL', 'MGA', 'MKD', 'MMK', 'MNT', 'MOP', 'MRU', 'MUR', 'MVR', 'MWK', 'MXN',
  'MXV', 'MYR', 'MZN', 'NAD', 'NGN', 'NIO', 'NOK', 'NPR', 'NZD', 'OMR', 'PAB', 'PEN',
  'PGK', 'PHP', 'PKR', 'PLN', 'PYG', 'QAR', 'RON', 'RSD', 'RUB', 'RWF', 'SAR', 'SBD',
  'SCR', 'SDG', 'SEK', 'SGD', 'SHP', 'SLE', 'SOS', 'SRD', 'SSP', 'STN', 'SVC', 'SYP',
  'SZL', 'THB', 'TJS', 'TMT', 'TND', 'TOP', 'TRY', 'TTD', 'TWD', 'TZS', 'UAH', 'UGX',
  'USD', 'USN', 'UYI', 'UYU', 'UYW', 'UZS', 'VED', 'VES', 'VND', 'VUV', 'WST', 'XAD',
  'XAF', 'XAG', 'XAU', 'XBA', 'XBB', 'XBC', 'XBD', 'XCD', 'XCG', 'XDR', 'XOF', 'XPD',
  'XPF', 'XPT', 'XSU', 'XUA', 'YER', 'ZAR', 'ZMW', 'ZWG'
  ]), false) $$;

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
  if not public.is_iso_currency(upper(p_currency)) then raise exception 'currency must be a current ISO 4217 code' using errcode = '22023'; end if;   -- 2993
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
  if not public.is_iso_currency(v_cur) then raise exception 'currency must be a current ISO 4217 code' using errcode = '22023'; end if;   -- 2993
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
  perform public.assert_not_light();   -- 1461 put this first statement in the live body; restated so it stays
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
  if p_estimate is not null then   -- 2993: refuse rather than round, and refuse a code that is not a current ISO currency
    if p_estimate::text = 'NaN' or p_estimate < 0 or round(p_estimate, 2) <> p_estimate then
      raise exception 'TPI_ESTIMATE: an estimate is zero or more with at most 2 decimals' using errcode = '23514';
    end if;
    if not public.is_iso_currency(upper(p_estimate_currency)) then
      raise exception 'TPI_ESTIMATE: the estimate currency is not a current ISO 4217 code' using errcode = '23514';
    end if;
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
  v_old  public.org_billing_plan_settings;
  v_months boolean;
begin
  perform public.assert_not_light();   -- 1480 put this first statement in the live body; restated so it stays
  -- SECURITY: membership, role and org re-assertions MUST stay: a SECURITY DEFINER body bypasses RLS.
  perform public.assert_is_active_member();
  if public.auth_role() is null or public.auth_role() not in ('Admin','Finance') then
    raise exception 'only Finance or an Admin can set the billing plan' using errcode = '42501';
  end if;
  -- 2993: one writer at a time per organisation for everything the target currency rule reads or changes (the settings row and the month
  -- targets). Both writers take this same lock before they read; without it two calls both see the old currency and both win.
  perform pg_advisory_xact_lock(hashtextextended('billing-plan:' || v_org::text, 0));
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
    if not public.is_iso_currency(v_cur) then   -- 2993
      raise exception 'a monthly target needs a current ISO 4217 currency' using errcode = '23514', detail = 'target-currency-unsupported';
    end if;
  end if;
  -- 2993: a target's currency is part of its value. While a default or a month target still holds an amount, the currency is kept as it is:
  -- the same call may change the amount, the reminder or the day limit, never the label. Clearing the default keeps the currency
  -- while month targets remain (they share it). With nothing left, the currency may be chosen afresh.
  select * into v_old from public.org_billing_plan_settings s where s.org_id = v_org;
  select exists (select 1 from public.billing_plan_month_targets m where m.org_id = v_org) into v_months;
  if p_target is not null and v_old.target_currency is not null and v_cur <> v_old.target_currency
     and (v_old.monthly_target is not null or v_months) then
    raise exception 'the currency of an existing target cannot be changed' using errcode = '23514', detail = 'target-currency-locked';
  end if;
  insert into public.org_billing_plan_settings (org_id, monthly_target, target_currency, done_not_claimed_reminder_on, updated_by, updated_at)
  values (v_org, round(p_target, 2), case when p_target is not null then v_cur when v_months then v_old.target_currency else null end, p_reminder_on, auth.uid(), now())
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
  perform public.assert_not_light();   -- 1480 put this first statement in the live body; restated so it stays
  perform public.assert_is_active_member();
  if public.auth_role() is null or public.auth_role() not in ('Admin','Finance') then
    raise exception 'only Finance or an Admin can set the billing plan' using errcode = '42501';
  end if;
  -- 2993: one writer at a time per organisation for everything the target currency rule reads or changes (the settings row and the month
  -- targets). Both writers take this same lock before they read; without it two calls both see the old currency and both win.
  perform pg_advisory_xact_lock(hashtextextended('billing-plan:' || v_org::text, 0));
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

comment on function public.is_iso_currency(text) is '#3551: true for a current ISO 4217 currency code (upper case). Used by the new-write checks only.';
