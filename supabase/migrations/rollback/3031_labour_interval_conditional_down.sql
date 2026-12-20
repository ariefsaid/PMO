-- Refuse to remove an API before all conditional labour interval clients are retired.
do $$ begin
  if current_setting('app.allow_3031_rollback', true) is distinct from 'yes' then
    raise exception 'Set app.allow_3031_rollback to yes after retiring conditional labour interval clients';
  end if;
end $$;
-- Refuse rollback if any entry point was replaced after migration 3031.
do $$
declare v record; v_oid regprocedure; v_src text;
begin
  for v in select * from (values
    ('public.labour_conditional_interval_gate()', '9074ac1d018b766ae900c4dbe820e79b'),
    ('public.save_labour_rate_if_current(jsonb,jsonb)', '5ca4e7644013ad00ecbbe7a9545a9c68'),
    ('public.end_labour_rate_if_current(jsonb,date,jsonb)', 'ff8d80d7f8d97067509109235cc8025b'),
    ('public.archive_labour_rate_if_current(jsonb,jsonb)', '47fc274b44da2d9b5a92ff44778bddac'),
    ('public.save_labour_assignment_if_current(jsonb,jsonb)', '2f51286a5ed14469554b79de02770d57'),
    ('public.end_labour_assignment_if_current(jsonb,date,jsonb)', '5643843988cd5735b10eb0b780388b6b'),
    ('public.archive_labour_assignment_if_current(jsonb,jsonb)', '02972a4136d0d77d2e271d82b76f765e')) as checks(signature, expected) loop
    v_oid := to_regprocedure(v.signature);
    if v_oid is null then raise exception '3031 rollback: function missing: %', v.signature; end if;
    select prosrc into v_src from pg_proc where oid = v_oid;
    if md5(v_src) is distinct from v.expected then
      raise exception '3031 rollback: function changed: %', v.signature;
    end if;
  end loop;
end $$;
drop function public.archive_labour_assignment_if_current(jsonb,jsonb);
drop function public.end_labour_assignment_if_current(jsonb,date,jsonb);
drop function public.save_labour_assignment_if_current(jsonb,jsonb);
drop function public.archive_labour_rate_if_current(jsonb,jsonb);
drop function public.end_labour_rate_if_current(jsonb,date,jsonb);
drop function public.save_labour_rate_if_current(jsonb,jsonb);
drop function public.labour_conditional_interval_gate();
