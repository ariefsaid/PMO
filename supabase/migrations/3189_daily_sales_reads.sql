-- Daily sales: the two database reads (fourth story of the daily sales epic, part (b): the reads under the screen, #3953).
-- daily_sales_page(p jsonb) and daily_sales_totals(p jsonb) each return ONE jsonb value, so the API's 1,000-row cut cannot truncate an answer.
-- The shapes are fixed by pmo-portal/src/lib/dailySales/contract.ts, which wins over design section 9 where they differ: the rate is the full
-- rate before the stage weight, a line without a quantity earns 0, and the page answer carries money_access, project_count and the columns.
--
-- Who reads rows: an active member of the organisation who is not a light account, as the row policy of daily_site_reports has it today.
-- Who reads money: dsr_may_see_daily_revenue (3185), asked ONCE for each project of the organisation. The old gate is not used here, and
-- organizations.dsr_checker_sees_revenue has no effect on these reads, so a checker and the Quantity Surveyor read quantities only (REQ-27, REQ-30).
-- A project whose revenue the caller may not read gives no rate, no revenue, no no_rate mark, no stage weight and no currency: the row carries
-- money_hidden and nothing else, no amount adds its lines, a currency that only such projects use does not appear, the no_rate and money_only
-- filters never return it, and no refusal text names a project. A filter on one such project returns counts only.
-- Revenue: a validated line is its stored frozen amount (INV-5: the sum equals work_order_validated_revenue for the same work orders over all
-- dates). A line of a report that is not validated is dsr_line_amount of the rate in force, from dsr_line_rate, once for each line and only for
-- projects the caller may read. No cost figure exists in any answer (REQ-26).
-- Listed reports: waiting_check, submitted, returned and validated, not archived, not replaced by a validated correction. A correction that has not
-- been validated is not listed, and its validated original is listed with correction_waiting (REQ-29). A listed report with no line is one row
-- with its own start and end time and its note (REQ-38). A removed line stays, with quantity 0 (REQ-13).
-- Order: work_date descending, report id descending, position ascending. The cursor is those three values and is exclusive.
-- Bad input is refused with 22023 and a text that names the key and never repeats the value. A light account and a person who is not an active
-- member are refused with 42501 before the input is read.
-- New: daily_sales_page, daily_sales_totals, and the internal dsr_sales_filter, dsr_sales_date and dsr_sales_uuid (no client may call them).
-- Test: supabase/tests/3189_daily_sales_reads.test.sql. Rollback: rollback/3189_daily_sales_reads_down.sql.

-- ── input, read once and checked ────────────────────────────────────────────────────────────────────
create function public.dsr_sales_date(p jsonb, k text) returns date
  language plpgsql immutable set search_path to 'public', 'pg_temp' as $$
declare v jsonb := p -> k; d date;
begin
  if v is null or jsonb_typeof(v) = 'null' then return null; end if;
  if jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'daily sales: % must be a date as YYYY-MM-DD', k using errcode = '22023';
  end if;
  begin d := (v #>> '{}')::date;
  exception when others then raise exception 'daily sales: % must be a date as YYYY-MM-DD', k using errcode = '22023';
  end;
  return d;
end $$;
revoke all on function public.dsr_sales_date(jsonb, text) from public, anon, authenticated, service_role;

create function public.dsr_sales_uuid(p jsonb, k text) returns uuid
  language plpgsql immutable set search_path to 'public', 'pg_temp' as $$
declare v jsonb := p -> k;
begin
  if v is null or jsonb_typeof(v) = 'null' then return null; end if;
  if jsonb_typeof(v) <> 'string' or (v #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'daily sales: % must be an id', k using errcode = '22023';
  end if;
  return (v #>> '{}')::uuid;
end $$;
revoke all on function public.dsr_sales_uuid(jsonb, text) from public, anon, authenticated, service_role;

-- The filter of both reads. p_page says whether the page keys (cursor, limit) are read: the totals ignore them, and refuse nothing about them.
create function public.dsr_sales_filter(p jsonb, p_page boolean)
 returns table (f_from date, f_to date, f_projects uuid[], f_work_order uuid, f_foreman uuid, f_crew uuid, f_status text,
                f_no_rate boolean, f_money_only boolean, f_cdate date, f_creport uuid, f_cpos integer, f_limit integer)
  language plpgsql immutable set search_path to 'public', 'pg_temp' as $$
declare v jsonb; c jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'daily sales: the filter must be an object' using errcode = '22023';
  end if;
  f_from := public.dsr_sales_date(p, 'from');
  f_to := public.dsr_sales_date(p, 'to');
  if f_from is null then raise exception 'daily sales: from is required' using errcode = '22023'; end if;
  if f_to is null then raise exception 'daily sales: to is required' using errcode = '22023'; end if;
  if f_from > f_to then raise exception 'daily sales: from is after to' using errcode = '22023'; end if;
  v := p -> 'project_ids';
  if v is not null and jsonb_typeof(v) <> 'null' then
    if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 500
       or exists (select 1 from jsonb_array_elements(v) e
                   where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
      raise exception 'daily sales: project_ids must be a list of at most 500 ids' using errcode = '22023';
    end if;
    if jsonb_array_length(v) > 0 then
      f_projects := array(select (e #>> '{}')::uuid from jsonb_array_elements(v) e);
    end if;
  end if;
  f_work_order := public.dsr_sales_uuid(p, 'work_order_id');
  f_foreman := public.dsr_sales_uuid(p, 'foreman_person_id');
  f_crew := public.dsr_sales_uuid(p, 'crew_id');
  v := p -> 'status';
  if v is not null and jsonb_typeof(v) <> 'null' then
    if jsonb_typeof(v) <> 'string' or (v #>> '{}') not in ('waiting_check', 'submitted', 'returned', 'validated', 'in_process') then
      raise exception 'daily sales: status must be a state of a listed report or in_process' using errcode = '22023';
    end if;
    f_status := v #>> '{}';
  end if;
  f_no_rate := false; f_money_only := false;
  v := p -> 'no_rate';
  if v is not null and jsonb_typeof(v) <> 'null' then
    if jsonb_typeof(v) <> 'boolean' then raise exception 'daily sales: no_rate must be true or false' using errcode = '22023'; end if;
    f_no_rate := (v #>> '{}')::boolean;
  end if;
  v := p -> 'money_only';
  if v is not null and jsonb_typeof(v) <> 'null' then
    if jsonb_typeof(v) <> 'boolean' then raise exception 'daily sales: money_only must be true or false' using errcode = '22023'; end if;
    f_money_only := (v #>> '{}')::boolean;
  end if;
  if p_page then
    f_limit := 50;
    v := p -> 'limit';
    if v is not null and jsonb_typeof(v) <> 'null' then
      if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric <> trunc((v #>> '{}')::numeric) or (v #>> '{}')::numeric not between 1 and 1000 then
        raise exception 'daily sales: limit must be a whole number from 1 to 1000' using errcode = '22023';
      end if;
      f_limit := (v #>> '{}')::numeric::integer;
    end if;
    c := p -> 'cursor';
    if c is not null and jsonb_typeof(c) <> 'null' then
      if jsonb_typeof(c) <> 'object' or not (c ? 'work_date' and c ? 'report_id' and c ? 'position')
         or jsonb_typeof(c -> 'position') <> 'number'
         or (c ->> 'position')::numeric <> trunc((c ->> 'position')::numeric) or (c ->> 'position')::numeric not between 0 and 1000000 then
        raise exception 'daily sales: the cursor is not valid' using errcode = '22023';
      end if;
      f_cdate := public.dsr_sales_date(c, 'work_date');
      f_creport := public.dsr_sales_uuid(c, 'report_id');
      f_cpos := (c ->> 'position')::numeric::integer;
      if f_cdate is null or f_creport is null then raise exception 'daily sales: the cursor is not valid' using errcode = '22023'; end if;
    end if;
  end if;
  return next;
end $$;
revoke all on function public.dsr_sales_filter(jsonb, boolean) from public, anon, authenticated, service_role;

-- ── the page ────────────────────────────────────────────────────────────────────────────────────────
create function public.daily_sales_page(p jsonb)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_org uuid;
  v_cur text;
  f record;
  v_readable uuid[];
  v_uid uuid;
  v_access text;
  v_ans jsonb;
begin
  perform public.assert_not_light();                                                                  -- mut:dsp_light
  v_org := public.dsr_require_member();                                                               -- mut:dsp_member
  select * into f from public.dsr_sales_filter(p, true);
  select o.default_currency into v_cur from public.organizations o where o.id = v_org;
  -- The projects whose revenue the caller may read: the gate is asked once for each project of the organisation.
  -- The gate is asked once for each project that has a report in the period. These are the only projects a row can come from.
  -- (offset 0 keeps the planner from asking the gate of every project of the organisation before it reduces them to those of the period.)
  select coalesce(array_agg(j.id), '{}'::uuid[]) into v_readable from (
    select pr.id from public.projects pr
     where pr.org_id = v_org
       and pr.id in (select d.project_id from public.daily_site_reports d where d.org_id = v_org and d.work_date between f.f_from and f.f_to)
    offset 0) j
   where public.dsr_may_see_daily_revenue(j.id);                                                      -- mut:dsp_gate
  -- money_access names the whole organisation, so a filter on one project the caller may not read keeps the lock and its caption. The gate
  -- admits a caller by role (every project) or as the manager of a project, so the first project and the projects the caller manages decide it.
  v_uid := auth.uid();
  v_access := case when cardinality(v_readable) > 0 or exists (
    select 1 from public.projects pr where pr.org_id = v_org
       and (pr.project_manager_id = v_uid or pr.id = (select p0.id from public.projects p0 where p0.org_id = v_org order by p0.id limit 1))
       and public.dsr_may_see_daily_revenue(pr.id))                                                   -- mut:dsp_gate_any
    then 'some' else 'none' end;

  with
  cols as materialized (
    select c.id, c.label, c.kind, coalesce(c.options, '[]'::jsonb) as options, c.sort_order
      from public.dsr_line_columns c
     where c.org_id = v_org and c.archived_at is null                                                 -- mut:dsp_org_columns
  ),
  -- The lines that lack a rate, found ONCE when the no_rate filter is on (the base below is read four times, and the rate lookup is the cost).
  -- Only lines of projects the caller may read can be named here.
  nr as materialized (
    select l.id as line_id
      from public.daily_site_reports d
      join public.dsr_progress_lines l on l.report_id = d.id and l.org_id = v_org
     where f.f_no_rate and d.org_id = v_org and d.work_date between f.f_from and f.f_to
       and d.project_id = any (v_readable)                                                            -- mut:dsp_no_rate_readable
       and d.archived_at is null and d.superseded_at is null
       and d.status in ('waiting_check', 'submitted', 'returned', 'validated')
       and not (d.supersedes_id is not null and d.status <> 'validated')
       and (f.f_projects is null or d.project_id = any (f.f_projects))
       and (f.f_work_order is null or d.work_order_id = f.f_work_order)
       and l.work_order_line_id is not null and l.quantity > 0
       and case when d.status = 'validated' then l.frozen_amount is null
                else not exists (select 1 from public.dsr_line_rate(l.work_order_line_id, l.sub_stage, d.variant_id, d.work_date, d.area_id)) end
  ),
  base as not materialized (
    select d.id as report_id, d.work_date, d.status, d.project_id, d.work_order_id, d.variant_id, d.area_id, d.foreman_person_id,
           d.crew_id as report_crew_id, d.start_time, d.end_time, d.note,
           l.id as line_id, coalesce(l.position, 0) as position, l.work_order_line_id, l.sub_stage, l.quantity, l.reported_quantity, l.unit,
           coalesce(l.removed, false) as removed, l.crew_id as line_crew_id, l.description, l.sub_area, l.scope_of_work, l.remark, l.extra,
           l.frozen_rate, l.frozen_rate_id, l.frozen_amount
      from public.daily_site_reports d
      left join public.dsr_progress_lines l on l.report_id = d.id and l.org_id = v_org                -- mut:dsp_org_lines
     where d.org_id = v_org                                                                           -- mut:dsp_org_reports
       and exists (select 1 from public.work_orders w0 where w0.id = d.work_order_id and w0.org_id = v_org)   -- mut:dsp_org_wo
       and exists (select 1 from public.projects p0 where p0.id = d.project_id and p0.org_id = v_org)         -- mut:dsp_org_project
       and d.work_date between f.f_from and f.f_to
       and d.archived_at is null                                                                      -- mut:dsp_archived
       and d.superseded_at is null                                                                    -- mut:dsp_superseded
       and d.status in ('waiting_check', 'submitted', 'returned', 'validated')                        -- mut:dsp_listed
       and not (d.supersedes_id is not null and d.status <> 'validated')                              -- mut:dsp_correction_hidden
       and (f.f_projects is null or d.project_id = any (f.f_projects))                                  -- mut:dsp_f_projects
       and (f.f_work_order is null or d.work_order_id = f.f_work_order)                                 -- mut:dsp_f_work_order
       and (f.f_foreman is null or d.foreman_person_id = f.f_foreman)                                   -- mut:dsp_f_foreman
       and (f.f_crew is null or coalesce(l.crew_id, d.crew_id) = f.f_crew)                              -- mut:dsp_f_crew
       and (f.f_status is null or d.status = f.f_status or (f.f_status = 'in_process' and d.status <> 'validated'))-- mut:dsp_f_status
       and (not f.f_money_only or d.project_id = any (v_readable))                                    -- mut:dsp_money_only
       and (not f.f_no_rate or l.id in (select n.line_id from nr n))
  ),
  keys as (
    select b.report_id, b.position, b.work_date from base b
     where f.f_cdate is null or b.work_date < f.f_cdate
        or (b.work_date = f.f_cdate and (b.report_id < f.f_creport or (b.report_id = f.f_creport and b.position > f.f_cpos)))   -- mut:dsp_cursor
     order by b.work_date desc, b.report_id desc, b.position
     limit f.f_limit + 1
  ),
  numbered as (
    select k.*, row_number() over (order by k.work_date desc, k.report_id desc, k.position) as rn from keys k
  ),
  pk as (select n.report_id, n.position, n.work_date, n.rn from numbered n where n.rn <= f.f_limit),
  pdates as (select distinct pk.work_date from pk),
  -- Every row of the dates of the page: the page rows and the whole day around them.
  p1 as materialized (
    select b.*, (b.project_id = any (v_readable)) as readable, w.currency, bi.item_code, bi.description as item_name,
           lr.rate as live_rate, rr.rate as catalogue_rate, sw.weight_pct,
           (b.status = 'validated' and exists (select 1 from public.daily_site_reports c
                                                where c.org_id = v_org and c.supersedes_id = b.report_id and c.archived_at is null
                                                  and c.status in ('waiting_check', 'submitted', 'returned'))) as correction_waiting
      from base b
      join pdates pd on pd.work_date = b.work_date
      join public.work_orders w on w.id = b.work_order_id
      left join public.work_order_lines wl on wl.id = b.work_order_line_id and wl.org_id = v_org        -- mut:dsp_org_wl
      left join public.boq_items bi on bi.id = wl.boq_item_id and bi.org_id = v_org                     -- mut:dsp_org_bi
      -- The rate is looked up for a line the caller may read and that is not frozen yet. offset 0 keeps the planner from moving the condition
      -- above the function, which would run the function for every line of every project.
      left join lateral (
        select r.rate, r.rate_id from public.dsr_line_rate(b.work_order_line_id, b.sub_stage, b.variant_id, b.work_date, b.area_id) r
         where b.project_id = any (v_readable) and b.status <> 'validated' and b.work_order_line_id is not null and b.quantity > 0
        offset 0
      ) lr on true
      left join public.rate_catalogue_rates rr on rr.org_id = v_org and b.project_id = any (v_readable)   -- mut:dsp_org_rr
           and rr.id = case when b.status = 'validated' then b.frozen_rate_id else lr.rate_id end
      left join lateral (
        select s.weight_pct from public.rate_catalogue_stage_weights s
         where b.project_id = any (v_readable) and b.sub_stage is not null and bi.catalogue_item_id is not null
           and s.org_id = v_org and s.item_id = bi.catalogue_item_id and lower(s.stage) = lower(btrim(b.sub_stage))   -- mut:dsp_org_sw
           and s.effective_from = (select max(s2.effective_from) from public.rate_catalogue_stage_weights s2
                                    where s2.item_id = bi.catalogue_item_id and s2.effective_from <= b.work_date)
         limit 1
      ) sw on true
  ),
  -- The money form of a readable row. A row of a project the caller may not read keeps null here and never reaches an amount or a key.
  p2 as materialized (
    select q.*,
           coalesce(q.readable and q.line_id is not null and q.quantity > 0 and q.work_order_line_id is not null
            and case when q.status = 'validated' then q.frozen_amount is null else q.live_rate is null end, false) as no_rate,
           case when not q.readable or q.line_id is null then null
                when q.quantity is null or q.quantity = 0 then 0::numeric
                when q.work_order_line_id is null then null
                when q.status = 'validated' then q.frozen_amount
                when q.live_rate is null then null
                else public.dsr_line_amount(q.quantity, q.live_rate) end as revenue
      from p1 q
  ),
  priced as materialized (
    select q.*,
           case when q.readable and q.line_id is not null and q.quantity > 0 and q.work_order_line_id is not null and not q.no_rate
                then coalesce(q.catalogue_rate, case when q.status = 'validated' then q.frozen_rate else q.live_rate end) end as rate
      from p2 q
  ),
  amounts as (
    select pr.work_date, (pr.status = 'validated') as is_validated, pr.currency, sum(coalesce(pr.revenue, 0)) as amount, count(*) as lines
      from priced pr
     where pr.readable                                                                                -- mut:dsp_days_readable
     group by pr.work_date, (pr.status = 'validated'), pr.currency
  ),
  day_rows as (
    select pr.work_date, count(*) as lines_all, count(*) filter (where not pr.readable) as lines_hidden,
           count(*) filter (where pr.readable) as lines_readable
      from priced pr group by pr.work_date
  ),
  days_json as (
    select coalesce(jsonb_agg(
             jsonb_build_object('work_date', dr.work_date, 'lines_all', dr.lines_all)
             || case when v_access = 'some' then
                  jsonb_build_object('lines_hidden', dr.lines_hidden, 'lines_readable', dr.lines_readable)
                  || case when dr.lines_readable > 0 then jsonb_build_object(
                       'validated', coalesce((select jsonb_agg(jsonb_build_object('currency', a.currency, 'amount', a.amount, 'lines', a.lines)
                                                                order by (a.currency = v_cur) desc, a.currency)
                                                from amounts a where a.work_date = dr.work_date and a.is_validated), '[]'::jsonb),
                       'in_process', coalesce((select jsonb_agg(jsonb_build_object('currency', a.currency, 'amount', a.amount, 'lines', a.lines)
                                                                  order by (a.currency = v_cur) desc, a.currency)
                                                from amounts a where a.work_date = dr.work_date and not a.is_validated), '[]'::jsonb))
                       else '{}'::jsonb end
                else '{}'::jsonb end
             order by dr.work_date desc), '[]'::jsonb) as j
      from day_rows dr
  ),
  rows_json as (
    select coalesce(jsonb_agg(
      jsonb_build_object(
        'line_id', x.line_id, 'report_id', x.report_id, 'position', x.position, 'work_date', x.work_date, 'status', x.status,
        'correction_waiting', x.correction_waiting,
        'project_id', x.project_id, 'project_name', pj.name, 'work_order_id', x.work_order_id,
        'work_order_label', coalesce(w.wo_number || ' · ', '') || w.title,
        'foreman_name', fp.name, 'crew_name', cr.name,
        'start_time', to_char(x.start_time, 'HH24:MI'), 'end_time', to_char(x.end_time, 'HH24:MI'),
        'contract_item_name', x.item_name, 'contract_item_code', x.item_code, 'stage_label', x.sub_stage, 'description', x.description,
        'sub_area', x.sub_area, 'scope_of_work', x.scope_of_work, 'remark', x.remark,
        'reported_quantity', x.reported_quantity, 'quantity', x.quantity, 'unit', x.unit, 'removed', x.removed,
        'extra', (select coalesce(jsonb_object_agg(c.id::text, coalesce(x.extra -> (c.id::text), 'null'::jsonb)), '{}'::jsonb) from cols c),
        'note', case when x.line_id is null then x.note end)
      || case when x.readable then jsonb_build_object('rate', x.rate, 'revenue', x.revenue, 'no_rate', x.no_rate,   -- mut:dsp_money_form
                  'stage_weight_pct', case when x.rate is not null then x.weight_pct end, 'currency', x.currency)
              when v_access = 'some' then '{"money_hidden": true}'::jsonb
              else '{}'::jsonb end
      order by x.work_date desc, x.report_id desc, x.position), '[]'::jsonb) as j
      from priced x
      join pk on pk.report_id = x.report_id and pk.position = x.position
      join public.projects pj on pj.id = x.project_id
      join public.work_orders w on w.id = x.work_order_id
      left join public.people fp on fp.id = x.foreman_person_id and fp.org_id = v_org                   -- mut:dsp_org_fp
      left join public.crews cr on cr.id = coalesce(x.line_crew_id, x.report_crew_id) and cr.org_id = v_org-- mut:dsp_org_cr
  )
  select jsonb_build_object(
           'money_access', v_access,
           'project_count', (select count(distinct b.project_id) from base b),
           'columns', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'label', c.label, 'kind', c.kind, 'options', c.options, 'sort_order', c.sort_order)
                                                  order by c.sort_order, c.id) from cols c), '[]'::jsonb),
           'rows', (select j from rows_json),
           'next_cursor', (select jsonb_build_object('work_date', k.work_date, 'report_id', k.report_id, 'position', k.position)
                             from pk k where k.rn = f.f_limit and exists (select 1 from numbered n where n.rn = f.f_limit + 1)),
           'days', (select j from days_json),
           'lines_all', (select count(*) from base))
    into v_ans;
  return v_ans;
end $function$;
comment on function public.daily_sales_page(jsonb) is
  'Daily sales: one page of rows, the day figures and the filter counts, as one jsonb value. Money only for projects the caller may read (dsr_may_see_daily_revenue).';
revoke all on function public.daily_sales_page(jsonb) from public, anon;
grant execute on function public.daily_sales_page(jsonb) to authenticated;

-- ── the totals ──────────────────────────────────────────────────────────────────────────────────────
create function public.daily_sales_totals(p jsonb)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_org uuid;
  v_cur text;
  f record;
  v_readable uuid[];
  v_uid uuid;
  v_access text;
  v_ans jsonb;
begin
  perform public.assert_not_light();                                                                  -- mut:dst_light
  v_org := public.dsr_require_member();                                                               -- mut:dst_member
  select * into f from public.dsr_sales_filter(p, false);
  select o.default_currency into v_cur from public.organizations o where o.id = v_org;
  -- The gate is asked once for each project that has a report in the period. These are the only projects a row can come from.
  -- (offset 0 keeps the planner from asking the gate of every project of the organisation before it reduces them to those of the period.)
  select coalesce(array_agg(j.id), '{}'::uuid[]) into v_readable from (
    select pr.id from public.projects pr
     where pr.org_id = v_org
       and pr.id in (select d.project_id from public.daily_site_reports d where d.org_id = v_org and d.work_date between f.f_from and f.f_to)
    offset 0) j
   where public.dsr_may_see_daily_revenue(j.id);                                                      -- mut:dst_gate
  -- money_access names the whole organisation, so a filter on one project the caller may not read keeps the lock and its caption. The gate
  -- admits a caller by role (every project) or as the manager of a project, so the first project and the projects the caller manages decide it.
  v_uid := auth.uid();
  v_access := case when cardinality(v_readable) > 0 or exists (
    select 1 from public.projects pr where pr.org_id = v_org
       and (pr.project_manager_id = v_uid or pr.id = (select p0.id from public.projects p0 where p0.org_id = v_org order by p0.id limit 1))
       and public.dsr_may_see_daily_revenue(pr.id))                                                   -- mut:dst_gate_any
    then 'some' else 'none' end;

  with
  base as not materialized (
    select d.id as report_id, d.status, d.project_id, d.work_order_id,
           l.id as line_id, l.work_order_line_id, l.quantity, l.frozen_amount, l.sub_stage, d.variant_id, d.work_date, d.area_id
      from public.daily_site_reports d
      left join public.dsr_progress_lines l on l.report_id = d.id and l.org_id = v_org                -- mut:dst_org_lines
     where d.org_id = v_org                                                                           -- mut:dst_org_reports
       and exists (select 1 from public.work_orders w0 where w0.id = d.work_order_id and w0.org_id = v_org)   -- mut:dst_org_wo
       and exists (select 1 from public.projects p0 where p0.id = d.project_id and p0.org_id = v_org)         -- mut:dst_org_project
       and d.work_date between f.f_from and f.f_to
       and d.archived_at is null                                                                      -- mut:dst_archived
       and d.superseded_at is null                                                                    -- mut:dst_superseded
       and d.status in ('waiting_check', 'submitted', 'returned', 'validated')                        -- mut:dst_listed
       and not (d.supersedes_id is not null and d.status <> 'validated')                              -- mut:dst_correction_hidden
       and (f.f_projects is null or d.project_id = any (f.f_projects))                                  -- mut:dst_f_projects
       and (f.f_work_order is null or d.work_order_id = f.f_work_order)                                 -- mut:dst_f_work_order
       and (f.f_foreman is null or d.foreman_person_id = f.f_foreman)                                   -- mut:dst_f_foreman
       and (f.f_crew is null or coalesce(l.crew_id, d.crew_id) = f.f_crew)                              -- mut:dst_f_crew
       and (not f.f_money_only or d.project_id = any (v_readable))                                    -- mut:dst_money_only
  ),
  priced as (
    select b.status, (b.project_id = any (v_readable)) as readable, w.currency,
           coalesce(b.project_id = any (v_readable) and b.line_id is not null and b.quantity > 0 and b.work_order_line_id is not null
            and case when b.status = 'validated' then b.frozen_amount is null else lr.rate is null end, false) as no_rate,
           case when not (b.project_id = any (v_readable)) or b.line_id is null then null
                when b.quantity is null or b.quantity = 0 then 0::numeric
                when b.work_order_line_id is null then null
                when b.status = 'validated' then b.frozen_amount
                when lr.rate is null then null
                else public.dsr_line_amount(b.quantity, lr.rate) end as revenue
      from base b
      join public.work_orders w on w.id = b.work_order_id
      left join lateral (
        select r.rate from public.dsr_line_rate(b.work_order_line_id, b.sub_stage, b.variant_id, b.work_date, b.area_id) r
         where b.project_id = any (v_readable) and b.status <> 'validated' and b.work_order_line_id is not null and b.quantity > 0
        offset 0
      ) lr on true
  ),
  g as (
    select pr.status, pr.readable, pr.currency, count(*) as n, sum(coalesce(pr.revenue, 0)) as amount, count(*) filter (where pr.no_rate) as nr
      from priced pr group by pr.status, pr.readable, pr.currency
  ),
  figure as (
    select (g.status = 'validated') as is_validated, g.currency, sum(g.amount) as amount, sum(g.n) as n
      from g where g.readable                                                                         -- mut:dst_amounts_readable
     group by (g.status = 'validated'), g.currency
  ),
  tot as (
    select coalesce(sum(g.n), 0) as n,
           coalesce(sum(g.n) filter (where g.readable), 0) as readable_n,
           coalesce(sum(g.n) filter (where not g.readable), 0) as hidden_n,
           coalesce(sum(g.nr), 0) as nr,
           coalesce(sum(g.n) filter (where g.status = 'validated'), 0) as v_n,
           coalesce(sum(g.n) filter (where g.status = 'validated' and g.readable), 0) as v_readable,
           coalesce(sum(g.n) filter (where g.status <> 'validated'), 0) as i_n,
           coalesce(sum(g.n) filter (where g.status <> 'validated' and g.readable), 0) as i_readable,
           coalesce(sum(g.n) filter (where g.status = 'waiting_check'), 0) as s_wait,
           coalesce(sum(g.n) filter (where g.status = 'submitted'), 0) as s_sub,
           coalesce(sum(g.n) filter (where g.status = 'returned'), 0) as s_ret
      from g
  )
  select jsonb_build_object(
           'money_access', v_access,
           'lines_all', t.n,
           'validated', jsonb_build_object('lines_all', t.v_n)
             || case when v_access = 'some' then jsonb_build_object('lines_readable', t.v_readable)
                  || case when t.v_readable > 0 then jsonb_build_object('amounts', coalesce((
                       select jsonb_agg(jsonb_build_object('currency', fg.currency, 'amount', fg.amount, 'lines', fg.n) order by (fg.currency = v_cur) desc, fg.currency)
                         from figure fg where fg.is_validated), '[]'::jsonb)) else '{}'::jsonb end
                else '{}'::jsonb end,
           'in_process', jsonb_build_object('lines_all', t.i_n)
             || case when v_access = 'some' then jsonb_build_object('lines_readable', t.i_readable)
                  || case when t.i_readable > 0 then jsonb_build_object('amounts', coalesce((
                       select jsonb_agg(jsonb_build_object('currency', fg.currency, 'amount', fg.amount, 'lines', fg.n) order by (fg.currency = v_cur) desc, fg.currency)
                         from figure fg where not fg.is_validated), '[]'::jsonb)) else '{}'::jsonb end
                else '{}'::jsonb end,
           'not_checked_lines', t.s_wait,
           'status_counts', jsonb_build_object('waiting_check', t.s_wait, 'submitted', t.s_sub, 'returned', t.s_ret, 'validated', t.v_n))
         || case when v_access = 'some' then
              jsonb_build_object('lines_readable', t.readable_n, 'lines_hidden', t.hidden_n, 'no_rate_lines', t.nr)
            else '{}'::jsonb end
    into v_ans
    from tot t;
  return v_ans;
end $function$;
comment on function public.daily_sales_totals(jsonb) is
  'Daily sales: the revenue and line figures of a filter, validated apart from in process, one amount for each currency, as one jsonb value. Revenue of projects the caller may not read is left out.';
revoke all on function public.daily_sales_totals(jsonb) from public, anon;
grant execute on function public.daily_sales_totals(jsonb) to authenticated;
