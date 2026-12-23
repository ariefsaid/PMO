-- Refuse to remove an API before all conditional labour class clients are retired.
do $$ begin
  if current_setting('app.allow_3030_rollback', true) is distinct from 'yes' then
    raise exception 'Set app.allow_3030_rollback to yes after retiring conditional labour settings clients';
  end if;
end $$;
-- Refuse to remove later replacements of the entry points.
do $$
declare v record; v_oid regprocedure; v_src text;
begin
  for v in select * from (values
    ('public.set_labour_cost_enabled_if_current(boolean,boolean)', 'a60a59a896a82c5d3039c89428780d69'),
    ('public.labour_class_conditional_gate()', '0cada7f8f1e7e4aa0fd5706900afa579'),
    ('public.create_labour_class_if_absent(text,text)', '191bcd8cbf7d0435ea76acc0b8c94851'),
    ('public.rename_labour_class_if_current(uuid,text,timestamptz,text)', 'c1780cba92da1631bd892ccc9af6ff56'),
    ('public.set_labour_class_archived_if_current(uuid,text,timestamptz,boolean)', '008d4a881dc7490d693e9b5ae1471a9d')) as checks(signature, expected) loop
    v_oid := to_regprocedure(v.signature);
    if v_oid is null then raise exception '3030 rollback: function missing: %', v.signature; end if;
    select prosrc into v_src from pg_proc where oid = v_oid;
    if md5(v_src) is distinct from v.expected then
      raise exception '3030 rollback: function changed: %', v.signature;
    end if;
  end loop;
end $$;
drop function public.set_labour_class_archived_if_current(uuid,text,timestamptz,boolean);
drop function public.rename_labour_class_if_current(uuid,text,timestamptz,text);
drop function public.create_labour_class_if_absent(text,text);
drop function public.labour_class_conditional_gate();
drop function public.set_labour_cost_enabled_if_current(boolean,boolean);
