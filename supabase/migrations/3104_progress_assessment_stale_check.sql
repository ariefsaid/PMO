-- 3104_progress_assessment_stale_check.sql — a progress assessment refuses an older copy (#3797, REQ-01).
-- record_progress_assessment deletes the lines that the saved list leaves out. A person who opened the month before a colleague added lines
-- therefore erased the colleague's lines. The caller now sends `p_expected_quantities`, the month's lines as it opened them. Under an advisory
-- lock of the project and month, the function refuses with PRG_STALE (40001) when the month's lines differ. Role checks, feature gate and figures are unchanged.
-- A missing `p_expected_quantities` (the CLI, the assistant catalog, an older screen) keeps the earlier behaviour: no check. The rule is recorded in
-- docs/decisions.md (OD-SAV-1). The old four-argument form is dropped so that a four-argument call cannot be ambiguous.
-- Reversal: rollback/3104_progress_assessment_stale_check_down.sql restores the four-argument function.
drop function if exists public.record_progress_assessment(uuid, date, jsonb, text);

create or replace function public.record_progress_assessment(p_project_id uuid, p_month date, p_quantities jsonb, p_note text default null::text, p_expected_quantities jsonb default null::jsonb)
 returns numeric
 language plpgsql
 set search_path to 'public'
as $function$
declare
  v_total numeric;
  v_done  numeric;
  v_pct   numeric;
  v_entry uuid;
  v_month date := date_trunc('month', p_month)::date;
begin

  if p_project_id is null or p_month is null or p_quantities is null
     or jsonb_typeof(p_quantities) <> 'array' or jsonb_array_length(p_quantities) = 0 then
    raise exception 'project, month and at least one quantity are required' using errcode = '23502';
  end if;
  if not public.may_record_project_progress(p_project_id) then
    raise exception 'you may record progress only on projects you manage, unless you are Finance, an Executive or an Admin'
      using errcode = '42501';
  end if;
  -- 0534: SECURITY INVOKER, so the gate uses the client-callable RLS hook and raises the same typed refusal.
  if not public.org_feature_enabled(public.auth_org_id(), 'sales_invoices') then
    raise exception 'feature_off' using errcode = 'P0001', detail = 'sales_invoices';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_quantities) as x(boq_item_id uuid, quantity_to_date numeric)
              where not coalesce(x.quantity_to_date >= 0 and x.quantity_to_date < 'Infinity'::numeric
                                 and x.quantity_to_date = round(x.quantity_to_date, 3), false)) then
    raise exception 'each quantity done to date must be 0 or more with at most 3 decimals' using errcode = '23514';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_quantities) as x(boq_item_id uuid, quantity_to_date numeric)
               join public.boq_items b on b.id=x.boq_item_id and b.project_id=p_project_id
              where b.earning_basis='lump_sum' and x.quantity_to_date>1) then
    raise exception 'lump-sum assessment quantity cannot exceed one' using errcode='23514';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_quantities) as x(boq_item_id uuid, quantity_to_date numeric)
               left join public.boq_items b on b.id = x.boq_item_id and b.project_id = p_project_id
              where b.id is null) then
    raise exception 'every line must be a bill of quantities line of this project' using errcode = '23514';
  end if;
  if (select count(*) from jsonb_to_recordset(p_quantities) as x(boq_item_id uuid, quantity_to_date numeric))
     <> (select count(distinct x.boq_item_id) from jsonb_to_recordset(p_quantities) as x(boq_item_id uuid, quantity_to_date numeric)) then
    raise exception 'each bill of quantities line may appear once per assessment' using errcode = '23514';
  end if;
  select coalesce(sum(b.quantity * b.rate), 0) into v_total from public.boq_items b where b.project_id = p_project_id;
  if v_total <= 0 then
    raise exception 'this project''s bill of quantities has no value, so percent complete cannot be measured from quantities — record a percent instead'
      using errcode = '23514';
  end if;
  select coalesce(sum(least(x.quantity_to_date, b.quantity) * b.rate), 0) into v_done
    from jsonb_to_recordset(p_quantities) as x(boq_item_id uuid, quantity_to_date numeric)
    join public.boq_items b on b.id = x.boq_item_id;
  v_pct := round(v_done / v_total * 100, 2);

  -- 3104: the quantities the person opened must still be the month's quantities. A second person's save would otherwise delete the lines
  -- the first person added. The two saves of one project and month take turns on an advisory lock, so the second reads the first's rows.
  -- No `p_expected_quantities` (an older caller) keeps the earlier behaviour: the saved list replaces the month's list.
  if p_expected_quantities is not null then
    if jsonb_typeof(p_expected_quantities) <> 'array' then
      raise exception 'the opened quantities must be a list' using errcode = '22023';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('progress_assessment:' || p_project_id::text || ':' || v_month::text, 0));
    if exists (
      select 1
        from (select x.boq_item_id, x.quantity_to_date
                from jsonb_to_recordset(p_expected_quantities) as x(boq_item_id uuid, quantity_to_date numeric)) e
        full join (select q.boq_item_id, q.quantity_to_date
                     from public.project_progress_entries en
                     join public.progress_assessment_quantities q on q.entry_id = en.id
                    where en.project_id = p_project_id and en.month = v_month) c on c.boq_item_id = e.boq_item_id
       where e.boq_item_id is null or c.boq_item_id is null or e.quantity_to_date is distinct from c.quantity_to_date
    ) then
      raise exception 'PRG_STALE: the quantities of this month changed since they were opened' using errcode = '40001';
    end if;
  end if;

  -- ⚑ 0252: the derived writer is the one path allowed to change a quantity-measured month's percent.
  perform set_config('pmo.derived_pct_write', 'on', true);
  insert into public.project_progress_entries (project_id, month, pct_complete, note)
  values (p_project_id, date_trunc('month', p_month)::date, v_pct, nullif(btrim(p_note), ''))
  on conflict (project_id, month) do update
    set pct_complete = excluded.pct_complete,
        note         = excluded.note
  returning id into v_entry;
  -- Clear the flag at once: it is transaction-local, so leaving it on would let a later direct UPDATE in the
  -- same transaction slip past the guard.
  perform set_config('pmo.derived_pct_write', '', true);

  delete from public.progress_assessment_quantities q
   where q.entry_id = v_entry
     and not exists (select 1 from jsonb_to_recordset(p_quantities) as x(boq_item_id uuid, quantity_to_date numeric)
                      where x.boq_item_id = q.boq_item_id);
  insert into public.progress_assessment_quantities (entry_id, boq_item_id, quantity_to_date)
  select v_entry, x.boq_item_id, x.quantity_to_date
    from jsonb_to_recordset(p_quantities) as x(boq_item_id uuid, quantity_to_date numeric)
  on conflict (entry_id, boq_item_id) do update set quantity_to_date = excluded.quantity_to_date;
  return v_pct;
end; $function$;

revoke all on function public.record_progress_assessment(uuid, date, jsonb, text, jsonb) from public, anon;
grant execute on function public.record_progress_assessment(uuid, date, jsonb, text, jsonb) to authenticated, service_role;
