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
    ('public.set_labour_cost_enabled_if_current(boolean,boolean)', 'b6a709b5895e2c9f9c0c0d150546a128'),
    ('public.labour_class_conditional_gate()', '0cada7f8f1e7e4aa0fd5706900afa579'),
    ('public.create_labour_class_if_absent(text,text)', '7a87e51206cbf9eca0a4aeb5b18ce5c4'),
    ('public.rename_labour_class_if_current(uuid,text,timestamptz,text)', '633cfd5b410432bf59c043361a0ceb9c'),
    ('public.set_labour_class_archived_if_current(uuid,text,timestamptz,boolean)', '9678b960c433dcece1968db834ae2f88')) as checks(signature, expected) loop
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
