-- 2960_outbox_setup_refusal_terminal.test.sql
-- A command refused for a missing organisation setting (no ERP company) is failed with its automatic attempt budget
-- spent: the sweep never offers it again (neither as a candidate nor as "waiting out its delay"), and a person's
-- claim of the failed row still works once the setting is made.
begin;
select plan(11);

insert into organizations (id, name) values
  ('29600000-0000-0000-0000-000000000001','2960 Setup Org');

insert into external_command_outbox (id, org_id, domain, pmo_record_id, idempotency_key, external_tier, operation, state, attempt_count, claim_generation, claimed_at)
values
  ('29600000-0000-0000-0000-0000000000a1','29600000-0000-0000-0000-000000000001','procurement','r-a1','k-a1','erpnext','create','committing',1,3, now()),
  ('29600000-0000-0000-0000-0000000000a2','29600000-0000-0000-0000-000000000001','procurement','r-a2','k-a2','erpnext','create','committing',1,3, now()),
  ('29600000-0000-0000-0000-0000000000a3','29600000-0000-0000-0000-000000000001','procurement','r-a3','k-a3','erpnext','create','failed',1,3, null);

select is(public.fail_outbox_setup_refusal('29600000-0000-0000-0000-0000000000a1', 3, 'erp-company-unset: set the ERP company'), 1,
  '2960 the claimant that was refused fails its own row');
select is((select state from external_command_outbox where id = '29600000-0000-0000-0000-0000000000a1'), 'failed', '2960 the row is failed');
select is((select last_error from external_command_outbox where id = '29600000-0000-0000-0000-0000000000a1'), 'erp-company-unset: set the ERP company', '2960 the refusal is on the row');
select is((select attempt_count from external_command_outbox where id = '29600000-0000-0000-0000-0000000000a1'), public.outbox_max_auto_attempts(),
  '2960 its automatic attempts are spent');

select is((select count(*)::int from public.outbox_reconcile_candidates('29600000-0000-0000-0000-000000000001') where id = '29600000-0000-0000-0000-0000000000a1'), 0,
  '2960 the sweep does not re-drive a setup refusal');
select is((select count(*)::int from public.outbox_retry_pending('29600000-0000-0000-0000-000000000001') as t(id) where t.id = '29600000-0000-0000-0000-0000000000a1'), 0,
  '2960 the backstops do not treat it as waiting out a retry delay');

select is(public.fail_outbox_setup_refusal('29600000-0000-0000-0000-0000000000a2', 2, 'erp-company-unset: x'), 0,
  '2960 a superseded claimant (stale generation) cannot fail the row');
select is((select state from external_command_outbox where id = '29600000-0000-0000-0000-0000000000a2'), 'committing', '2960 the row is untouched');
select is(public.fail_outbox_setup_refusal('29600000-0000-0000-0000-0000000000a3', 3, 'erp-company-unset: x'), 0,
  '2960 only a committing row is failed');

-- a person's retry: the claim wins on the exhausted failed row (it never reads the attempt count)
select is((select state from public.claim_outbox_for_commit('29600000-0000-0000-0000-0000000000a1')), 'committing',
  '2960 a person''s Retry claims the exhausted row once the setting is made');
select ok(not has_function_privilege('authenticated', 'public.fail_outbox_setup_refusal(uuid,integer,text)', 'execute'),
  '2960 a signed-in user cannot call it');

select * from finish();
rollback;
