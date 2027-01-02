-- Rollback of 3272: the calendar asks for the revenue plan again, and set_work_weekdays gets the body of 3271 back. Saved weekdays and dates
-- stay in their tables.
create or replace function public.set_work_weekdays(p_weekdays smallint[]) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.auth_role() in ('Admin'), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
end $$;

create or replace function public.non_working_date_add(p_date date, p_label text default null) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_label text := nullif(btrim(p_label), '');
begin
  perform public.assert_not_light();
  if not public.is_active_member() or public.auth_role() is distinct from 'Admin' then
    raise exception 'WDT_ROLE: only an Admin edits the non-working dates' using errcode = '42501';
  end if;
  if not public.revenue_plan_enabled(v_org) then
    raise exception 'WDT_OFF: the revenue plan is not switched on for this organisation' using errcode = '55000';
  end if;
  if p_date is null or p_date not between date '2000-01-01' and date '2100-12-31' then
    raise exception 'WDT_DATE: enter a real date' using errcode = '23514';
  end if;
  if v_label is not null and char_length(v_label) > 80 then
    raise exception 'WDT_LABEL: a label is at most 80 characters' using errcode = '23514';
  end if;
  insert into public.org_non_working_dates (org_id, work_date, label, created_by) values (v_org, p_date, v_label, auth.uid())
    on conflict (org_id, work_date) do nothing;
  if found then
    perform public.log_audit('non_working_date.add', v_org, auth.uid(), v_org, jsonb_build_object('date', p_date, 'label', v_label));
  end if;
end $$;

create or replace function public.non_working_date_remove(p_date date) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id();
begin
  perform public.assert_not_light();
  if not public.is_active_member() or public.auth_role() is distinct from 'Admin' then
    raise exception 'WDT_ROLE: only an Admin edits the non-working dates' using errcode = '42501';
  end if;
  if not public.revenue_plan_enabled(v_org) then
    raise exception 'WDT_OFF: the revenue plan is not switched on for this organisation' using errcode = '55000';
  end if;
  delete from public.org_non_working_dates where org_id = v_org and work_date = p_date;
  if found then
    perform public.log_audit('non_working_date.remove', v_org, auth.uid(), v_org, jsonb_build_object('date', p_date));
  end if;
end $$;

create or replace function public.non_working_date_relabel(p_date date, p_old_label text, p_created_at timestamptz, p_label text) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_label text := nullif(btrim(p_label), '');
begin
  perform public.assert_not_light();
  if not public.is_active_member() or public.auth_role() is distinct from 'Admin' then
    raise exception 'WDT_ROLE: only an Admin edits the non-working dates' using errcode = '42501';
  end if;
  if not public.revenue_plan_enabled(v_org) then
    raise exception 'WDT_OFF: the revenue plan is not switched on for this organisation' using errcode = '55000';
  end if;
  if p_date is null or p_date not between date '2000-01-01' and date '2100-12-31' then
    raise exception 'WDT_DATE: enter a real date' using errcode = '23514';
  end if;
  if v_label is not null and char_length(v_label) > 80 then
    raise exception 'WDT_LABEL: a label is at most 80 characters' using errcode = '23514';
  end if;
  update public.org_non_working_dates set label = v_label
    where org_id = v_org and work_date = p_date and label is not distinct from p_old_label and created_at = p_created_at;
  if not found then
    raise exception 'WDT_STALE: the non-working date changed; reload and try again' using errcode = '40001';
  end if;
  if v_label is distinct from p_old_label then
    perform public.log_audit('non_working_date.relabel', v_org, auth.uid(), v_org,
      jsonb_build_object('date', p_date, 'old_label', p_old_label, 'label', v_label));
  end if;
end $$;

create or replace function public.non_working_date_remove_if_unchanged(p_date date, p_old_label text, p_created_at timestamptz) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id();
begin
  perform public.assert_not_light();
  if not public.is_active_member() or public.auth_role() is distinct from 'Admin' then
    raise exception 'WDT_ROLE: only an Admin edits the non-working dates' using errcode = '42501';
  end if;
  if not public.revenue_plan_enabled(v_org) then
    raise exception 'WDT_OFF: the revenue plan is not switched on for this organisation' using errcode = '55000';
  end if;
  delete from public.org_non_working_dates
    where org_id = v_org and work_date = p_date and label is not distinct from p_old_label and created_at = p_created_at;
  if not found then
    raise exception 'WDT_STALE: the non-working date changed; reload and try again' using errcode = '40001';
  end if;
  perform public.log_audit('non_working_date.remove', v_org, auth.uid(), v_org, jsonb_build_object('date', p_date));
end $$;

drop policy org_non_working_dates_select on public.org_non_working_dates;
create policy org_non_working_dates_select on public.org_non_working_dates for select
  using (org_id = (select public.auth_org_id())
         and (select public.is_active_member())
         and (select public.revenue_plan_enabled((select public.auth_org_id()))));
