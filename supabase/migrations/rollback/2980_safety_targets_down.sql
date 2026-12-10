drop function if exists public.get_safety_targets();
drop function if exists public.set_safety_targets(jsonb);
drop trigger if exists organizations_audit_safety_targets on public.organizations;
alter table public.organizations drop column if exists safety_targets;
