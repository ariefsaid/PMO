-- 3278_dp_bill_cover_writers.sql — the machine and the days that a rent or fuel bill covers (REQ-26).
-- save_dp_bill_cover, remove_dp_bill_cover and get_dp_bill_covers get their real bodies. The right is dp_may_record_bill. It now
-- refuses a Project Administrator, and an Operational Manager who did not raise it, on a purchase without a project, as the bill does.
-- A machine has one row for one bill. Without a group, the rental terms of the machine on those days say how it is rented, so a person who
-- cannot read the terms states the days too. Without terms on those days nothing says which cost the bill replaces: DP_NO_TERMS 23514. The save takes
-- the id of 3275.
-- get_dp_bill_covers also answers the days of each saved hourly rental check of the bill (check true): the cost of a day counts them too. It names
-- the lines of the purchase that are fuel: who records a bill may not read the daily profit settings, so the answer holds no setting.
-- Test: supabase/tests/3275_setup_writers.test.sql. Rollback: rollback/3278_dp_bill_cover_writers_down.sql.
-- drops: save_dp_bill_cover(jsonb) | "return '{\"id\": null}'::jsonb;" | The empty answer of 3271 gives way to the saved row.
-- drops: save_dp_bill_cover(jsonb) | "select i.procurement_id into v_purchase from public.procurement_invoices i" | The same read, which keeps the bill too.
-- drops: save_dp_bill_cover(jsonb) | "where i.id = (p ->> 'invoice_id')::uuid and i.org_id = (select public.auth_org_id());" | The same test, with the organisation in a variable.
-- drops: dp_may_record_bill(uuid) | "or ((select public.actor_holds_job_role('project_administrator')) and (select public.actor_shown_prices()) and x.approved_by_id is not null))), false)" | The same arm. Two conditions follow it, so it closes one bracket less.
-- drops: get_dp_bill_covers(uuid) | "perform 1 from public.procurements x where x.id = p_procurement and x.org_id = (select public.auth_org_id());" | The organisation is read once into a variable.
-- drops: get_dp_bill_covers(uuid) | "return '[]'::jsonb;" | The empty answer of 3271 gives way to the rows.
-- drops: remove_dp_bill_cover(uuid) | "select i.procurement_id into v_purchase from public.dp_bill_covers c join public.procurement_invoices i on i.id = c.invoice_id" | The same read, which keeps the bill and the group for the audit log.
-- drops: remove_dp_bill_cover(uuid) | "where c.id = p_id and c.org_id = (select public.auth_org_id());" | The same test, with the organisation in a variable.
-- drops: remove_dp_bill_cover(uuid) | "declare v_purchase uuid;" | The real body declares more variables.
-- drops: save_dp_bill_cover(jsonb) | "declare v_purchase uuid;" | The real body declares more variables.

-- The rule of 3270 with the purchase without a project added.
create or replace function public.dp_may_record_bill(p_procurement uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select public.is_active_member()) and exists (
    select 1 from public.procurements x
     where x.id = p_procurement and x.org_id = (select public.auth_org_id())
       and ((select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance')
            or ((select public.actor_bill_job_role()) = 'equipment_officer' and public.actor_bill_purchase_scope(x.id) and (select public.actor_shown_prices()))
            or ((select public.actor_holds_job_role('project_administrator')) and (select public.actor_shown_prices()) and x.approved_by_id is not null))
       -- the two fences that the bill itself meets on a purchase without a project: a00_pa_project_purchase (2953) and zz_opm_spend_guard (2952)
       and (x.project_id is not null or not public.actor_holds_job_role('project_administrator'))  -- mut:dp_bill_pa_project
       and public.actor_sees_spend(x.project_id, x.requested_by_id)), false)  -- mut:dp_bill_opm_spend
$$;

create or replace function public.save_dp_bill_cover(p jsonb) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid; v_purchase uuid; v_invoice uuid; v_group text := p ->> 'group_key'; v_asset uuid; v_from date; v_to date; v_id uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  select i.id, i.procurement_id into v_invoice, v_purchase from public.procurement_invoices i where i.id = (p ->> 'invoice_id')::uuid and i.org_id = v_org for no key update;  -- two saves for one bill wait for each other
  if not found then raise exception 'DP_NOT_FOUND: this bill does not exist' using errcode = 'P0002'; end if;
  if not public.dp_may_record_bill(v_purchase) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  v_asset := (p ->> 'asset_id')::uuid;
  if (v_group is null and v_asset is null) or v_group not in ('machines_monthly', 'machines_day_hour', 'fuel') then
    raise exception 'DP_NOT_FOUND: a bill covers a machine or fuel' using errcode = 'P0002';
  end if;
  if v_group = 'fuel' and v_asset is not null then raise exception 'DP_NOT_FOUND: a fuel bill names no machine' using errcode = 'P0002'; end if;
  if v_group is distinct from 'fuel' and not exists (select 1 from public.equipment_assets a where a.id = v_asset and a.org_id = v_org) then
    raise exception 'DP_NOT_FOUND: this machine does not exist' using errcode = 'P0002';
  end if;
  v_from := public.dp_require_date(p ->> 'cover_from');
  v_to := public.dp_require_date(p ->> 'cover_to');
  if v_from > v_to or v_to - v_from >= 366 then
    raise exception 'DP_PERIOD: a bill covers at most 366 days, with the start before the end' using errcode = '22023';
  end if;
  v_group := coalesce(v_group, (select case r.basis when 'month' then 'machines_monthly' else 'machines_day_hour' end from public.equipment_rental_terms r
                                 where r.org_id = v_org and r.asset_id = v_asset and r.rented_from <= v_to and coalesce(r.rented_to, 'infinity') >= v_from
                                 order by r.rented_from desc limit 1));
  if v_group is null then  -- mut:dp_bill_no_guess
    raise exception 'DP_NO_TERMS: no rental terms of this machine cover these days' using errcode = '23514';
  end if;
  select c.id into v_id from public.dp_bill_covers c where c.invoice_id = v_invoice and c.asset_id is not distinct from v_asset;  -- mut:dp_bill_one_machine
  if p ? 'id' and v_id is distinct from (p ->> 'id')::uuid then  -- mut:dp_stale_cover
    raise exception 'DP_STALE: this changed since the form was opened' using errcode = '40001';
  end if;
  if v_id is null then
    insert into public.dp_bill_covers (org_id, invoice_id, group_key, asset_id, cover_from, cover_to) values (v_org, v_invoice, v_group, v_asset, v_from, v_to) returning id into v_id;
  else
    update public.dp_bill_covers c set group_key = v_group, cover_from = v_from, cover_to = v_to, created_by = (select auth.uid()), created_at = now() where c.id = v_id;
  end if;
  perform public.log_audit('dp_bill_cover.save', v_org, auth.uid(), v_id,
    jsonb_build_object('invoice_id', v_invoice, 'group_key', v_group, 'asset_id', v_asset, 'cover_from', v_from, 'cover_to', v_to));
  return jsonb_build_object('id', v_id);
end $$;

create or replace function public.remove_dp_bill_cover(p_id uuid) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_purchase uuid; v_row public.dp_bill_covers;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  select c.* into v_row from public.dp_bill_covers c where c.id = p_id and c.org_id = v_org for update;
  if not found then raise exception 'DP_NOT_FOUND: this cover does not exist' using errcode = 'P0002'; end if;
  select i.procurement_id into v_purchase from public.procurement_invoices i where i.id = v_row.invoice_id;
  if not public.dp_may_record_bill(v_purchase) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  delete from public.dp_bill_covers c where c.id = p_id;
  perform public.log_audit('dp_bill_cover.remove', v_org, auth.uid(), p_id,
    jsonb_build_object('invoice_id', v_row.invoice_id, 'group_key', v_row.group_key, 'asset_id', v_row.asset_id, 'cover_from', v_row.cover_from, 'cover_to', v_row.cover_to));
end $$;

create or replace function public.get_dp_bill_covers(p_procurement uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  perform 1 from public.procurements x where x.id = p_procurement and x.org_id = v_org;
  if not found then raise exception 'DP_NOT_FOUND: this purchase does not exist' using errcode = 'P0002'; end if;
  if not public.dp_may_record_bill(p_procurement) then
    raise exception 'DP_ROLE: you have no right to read this' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'covers', (with bills as (
                  select i.id from public.procurement_invoices i
                   where i.procurement_id = p_procurement and i.org_id = v_org
                     and i.voided_at is null and i.erp_cancelled_at is null
                     and coalesce(i.erp_docstatus, 1) <> 2 and i.amount is not null
                ), cover_rows as (
                  select b.id, b.invoice_id, b.group_key, b.asset_id, b.cover_from, b.cover_to, false as by_check
                    from public.dp_bill_covers b join bills i on i.id = b.invoice_id where b.org_id = v_org
                  union all
                  (select distinct on (k.invoice_id, k.asset_id, k.period_from, k.period_to)
                          k.id, k.invoice_id, 'machines_day_hour', k.asset_id, k.period_from, k.period_to, true  -- mut:dp_bill_check_days
                     from public.hourly_rental_checks k join bills i on i.id = k.invoice_id where k.org_id = v_org
                    order by k.invoice_id, k.asset_id, k.period_from, k.period_to, k.created_at desc, k.id)
                )
                select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'invoiceId', c.invoice_id, 'groupKey', c.group_key,
                    'assetId', c.asset_id, 'assetCode', a.code, 'assetName', a.name, 'coverFrom', c.cover_from,
                    'coverTo', c.cover_to, 'check', c.by_check) order by c.cover_from, c.group_key, c.id), '[]'::jsonb)
                  from cover_rows c left join public.equipment_assets a on a.id = c.asset_id and a.org_id = v_org),
    'fuelLineIds', (select coalesce(jsonb_agg(l.id order by l.id), '[]'::jsonb)
                      from public.procurement_items l join public.daily_profit_settings s on s.org_id = l.org_id
                     where l.procurement_id = p_procurement and l.org_id = v_org and l.stock_item_id = any (s.fuel_item_ids))); -- mut:dpr_fuel_lines
end $$;
