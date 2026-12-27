-- The view half of rollback/3111: run it before an older rollback at head (reverse order). 0410 drops sales_invoices.billing_kind, which
-- the 3111 view reads, and 0498 replaces the view with fewer columns.
do $down$
declare v record; g record; i int; v_defs jsonb;
begin
  -- Every view that reads this one, directly or through another view, nearest first, with its options, comment and grants.
  with recursive deps(oid, depth) as (
    select r.ev_class, 1 from pg_depend d join pg_rewrite r on r.oid = d.objid
     where d.classid = 'pg_rewrite'::regclass and d.refobjid = 'public.sales_invoice_work_billed'::regclass and r.ev_class <> d.refobjid
    union
    select r.ev_class, x.depth + 1 from deps x join pg_depend d on d.refobjid = x.oid and d.classid = 'pg_rewrite'::regclass
      join pg_rewrite r on r.oid = d.objid and r.ev_class <> x.oid
  ), o as (select oid, max(depth) as depth from deps group by oid)
  select coalesce(jsonb_agg(jsonb_build_object('name', o.oid::regclass::text, 'def', pg_get_viewdef(o.oid), 'opts', array_to_string(c.reloptions, ', '),
           'note', obj_description(o.oid, 'pg_class'), 'acl', (select jsonb_agg(jsonb_build_object('role', a.grantee::regrole::text, 'priv', a.privilege_type))
             from aclexplode(c.relacl) a where a.grantee <> 0 and a.grantee <> c.relowner)) order by o.depth), '[]'::jsonb)
    into v_defs from o join pg_class c on c.oid = o.oid;
  drop view public.sales_invoice_work_billed cascade;
  create view public.sales_invoice_work_billed with (security_invoker = true) as
    select si.id, si.org_id, si.project_id, si.currency, si.invoice_date, si.status,
           coalesce(pc.kind = 'down_payment', false) as is_down_payment,
           case when si.tax_treatment = 'inclusive' then si.amount - si.tax_amount else si.amount end as net,
           coalesce(pc.dp_recovery_amount, 0) as recovery,
           si.work_order_id
      from public.sales_invoices si
      left join public.progress_claims pc on pc.id = si.id and pc.org_id = si.org_id
     where si.paired_erp_invoice_id is null;   -- 0498: a paired PMO copy counts through its ERP invoice only
  revoke all on public.sales_invoice_work_billed from public, anon, authenticated;
  grant select on public.sales_invoice_work_billed to authenticated;
  for i in 0 .. jsonb_array_length(v_defs) - 1 loop
    select * into v from jsonb_to_record(v_defs -> i) as x(name text, def text, opts text, note text, acl jsonb);
    execute format('create view %s %s as %s', v.name, case when v.opts <> '' then 'with (' || v.opts || ')' else '' end, v.def);
    execute format('revoke all on %s from public, anon, authenticated, service_role', v.name);
    for g in select * from jsonb_to_recordset(coalesce(v.acl, '[]')) as y(role text, priv text) loop
      execute format('grant %s on %s to %s', g.priv, v.name, g.role);
    end loop;
    if v.note is not null then execute format('comment on view %s is %L', v.name, v.note); end if;
  end loop;
end $down$;
