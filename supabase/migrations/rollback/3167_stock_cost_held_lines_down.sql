-- Rollback for 3167 (#2340): restores the three functions, then drops the held lines. Revert the #2340 edge code first: it calls the dropped
-- function. The feed cursor is deleted so the next pass reads every line again: a line that was held here is held or booked by the old feed, never lost.
begin;
update public.odoo_stock_cost_checks set status = 'not-checked', reason = coalesce(reason, 'held-lines-removed') where status = 'held';
delete from public.external_sync_watermarks w where w.external_tier = 'odoo' and w.domain = 'ledger-stock-cost:odoo'
   and exists (select 1 from public.odoo_stock_cost_held_lines h where h.org_id = w.org_id);
CREATE OR REPLACE FUNCTION public.finish_odoo_stock_cost_census(p_org_id uuid, p_run timestamp with time zone, p_expected_lines integer DEFAULT NULL::integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_cut text := to_char((p_run - interval '10 minutes') at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS');
  v_seen integer;
  v_n integer;
begin
  if current_setting('role', true) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  perform public.assert_odoo_activated(p_org_id);
  select count(*) into v_seen from public.odoo_stock_cost_census_seen s where s.org_id = p_org_id and s.run_at = p_run;
  if v_seen = 0 and exists (select 1 from public.odoo_stock_cost_lines c where c.org_id = p_org_id and not c.is_cancelled and c.source_write_date < v_cut) then
    raise exception 'stock cost census saw no lines' using errcode = 'P0001';
  end if;
  if p_expected_lines is not null and v_seen <> p_expected_lines then
    raise exception 'stock cost census saw % lines, expected %', v_seen, p_expected_lines using errcode = 'P0001';
  end if;
  update public.odoo_stock_cost_lines c set is_cancelled = true, updated_at = now()
   where c.org_id = p_org_id and not c.is_cancelled and c.source_write_date < v_cut
     and not exists (select 1 from public.odoo_stock_cost_census_seen s
                      where s.org_id = p_org_id and s.run_at = p_run and s.line_id = c.analytic_line_id);
  get diagnostics v_n = row_count;
  update public.odoo_stock_cost_lines c set census_seen_at = p_run
   where c.org_id = p_org_id and exists (select 1 from public.odoo_stock_cost_census_seen s
                                          where s.org_id = p_org_id and s.run_at = p_run and s.line_id = c.analytic_line_id);
  delete from public.odoo_stock_cost_census_seen where org_id = p_org_id and run_at = p_run;
  return v_n;
end $function$;
revoke all on function public.finish_odoo_stock_cost_census(uuid,timestamptz,integer) from public, anon, authenticated, service_role;
grant execute on function public.finish_odoo_stock_cost_census(uuid,timestamptz,integer) to service_role;

CREATE OR REPLACE FUNCTION public.record_odoo_stock_cost_check(p_org_id uuid, p_cutoff timestamp with time zone, p_accounts jsonb, p_status text, p_reason text, p_accounts_checked integer DEFAULT 0, p_double_counts integer DEFAULT 0)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if current_setting('role', true) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  perform public.assert_odoo_activated(p_org_id);
  if p_status is null or p_status not in ('matches','differs','not-checked') or p_cutoff is null
     or jsonb_typeof(p_accounts) is distinct from 'array' or jsonb_array_length(p_accounts) > 200
     or (p_status = 'not-checked') is distinct from (p_reason is not null)
     or (p_reason is not null and p_reason !~ '^[a-z0-9_:-]{1,100}$')
     or coalesce(p_accounts_checked, -1) < 0 or coalesce(p_double_counts, -1) < 0
     or (p_status = 'matches' and (jsonb_array_length(p_accounts) > 0 or p_double_counts > 0)) then
    raise exception 'invalid stock cost check' using errcode = '22023';
  end if;
  insert into public.odoo_stock_cost_checks (org_id, cutoff, status, reason, accounts, accounts_checked, double_counts)
    values (p_org_id, p_cutoff, p_status, p_reason, p_accounts, p_accounts_checked, p_double_counts);
  delete from public.odoo_stock_cost_checks c where c.org_id = p_org_id
     and c.id not in (select k.id from public.odoo_stock_cost_checks k where k.org_id = p_org_id order by k.checked_at desc, k.id desc limit 50);
end $function$;
revoke all on function public.record_odoo_stock_cost_check(uuid,timestamptz,jsonb,text,text,integer,integer) from public, anon, authenticated, service_role;
grant execute on function public.record_odoo_stock_cost_check(uuid,timestamptz,jsonb,text,text,integer,integer) to service_role;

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
  v_un jsonb; v_ua jsonb; v_ul jsonb;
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
    ), tagged as (
      select *, case when project is null then 'unattributed' when links <> 1 then 'unlinked' when not is_mapped then 'unmapped' end reason from lines
    )
    select
      jsonb_build_object('count', coalesce(sum(n) filter (where reason = 'unmapped'), 0), 'debit', round(coalesce(sum(d) filter (where reason = 'unmapped'), 0), 2)::text,
        'credit', round(coalesce(sum(c) filter (where reason = 'unmapped'), 0), 2)::text,
        'accounts', coalesce((select jsonb_agg(a order by a) from (select distinct t2.account a from tagged t2 where t2.reason = 'unmapped' order by 1 limit 20) z), '[]'::jsonb)),
      jsonb_build_object('count', coalesce(sum(n) filter (where reason = 'unattributed'), 0), 'debit', round(coalesce(sum(d) filter (where reason = 'unattributed'), 0), 2)::text,
        'credit', round(coalesce(sum(c) filter (where reason = 'unattributed'), 0), 2)::text),
      jsonb_build_object('count', coalesce(sum(n) filter (where reason = 'unlinked'), 0), 'debit', round(coalesce(sum(d) filter (where reason = 'unlinked'), 0), 2)::text,
        'credit', round(coalesce(sum(c) filter (where reason = 'unlinked'), 0), 2)::text)
      into v_un, v_ua, v_ul from tagged;
    -- A project's scope has only its own lines: the company-wide reasons are not "for the same scope".
    if p_project_id is not null then v_ua := null; v_ul := null; end if;
  end if;

  return jsonb_build_object('state', v_state, 'asOf', v_asof, 'caughtUp', v_caught, 'lastCensus', v_census,
    'check', v_check, 'lastGood', v_good, 'unmapped', v_un, 'unattributed', v_ua, 'unlinked', v_ul);
end $function$;
revoke all on function public.get_odoo_ledger_health(uuid) from public, anon;
grant execute on function public.get_odoo_ledger_health(uuid) to authenticated;

drop function public.apply_odoo_stock_cost_page_with_held(uuid,jsonb,jsonb,text);
drop table public.odoo_stock_cost_held_lines;
alter table public.odoo_stock_cost_checks drop constraint odoo_stock_cost_checks_status_check;
alter table public.odoo_stock_cost_checks add constraint odoo_stock_cost_checks_status_check check (status in ('matches','differs','not-checked'));
alter table public.odoo_stock_cost_checks drop constraint odoo_stock_cost_checks_check;
alter table public.odoo_stock_cost_checks add constraint odoo_stock_cost_checks_check check ((status = 'not-checked') = (reason is not null));
commit;
