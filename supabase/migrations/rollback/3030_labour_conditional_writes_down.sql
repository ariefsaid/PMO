-- Refuse to remove a later replacement of any of these conditional entry points.
do $$
declare f regprocedure; definition text; i integer := 0;
  expected text[] := array['b6a709b5895e2c9f9c0c0d150546a128','480a575bea05fa2bf7f487763342a080','7e5b1895b15957d5cbcd178f65f96983'];
begin
  foreach f in array array[
    to_regprocedure('public.set_labour_cost_enabled_if_current(boolean,boolean)'),
    to_regprocedure('public.rename_labour_class_if_current(uuid,text,timestamp with time zone,text)'),
    to_regprocedure('public.set_labour_class_archived_if_current(uuid,text,timestamp with time zone,boolean)')
  ] loop
    if f is null then raise exception '3030 rollback: function missing'; end if;
    i := i + 1;
    select prosrc into definition from pg_proc where oid = f;
    if md5(definition) is distinct from expected[i] then
      raise exception '3030 rollback: function changed: %', f;
    end if;
  end loop;
end $$;
drop function public.set_labour_cost_enabled_if_current(boolean, boolean);
drop function public.rename_labour_class_if_current(uuid, text, timestamptz, text);
drop function public.set_labour_class_archived_if_current(uuid, text, timestamptz, boolean);
