-- 3039_work_order_cost_categories_down.sql — reverse 3039.
-- Guarded: retire clients and allow the rollback before removing anything; refuse to discard a
-- populated catalogue (including archived rows), refuse when an entry point was replaced after 3039,
-- and refuse while another object depends on the table. Audit events stay untouched.
do $$ begin
  if current_setting('app.allow_3039_rollback', true) is distinct from 'yes' then
    raise exception 'Set app.allow_3039_rollback to yes after retiring work-order cost category clients';
  end if;
end $$;
do $$
begin
  if to_regclass('public.work_order_cost_categories') is not null
     and exists (select 1 from public.work_order_cost_categories) then
    raise exception '3039 rollback refused: work_order_cost_categories has rows; preserve historical identifiers before rollback';
  end if;
end $$;
-- Refuse to remove later replacements of the entry points.
do $$
declare v record; v_oid regprocedure; v_src text;
begin
  for v in select * from (values
    ('public.create_work_order_cost_category(text,text)', 'fda48f8396435a0739073432ae7aa60b'),
    ('public.rename_work_order_cost_category_if_current(uuid,timestamptz,text)', '2a684e47d780d7473ebc697465aad245'),
    ('public.set_work_order_cost_category_archived_if_current(uuid,timestamptz,boolean)', '1aff056eaa947ff4228807461bb63276'),
    ('public.work_order_cost_categories_touch_updated_at()', 'c7a3018a83d2a5beda697276370ce343')) as checks(signature, expected) loop
    v_oid := to_regprocedure(v.signature);
    if v_oid is null then raise exception '3039 rollback: function missing: %', v.signature; end if;
    select prosrc into v_src from pg_proc where oid = v_oid;
    if md5(v_src) is distinct from v.expected then
      raise exception '3039 rollback: function changed: %', v.signature;
    end if;
  end loop;
end $$;
-- Refuse to remove the table while another object depends on it. Its own indexes, constraints,
-- triggers, policies, column defaults and row type disappear with it; the 3039 RPCs go below.
do $$
declare
  v_table regclass := to_regclass('public.work_order_cost_categories');
  v_rowtype oid;
  v_arraytype oid;
  v_dependency text;
begin
  if v_table is null then return; end if;
  select t.oid, t.typarray into v_rowtype, v_arraytype from pg_type t where t.typrelid = v_table::oid;
  select string_agg(distinct pg_describe_object(d.classid, d.objid, d.objsubid), ', ')
    into v_dependency
    from pg_depend d
   where d.refobjid in (v_table::oid, v_rowtype, v_arraytype)
     and not (d.classid = 'pg_class'::regclass and exists (
           select 1 from pg_class c
            where c.oid = d.objid
              and (c.oid = v_table::oid or c.relkind in ('i', 't'))
         ))
     and not (d.classid = 'pg_constraint'::regclass and exists (
           select 1 from pg_constraint c
            where c.oid = d.objid and c.conrelid = v_table::oid
         ))
     and not (d.classid = 'pg_attrdef'::regclass and exists (
           select 1 from pg_attrdef a
            where a.oid = d.objid and a.adrelid = v_table::oid
         ))
     and not (d.classid = 'pg_trigger'::regclass and exists (
           select 1 from pg_trigger tg
            where tg.oid = d.objid and tg.tgrelid = v_table::oid
         ))
     and not (d.classid = 'pg_policy'::regclass and exists (
           select 1 from pg_policy p
            where p.oid = d.objid and p.polrelid = v_table::oid
         ))
     and not (d.classid = 'pg_type'::regclass and exists (
           select 1 from pg_type ty
            where ty.oid = d.objid
              and (ty.typrelid = v_table::oid or ty.typelem = v_rowtype)
         ))
     and not (d.classid = 'pg_proc'::regclass and d.objid in (
           to_regprocedure('public.create_work_order_cost_category(text,text)')::oid,
           to_regprocedure('public.rename_work_order_cost_category_if_current(uuid,timestamptz,text)')::oid,
           to_regprocedure('public.set_work_order_cost_category_archived_if_current(uuid,timestamptz,boolean)')::oid
         ));
  if v_dependency is not null then
    raise exception '3039 rollback refused: dependants exist: %', v_dependency;
  end if;
end $$;
-- Drop the API before the table they return, in one statement so a failure leaves no partial rollback.
do $$
begin
  execute 'drop function public.set_work_order_cost_category_archived_if_current(uuid,timestamptz,boolean)';
  execute 'drop function public.rename_work_order_cost_category_if_current(uuid,timestamptz,text)';
  execute 'drop function public.create_work_order_cost_category(text,text)';
  execute 'drop table public.work_order_cost_categories';
  execute 'drop function public.work_order_cost_categories_touch_updated_at()';
end $$;
