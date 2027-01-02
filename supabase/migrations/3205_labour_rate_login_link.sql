-- 3205_labour_rate_login_link.sql — own labour rates follow a login that is linked to a person, or taken away (ADR-0120, amendment).
--   Linked: the login's own rates move to the person. On the same start date the person's rate wins and the login's rate is
--   archived with a change row. A rate whose move or archive would change a settled hour stays on the login, where the lookup
--   still finds it. It ends on the last settled day that it priced, so the person's rate prices every later day. Without such a day, and
--   with an own rate of the person on its days, it is archived. Where one rate runs on past the other, the earlier one ends the day before, so a day has one own rate.
--   Taken away: a person's rate that priced approved timesheets of the login stays on the login too, up to the last of those days.
--   So the settled timesheets keep their price. When the login is linked again, that copy has the same start and is archived.
--   A settled hour never changes its price through a link. When the rates of the two sides would change one, the link is refused with
--   LCM_LINK_PRICED. The hours are read before the link (the first trigger) and after the rates moved (the second one).
-- Proven by supabase/tests/3205_labour_rate_login_link.test.sql. Reverse: supabase/migrations/rollback/3205_labour_rate_login_link_down.sql.
create function public.labour_rate_login_before() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_keys uuid[];
begin
  if tg_op = 'UPDATE' and new.profile_id is not distinct from old.profile_id or new.profile_id is null and tg_op = 'INSERT' then return new; end if;
  v_keys := public.labour_person_keys(new.org_id, new.id, null) || public.labour_person_keys(new.org_id, null, new.profile_id);
  -- Without an own rate on either side a link changes no price.
  if not exists (select 1 from public.labour_cost_rates x where x.org_id = new.org_id and x.subject_kind = 'person' and x.archived_at is null
                                                            and (x.worker_id = any(v_keys) or x.person_id = any(v_keys))) then return new; end if;
  lock table public.labour_cost_rates in share row exclusive mode;
  perform set_config('pmo.labour_link_' || replace(new.id::text, '-', ''),
    jsonb_build_object('keys', v_keys, 'lines', public.labour_settled_lines(new.org_id, v_keys, null, null))::text, true);
  return new;
end $$;
revoke all on function public.labour_rate_login_before() from public, anon, authenticated;

create function public.labour_rate_login_link() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_actor uuid := auth.uid(); v_old uuid := case when tg_op = 'UPDATE' then old.profile_id end;
  v_keys uuid[]; v_before jsonb; r public.labour_cost_rates; v_copy uuid; c record; v_last date;
  v_name text := 'pmo.labour_link_' || replace(new.id::text, '-', ''); v_held jsonb := nullif(current_setting(v_name, true), '')::jsonb;
begin
  if v_held is null then return null; end if;
  perform set_config(v_name, '', true);

  if v_old is not null then
    for r in select * from public.labour_cost_rates x where x.org_id = new.org_id and x.worker_id = new.id and x.archived_at is null order by x.effective_from loop
      select max(e.entry_date) into v_last
        from public.timesheets t join public.timesheet_entries e on e.timesheet_id = t.id and e.org_id = new.org_id and e.hours > 0
       where t.org_id = new.org_id and t.user_id = v_old and t.status = 'Approved' and e.entry_date >= r.effective_from and (r.effective_to is null or e.entry_date <= r.effective_to)
         and not exists (select 1 from public.labour_cost_rates x where x.org_id = new.org_id and x.person_id = v_old and x.archived_at is null
                            and x.effective_from <= e.entry_date and (x.effective_to is null or x.effective_to >= e.entry_date));
      if v_last is not null then
        insert into public.labour_cost_rates (org_id, subject_kind, person_id, class_id, basis, amount, overtime_multiplier, day_hours, month_hours, effective_from, effective_to, created_by)
        values (r.org_id, 'person', v_old, r.class_id, r.basis, r.amount, r.overtime_multiplier, r.day_hours, r.month_hours, r.effective_from, v_last, v_actor)
        on conflict do nothing returning id into v_copy;
        if found then
          perform public.labour_record_change(new.org_id, v_actor, 'rate_added', null, v_old, v_copy,
            jsonb_build_object('effective_from', r.effective_from, 'effective_to', v_last, 'class_id', r.class_id, 'basis', r.basis, 'reason', 'login_removed'));
        end if;
      end if;
    end loop;
  end if;

  if new.profile_id is not null then
    v_keys := public.labour_person_keys(new.org_id, new.id, new.profile_id);
    for r in select * from public.labour_cost_rates x where x.org_id = new.org_id and x.person_id = new.profile_id and x.archived_at is null order by x.effective_from loop
      begin
        v_before := public.labour_settled_lines(new.org_id, v_keys, null, null);
        if exists (select 1 from public.labour_cost_rates x where x.org_id = new.org_id and x.worker_id = any(v_keys) and x.archived_at is null and x.effective_from = r.effective_from) then
          update public.labour_cost_rates set archived_at = now() where id = r.id;
          perform public.labour_record_change(new.org_id, v_actor, 'rate_archived', new.id, null, r.id,
            jsonb_build_object('effective_from', r.effective_from, 'effective_to', r.effective_to, 'class_id', r.class_id, 'basis', r.basis, 'reason', 'login_linked'));
        else
          update public.labour_cost_rates set worker_id = new.id, person_id = null where id = r.id;
          -- The earlier rate of each overlapping pair ends, when the later one runs at least as long.
          for c in select a.id, a.effective_from, a.effective_to, min(b.effective_from) - 1 as ends from public.labour_cost_rates a join public.labour_cost_rates b
                       on b.org_id = a.org_id and b.worker_id = any(v_keys) and b.archived_at is null and b.effective_from > a.effective_from
                      and b.effective_from <= coalesce(a.effective_to, 'infinity') and coalesce(b.effective_to, 'infinity') >= coalesce(a.effective_to, 'infinity')
                    where a.org_id = new.org_id and a.worker_id = any(v_keys) and a.archived_at is null and r.id in (a.id, b.id) group by a.id loop
            update public.labour_cost_rates set effective_to = c.ends where id = c.id;
            perform public.labour_record_change(new.org_id, v_actor, 'rate_ended', new.id, null, c.id,
              jsonb_build_object('effective_from', c.effective_from, 'effective_to', c.ends, 'previous_effective_to', c.effective_to, 'reason', 'login_linked'));
          end loop;
        end if;
        if public.labour_settled_changed(new.org_id, v_keys, null, null, v_before) is not null then raise exception using errcode = 'LCM00'; end if;   -- mut:settled
      exception when sqlstate 'LCM00' then                                                             -- it stays on the login
        select max(l.work_date) into v_last from public.labour_cost_lines(p_workers => v_keys, p_lock_org => new.org_id) l where l.rate_id = r.id;
        if v_last < coalesce(r.effective_to, 'infinity') then                                          -- mut:kept_ends
          update public.labour_cost_rates set effective_to = v_last where id = r.id;
          perform public.labour_record_change(new.org_id, v_actor, 'rate_ended', null, new.profile_id, r.id,
            jsonb_build_object('effective_from', r.effective_from, 'effective_to', v_last, 'previous_effective_to', r.effective_to, 'reason', 'login_linked'));
        elsif v_last is null and exists (select 1 from public.labour_cost_rates x where x.org_id = new.org_id and x.worker_id = any(v_keys) and x.archived_at is null
                                            and x.effective_from <= coalesce(r.effective_to, 'infinity') and coalesce(x.effective_to, 'infinity') >= r.effective_from) then   -- mut:kept_unused
          update public.labour_cost_rates set archived_at = now() where id = r.id;
          perform public.labour_record_change(new.org_id, v_actor, 'rate_archived', null, new.profile_id, r.id,
            jsonb_build_object('effective_from', r.effective_from, 'effective_to', r.effective_to, 'class_id', r.class_id, 'basis', r.basis, 'reason', 'login_linked'));
        end if;
      end;
    end loop;
  end if;
  if public.labour_settled_changed(new.org_id, array(select jsonb_array_elements_text(v_held->'keys')::uuid), null, null, v_held->'lines') is not null then   -- mut:link
    raise exception 'LCM_LINK_PRICED: this link would change hours that already have a price' using errcode = '23514', detail = '{}';
  end if;
  return null;
end $$;
revoke all on function public.labour_rate_login_link() from public, anon, authenticated;
create trigger labour_rate_login_link after insert or update of profile_id on public.people
  for each row execute function public.labour_rate_login_link();
-- After the stamp of org_id, which runs first by name.
create trigger zz_labour_rate_login_before before insert or update of profile_id on public.people
  for each row execute function public.labour_rate_login_before();
