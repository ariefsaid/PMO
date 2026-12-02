-- Rollback of 2920: task templates are removed (roll back 2922 and 2921 first: they depend on these tables).
drop function if exists public.archive_task_template(uuid);
drop function if exists public.set_task_template(uuid, jsonb);
drop function if exists public.task_template_record_fields(text);
drop table if exists public.task_template_item_dependencies;
drop table if exists public.task_template_items;
drop table if exists public.task_templates;
