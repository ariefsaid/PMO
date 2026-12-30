-- #2286: a ledger page after the first proves that no row behind the revision was rewritten instead of building the revision
-- again, and a lookup by voucher number alone is bounded by the voucher index of both ledger mirrors.
begin;
select plan(24);
insert into organizations (id, name, default_currency) values ('31740000-0000-0000-0000-000000000001','Ledger reads','USD');
insert into auth.users (id, email) values ('31740000-0000-0000-0000-000000000002','ledger-reads@example.test');
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31740000-0000-0000-0000-000000000002','31740000-0000-0000-0000-000000000001','Admin','ledger-reads@example.test','Admin','active');
insert into projects (id, org_id, name, status) values
  ('31740000-0000-0000-0000-000000000004','31740000-0000-0000-0000-000000000001','Project','Ongoing Project');
insert into external_org_bindings (id, org_id, external_tier, site_url, secret_ref, config, activated_at, status) values
  ('31740000-0000-0000-0000-000000000003','31740000-0000-0000-0000-000000000001','erpnext','https://example.test','test-ref',
   '{"company":"Example","project_map":{"31740000-0000-0000-0000-000000000004":"PROJECT"}}',now(),'active');
insert into erp_purchase_documents(org_id,erp_doctype,erp_name,supplier,currency,net_total,grand_total,erp_docstatus,erp_status,erp_project,project_ids,purchase_orders,erp_modified)
  select '31740000-0000-0000-0000-000000000001','Purchase Invoice','INV-'||n,'SUP','USD',1,1,1,'Unpaid','PROJECT',array['31740000-0000-0000-0000-000000000004'::uuid],'{}','2026-02-01'
  from generate_series(1,3) n;
insert into erp_gl_entry_mirror(org_id,erp_name,company,account,project,voucher_type,voucher_no,posting_date,debit,credit,is_cancelled,erp_modified)
  select '31740000-0000-0000-0000-000000000001','GL-'||n,'Example','Cost',case when n%2=0 then 'PROJECT' end,case when n<4 then 'Purchase Invoice' else 'Journal Entry' end,
    case when n<4 then 'INV-'||n else 'JV-'||n end,'2026-02-01',n,0,false,'2026-02-01' from generate_series(1,3000) n;
insert into erp_payment_ledger_mirror(org_id,erp_name,account,voucher_type,voucher_no,erp_modified,amount)
  select '31740000-0000-0000-0000-000000000001','PLE-'||n,'Cost','Journal Entry','JV-'||n,'2026-02-01',1 from generate_series(1,3000) n;
analyze erp_gl_entry_mirror; analyze erp_payment_ledger_mirror;

-- The ledger feed looks a batch of vouchers up by number, without the voucher type.
create function pg_temp.plan_of(p_sql text) returns text language plpgsql as $f$
declare v_line text; v_plan text := '';
begin for v_line in execute 'explain (costs off) ' || p_sql loop v_plan := v_plan || v_line || E'\n'; end loop; return v_plan; end $f$;
select ok(pg_temp.plan_of($$select id from erp_gl_entry_mirror where org_id='31740000-0000-0000-0000-000000000001' and voucher_no in ('JV-10','JV-20') order by id$$) like '%erp_gl_entry_mirror_org_voucher_idx%'
  and pg_get_indexdef('public.erp_gl_entry_mirror_org_voucher_idx'::regclass) like '%(org_id, voucher_no, voucher_type)','#2286 a general ledger lookup by voucher number is bounded by the voucher index');
select ok(pg_temp.plan_of($$select id from erp_payment_ledger_mirror where org_id='31740000-0000-0000-0000-000000000001' and voucher_no in ('JV-10','JV-20') order by id$$) like '%erp_payment_ledger_mirror_org_voucher_idx%'
  and pg_get_indexdef('public.erp_payment_ledger_mirror_org_voucher_idx'::regclass) like '%(org_id, voucher_no, voucher_type)','#2286 a payment ledger lookup by voucher number is bounded by the voucher index');

select ok(not has_function_privilege('anon','public.purchase_capture_ledger_page(uuid,integer,uuid,text,text)','execute')
  and has_function_privilege('authenticated','public.purchase_capture_ledger_page(uuid,integer,uuid,text,text)','execute'),'#2286 the ledger page keeps its grants');
select ok(not has_function_privilege('anon','public.capture_revision_witness(uuid,text)','execute')
  and not has_function_privilege('authenticated','public.capture_revision_witness(uuid,text)','execute')
  and not has_function_privilege('service_role','public.capture_revision_witness(uuid,text)','execute'),'#2286 no client can call the witness');
select is((select count(*)::int from pg_proc where proname='purchase_capture_ledger_page'),1,'#2286 there is one ledger page function');
-- A table added to the revision later must be added to the witness too, or a change to it would go unseen.
select is((select array_agg(distinct m[1] order by m[1]) from pg_proc, regexp_matches(prosrc,'from public\.([a-z_]+)','g') m where proname='capture_revision_witness'),
  (select array_agg(distinct m[1] order by m[1]) from pg_proc, regexp_matches(prosrc,'from public\.([a-z_]+)','g') m where proname='capture_revision'),
  '#2286 the witness covers every table of the revision');

set local request.jwt.claims = '{"sub":"31740000-0000-0000-0000-000000000002","role":"authenticated"}';
create function pg_temp.remember() returns void language plpgsql as $f$
declare v_page jsonb := public.purchase_capture_ledger_page(null,500,null);
begin
  perform set_config('t.revision',v_page->>'revision',true); perform set_config('t.witness',coalesce(v_page->>'witness',''),true); perform set_config('t.cursor',v_page->>'next_cursor',true);
end $f$;
create function pg_temp.known(p_project uuid default null) returns jsonb language sql as $f$
  select public.purchase_capture_ledger_page(current_setting('t.cursor')::uuid,500,p_project,current_setting('t.revision'),current_setting('t.witness')) $f$;
select lives_ok('select pg_temp.remember()','#2286 the first page reads without a witness');
select ok(length(current_setting('t.witness'))=64,'#2286 the first page returns a witness');
select is(current_setting('t.revision'),public.purchase_capture_source_page(null,null,1)->>'revision','#2286 the revision is the reviewed revision, unchanged');
select is(pg_temp.known(),public.purchase_capture_ledger_page(current_setting('t.cursor')::uuid,500,null),'#2286 a page read with the witness is identical');
select is(pg_temp.known('31740000-0000-0000-0000-000000000004'),
  public.purchase_capture_ledger_page(current_setting('t.cursor')::uuid,500,'31740000-0000-0000-0000-000000000004'),'#2286 a project page read with the witness is identical');
select is(public.purchase_capture_ledger_page(null,1,null,'another revision',current_setting('t.witness'))->>'revision',current_setting('t.revision'),
  '#2286 a revision the witness was not made for is never repeated back');
select is(public.purchase_capture_ledger_page(null,1,null,current_setting('t.revision'),'x')->>'revision',current_setting('t.revision'),'#2286 a wrong witness reads the revision again');

-- Every change behind the revision is seen by a page that carries the old witness.
create function pg_temp.sees(p_sql text) returns boolean language plpgsql as $f$
declare v_seen text; v_now text;
begin
  perform pg_temp.remember();
  execute p_sql;
  v_seen := pg_temp.known()->>'revision';
  v_now := public.purchase_capture_source_page(null,null,1)->>'revision';
  return v_now is distinct from current_setting('t.revision') and v_seen = v_now;
end $f$;
select ok(pg_temp.sees($$update erp_gl_entry_mirror set debit=debit+1 where erp_name='GL-2999' and org_id='31740000-0000-0000-0000-000000000001'$$),'#2286 a changed ledger amount is seen');
select ok(pg_temp.sees($$delete from erp_gl_entry_mirror where erp_name='GL-2998' and org_id='31740000-0000-0000-0000-000000000001'$$),'#2286 a removed ledger line is seen');
select ok(pg_temp.sees($$update erp_purchase_documents set erp_status='Paid' where erp_name='INV-1' and org_id='31740000-0000-0000-0000-000000000001'$$),'#2286 a changed document is seen');
select ok(pg_temp.sees($$insert into budget_category_account_map(org_id,category,erp_account) values ('31740000-0000-0000-0000-000000000001','Materials','Cost')$$),'#2286 a new account mapping is seen');
select ok(pg_temp.sees($$update external_org_bindings set config=config||'{"project_map":{}}' where id='31740000-0000-0000-0000-000000000003'$$),'#2286 a changed project map is seen');
select ok(pg_temp.sees($$insert into projects(org_id,name,status) values ('31740000-0000-0000-0000-000000000001','Second','Ongoing Project')$$),'#2286 a new project is seen');
-- A re-stamp that decides nothing moves the witness, never the revision.
select pg_temp.remember();
update erp_gl_entry_mirror set as_of=now()+interval '1 hour' where erp_name='GL-10' and org_id='31740000-0000-0000-0000-000000000001';
select is(pg_temp.known()->>'revision',current_setting('t.revision'),'#2286 a ledger re-stamp keeps the revision');
select isnt(pg_temp.known()->>'witness',current_setting('t.witness'),'#2286 a ledger re-stamp moves the witness');

-- The saving itself: with nothing changed, the revision is not built again.
select pg_temp.remember();
create or replace function public.capture_revision(p_org uuid) returns text language plpgsql stable as $$ begin raise exception 'revision built'; end $$;
select lives_ok('select pg_temp.known()','#2286 a page with a current witness does not build the revision');
select throws_ok('select public.purchase_capture_ledger_page(null,500,null)','P0001','revision built','#2286 a page without a witness builds the revision');
set local request.jwt.claims = '{"role":"anon"}';
select throws_ok($$select public.purchase_capture_ledger_page(null,500,null,'r','w')$$,'42501',null,'#2286 the page still refuses a caller who is not an active Admin');
select * from finish();
rollback;
