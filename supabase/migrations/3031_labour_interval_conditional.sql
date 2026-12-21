-- Serialize conditional interval comparisons against all existing table writers.
-- SHARE ROW EXCLUSIVE conflicts with the ROW EXCLUSIVE lock acquired by ordinary
-- INSERT/UPDATE/DELETE, including the existing security-definer RPCs and service writes.
-- A new READ COMMITTED statement snapshot after the lock observes prior commits.
-- Reverse: rollback/3031_labour_interval_conditional_down.sql.
create function public.labour_conditional_interval_gate() returns uuid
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
revoke all on function public.labour_conditional_interval_gate() from public, anon, authenticated;

create function public.save_labour_rate_if_current(p jsonb, p_expected jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_class uuid; v_from date; v_to date; v_observed jsonb; v_expected jsonb;
  v_kind text; v_subject text;
begin
  -- Reject unauthorized callers before taking a broad table lock.
  perform public.assert_not_light();
  perform public.labour_cost_gate();
  perform public.assert_is_active_member();
  lock table public.labour_cost_rates in share row exclusive mode;
  v_org := public.labour_conditional_interval_gate();
  if jsonb_typeof(p) is distinct from 'object' or jsonb_typeof(p_expected) is distinct from 'array' then
    raise exception 'invalid conditional input' using errcode = '22023';
  end if;
  begin
    v_class := (p->>'class_id')::uuid;
    v_from := (p->>'effective_from')::date;
    v_to := nullif(p->>'effective_to','')::date;
    v_kind := p->>'subject_kind';
    v_subject := case v_kind when 'person' then ((p->>'person_id')::uuid)::text
      when 'role' then p->>'role_key' when 'class' then v_class::text end;
  exception when data_exception then
    raise exception 'invalid conditional input' using errcode = '22023';
  end;
  if v_from is null or (v_to is not null and v_to < v_from) then
    raise exception 'invalid conditional interval' using errcode = '22023';
  end if;
  perform 1 from public.labour_cost_classes where id = v_class and org_id = v_org and archived_at is null for share;
  if not found then raise exception 'labour class changed' using errcode = '40001'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'subject_kind',r.subject_kind,'person_id',r.person_id,'role_key',r.role_key,'class_id',r.class_id,'basis',r.basis,'amount',r.amount::text,'overtime_multiplier',r.overtime_multiplier::text,'day_hours',r.day_hours::text,'month_hours',r.month_hours::text,'effective_from',r.effective_from,'effective_to',r.effective_to) order by r.id::text), '[]'::jsonb) into v_observed
    from public.labour_cost_rates r where r.org_id = v_org and r.archived_at is null
      and r.subject_kind = v_kind and (case v_kind when 'person' then r.person_id::text
        when 'role' then r.role_key when 'class' then r.class_id::text end) = v_subject
      and (v_to is null or r.effective_from <= v_to)
      and (r.effective_to is null or r.effective_to >= v_from);
  select coalesce(jsonb_agg(x order by x->>'id'),'[]'::jsonb) into v_expected from jsonb_array_elements(p_expected) x;
  if v_observed is distinct from v_expected then raise exception 'labour rate intervals changed' using errcode = '40001'; end if;
  return public.save_labour_cost_rate(p);
end $$;
revoke all on function public.save_labour_rate_if_current(jsonb, jsonb) from public, anon;
grant execute on function public.save_labour_rate_if_current(jsonb, jsonb) to authenticated;

create function public.end_labour_rate_if_current(p_expected jsonb, p_end date, p_expected_intervals jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_id uuid; v_observed jsonb; v_intervals jsonb; v_expected_intervals jsonb; v_until date; v_row public.labour_cost_rates%rowtype;
begin
  -- Reject unauthorized callers before taking a broad table lock.
  perform public.assert_not_light();
  perform public.labour_cost_gate();
  perform public.assert_is_active_member();
  lock table public.labour_cost_rates in share row exclusive mode;
  v_org := public.labour_conditional_interval_gate();
  if jsonb_typeof(p_expected) is distinct from 'object' then
    raise exception 'invalid conditional input' using errcode = '22023';
  end if;
  begin v_id := (p_expected->>'id')::uuid;
  exception when invalid_text_representation then raise exception 'invalid conditional input' using errcode = '22023'; end;
  select jsonb_build_object('id',r.id,'subject_kind',r.subject_kind,'person_id',r.person_id,'role_key',r.role_key,'class_id',r.class_id,'basis',r.basis,'amount',r.amount::text,'overtime_multiplier',r.overtime_multiplier::text,'day_hours',r.day_hours::text,'month_hours',r.month_hours::text,'effective_from',r.effective_from,'effective_to',r.effective_to) into v_observed from public.labour_cost_rates r
    where r.id = v_id and r.org_id = v_org and r.archived_at is null for update;
  if v_observed is distinct from p_expected then raise exception 'labour rate changed' using errcode = '40001'; end if;
  select * into v_row from public.labour_cost_rates where id = v_id and org_id = v_org;
  if jsonb_typeof(p_expected_intervals) is distinct from 'array' then raise exception 'invalid conditional input' using errcode = '22023'; end if;
  v_until := case when v_row.effective_to is null then null else greatest(v_row.effective_to, p_end) end;
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'subject_kind',r.subject_kind,'person_id',r.person_id,'role_key',r.role_key,'class_id',r.class_id,'basis',r.basis,'amount',r.amount::text,'overtime_multiplier',r.overtime_multiplier::text,'day_hours',r.day_hours::text,'month_hours',r.month_hours::text,'effective_from',r.effective_from,'effective_to',r.effective_to) order by r.id::text), '[]'::jsonb) into v_intervals from public.labour_cost_rates r where r.org_id = v_org and r.archived_at is null
      and r.subject_kind = v_row.subject_kind and (case r.subject_kind when 'person' then r.person_id::text when 'role' then r.role_key when 'class' then r.class_id::text end) is not distinct from (case v_row.subject_kind when 'person' then v_row.person_id::text when 'role' then v_row.role_key when 'class' then v_row.class_id::text end)
      and (v_until is null or r.effective_from <= v_until) and (r.effective_to is null or r.effective_to >= v_row.effective_from);
  select coalesce(jsonb_agg(x order by x->>'id'),'[]'::jsonb) into v_expected_intervals from jsonb_array_elements(p_expected_intervals) x;
  if v_intervals is distinct from v_expected_intervals then raise exception 'labour rate intervals changed' using errcode = '40001'; end if;
  perform public.end_labour_cost_rate(v_id, p_end);
end $$;
revoke all on function public.end_labour_rate_if_current(jsonb, date, jsonb) from public, anon;
grant execute on function public.end_labour_rate_if_current(jsonb, date, jsonb) to authenticated;

create function public.archive_labour_rate_if_current(p_expected jsonb, p_expected_intervals jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_id uuid; v_observed jsonb; v_intervals jsonb; v_expected_intervals jsonb; v_until date; v_row public.labour_cost_rates%rowtype;
begin
  -- Reject unauthorized callers before taking a broad table lock.
  perform public.assert_not_light();
  perform public.labour_cost_gate();
  perform public.assert_is_active_member();
  lock table public.labour_cost_rates in share row exclusive mode;
  v_org := public.labour_conditional_interval_gate();
  if jsonb_typeof(p_expected) is distinct from 'object' then
    raise exception 'invalid conditional input' using errcode = '22023';
  end if;
  begin v_id := (p_expected->>'id')::uuid;
  exception when invalid_text_representation then raise exception 'invalid conditional input' using errcode = '22023'; end;
  select jsonb_build_object('id',r.id,'subject_kind',r.subject_kind,'person_id',r.person_id,'role_key',r.role_key,'class_id',r.class_id,'basis',r.basis,'amount',r.amount::text,'overtime_multiplier',r.overtime_multiplier::text,'day_hours',r.day_hours::text,'month_hours',r.month_hours::text,'effective_from',r.effective_from,'effective_to',r.effective_to) into v_observed from public.labour_cost_rates r
    where r.id = v_id and r.org_id = v_org and r.archived_at is null for update;
  if v_observed is distinct from p_expected then raise exception 'labour rate changed' using errcode = '40001'; end if;
  select * into v_row from public.labour_cost_rates where id = v_id and org_id = v_org;
  if jsonb_typeof(p_expected_intervals) is distinct from 'array' then raise exception 'invalid conditional input' using errcode = '22023'; end if;
  v_until := v_row.effective_to;
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'subject_kind',r.subject_kind,'person_id',r.person_id,'role_key',r.role_key,'class_id',r.class_id,'basis',r.basis,'amount',r.amount::text,'overtime_multiplier',r.overtime_multiplier::text,'day_hours',r.day_hours::text,'month_hours',r.month_hours::text,'effective_from',r.effective_from,'effective_to',r.effective_to) order by r.id::text), '[]'::jsonb) into v_intervals from public.labour_cost_rates r where r.org_id = v_org and r.archived_at is null
      and r.subject_kind = v_row.subject_kind and (case r.subject_kind when 'person' then r.person_id::text when 'role' then r.role_key when 'class' then r.class_id::text end) is not distinct from (case v_row.subject_kind when 'person' then v_row.person_id::text when 'role' then v_row.role_key when 'class' then v_row.class_id::text end)
      and (v_until is null or r.effective_from <= v_until) and (r.effective_to is null or r.effective_to >= v_row.effective_from);
  select coalesce(jsonb_agg(x order by x->>'id'),'[]'::jsonb) into v_expected_intervals from jsonb_array_elements(p_expected_intervals) x;
  if v_intervals is distinct from v_expected_intervals then raise exception 'labour rate intervals changed' using errcode = '40001'; end if;
  perform public.archive_labour_cost_rate(v_id);
end $$;
revoke all on function public.archive_labour_rate_if_current(jsonb, jsonb) from public, anon;
grant execute on function public.archive_labour_rate_if_current(jsonb, jsonb) to authenticated;

create function public.save_labour_assignment_if_current(p jsonb, p_expected jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_class uuid; v_from date; v_to date; v_observed jsonb; v_expected jsonb;
  v_worker uuid;
begin
  -- Reject unauthorized callers before taking a broad table lock.
  perform public.assert_not_light();
  perform public.labour_cost_gate();
  perform public.assert_is_active_member();
  lock table public.labour_class_assignments in share row exclusive mode;
  v_org := public.labour_conditional_interval_gate();
  if jsonb_typeof(p) is distinct from 'object' or jsonb_typeof(p_expected) is distinct from 'array' then
    raise exception 'invalid conditional input' using errcode = '22023';
  end if;
  begin
    v_class := (p->>'class_id')::uuid;
    v_from := (p->>'effective_from')::date;
    v_to := nullif(p->>'effective_to','')::date;
    v_worker := (p->>'worker_id')::uuid;
  exception when data_exception then
    raise exception 'invalid conditional input' using errcode = '22023';
  end;
  if v_from is null or (v_to is not null and v_to < v_from) then
    raise exception 'invalid conditional interval' using errcode = '22023';
  end if;
  perform 1 from public.labour_cost_classes where id = v_class and org_id = v_org and archived_at is null for share;
  if not found then raise exception 'labour class changed' using errcode = '40001'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'worker_id',a.worker_id,'class_id',a.class_id,'effective_from',a.effective_from,'effective_to',a.effective_to) order by a.id::text), '[]'::jsonb) into v_observed
    from public.labour_class_assignments a where a.org_id = v_org and a.archived_at is null
      and a.worker_id = v_worker
      and (v_to is null or a.effective_from <= v_to)
      and (a.effective_to is null or a.effective_to >= v_from);
  select coalesce(jsonb_agg(x order by x->>'id'),'[]'::jsonb) into v_expected from jsonb_array_elements(p_expected) x;
  if v_observed is distinct from v_expected then raise exception 'labour assignment intervals changed' using errcode = '40001'; end if;
  return public.save_labour_class_assignment(p);
end $$;
revoke all on function public.save_labour_assignment_if_current(jsonb, jsonb) from public, anon;
grant execute on function public.save_labour_assignment_if_current(jsonb, jsonb) to authenticated;

create function public.end_labour_assignment_if_current(p_expected jsonb, p_end date, p_expected_intervals jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_id uuid; v_observed jsonb; v_intervals jsonb; v_expected_intervals jsonb; v_until date; v_row public.labour_class_assignments%rowtype;
begin
  -- Reject unauthorized callers before taking a broad table lock.
  perform public.assert_not_light();
  perform public.labour_cost_gate();
  perform public.assert_is_active_member();
  lock table public.labour_class_assignments in share row exclusive mode;
  v_org := public.labour_conditional_interval_gate();
  if jsonb_typeof(p_expected) is distinct from 'object' then
    raise exception 'invalid conditional input' using errcode = '22023';
  end if;
  begin v_id := (p_expected->>'id')::uuid;
  exception when invalid_text_representation then raise exception 'invalid conditional input' using errcode = '22023'; end;
  select jsonb_build_object('id',a.id,'worker_id',a.worker_id,'class_id',a.class_id,'effective_from',a.effective_from,'effective_to',a.effective_to) into v_observed from public.labour_class_assignments a
    where a.id = v_id and a.org_id = v_org and a.archived_at is null for update;
  if v_observed is distinct from p_expected then raise exception 'labour assignment changed' using errcode = '40001'; end if;
  select * into v_row from public.labour_class_assignments where id = v_id and org_id = v_org;
  if jsonb_typeof(p_expected_intervals) is distinct from 'array' then raise exception 'invalid conditional input' using errcode = '22023'; end if;
  v_until := case when v_row.effective_to is null then null else greatest(v_row.effective_to, p_end) end;
  select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'worker_id',a.worker_id,'class_id',a.class_id,'effective_from',a.effective_from,'effective_to',a.effective_to) order by a.id::text), '[]'::jsonb) into v_intervals from public.labour_class_assignments a where a.org_id = v_org and a.archived_at is null
      and a.worker_id = v_row.worker_id
      and (v_until is null or a.effective_from <= v_until) and (a.effective_to is null or a.effective_to >= v_row.effective_from);
  select coalesce(jsonb_agg(x order by x->>'id'),'[]'::jsonb) into v_expected_intervals from jsonb_array_elements(p_expected_intervals) x;
  if v_intervals is distinct from v_expected_intervals then raise exception 'labour assignment intervals changed' using errcode = '40001'; end if;
  perform public.end_labour_class_assignment(v_id, p_end);
end $$;
revoke all on function public.end_labour_assignment_if_current(jsonb, date, jsonb) from public, anon;
grant execute on function public.end_labour_assignment_if_current(jsonb, date, jsonb) to authenticated;

create function public.archive_labour_assignment_if_current(p_expected jsonb, p_expected_intervals jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_id uuid; v_observed jsonb; v_intervals jsonb; v_expected_intervals jsonb; v_until date; v_row public.labour_class_assignments%rowtype;
begin
  -- Reject unauthorized callers before taking a broad table lock.
  perform public.assert_not_light();
  perform public.labour_cost_gate();
  perform public.assert_is_active_member();
  lock table public.labour_class_assignments in share row exclusive mode;
  v_org := public.labour_conditional_interval_gate();
  if jsonb_typeof(p_expected) is distinct from 'object' then
    raise exception 'invalid conditional input' using errcode = '22023';
  end if;
  begin v_id := (p_expected->>'id')::uuid;
  exception when invalid_text_representation then raise exception 'invalid conditional input' using errcode = '22023'; end;
  select jsonb_build_object('id',a.id,'worker_id',a.worker_id,'class_id',a.class_id,'effective_from',a.effective_from,'effective_to',a.effective_to) into v_observed from public.labour_class_assignments a
    where a.id = v_id and a.org_id = v_org and a.archived_at is null for update;
  if v_observed is distinct from p_expected then raise exception 'labour assignment changed' using errcode = '40001'; end if;
  select * into v_row from public.labour_class_assignments where id = v_id and org_id = v_org;
  if jsonb_typeof(p_expected_intervals) is distinct from 'array' then raise exception 'invalid conditional input' using errcode = '22023'; end if;
  v_until := v_row.effective_to;
  select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'worker_id',a.worker_id,'class_id',a.class_id,'effective_from',a.effective_from,'effective_to',a.effective_to) order by a.id::text), '[]'::jsonb) into v_intervals from public.labour_class_assignments a where a.org_id = v_org and a.archived_at is null
      and a.worker_id = v_row.worker_id
      and (v_until is null or a.effective_from <= v_until) and (a.effective_to is null or a.effective_to >= v_row.effective_from);
  select coalesce(jsonb_agg(x order by x->>'id'),'[]'::jsonb) into v_expected_intervals from jsonb_array_elements(p_expected_intervals) x;
  if v_intervals is distinct from v_expected_intervals then raise exception 'labour assignment intervals changed' using errcode = '40001'; end if;
  perform public.archive_labour_class_assignment(v_id);
end $$;
revoke all on function public.archive_labour_assignment_if_current(jsonb, jsonb) from public, anon;
grant execute on function public.archive_labour_assignment_if_current(jsonb, jsonb) to authenticated;
