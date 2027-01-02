-- 3234_payment_request_settings.test.sql. Migration under test: 3234_payment_request_settings.sql.
-- The Admin turns payment requests on, sets the number and the rules, and names the required documents (REQ-01, REQ-02, REQ-21 settings part).
-- MUTATION NOTES (break the line tagged in 3234; the named assertion must go red; restore):
--   mut:settings_read_role .... 'payment_request_settings_read refuses: <person>' and 'an Executive reads the settings that the Admin reads'
--   mut:settings_admin / document_admin / archive_admin .... '<function> refuses: <person>'
--   mut:settings_number_used .. 'number_used is the highest counter value in use' (3269)
--   mut:settings_erp_ready .... 'the section tells that an ERP owns purchases and is not ready'
--   mut:number_used ......... 'the next number at a number in use is refused'
--   mut:skip_needs_checks ... 'the skip rule needs a check'
--   mut:fast_erp ............ 'the fast track cannot go on while an ERP owns purchases'
--   mut:not_ready ........... 'the switch stays off before the release'
--   mut:settings_erp ........ 'the switch stays off while an ERP kind is not released'
--   mut:document_org ........ 'a required document of another organisation is not found'
--   mut:settings_org_lock ... 'a send does not wait for the organisation row of an open save'
--   mut:mint_passes_used .... 'a number of an imported request is passed over'
begin;
create extension if not exists pgtap;
select no_plan();
\ir 3232_payment_request_fixture.inc
insert into payment_required_documents (id, org_id, kind, name) values (pg_temp.i('f1'), pg_temp.i('0a'), 'goods', 'Delivery note'), (pg_temp.i('f2'), pg_temp.i('0b'), 'goods', 'Of the other organisation');

-- ── who ────────────────────────────────────────────────────────────────────────────────────────────
create temp table call (f text primary key, q text);
insert into call values
  ('payment_request_settings_read', 'select (payment_request_settings_read() is not null)::text'), ('set_payment_request_settings', 'select (set_payment_request_settings() is not null)::text'),
  ('payment_required_document_save', 'select (payment_required_document_save(''goods'', ''x'') is not null)::text'),
  ('payment_required_document_archive', format('select ''true'' from payment_required_document_archive(%L)', pg_temp.i('f1')));
select is(pg_temp.as(p.k, c.q), '42501 ' || case when p.job = 'field_user' then 'LIGHT_ACCOUNT:' when p.status = 'active' then 'not' else 'your' end, c.f || ' refuses: ' || p.name)
  from call c cross join who p where p.role <> 'Admin' and not (c.f = 'payment_request_settings_read' and p.role = 'Executive') order by c.f, p.k;
-- An Admin and an Executive open the setup page in Administration, so both read the settings. Only an Admin saves.
select is(pg_temp.as('a2', 'select payment_request_settings_read()::text'), pg_temp.as('a1', 'select payment_request_settings_read()::text'), 'an Executive reads the settings that the Admin reads');
update profiles set status = 'disabled' where id = pg_temp.i('a2');
select is(pg_temp.as('a2', 'select payment_request_settings_read()::text'), '42501 your', 'an Executive who left reads no settings');
update profiles set status = 'active' where id = pg_temp.i('a2');
select is(pg_temp.as('a1', c.q), 'true', c.f || ' answers the Admin') from call c order by c.f;
insert into org_features (org_id, feature_key, enabled) values (pg_temp.i('0a'), 'procurement', false) on conflict (org_id, feature_key) do update set enabled = false;
select is(pg_temp.as('a1', c.q), 'P0001 feature_off', c.f || ' needs the purchasing feature') from call c order by c.f;
update org_features set enabled = true where org_id = pg_temp.i('0a');

-- ── the switch ─────────────────────────────────────────────────────────────────────────────────────
create function pg_temp.set(args text, u text default 'a1') returns text language sql as $$ select pg_temp.as(u, format('select set_payment_request_settings(%s)->>''enabled''', args)) $$;
select is(pg_temp.set('false'), 'false', 'the Admin turns payment requests off');
update payment_request_release set checks_ready = false;
select is(pg_temp.set('true'), 'P0001 PR_NOT_READY:', 'the switch stays off before the release');
select is((select payment_requests_enabled from organizations where id = pg_temp.i('0a')), false, 'the refused change leaves the switch off');
select is(pg_temp.as('a1', 'select payment_request_settings_read()->>''ready'''), 'false', 'the section tells that the checks are not ready');
select is(pg_temp.set('p_number_prefix => ''X'''), 'false', 'the other settings can be prepared before the release');
update payment_request_release set checks_ready = true;
insert into external_domain_ownership (org_id, external_tier, domain) values (pg_temp.i('0a'), 'erpnext', 'procurement');
select is(pg_temp.set('true'), 'P0001 PR_ERP_OWNED:', 'the switch stays off while an ERP kind is not released');
select is(pg_temp.set('p_fast_track_enabled => true'), '23514 PR_FAST_ERP:', 'the fast track cannot go on while an ERP owns purchases');
select is(pg_temp.as('a1', 'select (payment_request_settings_read()->>''erp_owned'') || (payment_request_settings_read()->>''erp_ready'')'), 'truefalse', 'the section tells that an ERP owns purchases and is not ready');
update payment_request_erp_release set ready = true where kind = 'erpnext';
select is(pg_temp.set('true'), 'true', 'the switch goes on when the ERP kind is released');
delete from external_domain_ownership where org_id = pg_temp.i('0a');
select is((select payment_requests_enabled from organizations where id = pg_temp.i('0b')), true, 'the other organisation keeps its own switch');
select is(pg_temp.as('a1', format('with x as (update organizations set payment_requests_enabled = false where id = %L returning 1) select count(*)::text from x', pg_temp.i('0a'))), '42501 permission', 'the Admin cannot write the switch directly');

-- ── number and rules ───────────────────────────────────────────────────────────────────────────────
select is(pg_temp.set('p_number_prefix => ''PAY-'', p_number_width => 5, p_next_number => 41'), 'true', 'the number of the first request can be chosen');
select is(payment_request_mint_number(pg_temp.i('0a')) || ' ' || payment_request_mint_number(pg_temp.i('0a')), 'PAY-00041 PAY-00042', 'numbers follow each other with the prefix and the width');
select is(payment_request_mint_number(pg_temp.i('0b')), '0001', 'another organisation has its own numbers');
insert into payment_requests (org_id, number, status, origin) values (pg_temp.i('0a'), 'PAY-00043', 'imported', 'imported');
select is(payment_request_mint_number(pg_temp.i('0a')), 'PAY-00044', 'a number of an imported request is passed over');
insert into payment_requests (org_id, number, status, origin) values (pg_temp.i('0a'), 'PAY-00050', 'imported', 'imported'), (pg_temp.i('0a'), 'OLD-9', 'imported', 'imported');
select is(pg_temp.set('p_next_number => 50'), '23514 PR_NUMBER_USED:', 'the next number at a number in use is refused');
select is(pg_temp.set('p_next_number => 12'), '23514 PR_NUMBER_USED:', 'the next number below a number in use is refused');
select is(pg_temp.set('p_next_number => 51'), 'true', 'the next number above every number in use is accepted');
select is(pg_temp.set('p_number_prefix => ''OLD-'', p_next_number => 9'), '23514 PR_NUMBER_USED:', 'the prefix counts: a number in use under the new prefix is refused');
update payment_request_settings set number_width = 2, next_number = 100 where org_id = pg_temp.i('0a');
select is(payment_request_mint_number(pg_temp.i('0a')), 'PAY-100', 'a number above the width keeps all its digits');
select is(pg_temp.set('p_number_width => 9'), '23514 new', 'the width has a limit');
select is(pg_temp.set('p_skip_project_approval => true, p_documents_check_on => false'), 'true', 'the skip rule is accepted while one check is on');
select is(pg_temp.set('p_tax_check_on => false'), '23514 PR_SKIP_NEEDS_CHECKS:', 'the skip rule needs a check');
select is(pg_temp.set('p_fast_track_enabled => true'), 'true', 'the fast track can go on');
select is((select skip_project_approval::text || documents_check_on || tax_check_on || fast_track_enabled from payment_request_settings where org_id = pg_temp.i('0a')), 'truefalsetruetrue', 'a null keeps the stored value');
select ok((select count(*) from audit_events where org_id = pg_temp.i('0a') and action = 'payment_request.settings' and detail #>> '{to,number_prefix}' = 'PAY-' and actor_id = pg_temp.i('a1')) >= 1, 'a change writes an audit event with the old and the new values');

-- A save of the settings and a send never block each other on the organisation. A second session saves in the seeded organisation and stays open. A new row
-- of the request tables takes the key share lock of its organisation, and so does this session.
create extension if not exists dblink with schema extensions;
select dblink_connect('prq_settings', format('dbname=%s user=%s password=postgres host=%s port=%s', current_database(), current_user, coalesce(host(inet_server_addr()), 'supabase_db_pmo-portal'), coalesce(inet_server_port(), 5432)));
select dblink_exec('prq_settings', 'begin');
select is((select x.v from dblink('prq_settings', $q$ with c as materialized (select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-0000000000a5", "role": "authenticated"}', true) as v)
  select (set_payment_request_settings(p_number_width => 5) ->> 'number_width') from c where c.v is not null $q$) as x(v text)), '5', 'a second session saves the settings and stays open');
select lives_ok($$ select 1 from organizations where id = '00000000-0000-0000-0000-000000000001' for key share nowait $$, 'a send does not wait for the organisation row of an open save');
select dblink_exec('prq_settings', 'rollback');
select dblink_disconnect('prq_settings');

-- ── required documents ─────────────────────────────────────────────────────────────────────────────
create temp table made as select pg_temp.as('a1', 'select payment_required_document_save(''rental'', ''  Hand-over record '', 500, ''Signed'', false, 2)')::uuid as id;
select is((select kind || name || min_amount || note || sort from payment_required_documents join made using (id)), 'rentalHand-over record500.00Signed2', 'a required document is saved for its kind, with the amount from which it applies');
select is(pg_temp.as('a1', format('select payment_required_document_save(''rental'', ''Hand-over'', null, '''', true, 1, %L)', id)), id::text, 'the Admin changes it') from made;
select is((select name || coalesce(min_amount::text, '-') || tax_document from payment_required_documents join made using (id)), 'Hand-over-true', 'the change is stored');
select is(pg_temp.as('a1', format('select payment_required_document_save(''goods'', ''x'', null, '''', false, 0, %L)', pg_temp.i('f2'))), 'P0002 required', 'a required document of another organisation is not found');
select is(pg_temp.as('a1', format('select ''x'' from payment_required_document_archive(%L)', pg_temp.i('f2'))), 'P0002 required', 'it cannot be archived either');
select is((select name || (archived_at is null) from payment_required_documents where id = pg_temp.i('f2')), 'Of the other organisationtrue', 'it is unchanged');
select is(pg_temp.as('a1', 'select payment_required_document_save(''food'', ''x'')'), '23514 new', 'an unknown kind is refused');
select is(pg_temp.as('a1', format('select ''done'' from payment_required_document_archive(%L)', id)), 'done', 'the Admin archives it') from made;
select is(pg_temp.as('a1', format('select payment_required_document_save(''goods'', ''x'', null, '''', false, 0, %L)', id)), 'P0002 required', 'an archived document cannot be changed') from made;
select is(jsonb_path_query_array(pg_temp.as('a1', 'select payment_request_settings_read()')::jsonb, '$.required_documents[*].id') ? id::text, false, 'the section shows no archived document') from made;

select * from finish();
rollback;
