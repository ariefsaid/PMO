-- Rollback of 2921: no template apply; the task-group guard is back to its 2845 body. Groups created from templates stay
-- (ordinary task groups) but lose their source columns.
drop function if exists public.apply_task_template(uuid, uuid);
drop function if exists public.task_template_apply_core(uuid, uuid, date);

create or replace function public.guard_task_group_write()
  returns trigger language plpgsql set search_path = public as $$
begin
  if new.task_group_id is not null
     and (tg_op = 'INSERT' or new.task_group_id is distinct from old.task_group_id)
     and auth.uid() is not null
     and pg_trigger_depth() < 2
     and (select public.auth_role()) not in ('Admin','Executive','Project Manager') then
    raise exception 'only a manager may assign a task to a task group' using errcode = '42501';
  end if;
  return new;
end; $$;

drop index if exists public.task_groups_template_record_uniq;
alter table public.task_groups
  drop constraint if exists task_groups_one_record,
  drop column if exists progress_claim_id,
  drop column if exists procurement_id,
  drop column if exists work_order_id,
  drop column if exists source_record_id,
  drop column if exists source_template_name,
  drop column if exists source_template_id;
