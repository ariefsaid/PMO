-- Reverse of 3226_labour_cost_days.sql: every read prices the hours again. The core is the body of 3221.
select cron.unschedule('labour-cost-days-refresh');
create or replace function public.project_labour_cost_core(p_projects uuid[], p_from date, p_to date)
returns table (project_id uuid, category public.budget_category, amount numeric, hours numeric, unpriced_hours numeric,
               as_of timestamptz, count_from date)
language plpgsql stable set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_org uuid := public.auth_org_id();
  v_from date := public.labour_project_cost_from(v_org);
begin
  if v_from is null then return; end if;                                                                                 -- mut:labour_gate
  return query
  select p.id, 'Labor'::public.budget_category,
         case when p.currency is distinct from o.default_currency and count(l.record_id) > 0 then null::numeric          -- mut:labour_currency
              else coalesce(sum(l.amount), 0) end,
         coalesce(sum(u.hours), 0), coalesce(sum(u.hours) filter (where l.amount is null), 0),
         max(l.work_date)::timestamp at time zone 'UTC', v_from
    from public.projects p
    join public.organizations o on o.id = p.org_id
    left join public.labour_cost_lines(p_projects => p_projects, p_from => greatest(p_from, v_from), p_to => p_to) l on l.project_id = p.id   -- mut:labour_window
    left join public.headcount_days h on l.source = 'headcount_day' and l.hours is null and h.id = l.record_id
   cross join lateral (select coalesce(l.hours, h.head_count * 8) as hours) u
   where p.org_id = v_org and p.id = any (p_projects)
   group by p.id, p.currency, o.default_currency;
end $$;

-- the gates of 3030 and 3031
create or replace function public.labour_class_conditional_gate() returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.labour_cost_gate(); v_enabled boolean;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  select enabled into v_enabled from public.labour_cost_settings where org_id = v_org for share;
  if v_enabled is distinct from true then
    raise exception 'labour settings changed' using errcode = '40001';
  end if;
  return v_org;
end $$;

create or replace function public.labour_conditional_interval_gate() returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.labour_cost_gate(); v_enabled boolean;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'labour conditional writes require read committed' using errcode = '40001';
  end if;
  select enabled into v_enabled from public.labour_cost_settings where org_id = v_org for share;
  if v_enabled is distinct from true then
    raise exception 'labour settings changed' using errcode = '40001';
  end if;
  return v_org;
end $$;

-- the triggers go with their function
drop function public.labour_cost_days_mark() cascade;
drop function public.labour_cost_days_refresh();
drop index if exists public.timesheet_entries_org_date_idx;
drop function public.labour_cost_day_lines(uuid, uuid[], date, date);
drop table public.labour_cost_days_stale;
drop table public.labour_cost_days;
