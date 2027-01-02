-- 3272_working_calendar_without_plan.sql — the working-day calendar works with the revenue plan off or on (REQ-10).
-- The list of non-working dates is read by every active member of the organisation and written by an Admin, whatever the switch of the
-- revenue plan says. set_work_weekdays gets its real body: it writes the weekdays and leaves that switch alone.
-- The tables and org_is_working_day stay as they are. A refusal keeps its code, except WDT_OFF, which no function raises any more.
-- The four bodies start from the live definition, which holds the field account guard that 1480 added to two of them.
-- Test: supabase/tests/3272_working_calendar_without_plan.test.sql. Rollback: rollback/3272_working_calendar_without_plan_down.sql.
-- drops: non_working_date_add(date,text) | "if not public.revenue_plan_enabled(v_org) then" | The calendar does not depend on the revenue plan (REQ-10).
-- drops: non_working_date_add(date,text) | "raise exception 'WDT_OFF: the revenue plan is not switched on for this organisation' using errcode = '55000';" | The calendar does not depend on the revenue plan (REQ-10).
-- drops: non_working_date_add(date,text) | "end if;" | The calendar does not depend on the revenue plan (REQ-10).
-- drops: non_working_date_remove(date) | "if not public.revenue_plan_enabled(v_org) then" | The calendar does not depend on the revenue plan (REQ-10).
-- drops: non_working_date_remove(date) | "raise exception 'WDT_OFF: the revenue plan is not switched on for this organisation' using errcode = '55000';" | The calendar does not depend on the revenue plan (REQ-10).
-- drops: non_working_date_remove(date) | "end if;" | The calendar does not depend on the revenue plan (REQ-10).
-- drops: non_working_date_relabel(date,text,timestamptz,text) | "if not public.revenue_plan_enabled(v_org) then" | The calendar does not depend on the revenue plan (REQ-10).
-- drops: non_working_date_relabel(date,text,timestamptz,text) | "raise exception 'WDT_OFF: the revenue plan is not switched on for this organisation' using errcode = '55000';" | The calendar does not depend on the revenue plan (REQ-10).
-- drops: non_working_date_relabel(date,text,timestamptz,text) | "end if;" | The calendar does not depend on the revenue plan (REQ-10).
-- drops: non_working_date_remove_if_unchanged(date,text,timestamptz) | "if not public.revenue_plan_enabled(v_org) then" | The calendar does not depend on the revenue plan (REQ-10).
-- drops: non_working_date_remove_if_unchanged(date,text,timestamptz) | "raise exception 'WDT_OFF: the revenue plan is not switched on for this organisation' using errcode = '55000';" | The calendar does not depend on the revenue plan (REQ-10).
-- drops: non_working_date_remove_if_unchanged(date,text,timestamptz) | "end if;" | The calendar does not depend on the revenue plan (REQ-10).

-- Any active member reads the list of the own organisation. A field account stays shut out by the policy of 1480.
drop policy org_non_working_dates_select on public.org_non_working_dates;
create policy org_non_working_dates_select on public.org_non_working_dates for select
  using (org_id = (select public.auth_org_id())
         and (select public.is_active_member()));

create or replace function public.non_working_date_add(p_date date, p_label text default null) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_label text := nullif(btrim(p_label), '');
begin
  perform public.assert_not_light();
  if not public.is_active_member() or public.auth_role() is distinct from 'Admin' then
    raise exception 'WDT_ROLE: only an Admin edits the non-working dates' using errcode = '42501';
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
  delete from public.org_non_working_dates
    where org_id = v_org and work_date = p_date and label is not distinct from p_old_label and created_at = p_created_at;
  if not found then
    raise exception 'WDT_STALE: the non-working date changed; reload and try again' using errcode = '40001';
  end if;
  perform public.log_audit('non_working_date.remove', v_org, auth.uid(), v_org, jsonb_build_object('date', p_date));
end $$;

-- The trigger of 1510 on org_revenue_plan_settings writes the audit event with the old and the new weekdays.
create or replace function public.set_work_weekdays(p_weekdays smallint[]) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if not coalesce(public.auth_role() in ('Admin'), false) then
    raise exception 'DP_ROLE: you have no right to change this' using errcode = '42501';
  end if;
  if p_weekdays is null or cardinality(p_weekdays) not between 1 and 7 or not (p_weekdays <@ array[1,2,3,4,5,6,7]::smallint[])
     or cardinality(p_weekdays) <> (select count(distinct x) from unnest(p_weekdays) x) then
    raise exception 'WRP_SETTINGS: choose one to seven different weekdays (1 = Monday to 7 = Sunday)' using errcode = '23514';
  end if;
  insert into public.org_revenue_plan_settings as s (org_id, enabled, working_weekdays, updated_by)
    values (public.auth_org_id(), false, p_weekdays, auth.uid())
    on conflict (org_id) do update set working_weekdays = excluded.working_weekdays, updated_by = excluded.updated_by, updated_at = now();  -- mut:dp_keep_switch
end $$;
