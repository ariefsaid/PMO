-- 2922_task_template_triggers_and_checks.sql — #3194: templates applied on their own (a work order captured, a project
-- created), and the standard checks list becomes one "Checks" task template (FR-TTPL-030..042).
-- Rollback: supabase/migrations/rollback/2922_task_template_triggers_and_checks_down.sql.
-- Proven by supabase/tests/2922_task_template_triggers.test.sql.
-- (1) apply_auto_task_templates: for each active template of the row's organisation with the matching trigger, apply it
--     as server authority (whoever caused the event). A failing template is logged as a warning and does not stop the
--     work order or project being saved (FR-TTPL-031); its partial work rolls back with its own sub-block.
-- (2) task_template_migrate_checks: each organisation with live standard checks gets one "Checks" template about work
--     orders, triggered on capture: one task per live line, owner = the line's job role, due = the line's days after the
--     capture day (start = the capture day). Safe to run again: an organisation that already has an active "Checks"
--     template is skipped.
-- (3) The old copy on capture (2680, restated by 2845 for #3192) and its editor are retired: one mechanism. The lines stay
--     as read-only history for the candidate records that point at them (authenticated already holds SELECT only).

create function public.apply_auto_task_templates() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_event text := case tg_table_name when 'work_orders' then 'work_order_captured' when 'projects' then 'project_created' end;
  t record;
begin
  for t in select tt.id from public.task_templates tt
            where tt.org_id = new.org_id and tt.auto_event = v_event and tt.archived_at is null
            order by tt.created_at, tt.id loop
    begin
      perform public.task_template_apply_core(t.id, new.id, public.native_org_today(new.org_id));
    exception when others then                                                                          -- mut:ttpl_auto_never_blocks
      raise warning 'task template % not applied to % %: %', t.id, tg_table_name, new.id, sqlerrm;
    end;
  end loop;
  return null;
end $$;
revoke all on function public.apply_auto_task_templates() from public, anon, authenticated;

create trigger work_orders_zz_apply_task_templates after insert on public.work_orders
  for each row when (new.status = 'Draft') execute function public.apply_auto_task_templates();
create trigger projects_zz_apply_task_templates after insert on public.projects
  for each row execute function public.apply_auto_task_templates();

create function public.task_template_migrate_checks() returns integer
  language plpgsql security definer set search_path = public, pg_temp as $$
declare o record; v_tpl uuid; v_n integer := 0;
begin
  for o in select distinct c.org_id from public.work_order_checklist_items c
            where c.archived_at is null and btrim(c.label) <> ''
              and not exists (select 1 from public.task_templates t
                               where t.org_id = c.org_id and t.archived_at is null and lower(btrim(t.name)) = 'checks') loop
    insert into public.task_templates (org_id, name, record_type, auto_event)
    values (o.org_id, 'Checks', 'work_order', 'work_order_captured') returning id into v_tpl;
    insert into public.task_template_items (org_id, template_id, position, name, owner_kind, owner_job_role,
                                            anchor, start_offset_days, duration_days)
    select o.org_id, v_tpl, row_number() over (order by c.position, c.id), left(btrim(c.label), 200),
           case when r.ok then 'job_role' else 'none' end, case when r.ok then c.owner_job_role end,
           case when c.target_days is not null then 'applied' end,
           case when c.target_days is not null then 0 end, c.target_days
      from public.work_order_checklist_items c
      cross join lateral (select c.owner_job_role is not null and public.built_in_role_base(c.owner_job_role) is not null
                                 and not public.is_light_role_key(c.owner_job_role) as ok) r
     where c.org_id = o.org_id and c.archived_at is null and btrim(c.label) <> ''
     order by c.position, c.id
     limit 50;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function public.task_template_migrate_checks() from public, anon, authenticated;

select public.task_template_migrate_checks();

-- (3) Retire the old path.
drop trigger work_orders_zz_copy_checks on public.work_orders;
drop function public.copy_work_order_checks();
drop function public.set_work_order_check_template(jsonb);
