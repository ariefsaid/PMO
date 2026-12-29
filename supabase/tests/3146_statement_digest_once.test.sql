-- 3146_statement_digest_once.test.sql (#2978): one digest per raw report, with the same refusals in the same order.
-- The tamper tests of 0319 stay unchanged and run against the restated functions. This file adds the order of the refusals.
begin;
create extension if not exists pgtap;
select no_plan();

select is((select count(*)::int from regexp_matches(pg_get_functiondef('public._erp_statement_report_validate(jsonb,jsonb,jsonb,text,timestamptz)'::regprocedure),
  'extensions\.digest\(','g')),1,'DIG-01 the shared validator calculates the digest');
select is((select count(*)::int from regexp_matches(pg_get_functiondef('public.stage_erp_statement_report(uuid,uuid,uuid,jsonb)'::regprocedure),
  'extensions\.digest\(','g')),0,'DIG-01 staging calculates no digest of its own');
select ok(pg_get_functiondef('public.publish_erp_financial_statements(uuid,uuid,uuid)'::regprocedure)
  !~ 'extensions\.digest\(.*exception when others then','DIG-01 publication calculates no digest before a report is refused');
select ok((select bool_and(prosecdef and proconfig @> array['search_path=public, pg_temp']) from pg_proc
  where oid in ('public.stage_erp_statement_report(uuid,uuid,uuid,jsonb)'::regprocedure,
                'public.publish_erp_financial_statements(uuid,uuid,uuid)'::regprocedure)),
  'DIG-01 both functions keep their owner rights and fixed search path');

insert into public.organizations(id,name,default_currency,default_timezone) values
 ('31460000-0000-0000-0000-000000000001','Digest fixture org','IDR','UTC'),
 ('31460000-0000-0000-0000-000000000002','Digest fixture org B','IDR','UTC');
insert into auth.users(id,email) values
 ('31460000-0000-0000-0000-0000000000a1','digest-engineer@example.test'),
 ('31460000-0000-0000-0000-0000000000b1','digest-b-admin@example.test');
insert into public.profiles(id,org_id,full_name,email,role,status) values
 ('31460000-0000-0000-0000-0000000000a1','31460000-0000-0000-0000-000000000001','Digest Engineer','digest-engineer@example.test','Engineer','active'),
 ('31460000-0000-0000-0000-0000000000b1','31460000-0000-0000-0000-000000000002','Digest B Admin','digest-b-admin@example.test','Admin','active');
set local role service_role;
insert into public.external_org_bindings
 (id,org_id,external_tier,site_url,secret_ref,version_major,config,activated_at,statement_calendar)
values ('31460000-0000-0000-0000-000000000011','31460000-0000-0000-0000-000000000001','erpnext',
        'https://example.invalid','digest-fixture',16,
        '{"company":"Native Test Co","project_map":{}}','2026-10-18T09:00:00Z',
        '[{"start":"2024-07-01","end":"2025-06-30"}]');
insert into public.erp_sweep_lock(org_id,locked_until,holder)
values ('31460000-0000-0000-0000-000000000001',clock_timestamp()+interval '60 minutes','31460000-0000-0000-0000-000000000101');
reset role;

create temporary table nat_ctx(context jsonb not null) on commit drop;
insert into nat_ctx values ('{
  "binding":{"id":"31460000-0000-0000-0000-000000000011","activatedAt":"2026-10-18T09:00:00Z","versionMajor":16},
  "company":"Native Test Co",
  "profile":{"erpVersion":"16.33.0","frappeVersion":"16.31.0"},
  "calendar":[{"name":"FY24-25","start":"2024-07-01","end":"2025-06-30"},{"name":"FY25-26","start":"2025-07-01","end":"2026-06-30"}],
  "projectMap":{},
  "language":"en",
  "presentation":{"metadata":{"erpVersion":"16.33.0","frappeVersion":"16.31.0","currency":"IDR","defaultFinanceBook":null,"hasFinanceBooks":false,"calendar":[{"name":"FY24-25","start":"2024-07-01","end":"2025-06-30"},{"name":"FY25-26","start":"2025-07-01","end":"2026-06-30"}],"currencyPrecision":2,"roundingMethod":"erpnext_report_output","fractionUnits":100,"ignoreOpeningCheck":false,"ignoreAccountClosingBalance":false},"context":{"requestLanguage":"en","currencyPrecisionBranch":"currency_number_format","raw":{"company":{"name":"Native Test Co","currency":"IDR","defaultFinanceBook":null},"accountsSettings":{"ignoreOpeningCheck":0,"ignoreAccountClosingBalance":0},"currency":{"fractionUnits":100,"numberFormat":"#,###.##"}}}},
  "filterProfile":"erpnext-v16-standard-statements-v1"
}'::jsonb);
grant select on nat_ctx to service_role;

create function pg_temp.make_native_report(p_context jsonb,p_selection jsonb) returns jsonb
language plpgsql
set search_path=public,pg_temp
as $$
declare
  v_statement text:=p_selection->>'statement';
  v_period_kind text:=p_selection->>'periodKind';
  v_side text:=p_selection->>'side';
  v_name text;
  v_native_kind text:=case when v_period_kind='fiscal_year' then 'year' else v_period_kind end;
  v_current_period jsonb;
  v_prior_period jsonb;
  v_period_pair jsonb;
  v_period jsonb;
  v_project jsonb;
  v_project_filter jsonb:='[]'::jsonb;
  v_common jsonb;
  v_filters jsonb;
  v_columns jsonb;
  v_rows jsonb:='[]'::jsonb;
  v_summary jsonb:=null;
  v_raw text:='{"fixture":"native report response"}';
  v_hash text;
  v_acquired text;
  v_project_id uuid;
  v_project_name text;
begin
  v_name:=case v_statement when 'trial_balance' then 'Trial Balance'
    when 'profit_and_loss' then 'Profit and Loss Statement' else 'Balance Sheet' end;
  v_current_period:=jsonb_build_object(
    'fromDate',p_selection->>'currentStart','toDate',p_selection->>'currentEnd',
    'fromFiscalYear',(select fy->>'name' from jsonb_array_elements(p_context->'calendar') fy
      where (fy->>'start')::date<=(p_selection->>'currentStart')::date and (fy->>'end')::date>=(p_selection->>'currentStart')::date),
    'toFiscalYear',(select fy->>'name' from jsonb_array_elements(p_context->'calendar') fy
      where (fy->>'start')::date<=(p_selection->>'currentEnd')::date and (fy->>'end')::date>=(p_selection->>'currentEnd')::date),
    'kind',v_native_kind);
  v_prior_period:=jsonb_build_object(
    'fromDate',p_selection->>'priorStart','toDate',p_selection->>'priorEnd',
    'fromFiscalYear',(select fy->>'name' from jsonb_array_elements(p_context->'calendar') fy
      where (fy->>'start')::date<=(p_selection->>'priorStart')::date and (fy->>'end')::date>=(p_selection->>'priorStart')::date),
    'toFiscalYear',(select fy->>'name' from jsonb_array_elements(p_context->'calendar') fy
      where (fy->>'start')::date<=(p_selection->>'priorEnd')::date and (fy->>'end')::date>=(p_selection->>'priorEnd')::date),
    'kind',v_native_kind);
  v_period_pair:=jsonb_build_object('current',v_current_period,'prior',v_prior_period);
  v_period:=v_period_pair->v_side;
  if jsonb_typeof(p_selection->'projectId')<>'null' then
    v_project_id:=(p_selection->>'projectId')::uuid;
    v_project_name:=p_context->'projectMap'->>v_project_id::text;
    v_project:=jsonb_build_object('projectId',v_project_id,'erpProjectName',v_project_name);
    v_project_filter:=jsonb_build_array(v_project_name);
  else
    v_project:='null'::jsonb;
  end if;
  v_common:=jsonb_build_object('company',p_context->>'company','finance_book','',
    'presentation_currency','IDR','cost_center','[]'::jsonb,'include_default_book_entries',1,'project',v_project_filter);
  if v_statement='trial_balance' then
    v_filters:=v_common||jsonb_build_object('fiscal_year',v_period->>'fromFiscalYear',
      'from_date',v_period->>'fromDate','to_date',v_period->>'toDate',
      'with_period_closing_entry_for_opening',1,'with_period_closing_entry_for_current_period',1,
      'show_group_accounts',1,'show_net_values',1,'show_zero_values',0,'show_unclosed_fy_pl_balances',0);
    v_columns:=jsonb_build_array(
      jsonb_build_object('fieldname','account','label','Account','type','text'),
      jsonb_build_object('fieldname','opening_debit','label','Opening debit','type','currency'),
      jsonb_build_object('fieldname','opening_credit','label','Opening credit','type','currency'),
      jsonb_build_object('fieldname','debit','label','Debit','type','currency'),
      jsonb_build_object('fieldname','credit','label','Credit','type','currency'),
      jsonb_build_object('fieldname','closing_debit','label','Closing debit','type','currency'),
      jsonb_build_object('fieldname','closing_credit','label','Closing credit','type','currency'));
  else
    v_filters:=v_common||jsonb_build_object('filter_based_on','Date Range',
      'period_start_date',v_period->>'fromDate','period_end_date',v_period->>'toDate',
      'from_fiscal_year',v_period->>'fromFiscalYear','to_fiscal_year',v_period->>'toFiscalYear',
      'periodicity',case v_period_kind when 'month' then 'Monthly' when 'quarter' then 'Quarterly' else 'Yearly' end,
      'accumulated_values',case when v_statement='balance_sheet' then 1 else 0 end,
      'selected_view','Report','report_template','','show_zero_values',0);
    v_columns:=jsonb_build_array(jsonb_build_object('fieldname','amount','label','Amount','type','currency'));
  end if;
  v_hash:=encode(extensions.digest(convert_to(v_raw,'UTF8'),'sha256'),'hex');
  v_acquired:=to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  return jsonb_build_object('selection',p_selection,'rawText',v_raw,'report',jsonb_build_object(
    'reportName',v_name,'company',p_context->>'company','side',v_side,'period',v_period,
    'periodPair',v_period_pair,'project',v_project,'language',p_context->>'language','profile',p_context->'profile',
    'columns',v_columns,'rows',v_rows,'summary',v_summary,
    'provenance',jsonb_build_object('endpoint','/api/method/frappe.desk.query_report.run','method','GET',
      'ignorePreparedReport',1,'rawSha256',v_hash,'acquiredAt',v_acquired,'filters',v_filters)));
end;
$$;
grant execute on function pg_temp.make_native_report(jsonb,jsonb) to service_role;


create temporary table dig_batch(name text primary key,batch_id uuid not null) on commit drop;
create temporary table dig_published(snapshot_id uuid not null) on commit drop;
grant select,insert on dig_batch,dig_published to service_role;

create function pg_temp.dig_selection(p public.erp_financial_statement_report_pending) returns jsonb language sql as $$
  select jsonb_build_object('statement',p.statement,'projectId',p.project_id,'periodKind',p.period_kind,
    'currentStart',p.current_start::text,'currentEnd',p.current_end::text,
    'priorStart',p.prior_start::text,'priorEnd',p.prior_end::text,'side',p.side);
$$;
create function pg_temp.dig_stage_missing(p_batch uuid) returns void language plpgsql as $$
declare v_pending public.erp_financial_statement_report_pending%rowtype;
begin
  for v_pending in select * from public.erp_financial_statement_report_pending
    where org_id='31460000-0000-0000-0000-000000000001' and batch_id=p_batch and normalized_report is null order by ordinal loop
    perform public.stage_erp_statement_report('31460000-0000-0000-0000-000000000001','31460000-0000-0000-0000-000000000101',p_batch,
      pg_temp.make_native_report((select context from pg_temp.nat_ctx),pg_temp.dig_selection(v_pending)));
  end loop;
end;
$$;
-- Changes one staged report as p_set says, expects the publication to refuse it exactly so, and puts the report back.
create function pg_temp.dig_refuses(p_batch uuid,p_ordinal integer,p_set text,p_code text,p_message text,p_label text)
returns text language plpgsql as $$
declare
  v_before public.erp_financial_statement_report_pending%rowtype;
  v_result text;
begin
  select * into strict v_before from public.erp_financial_statement_report_pending
   where org_id='31460000-0000-0000-0000-000000000001' and batch_id=p_batch and ordinal=p_ordinal;
  execute 'update public.erp_financial_statement_report_pending set '||p_set||' where org_id=$1 and batch_id=$2 and ordinal=$3'
    using v_before.org_id,p_batch,p_ordinal;
  v_result:=throws_ok(format('select public.publish_erp_financial_statements(%L,%L,%L)',
    '31460000-0000-0000-0000-000000000001','31460000-0000-0000-0000-000000000101',p_batch),p_code::char(5),p_message,p_label);
  update public.erp_financial_statement_report_pending
     set normalized_report=v_before.normalized_report,raw_response_text=v_before.raw_response_text,
         raw_sha256=v_before.raw_sha256,acquired_at=v_before.acquired_at
   where org_id=v_before.org_id and batch_id=p_batch and ordinal=p_ordinal;
  return v_result;
end;
$$;

-- Staging: the validator refuses altered text, and the stored hash is the digest of the stored text.
set local role service_role;
insert into dig_batch select 'fresh',(public.open_erp_statement_report_batch('31460000-0000-0000-0000-000000000001','31460000-0000-0000-0000-000000000101',context)->>'batchId')::uuid from nat_ctx;
reset role;
create temporary table dig_first on commit drop as
select pg_temp.make_native_report((select context from nat_ctx),pg_temp.dig_selection(p)) envelope
  from public.erp_financial_statement_report_pending p
 where p.org_id='31460000-0000-0000-0000-000000000001' and p.batch_id=(select batch_id from dig_batch where name='fresh') and p.ordinal=1;
select throws_ok(format('select public.stage_erp_statement_report(%L,%L,%L,%L)','31460000-0000-0000-0000-000000000001','31460000-0000-0000-0000-000000000101',
  (select batch_id from dig_batch where name='fresh'),(select jsonb_set(envelope,'{rawText}','"{}"') from dig_first)),
  '22023','native report hash or capture time is invalid','DIG-02 staging refuses text that does not match its hash');
select lives_ok(format('select public.stage_erp_statement_report(%L,%L,%L,%L)','31460000-0000-0000-0000-000000000001','31460000-0000-0000-0000-000000000101',
  (select batch_id from dig_batch where name='fresh'),(select envelope from dig_first)),'DIG-02 the true report is staged');
select lives_ok(format('select public.stage_erp_statement_report(%L,%L,%L,%L)','31460000-0000-0000-0000-000000000001','31460000-0000-0000-0000-000000000101',
  (select batch_id from dig_batch where name='fresh'),(select envelope from dig_first)),'DIG-02 the same report again changes nothing');
select throws_ok(format('select public.stage_erp_statement_report(%L,%L,%L,%L)','31460000-0000-0000-0000-000000000001','31460000-0000-0000-0000-000000000101',
  (select batch_id from dig_batch where name='fresh'),
  (select jsonb_set(jsonb_set(envelope,'{rawText}','"{}"'),'{report,provenance,rawSha256}',
     to_jsonb(encode(extensions.digest(convert_to('{}','UTF8'),'sha256'),'hex'))) from dig_first)),
  '22023','native report selection was already captured','DIG-02 other text with its own true hash does not replace the staged report');
select pg_temp.dig_stage_missing((select batch_id from dig_batch where name='fresh'));
select ok((select count(*)>0 and bool_and(raw_sha256 is not distinct from encode(extensions.digest(convert_to(raw_response_text,'UTF8'),'sha256'),'hex'))
  from public.erp_financial_statement_report_pending where org_id='31460000-0000-0000-0000-000000000001'),'DIG-02 every stored hash is the digest of its stored text');

-- Publication of fresh reports: altered text or an altered hash is reported before any other fault.
select pg_temp.dig_refuses(b.batch_id,1,s.change,s.code,s.message,s.label)
  from dig_batch b cross join (values
    (1,$q$raw_response_text='{"fixture":"altered"}'$q$,'55000','staged native report integrity check failed','DIG-03 altered text is refused'),
    (2,$q$raw_response_text='not json'$q$,'55000','staged native report integrity check failed','DIG-03 altered text that is not JSON is still an integrity refusal'),
    (3,$q$normalized_report=jsonb_set(normalized_report,'{provenance,rawSha256}',to_jsonb(repeat('0',64)))$q$,'55000','staged native report integrity check failed','DIG-03 an altered provenance hash is refused'),
    (4,$q$raw_sha256=repeat('0',64)$q$,'55000','staged native report integrity check failed','DIG-03 an altered stored hash is refused'),
    (5,$q$raw_sha256=repeat('0',64),normalized_report=jsonb_set(normalized_report,'{provenance,rawSha256}',to_jsonb(repeat('0',64)))$q$,'55000','staged native report integrity check failed','DIG-03 two equal false hashes are refused'),
    (6,$q$raw_response_text='{}',normalized_report=jsonb_set(normalized_report,'{company}','"Other Co"')$q$,'55000','staged native report integrity check failed','DIG-03 altered text comes before a wrong company'),
    (7,$q$normalized_report=jsonb_set(normalized_report,'{company}','"Other Co"')$q$,'22023','native report identity does not match its selection','DIG-03 a wrong company alone keeps its own refusal'),
    (8,$q$acquired_at=acquired_at+interval '1 millisecond'$q$,'55000','fresh native report capture time changed','DIG-03 a changed capture time keeps its own refusal')
  ) s(position,change,code,message,label)
 where b.name='fresh' order by s.position;
select is((select count(*)::int from public.erp_financial_statement_snapshot where org_id='31460000-0000-0000-0000-000000000001'),0,'DIG-03 no refused publication wrote a statement');

-- Nobody signed in reaches the functions or the staged text, and the service cannot cross organisations.
set local role authenticated;
set local request.jwt.claims='{"sub":"31460000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select throws_ok($$select public.stage_erp_statement_report('31460000-0000-0000-0000-000000000001','31460000-0000-0000-0000-000000000101',gen_random_uuid(),'{}')$$,'42501',null,'DIG-04 an administrator of another organisation cannot stage a report');
select throws_ok($$select public.publish_erp_financial_statements('31460000-0000-0000-0000-000000000001','31460000-0000-0000-0000-000000000101',gen_random_uuid())$$,'42501',null,'DIG-04 an administrator of another organisation cannot publish');
select throws_ok($$select raw_response_text from public.erp_financial_statement_report_pending$$,'42501',null,'DIG-04 an administrator of another organisation cannot read the staged text');
set local request.jwt.claims='{"sub":"31460000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select throws_ok($$select public.stage_erp_statement_report('31460000-0000-0000-0000-000000000001','31460000-0000-0000-0000-000000000101',gen_random_uuid(),'{}')$$,'42501',null,'DIG-04 an engineer cannot stage a report');
select throws_ok($$select public.publish_erp_financial_statements('31460000-0000-0000-0000-000000000001','31460000-0000-0000-0000-000000000101',gen_random_uuid())$$,'42501',null,'DIG-04 an engineer cannot publish');
select throws_ok($$select raw_response_text from public.erp_financial_statement_report_pending$$,'42501',null,'DIG-04 an engineer cannot read the staged text');
set local role service_role;
set local request.jwt.claims='{}';
insert into public.erp_sweep_lock(org_id,locked_until,holder)
values ('31460000-0000-0000-0000-000000000002',clock_timestamp()+interval '60 minutes','31460000-0000-0000-0000-000000000102');
insert into public.external_org_bindings(id,org_id,external_tier,site_url,secret_ref,version_major,config,activated_at)
values ('31460000-0000-0000-0000-000000000012','31460000-0000-0000-0000-000000000002','erpnext','https://example.invalid','digest-fixture-b',16,
        '{"company":"Native Test Co","project_map":{}}','2026-10-18T09:00:00Z');
select throws_ok(format('select public.publish_erp_financial_statements(%L,%L,%L)','31460000-0000-0000-0000-000000000002',
  '31460000-0000-0000-0000-000000000102',(select batch_id from dig_batch where name='fresh')),
  '55000','statement batch is not current','DIG-04 a second organisation cannot publish the first one''s batch');

-- The true batch is published once, and a replay returns the same publication.
insert into dig_published select public.publish_erp_financial_statements('31460000-0000-0000-0000-000000000001','31460000-0000-0000-0000-000000000101',batch_id) from dig_batch where name='fresh';
select is(public.publish_erp_financial_statements('31460000-0000-0000-0000-000000000001','31460000-0000-0000-0000-000000000101',(select batch_id from dig_batch where name='fresh')),
  (select snapshot_id from dig_published),'DIG-05 a replay returns the first publication');

-- Publication of retained reports: the same order, with the source comparison after the integrity check.
insert into dig_batch select 'retained',(public.open_erp_statement_report_batch('31460000-0000-0000-0000-000000000001','31460000-0000-0000-0000-000000000101',context)->>'batchId')::uuid from nat_ctx;
reset role;
select pg_temp.dig_stage_missing((select batch_id from dig_batch where name='retained'));
create temporary table dig_retained on commit drop as
select p.batch_id,min(p.ordinal) as ordinal from public.erp_financial_statement_report_pending p join dig_batch b using (batch_id)
 where b.name='retained' and p.retained_source_snapshot_id is not null group by p.batch_id;
select is((select count(*)::int from dig_retained),1,'DIG-06 the second batch retains earlier reports');
select pg_temp.dig_refuses(r.batch_id,r.ordinal,s.change,s.code,s.message,s.label)
  from dig_retained r cross join (values
    (1,$q$raw_response_text='{"fixture":"altered"}'$q$,'55000','staged native report integrity check failed','DIG-06 altered retained text is an integrity refusal, not a changed source'),
    (2,$q$raw_sha256=repeat('0',64)$q$,'55000','staged native report integrity check failed','DIG-06 an altered stored hash of a retained report is refused'),
    (3,$q$raw_response_text='{}',raw_sha256=encode(extensions.digest(convert_to('{}','UTF8'),'sha256'),'hex'),
       normalized_report=jsonb_set(normalized_report,'{provenance,rawSha256}',to_jsonb(encode(extensions.digest(convert_to('{}','UTF8'),'sha256'),'hex')))$q$,
     '55000','retained native source changed','DIG-06 text with its own true hash is refused as a changed source'),
    (4,$q$acquired_at=acquired_at-interval '1 millisecond'$q$,'55000','retained native source capture bounds changed','DIG-06 a changed capture time keeps its own refusal')
  ) s(position,change,code,message,label) order by s.position;
select lives_ok(format('select public.publish_erp_financial_statements(%L,%L,%L)','31460000-0000-0000-0000-000000000001','31460000-0000-0000-0000-000000000101',(select batch_id from dig_retained)),
  'DIG-06 the true retained batch is published');

select * from finish();
rollback;
