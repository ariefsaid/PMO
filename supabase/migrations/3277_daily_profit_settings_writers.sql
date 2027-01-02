-- 3277_daily_profit_settings_writers.sql — the settings of daily profit: fuel method, fuel items, ledger accounts shown apart, fuel
-- prices and cost groups (REQ-24, REQ-38, REQ-44). The four writes and get_daily_profit_setup get their real bodies.
-- An active fuel price is never overwritten: saving the same price and currency on the same start changes nothing; any other save on a
-- start held by an active price is refused (DP_FUEL_PRICE_EXISTS 23505, detail {"date": "YYYY-MM-DD"}) so the earlier price is archived first.
-- A list that comes with the list the card showed (fuel_item_ids_before, erp_only_accounts_before) changes
-- only what that person changed, so the change of another person stays. A name or a mark that a cost group save leaves out keeps its value.
-- Ledger accounts go to an Admin only. Fuel prices go to a reader who is shown prices. The audit log holds no price.
-- Test: supabase/tests/3275_setup_writers.test.sql. Rollback: rollback/3277_daily_profit_settings_writers_down.sql.
-- drops: save_fuel_price(jsonb) | "return '{\"id\": null}'::jsonb;" | The empty answer of 3271 gives way to the saved row.
-- drops: get_daily_profit_setup() | "'settings', jsonb_build_object('fuelMethod', 'stock', 'fuelItemIds', '[]'::jsonb, 'erpOnlyAccounts', '[]'::jsonb," | The start values come from the settings row now.
-- drops: get_daily_profit_setup() | "'canEdit', public.auth_role() in ('Admin', 'Finance'), 'erpConnected', false)," | erpConnected asks org_reads_erp_ledger now.
-- drops: get_daily_profit_setup() | "from public.dp_cost_groups((select public.auth_org_id())) g)," | The same read, with the organisation in a variable.
-- drops: get_daily_profit_setup() | "'fuelPrices', '[]'::jsonb," | The empty list of 3271 gives way to the live prices.

create or replace function public.save_fuel_price(p jsonb) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_starts date; v_price numeric; v_currency text; v_existing public.fuel_prices; v_id uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.auth_role() in ('Admin', 'Finance'), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  v_org := public.auth_org_id();
  v_starts := public.dp_require_date(p ->> 'starts_on');
  v_price := public.dp_require_amount(p ->> 'price_per_litre', 4, 1e10);      -- the column holds ten digits before the point
  v_currency := public.dp_require_currency(p ->> 'currency');
  perform pg_advisory_xact_lock(hashtextextended('dp_fuel_price:' || v_org, 0));
  select f.* into v_existing from public.fuel_prices f
   where f.org_id = v_org and f.starts_on = v_starts and f.archived_at is null;
  if found then
    if v_existing.price_per_litre = v_price and v_existing.currency = v_currency then
      return jsonb_build_object('id', v_existing.id);
    end if;
    raise exception 'DP_FUEL_PRICE_EXISTS: a fuel price already starts on %; archive it first, then add the new one', to_char(v_starts, 'YYYY-MM-DD')
      using errcode = '23505', detail = jsonb_build_object('date', to_char(v_starts, 'YYYY-MM-DD'))::text;  -- mut:dp_fuel_no_overwrite
  end if;
  insert into public.fuel_prices (org_id, starts_on, price_per_litre, currency) values (v_org, v_starts, v_price, v_currency)
    returning id into v_id;
  perform public.log_audit('fuel_price.save', v_org, auth.uid(), v_id, jsonb_build_object('starts_on', v_starts));
  return jsonb_build_object('id', v_id);
end $$;

create or replace function public.archive_fuel_price(p_id uuid) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_starts date;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.auth_role() in ('Admin', 'Finance'), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  v_org := public.auth_org_id();
  update public.fuel_prices f set archived_at = now() where f.id = p_id and f.org_id = v_org and f.archived_at is null returning f.starts_on into v_starts;
  if not found then raise exception 'DP_NOT_FOUND: this fuel price does not exist' using errcode = 'P0002'; end if;
  perform public.log_audit('fuel_price.archive', v_org, auth.uid(), p_id, jsonb_build_object('starts_on', v_starts));
end $$;

-- The saved list after one person changed p_before into p_new: what that person added and removed, on top of p_now.
create function public.dp_list_after(p_now text[], p_new text[], p_before jsonb) returns text[]
  language sql immutable set search_path = public, pg_temp as $$
  select coalesce(array_agg(distinct x), '{}') from unnest(p_now || p_new) x
   where not p_before ? x or (x = any (p_new) and x = any (p_now))
$$;
revoke all on function public.dp_list_after(text[], text[], jsonb) from public, anon, authenticated;
grant execute on function public.dp_list_after(text[], text[], jsonb) to service_role;

-- An account is the name of the account in the ledger (erp_account_mirror.erp_name, which erp_gl_entry_mirror.account holds).
create or replace function public.save_daily_profit_settings(p jsonb) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_row public.daily_profit_settings; v_items uuid[]; v_accounts text[];
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.auth_role() in ('Admin') or (public.auth_role() in ('Finance') and not (p ? 'erp_only_accounts')), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  v_org := public.auth_org_id();
  if jsonb_typeof(p) is distinct from 'object' or (p ? 'fuel_method' and coalesce(p ->> 'fuel_method', '') not in ('stock', 'price'))
     or (p ? 'fuel_item_ids' and jsonb_typeof(p -> 'fuel_item_ids') <> 'array') or (p ? 'erp_only_accounts' and jsonb_typeof(p -> 'erp_only_accounts') <> 'array')
     or (p ? 'fuel_item_ids_before' and jsonb_typeof(p -> 'fuel_item_ids_before') <> 'array')
     or (p ? 'erp_only_accounts_before' and jsonb_typeof(p -> 'erp_only_accounts_before') <> 'array') then
    raise exception 'the daily profit settings are malformed' using errcode = '22023';
  end if;
  insert into public.daily_profit_settings (org_id) values (v_org) on conflict (org_id) do nothing;
  select s.* into v_row from public.daily_profit_settings s where s.org_id = v_org for update;
  v_items := v_row.fuel_item_ids;
  v_accounts := v_row.erp_only_accounts;
  if p ? 'fuel_item_ids' then
    select coalesce(array_agg(distinct x::uuid), '{}') into v_items from jsonb_array_elements_text(p -> 'fuel_item_ids') x;
    if exists (select 1 from unnest(v_items) i where not exists (select 1 from public.stock_items s where s.id = i and s.org_id = v_org)) then
      raise exception 'DP_NOT_FOUND: a stock item does not exist' using errcode = 'P0002';
    end if;
    if p ? 'fuel_item_ids_before' then  -- mut:dp_list_items
      v_items := public.dp_list_after(v_row.fuel_item_ids::text[], v_items::text[], p -> 'fuel_item_ids_before')::uuid[];
    end if;
  end if;
  if p ? 'erp_only_accounts' then
    select coalesce(array_agg(distinct btrim(x)), '{}') into v_accounts from jsonb_array_elements_text(p -> 'erp_only_accounts') x;
    -- an account that is already on the list stays valid when the chart no longer holds it
    if exists (select 1 from unnest(v_accounts) a where a is null or not (a = any (v_row.erp_only_accounts)
                 or exists (select 1 from public.erp_account_mirror m where m.org_id = v_org and m.erp_name = a))) then
      raise exception 'DP_NOT_FOUND: a ledger account does not exist' using errcode = 'P0002';
    end if;
    if p ? 'erp_only_accounts_before' then  -- mut:dp_list_accounts
      v_accounts := public.dp_list_after(v_row.erp_only_accounts, v_accounts, p -> 'erp_only_accounts_before');
    end if;
  end if;
  update public.daily_profit_settings s set fuel_method = coalesce(p ->> 'fuel_method', s.fuel_method), fuel_item_ids = v_items, erp_only_accounts = v_accounts,
         updated_by = (select auth.uid()), updated_at = now() where s.org_id = v_org;
  perform public.log_audit('daily_profit_settings.save', v_org, auth.uid(), v_org,
    jsonb_build_object('before', jsonb_build_object('fuel_method', v_row.fuel_method, 'fuel_item_ids', v_row.fuel_item_ids, 'erp_only_accounts', v_row.erp_only_accounts),
                       'after', jsonb_build_object('fuel_method', coalesce(p ->> 'fuel_method', v_row.fuel_method), 'fuel_item_ids', v_items, 'erp_only_accounts', v_accounts)));
end $$;

create or replace function public.save_daily_cost_group(p jsonb) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_key text := p ->> 'group_key'; v_name text := nullif(btrim(p ->> 'name'), ''); v_mark text := p ->> 'mark';
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.auth_role() in ('Admin'), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  v_org := public.auth_org_id();
  select case when p ? 'name' then v_name else g.name end, case when p ? 'mark' then v_mark else g.mark end into v_name, v_mark
    from public.dp_cost_groups(v_org) g where g.group_key = v_key;
  if not found then raise exception 'DP_NOT_FOUND: this cost group does not exist' using errcode = 'P0002'; end if;
  if coalesce(v_mark, '') not in ('fixed', 'variable') then raise exception 'a cost group is fixed or variable' using errcode = '22023'; end if;
  if char_length(v_name) > 60 then raise exception 'the name of a cost group has at most 60 characters' using errcode = '22023'; end if;
  insert into public.daily_cost_groups as d (org_id, group_key, name, mark, updated_by) values (v_org, v_key, v_name, v_mark, auth.uid())
    on conflict (org_id, group_key) do update set name = case when p ? 'name' then excluded.name else d.name end, mark = case when p ? 'mark' then excluded.mark else d.mark end, updated_by = excluded.updated_by, updated_at = now();
  perform public.log_audit('daily_cost_group.save', v_org, auth.uid(), v_org, jsonb_build_object('group_key', v_key, 'name', v_name, 'mark', v_mark));
end $$;

-- daysUsed: the days with approved litres on which this price is in force, so the reader sees how many days a change touches.
create or replace function public.get_daily_profit_setup() returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_settings public.daily_profit_settings;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.auth_role() in ('Admin', 'Finance', 'Executive', 'Project Manager')
                  or public.actor_holds_job_role('project_control_manager') or public.actor_holds_job_role('operational_manager'), false) then
    raise exception 'DP_ROLE: you have no right to read this' using errcode = '42501';
  end if;
  v_org := public.auth_org_id();
  select s.* into v_settings from public.daily_profit_settings s where s.org_id = v_org;
  return jsonb_build_object(
    'settings', jsonb_build_object('fuelMethod', coalesce(v_settings.fuel_method, 'stock'), 'fuelItemIds', to_jsonb(coalesce(v_settings.fuel_item_ids, '{}')),
                                   'erpOnlyAccounts', to_jsonb(case when public.auth_role() in ('Admin') then coalesce(v_settings.erp_only_accounts, '{}') else '{}'::text[] end),
                                   'canEdit', public.auth_role() in ('Admin', 'Finance'), 'erpConnected', public.org_reads_erp_ledger()),
    'groups', (select jsonb_agg(jsonb_build_object('key', g.group_key, 'name', g.name, 'mark', g.mark) order by g.sort)
                 from public.dp_cost_groups(v_org) g),
    'fuelPrices', case when not public.actor_shown_prices() then '[]'::jsonb else (  -- mut:dp_fuel_prices_shown
      with prices as (
        select f.id, f.starts_on, f.price_per_litre, f.currency, lead(f.starts_on) over (order by f.starts_on) as next_start
          from public.fuel_prices f where f.org_id = v_org and f.archived_at is null),
      fuel_days as (
        select distinct u.work_date from public.equipment_usage_entries u where u.org_id = v_org and u.status = 'Approved' and u.archived_at is null and u.fuel_litres > 0),
      used as (
        select r.id, count(d.work_date) as days from prices r left join fuel_days d on d.work_date >= r.starts_on and (r.next_start is null or d.work_date < r.next_start) group by r.id)
      select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'startsOn', r.starts_on, 'pricePerLitre', r.price_per_litre, 'currency', r.currency, 'daysUsed', n.days)
                                order by r.starts_on desc), '[]'::jsonb)
        from prices r join used n on n.id = r.id) end,
    'canEditGroups', public.auth_role() in ('Admin'));
end $$;
