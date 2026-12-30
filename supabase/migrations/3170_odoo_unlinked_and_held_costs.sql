-- 3170_odoo_unlinked_and_held_costs.sql — #1507: what the Odoo ledger status leaves out is named and counted.
--   unlinked: get_odoo_ledger_health and get_odoo_statement also name the cost accounts no project is linked to (at most 20, like unmapped).
--   unmapped: get_odoo_ledger_health also lists issued-material cost on an account without a budget category.
--   stockCostsHeld: both say how many issued-material costs wait in odoo_stock_cost_held_lines (3167) because no account was found for them.
-- odoo_stock_costs_held() is that count, for the roles that read the status and their own organisation only. It is a definer function because
-- a Project Manager or an Engineer reads the status but not the table, and "up to date" must not show to them while a cost waits.
-- Both readers stay security invoker with the same role checks and grants. No project total changes.
-- Rollback: rollback/3170_odoo_unlinked_and_held_costs_down.sql
-- drops: get_odoo_ledger_health(uuid) | "select *, case when project is null then 'unattributed' when links <> 1 then 'unlinked' when not is_mapped then 'unmapped' end reason from lines" | stock costs are added to the same rows, so the columns are named
-- drops: get_odoo_ledger_health(uuid) | "'credit', round(coalesce(sum(c) filter (where reason = 'unlinked'), 0), 2)::text)" | the account names follow
-- drops: get_odoo_ledger_health(uuid) | "'check', v_check, 'lastGood', v_good, 'unmapped', v_un, 'unattributed', v_ua, 'unlinked', v_ul, 'stockHeld', v_held);" | stockCostsHeld is added
-- drops: get_odoo_statement(text,jsonb,uuid) | "return jsonb_build_object('state', 'complete', 'companyLabel', v_company, 'generation', v_gen," | stockCostsHeld is added to the generation
-- drops: get_odoo_statement(text,jsonb,uuid) | "'unlinked', case when v_acc is null then (select jsonb_build_object('count', count(*), 'debit', coalesce(sum(coalesce(m.debit,0)),0), 'credit', coalesce(sum(coalesce(m.credit,0)),0))" | the account names follow
-- drops: get_odoo_statement(text,jsonb,uuid) | "'generation', v_gen," | stockCostsHeld is added to the generation
begin;

create function public.odoo_stock_costs_held() returns integer
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id();
begin
  if v_org is null or not coalesce(public.is_active_member(), false)
     or coalesce(public.auth_role()::text, '') not in ('Admin','Finance','Executive','Project Manager','Engineer') then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  perform public.assert_not_light();
  -- The rule of the product names (3167): only while the feed runs for this organisation.
  return (select count(*)::int from public.odoo_stock_cost_held_lines h where h.org_id = v_org
             and exists (select 1 from public.external_domain_ownership w where w.org_id = v_org and w.domain = 'inventory' and w.external_tier = 'odoo'));
end $$;
revoke all on function public.odoo_stock_costs_held() from public, anon, authenticated;
grant execute on function public.odoo_stock_costs_held() to authenticated;

CREATE OR REPLACE FUNCTION public.get_odoo_ledger_health(p_project_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_role text := public.auth_role()::text;
  v_wide boolean := v_role in ('Admin','Finance','Executive');
  v_b record;
  v_acc text;
  v_asof timestamptz; v_cursor text; v_flag timestamptz; v_caught boolean; v_census text; v_pos text; v_checkpos text; v_checkat timestamptz; v_stale boolean;
  v_state text; v_healthy boolean;
  v_check jsonb; v_good jsonb;
  v_un jsonb; v_ua jsonb; v_ul jsonb; v_held jsonb;
  v_waiting integer;
begin
  if v_org is null or not coalesce(public.is_active_member(), false) then raise exception 'Not permitted' using errcode = '42501'; end if;
  if not v_wide and not (v_role in ('Project Manager','Engineer') and p_project_id is not null) then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  if p_project_id is not null and not exists (select 1 from public.projects p where p.id = p_project_id and p.org_id = v_org) then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  select b.status, b.config into v_b from public.external_org_bindings b
   where b.org_id = v_org and b.external_tier = 'odoo' and b.activated_at is not null limit 1;
  v_healthy := case when found then v_b.status = 'active' and coalesce(v_b.config#>>'{connection,state}', '') in ('healthy','credential-expiring','degraded') else false end;

  select w.updated_at, w.watermark_cursor into v_asof, v_cursor from public.external_sync_watermarks w
   where w.org_id = v_org and w.external_tier = 'odoo' and w.domain = 'ledger:odoo';
  select w.updated_at, w.watermark_cursor = 'true' into v_flag, v_caught from public.external_sync_watermarks w
   where w.org_id = v_org and w.external_tier = 'odoo' and w.domain = 'ledger-caught-up:odoo';
  v_asof := greatest(v_asof, v_flag);
  v_census := case when v_cursor like '{%' then v_cursor::jsonb->>'census_done_at' end;
  v_pos := case when v_cursor like '{%' then coalesce(v_cursor::jsonb->>'w', '') || '|' || coalesce(v_cursor::jsonb->>'id', '') end;
  v_caught := coalesce(v_caught, false);
  v_state := case when not v_healthy then 'unavailable' when v_asof is null or not v_caught then 'catching-up'
                  when now() - v_asof > interval '30 minutes' then 'stale' else 'fresh' end;
  -- The flag is written when a pass finishes; a pass that dies leaves a stale "true", so a flag older than 30 minutes is not caught up.
  v_caught := v_caught and v_flag is not null and now() - v_flag <= interval '30 minutes';

  -- Issued-material costs the feed cannot place on an account: a count only, for every role that reads the state (#1507).
  v_waiting := public.odoo_stock_costs_held();

  if v_wide then
    select jsonb_build_object('status', c.status, 'checkedAt', c.checked_at, 'cutoff', c.cutoff, 'reason', c.reason, 'accounts', c.accounts,
                              'accountsChecked', c.accounts_checked) into v_check
      from public.odoo_ledger_checks c where c.org_id = v_org order by c.checked_at desc, c.id desc limit 1;
    select jsonb_build_object('status', c.status, 'checkedAt', c.checked_at, 'cutoff', c.cutoff, 'accounts', c.accounts,
                              'accountsChecked', c.accounts_checked), c.feed_position, c.checked_at into v_good, v_checkpos, v_checkat
      from public.odoo_ledger_checks c where c.org_id = v_org and c.status <> 'not-checked' order by c.checked_at desc, c.id desc limit 1;
    -- A real result is current only for the feed position it covered and only if it is newer than the last census.
    v_stale := v_good is not null and (v_checkpos is distinct from v_pos or (v_census is not null and v_checkat < v_census::timestamptz));
    if v_good is not null then v_good := v_good || jsonb_build_object('feedPosition', v_checkpos, 'stale', v_stale); end if;
    if v_check is not null and v_check->>'status' <> 'not-checked' then v_check := v_check || jsonb_build_object('feedPosition', v_checkpos, 'stale', v_stale); end if;

    if p_project_id is not null then
      select b.external_container_id into v_acc from public.external_project_bindings b
       where b.org_id = v_org and b.project_id = p_project_id and b.external_tier = 'odoo';
    end if;
    -- #2340: the products whose stock cost lines are held, by name (at most 20; the counts cover all). Only while the feed runs for this organisation.
    if p_project_id is null and exists (select 1 from public.external_domain_ownership w
                                         where w.org_id = v_org and w.domain = 'inventory' and w.external_tier = 'odoo') then
      select case when count(*) > 0 then jsonb_build_object('lines', sum(p.n), 'productCount', count(*),
               'products', jsonb_agg(p.product_name order by p.product_name, p.odoo_product_id) filter (where p.k <= 20)) end into v_held
        from (select x.odoo_product_id, min(x.product_name) as product_name, count(*) as n, row_number() over (order by min(x.product_name), x.odoo_product_id) as k
                from public.odoo_stock_cost_held_lines x where x.org_id = v_org group by x.odoo_product_id) p;
    end if;
    -- Links and the account map are looked up once per distinct (project, account), not once per mirrored line.
    with grp as (
      select m.account, m.project, count(*) n, sum(coalesce(m.debit,0)) d, sum(coalesce(m.credit,0)) c
        from public.erp_gl_entry_mirror m
       where m.org_id = v_org and m.voucher_type = 'account.move' and not m.is_cancelled
         and (p_project_id is null or (v_acc is not null and m.project = v_acc))
       group by m.account, m.project
    ), lines as (
      select g.*,
             (select count(*) from public.external_project_bindings b where b.org_id = v_org and b.external_tier = 'odoo' and b.external_container_id = g.project) links,
             exists (select 1 from public.budget_category_account_map k where k.org_id = v_org and k.erp_account = g.account) is_mapped
        from grp g
    ), stock as (
      -- Issued material on an account without a budget category (#1507): the amounts that count in a project's actuals, from the published
      -- snapshot, because the amounts of the feed's own table are not readable here. The line count comes from that table.
      select s.account, sum(coalesce(s.debit,0)) d, sum(coalesce(s.credit,0)) c
        from public.erp_actuals_snapshot s
       where s.org_id = v_org and s.source_report = 'Odoo stock issue' and s.project_id is not null
         and (p_project_id is null or s.project_id = p_project_id)
         and s.snapshot_id = (select g.snapshot_id from public.erp_actuals_snapshot g where g.org_id = v_org order by g.created_at desc, g.id desc limit 1)
         and not exists (select 1 from public.budget_category_account_map k where k.org_id = v_org and k.erp_account = s.account)
       group by s.account
    ), tagged as (
      select account, project, n, d, c, case when project is null then 'unattributed' when links <> 1 then 'unlinked' when not is_mapped then 'unmapped' end reason from lines
      union all
      select s.account, null, count(*), s.d, s.c, 'unmapped'
        from stock s
        join public.odoo_stock_cost_lines l on l.org_id = v_org and l.account = s.account and not l.is_cancelled and not l.double_count_risk
         and (p_project_id is null or l.analytic_account_id = v_acc)
         and l.analytic_account_id in (select b.external_container_id from public.external_project_bindings b where b.org_id = v_org and b.external_tier = 'odoo'
                                        group by b.external_container_id having count(*) = 1)
       group by s.account, s.d, s.c
    )
    select
      jsonb_build_object('count', coalesce(sum(n) filter (where reason = 'unmapped'), 0), 'debit', round(coalesce(sum(d) filter (where reason = 'unmapped'), 0), 2)::text,
        'credit', round(coalesce(sum(c) filter (where reason = 'unmapped'), 0), 2)::text,
        'accounts', coalesce((select jsonb_agg(a order by a) from (select distinct t2.account a from tagged t2 where t2.reason = 'unmapped' order by 1 limit 20) z), '[]'::jsonb)),
      jsonb_build_object('count', coalesce(sum(n) filter (where reason = 'unattributed'), 0), 'debit', round(coalesce(sum(d) filter (where reason = 'unattributed'), 0), 2)::text,
        'credit', round(coalesce(sum(c) filter (where reason = 'unattributed'), 0), 2)::text),
      jsonb_build_object('count', coalesce(sum(n) filter (where reason = 'unlinked'), 0), 'debit', round(coalesce(sum(d) filter (where reason = 'unlinked'), 0), 2)::text,
        'credit', round(coalesce(sum(c) filter (where reason = 'unlinked'), 0), 2)::text,
        'accounts', coalesce((select jsonb_agg(a order by a) from (select distinct coalesce(r.name, t3.project) a from tagged t3
          left join public.external_master_records r on r.org_id = v_org and r.external_tier = 'odoo' and r.kind = 'analytic_account' and r.external_id = t3.project
         where t3.reason = 'unlinked' order by 1 limit 20) z), '[]'::jsonb))
      into v_un, v_ua, v_ul from tagged;
    -- A project's scope has only its own lines: the company-wide reasons are not "for the same scope".
    if p_project_id is not null then v_ua := null; v_ul := null; end if;
  end if;

  return jsonb_build_object('state', v_state, 'asOf', v_asof, 'caughtUp', v_caught, 'lastCensus', v_census,
    'check', v_check, 'lastGood', v_good, 'unmapped', v_un, 'unattributed', v_ua, 'unlinked', v_ul, 'stockHeld', v_held, 'stockCostsHeld', v_waiting);
end $function$;

CREATE OR REPLACE FUNCTION public.get_odoo_statement(p_kind text, p_period jsonb, p_project_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_role text := public.auth_role()::text;
  v_fy int;
  v_pk text; v_start date;
  v_cs date; v_ce date; v_ps date; v_pe date;
  v_acc text;
  v_wide boolean;
  v_s date; v_e date; v_side int;
  v_accts jsonb; v_rep jsonb;
  v_cur jsonb; v_pri jsonb; v_prov jsonb;
  v_gen jsonb;
  v_proj jsonb;
  v_has boolean;
  v_company text;
  v_held integer;
begin
  if p_kind is null or p_kind not in ('trial_balance','profit_and_loss','balance_sheet')
     or p_period is null or jsonb_typeof(p_period) <> 'object'
     or exists (select 1 from jsonb_object_keys(p_period) k where k not in ('kind','start'))
     or coalesce(p_period->>'kind','') not in ('month','quarter','fiscal_year')
     or coalesce(p_period->>'start','') !~ '^\d{4}-\d{2}-01$' then
    raise exception 'Invalid statement selection' using errcode = '22023';
  end if;
  if p_project_id is not null and p_kind <> 'profit_and_loss' then
    raise exception 'Invalid statement selection' using errcode = '22023';
  end if;
  if v_org is null or not coalesce(public.is_active_member(), false)
     or v_role not in ('Admin','Finance','Executive','Project Manager','Engineer') then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  v_wide := v_role in ('Admin','Finance','Executive');
  if not v_wide and p_project_id is null then raise exception 'Not permitted' using errcode = '42501'; end if;
  if p_project_id is not null and not exists (select 1 from public.projects p where p.id = p_project_id and p.org_id = v_org) then
    raise exception 'Not permitted' using errcode = '42501';
  end if;

  begin
    v_start := (p_period->>'start')::date;
  exception when others then
    raise exception 'Invalid statement selection' using errcode = '22023';
  end;
  v_pk := p_period->>'kind';
  v_fy := public.odoo_fiscal_end_month();
  select pb.cs, pb.ce, pb.ps, pb.pe into v_cs, v_ce, v_ps, v_pe from public.odoo_period_bounds(v_pk, v_start, v_fy) pb;

  if not public.odoo_ledger_in_use() then
    return jsonb_build_object('state', 'not_in_use');
  end if;
  select m.name into v_company from public.external_master_records m
   where m.org_id = v_org and m.external_tier = 'odoo' and m.kind = 'company' and m.tombstoned_at is null order by m.active desc, m.id limit 1;
  v_gen := public.odoo_statement_generation();
  -- Issued-material costs the feed cannot place on an account: the count behind the same status text as get_odoo_ledger_health (#1507).
  v_held := public.odoo_stock_costs_held();

  if p_project_id is not null then
    select b.external_container_id into v_acc from public.external_project_bindings b
     where b.org_id = v_org and b.project_id = p_project_id and b.external_tier = 'odoo';
    if v_acc is null or exists (select 1 from public.external_project_bindings o
                                 where o.org_id = v_org and o.external_tier = 'odoo' and o.external_container_id = v_acc
                                   and o.project_id <> p_project_id) then
      return jsonb_build_object('state', 'unavailable', 'companyLabel', v_company, 'generation', null,
        'selection', jsonb_build_object('periodKind', v_pk, 'periodStart', v_cs::text, 'statement', p_kind, 'scopeKind', 'project', 'projectId', p_project_id,
          'viewKind', case when v_wide then 'account_breakdown' else 'project_totals' end),
        'result', null);
    end if;
    if not v_wide then
      -- Project Manager / Engineer: totals only, through the narrow project reader.
      v_proj := public.odoo_project_ledger(p_project_id, v_pk, v_start);
      return jsonb_build_object('state', 'complete', 'companyLabel', v_company, 'generation', v_gen || jsonb_build_object('stockCostsHeld', v_held),
        'selection', jsonb_build_object('periodKind', v_pk, 'periodStart', v_cs::text, 'statement', p_kind, 'scopeKind', 'project', 'projectId', p_project_id, 'viewKind', 'project_totals'),
        'result', jsonb_build_object('viewKind', 'project_totals',
          'period', jsonb_build_object('kind', v_pk, 'currentStart', v_cs::text, 'currentEnd', v_ce::text, 'priorStart', v_ps::text, 'priorEnd', v_pe::text),
          'hasActivity', (v_proj#>>'{current,income}')::numeric <> 0 or (v_proj#>>'{current,expense}')::numeric <> 0
                      or (v_proj#>>'{prior,income}')::numeric <> 0 or (v_proj#>>'{prior,expense}')::numeric <> 0,
          'payload', jsonb_build_object(
            'current', jsonb_build_object('income', v_proj#>>'{current,income}', 'expense', v_proj#>>'{current,expense}',
                                          'net', ((v_proj#>>'{current,income}')::numeric - (v_proj#>>'{current,expense}')::numeric)::text),
            'prior',   jsonb_build_object('income', v_proj#>>'{prior,income}', 'expense', v_proj#>>'{prior,expense}',
                                          'net', ((v_proj#>>'{prior,income}')::numeric - (v_proj#>>'{prior,expense}')::numeric)::text))));
    end if;
  end if;

  for v_side in 1..2 loop
    v_s := case v_side when 1 then v_cs else v_ps end;
    v_e := case v_side when 1 then v_ce else v_pe end;
    -- One pass over the mirror: per account opening, period, cumulative and fiscal-year-to-date nets.
    select coalesce(jsonb_agg(jsonb_build_object(
             'account', g.account, 'name', a.name, 'type', a.t,
             'open_net', g.open_net, 'pd', g.pd, 'pc', g.pc, 'cum_net', g.cum_net, 'fy_net', g.fy_net) order by g.account), '[]'::jsonb)
      into v_accts
      from (select m.account,
                   coalesce(sum(coalesce(m.debit,0) - coalesce(m.credit,0)) filter (where m.posting_date < v_s), 0) as open_net,
                   coalesce(sum(coalesce(m.debit,0)) filter (where m.posting_date >= v_s), 0) as pd,
                   coalesce(sum(coalesce(m.credit,0)) filter (where m.posting_date >= v_s), 0) as pc,
                   coalesce(sum(coalesce(m.debit,0) - coalesce(m.credit,0)), 0) as cum_net,
                   coalesce(sum(coalesce(m.debit,0) - coalesce(m.credit,0))
                     filter (where m.posting_date >= (date_trunc('month', v_e) - make_interval(months => (extract(month from v_e)::int - (v_fy % 12 + 1) + 12) % 12))::date), 0) as fy_net
              from public.erp_gl_entry_mirror m
             where m.org_id = v_org and m.voucher_type = 'account.move' and not m.is_cancelled
               and m.posting_date <= v_e and (v_acc is null or m.project = v_acc)
             group by m.account) g
      left join lateral (select r.name, r.attrs->>'account_type' t from public.external_master_records r
                          where r.org_id = v_org and r.external_tier = 'odoo' and r.kind = 'account'
                            and r.code = g.account and r.tombstoned_at is null order by r.active desc, r.id limit 1) a on true;

    if p_kind = 'trial_balance' then
      select jsonb_build_object(
        'columns', jsonb_build_array(
          jsonb_build_object('fieldname','account','label','Account','type','text'),
          jsonb_build_object('fieldname','account_name','label','Name','type','text'),
          jsonb_build_object('fieldname','opening_debit','label','Opening debit','type','currency'),
          jsonb_build_object('fieldname','opening_credit','label','Opening credit','type','currency'),
          jsonb_build_object('fieldname','debit','label','Debit','type','currency'),
          jsonb_build_object('fieldname','credit','label','Credit','type','currency'),
          jsonb_build_object('fieldname','closing_debit','label','Closing debit','type','currency'),
          jsonb_build_object('fieldname','closing_credit','label','Closing credit','type','currency')),
        'rows', coalesce(jsonb_agg(jsonb_build_object(
            'account', x.account, 'account_name', x.name, 'account_type', x.type,
            'opening_debit', greatest(x.open_net, 0)::text, 'opening_credit', greatest(-x.open_net, 0)::text,
            'debit', x.pd::text, 'credit', x.pc::text,
            'closing_debit', greatest(x.open_net + x.pd - x.pc, 0)::text, 'closing_credit', greatest(-(x.open_net + x.pd - x.pc), 0)::text
          ) order by x.account), '[]'::jsonb),
        'summary', jsonb_build_array(jsonb_build_object(
            'total_debit', coalesce(sum(x.pd), 0)::text, 'total_credit', coalesce(sum(x.pc), 0)::text,
            'opening_debit', coalesce(sum(greatest(x.open_net, 0)), 0)::text, 'opening_credit', coalesce(sum(greatest(-x.open_net, 0)), 0)::text,
            'closing_debit', coalesce(sum(greatest(x.open_net + x.pd - x.pc, 0)), 0)::text,
            'closing_credit', coalesce(sum(greatest(-(x.open_net + x.pd - x.pc), 0)), 0)::text)))
        into v_rep
        from jsonb_to_recordset(v_accts) as x(account text, name text, type text, open_net numeric, pd numeric, pc numeric, cum_net numeric, fy_net numeric)
       where x.open_net <> 0 or x.pd <> 0 or x.pc <> 0;
    elsif p_kind = 'profit_and_loss' then
      select jsonb_build_object(
        'columns', jsonb_build_array(
          jsonb_build_object('fieldname','account','label','Account','type','text'),
          jsonb_build_object('fieldname','account_name','label','Name','type','text'),
          jsonb_build_object('fieldname','amount','label','Amount','type','currency')),
        'rows', coalesce(jsonb_agg(jsonb_build_object(
            'account', x.account, 'account_name', x.name, 'account_type', x.type,
            'section', case when x.type like 'income%' then 'income' else 'expense' end,
            'amount', (case when x.type like 'income%' then x.pc - x.pd else x.pd - x.pc end)::text
          ) order by x.account), '[]'::jsonb),
        'summary', jsonb_build_array(jsonb_build_object(
            'income', coalesce(sum(x.pc - x.pd) filter (where x.type like 'income%'), 0)::text,
            'expense', coalesce(sum(x.pd - x.pc) filter (where x.type like 'expense%'), 0)::text,
            'net', (coalesce(sum(x.pc - x.pd) filter (where x.type like 'income%'), 0)
                  - coalesce(sum(x.pd - x.pc) filter (where x.type like 'expense%'), 0))::text)))
        into v_rep
        from jsonb_to_recordset(v_accts) as x(account text, name text, type text, open_net numeric, pd numeric, pc numeric, cum_net numeric, fy_net numeric)
       where (x.type like 'income%' or x.type like 'expense%') and (x.pd <> 0 or x.pc <> 0);
    else
      select jsonb_build_object(
        'columns', jsonb_build_array(
          jsonb_build_object('fieldname','account','label','Account','type','text'),
          jsonb_build_object('fieldname','account_name','label','Name','type','text'),
          jsonb_build_object('fieldname','balance','label','Balance','type','currency')),
        'rows', (
          coalesce((select jsonb_agg(jsonb_build_object(
              'row_kind', 'account', 'account', x.account, 'account_name', x.name, 'account_type', x.type,
              'section', case when x.type like 'asset%' then 'asset' when x.type like 'liability%' then 'liability' else 'equity' end,
              'balance', (case when x.type like 'asset%' then x.cum_net else -x.cum_net end)::text) order by x.account)
            from jsonb_to_recordset(v_accts) as x(account text, name text, type text, open_net numeric, pd numeric, pc numeric, cum_net numeric, fy_net numeric)
           where (x.type like 'asset%' or x.type like 'liability%' or x.type like 'equity%') and x.cum_net <> 0), '[]'::jsonb)
          || jsonb_build_array(
            jsonb_build_object('row_kind','current_year_earnings','section','equity','account_name','Current-year earnings','derived',true,
              'balance', (-coalesce(sum(y.fy_net) filter (where y.type like 'income%' or y.type like 'expense%'), 0))::text),
            jsonb_build_object('row_kind','previous_years_earnings','section','equity','account_name','Previous years'' earnings','derived',true,
              'balance', (-coalesce(sum(y.cum_net - y.fy_net) filter (where y.type like 'income%' or y.type like 'expense%'), 0))::text))),
        'summary', jsonb_build_array(jsonb_build_object(
            'total_assets', coalesce(sum(y.cum_net) filter (where y.type like 'asset%'), 0)::text,
            'total_liabilities_equity',
              (-coalesce(sum(y.cum_net) filter (where y.type like 'liability%' or y.type like 'equity%'), 0)
               - coalesce(sum(y.cum_net) filter (where y.type like 'income%' or y.type like 'expense%'), 0))::text,
            -- Accounts with no Odoo record sit outside the sections above but inside the difference: the ledger's own imbalance.
            'unclassified_balance', coalesce(sum(y.cum_net) filter (where y.type is null), 0)::text,
            'difference', coalesce(sum(y.cum_net), 0)::text,
            'balanced', coalesce(sum(y.cum_net), 0) = 0)))
        into v_rep
        from jsonb_to_recordset(v_accts) as y(account text, name text, type text, open_net numeric, pd numeric, pc numeric, cum_net numeric, fy_net numeric);
    end if;
    if v_side = 1 then v_cur := v_rep; v_has := exists (select 1 from jsonb_to_recordset(v_accts) as z(pd numeric, pc numeric) where z.pd <> 0 or z.pc <> 0);
    else v_pri := v_rep; end if;
    if v_side = 1 then
      -- Provenance of the current period: what is not in a project, not linked, or has no account record.
      -- Project scope: the company-wide unattributed / unlinked amounts are not "for the same scope" (FR-ODA-023), so they are left out.
      v_prov := jsonb_build_object(
        'ledgerAsOf', v_gen->'asOf',
        -- Same sources as get_odoo_ledger_health: the sweep's caught-up flag and the latest recorded check (Admin / Finance / Executive only under RLS; null for others).
        'caughtUp', (select w.watermark_cursor = 'true' from public.external_sync_watermarks w
                      where w.org_id = v_org and w.external_tier = 'odoo' and w.domain = 'ledger-caught-up:odoo'),
        'lastCheck', (select jsonb_build_object('status', c.status, 'checkedAt', c.checked_at) from public.odoo_ledger_checks c
                       where c.org_id = v_org order by c.checked_at desc, c.id desc limit 1), 'scope', case when v_acc is null then 'company' else 'project' end,
        'unattributed', case when v_acc is null then (select jsonb_build_object('count', count(*), 'debit', coalesce(sum(coalesce(m.debit,0)),0), 'credit', coalesce(sum(coalesce(m.credit,0)),0))
                           from public.erp_gl_entry_mirror m
                          where m.org_id = v_org and m.voucher_type = 'account.move' and not m.is_cancelled
                            and m.posting_date between v_cs and v_ce and m.project is null) end,
        'unlinked', case when v_acc is null then (select jsonb_build_object('count', count(*), 'debit', coalesce(sum(coalesce(m.debit,0)),0), 'credit', coalesce(sum(coalesce(m.credit,0)),0),
                                                 'accounts', coalesce(to_jsonb((array_agg(distinct coalesce(r.name, m.project)))[1:20]), '[]'::jsonb))
                       from public.erp_gl_entry_mirror m
                       left join public.external_master_records r on r.org_id = v_org and r.external_tier = 'odoo' and r.kind = 'analytic_account' and r.external_id = m.project
                      where m.org_id = v_org and m.voucher_type = 'account.move' and not m.is_cancelled
                        and m.posting_date between v_cs and v_ce and m.project is not null
                        and m.project not in (select b.external_container_id from public.external_project_bindings b
                                               where b.org_id = v_org and b.external_tier = 'odoo'
                                               group by b.external_container_id having count(*) = 1)) end,
        -- Accounts with no Odoo record: any with activity in the period or a balance carried from before.
        'unclassified', (select jsonb_build_object('count', count(*), 'debit', coalesce(sum(z.pd),0), 'credit', coalesce(sum(z.pc),0), 'balance', coalesce(sum(z.cum_net),0))
                           from jsonb_to_recordset(v_accts) as z(type text, pd numeric, pc numeric, cum_net numeric) where z.type is null and (z.pd <> 0 or z.pc <> 0 or z.cum_net <> 0)));
    end if;
  end loop;

  return jsonb_build_object(
    'state', 'complete', 'companyLabel', v_company,
    'generation', v_gen || jsonb_build_object('stockCostsHeld', v_held),
    'selection', jsonb_build_object('periodKind', v_pk, 'periodStart', v_cs::text, 'statement', p_kind,
      'scopeKind', case when v_acc is null then 'company' else 'project' end, 'projectId', p_project_id, 'viewKind', 'account_breakdown'),
    'result', jsonb_build_object('viewKind', 'account_breakdown',
      'period', jsonb_build_object('kind', v_pk, 'currentStart', v_cs::text, 'currentEnd', v_ce::text, 'priorStart', v_ps::text, 'priorEnd', v_pe::text),
      'hasActivity', coalesce(v_has, false),
      'payload', jsonb_build_object('current', v_cur, 'prior', v_pri),
      'provenance', v_prov));
end $function$;

revoke all on function public.get_odoo_ledger_health(uuid) from public, anon, authenticated;
grant execute on function public.get_odoo_ledger_health(uuid) to authenticated;
revoke all on function public.get_odoo_statement(text,jsonb,uuid) from public, anon, authenticated;
grant execute on function public.get_odoo_statement(text,jsonb,uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
