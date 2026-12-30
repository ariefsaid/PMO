-- #2340 One product with neither a category nor an expense account held the whole Odoo stock cost feed. Now only that product's lines wait.
--
-- odoo_stock_cost_held_lines keeps the ids of the lines that wait, never an amount. apply_odoo_stock_cost_page_with_held writes the booked
-- lines, the held lines and the feed cursor in one transaction, so a line the cursor has passed is always in one of the two tables. The feed
-- reads every held line from Odoo again on each pass; booking it takes it out of this table in the same transaction, and the unique
-- (org_id, analytic_line_id) of odoo_stock_cost_lines means it can be booked once only.
-- Only the service-role feed writes the table, through its definer functions. Admin, Finance and Executive read it (the odoo_stock_cost_checks rule).
-- finish_odoo_stock_cost_census, record_odoo_stock_cost_check and get_odoo_ledger_health are the running bodies with the held lines added.
-- Rollback: supabase/migrations/rollback/3167_stock_cost_held_lines_down.sql
-- drops: get_odoo_ledger_health(uuid) | "v_un jsonb; v_ua jsonb; v_ul jsonb;" | the same variables, with the held products added
-- drops: get_odoo_ledger_health(uuid) | "'check', v_check, 'lastGood', v_good, 'unmapped', v_un, 'unattributed', v_ua, 'unlinked', v_ul);" | the same answer, with stockHeld added
-- drops: finish_odoo_stock_cost_census(uuid,timestamptz,integer) | "if v_seen = 0 and exists (select 1 from public.odoo_stock_cost_lines c where c.org_id = p_org_id and not c.is_cancelled and c.source_write_date < v_cut) then" | the same refusal, which now also counts the held lines
-- drops: record_odoo_stock_cost_check(uuid,timestamptz,jsonb,text,text,integer,integer) | "if p_status is null or p_status not in ('matches','differs','not-checked') or p_cutoff is null" | the same refusal, with the held state added
-- drops: record_odoo_stock_cost_check(uuid,timestamptz,jsonb,text,text,integer,integer) | "or (p_status = 'not-checked') is distinct from (p_reason is not null)" | the same rule for every state but held, which may carry a reason
begin;

create table public.odoo_stock_cost_held_lines (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references public.organizations(id) on delete cascade,
  analytic_line_id  bigint not null check (analytic_line_id > 0),
  odoo_product_id   bigint not null,
  product_name      text not null check (length(product_name) between 1 and 200),
  source_write_date text not null check (source_write_date ~ '^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$'),
  unique (org_id, analytic_line_id)
);
alter table public.odoo_stock_cost_held_lines enable row level security;
alter table public.odoo_stock_cost_held_lines force row level security;
create policy odoo_stock_cost_held_lines_select on public.odoo_stock_cost_held_lines for select
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member())
         and (select public.auth_role()) in ('Admin','Finance','Executive'));
revoke all on public.odoo_stock_cost_held_lines from public, anon, authenticated, service_role;
grant select on public.odoo_stock_cost_held_lines to authenticated, service_role;

alter table public.odoo_stock_cost_checks drop constraint odoo_stock_cost_checks_status_check;
alter table public.odoo_stock_cost_checks add constraint odoo_stock_cost_checks_status_check check (status in ('matches','differs','not-checked','held'));
-- A held check may also say why the totals could not be compared.
alter table public.odoo_stock_cost_checks drop constraint odoo_stock_cost_checks_check;
alter table public.odoo_stock_cost_checks add constraint odoo_stock_cost_checks_check check (status = 'held' or (status = 'not-checked') = (reason is not null));

-- One feed page with the lines that wait. apply_odoo_stock_cost_page (0886) books the rest and moves the cursor, with its own guards.
create function public.apply_odoo_stock_cost_page_with_held(p_org_id uuid, p_rows jsonb, p_held jsonb, p_cursor text) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_company int; v_changed int; v_epoch date;
begin
  if current_setting('role', true) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if jsonb_typeof(p_held) is distinct from 'array' then raise exception 'OSC_PAGE: held lines must be an array' using errcode = '22023'; end if;
  v_changed := public.apply_odoo_stock_cost_page(p_org_id, p_rows, p_cursor);
  select (config->>'odoo_company_id')::int into v_company from public.external_org_bindings
   where org_id = p_org_id and external_tier = 'odoo' and status = 'active' and activated_at is not null;
  if exists (select 1 from jsonb_array_elements(p_held) r where (r->>'company_id')::int is distinct from v_company) then
    raise exception 'OSC_COMPANY: a held line is not in the bound company' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(p_held) h join jsonb_array_elements(p_rows) r on (r->>'analytic_line_id')::bigint = (h->>'analytic_line_id')::bigint) then
    raise exception 'OSC_PAGE: a line is both booked and held' using errcode = '22023';
  end if;
  -- Every line of the page leaves the held table; only one that must still wait goes back in.
  delete from public.odoo_stock_cost_held_lines h using jsonb_array_elements(p_rows || p_held) r             -- mut:osc_held_release
   where h.org_id = p_org_id and h.analytic_line_id = (r->>'analytic_line_id')::bigint;
  v_epoch := public.odoo_stock_cost_epoch(p_org_id);
  insert into public.odoo_stock_cost_held_lines (org_id, analytic_line_id, odoo_product_id, product_name, source_write_date)
  select p_org_id, x.analytic_line_id, x.odoo_product_id, x.product_name, x.source_write_date
    from jsonb_to_recordset(p_held) as x(analytic_line_id bigint, odoo_product_id bigint, product_name text, posting_date date, source_write_date text)
   where x.posting_date >= v_epoch
     -- A line already booked in this version is not waiting for anything.
     and not exists (select 1 from public.odoo_stock_cost_lines c where c.org_id = p_org_id and c.analytic_line_id = x.analytic_line_id
                        and not c.is_cancelled and c.source_write_date = x.source_write_date);
  -- The comparison runs hourly; its last result must not go on saying "matches" until then.
  if exists (select 1 from public.odoo_stock_cost_held_lines h where h.org_id = p_org_id) then
    update public.odoo_stock_cost_checks set status = 'held'
     where status <> 'held' and id = (select c.id from public.odoo_stock_cost_checks c where c.org_id = p_org_id order by c.checked_at desc, c.id desc limit 1);
  end if;
  return v_changed;
end $$;
revoke all on function public.apply_odoo_stock_cost_page_with_held(uuid,jsonb,jsonb,text) from public, anon, authenticated, service_role;
grant execute on function public.apply_odoo_stock_cost_page_with_held(uuid,jsonb,jsonb,text) to service_role;

CREATE OR REPLACE FUNCTION public.finish_odoo_stock_cost_census(p_org_id uuid, p_run timestamptz, p_expected_lines integer DEFAULT NULL::integer)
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
  if v_seen = 0 and (exists (select 1 from public.odoo_stock_cost_lines c where c.org_id = p_org_id and not c.is_cancelled and c.source_write_date < v_cut)
                      or exists (select 1 from public.odoo_stock_cost_held_lines h where h.org_id = p_org_id and h.source_write_date < v_cut)) then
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
  -- A held line Odoo no longer has is not a cost any more, by the same rule as a stored one.
  delete from public.odoo_stock_cost_held_lines h
   where h.org_id = p_org_id and h.source_write_date < v_cut
     and not exists (select 1 from public.odoo_stock_cost_census_seen s
                      where s.org_id = p_org_id and s.run_at = p_run and s.line_id = h.analytic_line_id);
  delete from public.odoo_stock_cost_census_seen where org_id = p_org_id and run_at = p_run;
  return v_n;
end $function$;
revoke all on function public.finish_odoo_stock_cost_census(uuid,timestamptz,integer) from public, anon, authenticated, service_role;
grant execute on function public.finish_odoo_stock_cost_census(uuid,timestamptz,integer) to service_role;

CREATE OR REPLACE FUNCTION public.record_odoo_stock_cost_check(p_org_id uuid, p_cutoff timestamptz, p_accounts jsonb, p_status text, p_reason text, p_accounts_checked integer DEFAULT 0, p_double_counts integer DEFAULT 0)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if current_setting('role', true) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  perform public.assert_odoo_activated(p_org_id);
  if p_status is null or p_status not in ('matches','differs','not-checked','held') or p_cutoff is null
     or jsonb_typeof(p_accounts) is distinct from 'array' or jsonb_array_length(p_accounts) > 200
     or (p_status <> 'held' and (p_status = 'not-checked') is distinct from (p_reason is not null))
     or (p_reason is not null and p_reason !~ '^[a-z0-9_:-]{1,100}$')
     or coalesce(p_accounts_checked, -1) < 0 or coalesce(p_double_counts, -1) < 0
     -- While a line is held the check reads held, and only then.                                       mut:osc_held_check
     or (p_status = 'held') is distinct from exists (select 1 from public.odoo_stock_cost_held_lines h where h.org_id = p_org_id)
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
  v_un jsonb; v_ua jsonb; v_ul jsonb; v_held jsonb;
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
    'check', v_check, 'lastGood', v_good, 'unmapped', v_un, 'unattributed', v_ua, 'unlinked', v_ul, 'stockHeld', v_held);
end $function$;
revoke all on function public.get_odoo_ledger_health(uuid) from public, anon;
grant execute on function public.get_odoo_ledger_health(uuid) to authenticated;

commit;
