-- Guard against silently removing an API still used by deployed clients.
do $$ begin
  if current_setting('app.allow_3029_rollback', true) is distinct from 'yes' then
    raise exception 'Set app.allow_3029_rollback to yes after retiring conditional template clients';
  end if;
end $$;
drop function public.archive_task_template_if_unchanged(jsonb);
drop function public.set_task_template_if_unchanged(jsonb, jsonb);
drop function public.task_template_assert_unchanged(jsonb);
