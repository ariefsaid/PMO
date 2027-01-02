-- 3275_equipment_monthly_cost_writers.sql — the monthly cost of a machine that the organisation owns (REQ-05, REQ-06).
--   save_equipment_monthly_cost, end_equipment_monthly_cost and get_equipment_monthly_costs get their real bodies.
--   dp_require_date, dp_require_amount and dp_require_currency read one value of a set-up form. 3276 to 3279 use them too.
-- id in a save: the row that the form was opened on, null for a new one. Another row on that start refuses the save: DP_STALE 40001. A caller
-- without the key replaces that row. 3276 to 3278 follow the same rule.
-- The costs of one machine never share a day. No row is deleted. The audit log names the machine and the dates and holds no amount.
-- Test: supabase/tests/3275_setup_writers.test.sql. Rollback: rollback/3275_equipment_monthly_cost_writers_down.sql.
-- drops: save_equipment_monthly_cost(jsonb) | "return '{\"id\": null}'::jsonb;" | The empty answer of 3271 gives way to the saved row.
-- drops: get_equipment_monthly_costs(uuid) | "return '[]'::jsonb;" | The empty answer of 3271 gives way to the rows.

-- ── one value of a form ─────────────────────────────────────────────────────────────────────────────
create function public.dp_require_date(p_value text) returns date
  language plpgsql immutable set search_path = public, pg_temp as $$
declare v date := public.odoo_safe_date(p_value);       -- null for text that is not a real YYYY-MM-DD date
begin
  if v is null or v not between date '2000-01-01' and date '2100-12-31' then
    raise exception 'DP_BAD_DATE: a date from 2000-01-01 to 2100-12-31 is required' using errcode = '23514';
  end if;
  return v;
end $$;

-- Above 0 and below p_below, with at most p_scale decimals.
create function public.dp_require_amount(p_value text, p_scale integer, p_below numeric) returns numeric
  language plpgsql immutable set search_path = public, pg_temp as $$
declare v numeric;
begin
  begin v := p_value::numeric; exception when others then v := null; end;
  if v is null or v = 'NaN'::numeric or v <= 0 or v >= p_below or round(v, p_scale) <> v then
    raise exception 'DP_BAD_AMOUNT: the amount must be above 0, with at most % decimals', p_scale using errcode = '23514';
  end if;
  return v;
end $$;

create function public.dp_require_currency(p_value text) returns text
  language plpgsql immutable set search_path = public, pg_temp as $$
begin
  if not public.is_iso_currency(upper(p_value)) then raise exception 'currency must be a current ISO 4217 code' using errcode = '22023'; end if;
  return upper(p_value);
end $$;
revoke all on function public.dp_require_date(text), public.dp_require_amount(text, integer, numeric), public.dp_require_currency(text) from public, anon, authenticated;
grant execute on function public.dp_require_date(text), public.dp_require_amount(text, integer, numeric), public.dp_require_currency(text) to service_role;

-- ── the writes ──────────────────────────────────────────────────────────────────────────────────────
create or replace function public.save_equipment_monthly_cost(p jsonb) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid; v_asset uuid; v_ownership text; v_starts date; v_amount numeric; v_currency text; v_id uuid; v_ends date;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.equipment_can_edit_terms(public.auth_role()), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  v_org := public.auth_org_id();
  -- the lock keeps two saves for one machine in order, so that their dates never overlap
  select a.id, a.ownership into v_asset, v_ownership from public.equipment_assets a where a.id = (p ->> 'asset_id')::uuid and a.org_id = v_org for no key update;
  if not found then raise exception 'DP_NOT_FOUND: this machine does not exist' using errcode = 'P0002'; end if;
  if v_ownership <> 'owned' then  -- mut:dp_monthly_owned
    raise exception 'DP_NOT_OWNED: the cost of a rented machine comes from its rental terms' using errcode = '23514';
  end if;
  v_starts := public.dp_require_date(p ->> 'starts_on');
  v_amount := public.dp_require_amount(p ->> 'amount', 2, 1e12);
  v_currency := public.dp_require_currency(p ->> 'currency');

  if p ? 'id' and exists (select 1 from public.equipment_monthly_costs c where c.org_id = v_org and c.asset_id = v_asset and c.starts_on = v_starts
                            and c.archived_at is null and c.id is distinct from (p ->> 'id')::uuid) then  -- mut:dp_stale_cost
    raise exception 'DP_STALE: this changed since the form was opened' using errcode = '40001';
  end if;
  update public.equipment_monthly_costs c set amount = v_amount, currency = v_currency
   where c.org_id = v_org and c.asset_id = v_asset and c.starts_on = v_starts and c.archived_at is null returning c.id, c.ends_on into v_id, v_ends;
  if not found then
    update public.equipment_monthly_costs c set ends_on = v_starts - 1  -- mut:dp_monthly_ends_before
     where c.org_id = v_org and c.asset_id = v_asset and c.archived_at is null and c.starts_on < v_starts and (c.ends_on is null or c.ends_on >= v_starts);
    select min(c.starts_on) - 1 into v_ends from public.equipment_monthly_costs c  -- mut:dp_monthly_before_later
     where c.org_id = v_org and c.asset_id = v_asset and c.archived_at is null and c.starts_on > v_starts;
    insert into public.equipment_monthly_costs (org_id, asset_id, starts_on, ends_on, amount, currency)
      values (v_org, v_asset, v_starts, v_ends, v_amount, v_currency) returning id into v_id;
  end if;
  perform public.log_audit('equipment_monthly_cost.save', v_org, auth.uid(), v_id, jsonb_build_object('asset_id', v_asset, 'starts_on', v_starts, 'ends_on', v_ends));
  return jsonb_build_object('id', v_id);
end $$;

create or replace function public.end_equipment_monthly_cost(p_id uuid, p_ends_on date) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_asset uuid; v_starts date; v_ends date;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.equipment_can_edit_terms(public.auth_role()), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  v_org := public.auth_org_id();
  -- the machine first, as the save locks it
  select a.id into v_asset from public.equipment_assets a
   where a.org_id = v_org and a.id = (select c.asset_id from public.equipment_monthly_costs c where c.id = p_id and c.org_id = v_org and c.archived_at is null) for no key update;
  if not found then raise exception 'DP_NOT_FOUND: this monthly cost does not exist' using errcode = 'P0002'; end if;
  select c.starts_on into v_starts from public.equipment_monthly_costs c where c.id = p_id;
  v_ends := public.dp_require_date(p_ends_on::text);
  if v_ends < v_starts or exists (select 1 from public.equipment_monthly_costs c where c.org_id = v_org and c.asset_id = v_asset and c.archived_at is null
                                    and c.starts_on > v_starts and c.starts_on <= v_ends) then
    raise exception 'DP_BAD_DATE: a cost ends on or after its start and before the next cost of the machine' using errcode = '23514';
  end if;
  update public.equipment_monthly_costs c set ends_on = v_ends where c.id = p_id;
  perform public.log_audit('equipment_monthly_cost.end', v_org, auth.uid(), p_id, jsonb_build_object('asset_id', v_asset, 'starts_on', v_starts, 'ends_on', v_ends));
end $$;

-- ── the read, with the test of equipment_rental_terms_select (2667) and of its price policy (2700) ──
create or replace function public.get_equipment_monthly_costs(p_asset uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce((public.auth_role() in ('Admin', 'Finance', 'Executive', 'Project Manager') and public.actor_shown_prices())
                  or public.equipment_can_edit_terms(public.auth_role()), false) then
    return '[]'::jsonb;
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'startsOn', c.starts_on, 'endsOn', c.ends_on, 'amount', c.amount, 'currency', c.currency)
                                    order by c.starts_on desc), '[]'::jsonb)
            from public.equipment_monthly_costs c where c.org_id = (select public.auth_org_id()) and c.asset_id = p_asset and c.archived_at is null);
end $$;
