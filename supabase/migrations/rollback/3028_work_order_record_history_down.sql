-- This reversal restores the prior event projection. An operator must explicitly opt in.
do $$
begin
  if current_setting('app.allow_3028_rollback', true) is distinct from 'yes' then
    raise exception '3028 rollback requires app.allow_3028_rollback=yes';
  end if;
end $$;
drop view public.record_changes;
drop function public.record_changes_write();
alter table public.record_changes_store rename to record_changes;
grant select on public.record_changes to authenticated;
