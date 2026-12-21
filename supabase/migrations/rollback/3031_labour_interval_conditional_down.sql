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
    ('public.save_labour_rate_if_current(jsonb,jsonb)', 'c1c160c81fbff6ea6c9a89216d1d3948'),
    ('public.end_labour_rate_if_current(jsonb,date,jsonb)', 'ac3aa6b0fefd523e0dcb4f16a02c480a'),
    ('public.archive_labour_rate_if_current(jsonb,jsonb)', '62ac3b6cc4a4266aac496ff72c7bb959'),
    ('public.save_labour_assignment_if_current(jsonb,jsonb)', '61ecf7f46c2de9ae7b3273b4a68c5c1b'),
    ('public.end_labour_assignment_if_current(jsonb,date,jsonb)', '9aab737fb314955c371dd31cb00d3adb'),
    ('public.archive_labour_assignment_if_current(jsonb,jsonb)', 'c5020b1803296b284c00655d3cf93070')) as checks(signature, expected) loop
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
