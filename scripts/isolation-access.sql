-- isolation-access.sql — what the file storage and server function probes need on top of isolation-fixtures.sql (#2383).
-- LOCAL / CI STACK ONLY. Driven by scripts/isolation-proof.sh after the fixtures are up. The probe removes the files and
-- `isolation-fixtures.sql down` removes the rows.
--   1. B gets a copy of A's records that a probe names. The same request must work on B's own record: only then does the
--      refusal of A's record say something about the company, and not about the request.
--   2. It prints one JSON object: `files`, a path of A and of B for every storage bucket, and `ids`, a record of A and of B
--      for every copied table.
-- The buckets come from storage.buckets. A bucket without a path in pg_temp.file_path stops the run: add its path there.
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
begin;
set local session_replication_role = replica;
create temp table _side (org uuid, person uuid) on commit drop;
insert into _side values ('a6120000-0000-4000-8000-00000000000a', 'a6120000-0000-4000-8000-0000000000a1'), ('a6120000-0000-4000-8000-00000000000b', 'a6120000-0000-4000-8000-0000000000b1');

create temp table _copy (tbl text, a_row jsonb, a_id text, b_id text) on commit drop;
do $$ declare t text; begin
  foreach t in array array['org_plans','org_features','external_org_bindings','external_project_bindings','projects','work_orders','sales_invoices','imprest_floats','timesheets',
    'budget_versions','journal_entries',
    'project_documents','document_categories','agent_threads','agent_runs','agent_attachments','crews','work_order_crews','attendance_photos','crew_tool_reports','crew_tool_report_files','equipment_assets','equipment_downtime_proofs','expense_claims',
    'people','incident_reports','third_party_inspections','procurements','safety_days','safety_toolbox_photos','site_checkpoints','daily_site_reports','stock_documents',
    'stock_transfers','tasks','quantity_change_requests','payment_requests','payment_request_import_batches'] loop
    execute format('insert into _copy select %L, to_jsonb(x), to_jsonb(x)->>''id'', gen_random_uuid() from public.%I x where org_id = (select min(org::text)::uuid from _side)', t, t);
  end loop;
end $$;
delete from _copy where tbl = 'timesheets' and a_row->>'status' <> 'Approved';
-- A copied row points at the copies of the rows that it names, and at B's own person.
do $$ declare c record; m record; j text; cols text; begin
  for c in select * from _copy loop
    j := (c.a_row || jsonb_build_object('id', c.b_id))::text;
    -- One person has one timesheet for a week, so A's approved sheet becomes B's own.
    if c.tbl = 'timesheets' then j := replace(j, c.a_row->>'user_id', 'a6120000-0000-4000-8000-0000000000b1'); end if;
    -- A person with a login of A is copied without it: one login belongs to one live person, so B's copy would meet the unique index of live logins.
    if c.tbl = 'people' then j := ((j::jsonb) - 'profile_id')::text; end if;
    j := replace(replace(j, 'a6120000-0000-4000-8000-00000000000a', 'a6120000-0000-4000-8000-00000000000b'), 'a6120000-0000-4000-8000-0000000000a1', 'a6120000-0000-4000-8000-0000000000b1');
    for m in select distinct a_id, b_id from _copy where a_id is not null and position(a_id in j) > 0 loop j := replace(j, m.a_id, m.b_id); end loop;
    select string_agg(format('%I', attname), ',' order by attnum) into cols from pg_attribute
      where attrelid = format('public.%I', c.tbl)::regclass and attnum > 0 and not attisdropped and attgenerated = '' and attidentity <> 'a';
    execute format('insert into public.%1$I (%2$s) select %2$s from jsonb_populate_record(null::public.%1$I, $1) on conflict do nothing', c.tbl, cols) using j::jsonb;
  end loop;
end $$;

-- One pair for each table: the same record, once of A and once of B. The probes name these.
create temp table _pair on commit drop as
  select distinct on (tbl) tbl, a_id, b_id from _copy where a_id is not null
     and (tbl <> 'stock_documents' or a_row->>'status' in ('Draft', 'Posted'))
     and (tbl <> 'tasks' or not public.task_domain_externally_owned((a_row->>'project_id')::uuid))
   order by tbl, a_id;
-- Two more documents, which live in Microsoft 365: one that a person may issue, and one that is issued.
insert into _pair select (array['draft_link', 'issued_link'])[n], a_id, b_id from (
  select a_id, b_id, row_number() over (order by a_id) as n from _copy c where tbl = 'project_documents' and not exists (select 1 from _pair p where p.a_id = c.a_id)) x where n <= 2;
do $$ declare p record; here boolean; begin
  for p in select * from _pair loop
    execute format('select exists (select 1 from public.%I where id::text = $1)', case when p.tbl like '%\_link' then 'project_documents' else p.tbl end) into here using p.b_id;
    if not here then raise exception 'no copy for B of the % record of A', p.tbl; end if;
  end loop;
end $$;
create temp table _id on commit drop as
  select p.tbl, s.org, s.person, case when s.org::text like '%a' then p.a_id else p.b_id end as id from _pair p cross join _side s;
create function pg_temp.id_of(p_tbl text, p_org uuid) returns text language sql as $$ select id from _id where tbl = p_tbl and org = p_org $$;
-- The connections that the server functions ask for. The ledger address is a closed port of this machine: nothing leaves it.
-- A ClickUp connection without an activation time is enough to link a project, and the purchase reader still finds one ledger.
update public.external_org_bindings t set site_url = 'http://host.docker.internal:9' from _side s where t.org_id = s.org;
insert into public.external_org_bindings (org_id, external_tier, site_url, secret_ref, status) select org, 'clickup', 'https://api.clickup.com', 'isolation-none', 'active' from _side on conflict do nothing;
insert into public.external_domain_ownership (org_id, external_tier, domain) select org, 'erpnext', d from _side, unnest(array['timesheets', 'revenue']) d on conflict do nothing;
insert into public.external_refs (org_id, domain, pmo_record_id, external_tier, external_record_id) select org, 'revenue', id, 'erpnext', 'ISO-' || id from _id where tbl = 'sales_invoices' on conflict do nothing;
update public.journal_entries t set status = 'approved' from _id i where i.tbl = 'journal_entries' and t.id::text = i.id;
update public.agent_threads t set owner_id = i.person from _id i where i.tbl = 'agent_threads' and t.id::text = i.id;
update public.agent_runs t set owner_id = i.person, thread_id = pg_temp.id_of('agent_threads', i.org)::uuid from _id i where i.tbl = 'agent_runs' and t.id::text = i.id;
-- The state in which a person may add a file, and the file name that a row must hold before its file may exist.
update public.project_documents t set status = 'Draft', author_id = i.person from _id i where i.tbl = 'project_documents' and t.id::text = i.id;
update public.project_documents t set status = case i.tbl when 'draft_link' then 'Draft'::public.doc_status else 'Issued' end, author_id = i.person, source = 'onedrive', file_path = null,
    ms_drive_id = 'drive-' || i.id, ms_item_id = 'item-' || i.id, ms_web_url = 'https://example.invalid/' || i.id, ms_item_name = 'x.pdf', ms_item_kind = 'file', ms_linked_by = i.person, ms_linked_at = now()
  from _id i where i.tbl in ('draft_link', 'issued_link') and t.id::text = i.id;
update public.expense_claims t set status = 'Draft', claimant_id = i.person from _id i where i.tbl = 'expense_claims' and t.id::text = i.id;
update public.payment_requests t set status = 'draft', requester_id = i.person from _id i where i.tbl = 'payment_requests' and t.id::text = i.id;
update public.agent_attachments t set owner_id = i.person, thread_id = pg_temp.id_of('agent_threads', i.org)::uuid, storage_path = format('org/%s/agent-attachments/%s', i.org, i.id),
    extracted_text_status = 'ready', extracted_text = 'the words in the file of ' || i.org from _id i where i.tbl = 'agent_attachments' and t.id::text = i.id;
update public.crew_tool_report_files t set file_path = format('%s/%s/%s/x.jpg', i.org, t.report_id, i.id) from _id i where i.tbl = 'crew_tool_report_files' and t.id::text = i.id;
update public.equipment_downtime_proofs t set file_path = format('%s/%s/%s/x.jpg', i.org, t.asset_id, i.id) from _id i where i.tbl = 'equipment_downtime_proofs' and t.id::text = i.id;

create function pg_temp.file_path(p_bucket text, o uuid, u uuid) returns text language sql as $$
  select case p_bucket
    when 'agent-attachments' then format('org/%s/agent-attachments/%s', o, pg_temp.id_of('agent_attachments', o))
    when 'attendance-photos' then (select format('%s/%s/%s/x.jpg', o, work_order_id, id) from public.attendance_photos where id::text = pg_temp.id_of('attendance_photos', o))
    when 'checkin-photos' then format('%s/%s/x.jpg', o, u)
    when 'crew-tool-files' then (select file_path from public.crew_tool_report_files where id::text = pg_temp.id_of('crew_tool_report_files', o))
    when 'equipment-proof' then (select file_path from public.equipment_downtime_proofs where id::text = pg_temp.id_of('equipment_downtime_proofs', o))
    when 'expense-receipts' then format('%s/%s/x/x.jpg', o, pg_temp.id_of('expense_claims', o))
    when 'expiry-documents' then format('%s/equipment/%s/x/x.jpg', o, pg_temp.id_of('equipment_assets', o))
    when 'incident-files' then format('%s/%s/x/x.jpg', o, pg_temp.id_of('incident_reports', o))
    when 'inspection-reports' then format('%s/%s/x/x.jpg', o, pg_temp.id_of('third_party_inspections', o))
    when 'payment-request-files' then format('%s/%s/x/x.jpg', o, pg_temp.id_of('payment_requests', o))
    when 'procurement-files' then format('%s/%s/purchase_request/x/x.jpg', o, pg_temp.id_of('procurements', o))
    when 'project-documents' then (select format('%s/%s/%s/x.jpg', o, project_id, id) from public.project_documents where id::text = pg_temp.id_of('project_documents', o))
    when 'quantity-change-files' then format('%s/%s/x/x.jpg', o, pg_temp.id_of('quantity_change_requests', o))
    when 'safety-photos' then format('%s/%s/%s/x.jpg', o, pg_temp.id_of('safety_days', o), pg_temp.id_of('safety_toolbox_photos', o))
    when 'site-checkpoint-photos' then (select format('%s/%s/%s/%s/%s.jpg', o, work_order_id, crew_id, work_date, id) from public.site_checkpoints where id::text = pg_temp.id_of('site_checkpoints', o))
    when 'site-report-photos' then format('%s/%s/x/x.jpg', o, pg_temp.id_of('daily_site_reports', o))
    when 'stock-documents' then format('%s/%s/x/x.jpg', o, pg_temp.id_of('stock_documents', o))
    when 'stock-handover' then format('%s/%s/x/x.jpg', o, pg_temp.id_of('stock_transfers', o))
    when 'task-proofs' then format('%s/%s/x/x.jpg', o, pg_temp.id_of('tasks', o))
    when 'work-order-candidate-proofs' then format('%s/x/x/x.jpg', o)
  end $$;
do $$ declare missing text; begin
  select string_agg(distinct b.id, ', ') into missing from storage.buckets b cross join _side s where pg_temp.file_path(b.id, s.org, s.person) is null;
  if missing is not null then raise exception 'storage buckets without a file path in scripts/isolation-access.sql: %', missing; end if;
end $$;
\o
-- `ruled`: a storage rule names the bucket. Without one only the server reaches it, so B cannot have a file of its own to compare with.
select jsonb_build_object(
  'files', (select jsonb_agg(jsonb_build_object('bucket', b.id, 'a', pg_temp.file_path(b.id, a.org, a.person), 'b', pg_temp.file_path(b.id, z.org, z.person),
                'ruled', exists (select 1 from pg_policies p where p.schemaname = 'storage' and p.permissive = 'PERMISSIVE' and position(quote_literal(b.id) in concat(p.qual, p.with_check)) > 0)) order by b.id)
              from storage.buckets b, _side a, _side z where a.org < z.org),
  'ids', (select jsonb_object_agg(tbl, jsonb_build_object('a', a_id, 'b', b_id)) from _pair));
commit;
