-- 3169_settings_functions_own_org.test.sql — Migration under test: 3169. The five stock and site-report settings functions answer for
-- the caller's organisation. A call without a signed-in user (server function, scheduled job, service-role trigger) keeps its answer.
-- Callers in SQL, by kind: functions a signed-in person calls (reserve_stock below stands for them), triggers that run for a signed-in
-- person or for the service role (the stock_tags proof guard below), and none in cron. supabase/functions calls none of the five.
begin;
create extension if not exists pgtap;
select plan(35);

-- Both organisations hold a value other than the default in all five settings.
insert into organizations (id, name, default_currency, default_timezone) values
  ('31690000-0000-0000-0000-00000000000a', 'SFO Org', 'IDR', 'UTC'), ('31690000-0000-0000-0000-00000000000b', 'SFO Other Org', 'IDR', 'UTC');
update organizations set stock_wo_transfers = true, stock_reservations = true, stock_proof_timing = 'may_follow',
       stock_transfer_mode = 'two_step', dsr_stock_issue = true
 where id in ('31690000-0000-0000-0000-00000000000a', '31690000-0000-0000-0000-00000000000b');
insert into auth.users (id, email) values ('31690000-0000-0000-0000-0000000000a1', 'sfo-admin@example.com'), ('31690000-0000-0000-0000-0000000000c1', 'sfo-noprofile@example.com');
delete from profiles where id = '31690000-0000-0000-0000-0000000000c1';
insert into profiles (id, org_id, full_name, email, role, status) values
  ('31690000-0000-0000-0000-0000000000a1', '31690000-0000-0000-0000-00000000000a', 'SFO Admin', 'sfo-admin@example.com', 'Admin', 'active');

create function pg_temp.sfo_answers(p_org uuid) returns text[] language sql as $$
  select array[public.stock_wo_transfers_on(p_org)::text, public.stock_reservations_on(p_org)::text, public.stock_proof_timing_of(p_org),
               public.stock_transfer_mode_of(p_org), public.dsr_stock_issue_on(p_org)::text] $$;
grant execute on function pg_temp.sfo_answers(uuid) to authenticated, service_role;

-- ── a signed-in caller ──
set local role authenticated;
set local request.jwt.claims = '{"sub":"31690000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is(stock_wo_transfers_on('31690000-0000-0000-0000-00000000000a'), true, 'work-order transfers: the caller''s organisation gets its setting');
select is(stock_reservations_on('31690000-0000-0000-0000-00000000000a'), true, 'reservations: the caller''s organisation gets its setting');
select is(stock_proof_timing_of('31690000-0000-0000-0000-00000000000a'), 'may_follow', 'proof timing: the caller''s organisation gets its setting');
select is(stock_transfer_mode_of('31690000-0000-0000-0000-00000000000a'), 'two_step', 'transfer mode: the caller''s organisation gets its setting');
select is(dsr_stock_issue_on('31690000-0000-0000-0000-00000000000a'), true, 'site report stock: the caller''s organisation gets its setting');
select is(stock_wo_transfers_on('31690000-0000-0000-0000-00000000000b'), false, 'work-order transfers: any other id gives the default');
select is(stock_reservations_on('31690000-0000-0000-0000-00000000000b'), false, 'reservations: any other id gives the default');
select is(stock_proof_timing_of('31690000-0000-0000-0000-00000000000b'), 'before_posting', 'proof timing: any other id gives the default');
select is(stock_transfer_mode_of('31690000-0000-0000-0000-00000000000b'), 'one_step', 'transfer mode: any other id gives the default');
select is(dsr_stock_issue_on('31690000-0000-0000-0000-00000000000b'), false, 'site report stock: any other id gives the default');
select is(pg_temp.sfo_answers('31690000-0000-0000-0000-00000000000b'), pg_temp.sfo_answers('31690000-0000-0000-0000-0000000000ff'), 'the answer is the one an id without an organisation gets');
select is(pg_temp.sfo_answers(null), '{false,false,before_posting,one_step,false}'::text[], 'no id gives the defaults');
-- a function the person calls passes the caller's organisation: past the switch, the next check answers
select throws_ok($$ select reserve_stock(gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 1) $$, 'P0001',
  'RSV_NOT_FOUND: the work order is not in your organisation', 'a stock function called by a signed-in person still reads the setting');
set local request.jwt.claims = '{"sub":"31690000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select is(pg_temp.sfo_answers('31690000-0000-0000-0000-00000000000a'), '{false,false,before_posting,one_step,false}'::text[], 'a signed-in caller without a profile gets the defaults');

-- ── a server function: the service role, no signed-in user ──
reset role;
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select is(pg_temp.sfo_answers('31690000-0000-0000-0000-00000000000a'), '{true,true,may_follow,two_step,true}'::text[], 'the service role gets the first organisation''s settings');
select is(pg_temp.sfo_answers('31690000-0000-0000-0000-00000000000b'), '{true,true,may_follow,two_step,true}'::text[], 'the service role gets the second organisation''s settings');
-- a trigger that runs for the service role: the confirmation proof is accepted only when the transfer mode reads two_step
select lives_ok($$ insert into stock_tags (org_id, name, proof_required) values ('31690000-0000-0000-0000-00000000000b', 'SFO service tag', 'confirmation') $$,
  'a trigger that runs for the service role still reads the setting');

-- ── a scheduled job: the database owner, no claims at all ──
reset role;
set local request.jwt.claims = '';
select is(pg_temp.sfo_answers('31690000-0000-0000-0000-00000000000a'), '{true,true,may_follow,two_step,true}'::text[], 'a scheduled job gets the first organisation''s settings');
select is(pg_temp.sfo_answers('31690000-0000-0000-0000-00000000000b'), '{true,true,may_follow,two_step,true}'::text[], 'a scheduled job gets the second organisation''s settings');

-- ── a trigger that runs for a signed-in person, on a row of the person's organisation ──
set local request.jwt.claims = '{"sub":"31690000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select lives_ok($$ insert into stock_tags (org_id, name, proof_required) values ('31690000-0000-0000-0000-00000000000a', 'SFO own tag', 'confirmation') $$,
  'a trigger that runs for a signed-in person still reads the setting');

-- ── the declaration is unchanged ──
select ok(p.prosecdef and p.provolatile = 's' and l.lanname = 'sql' and p.proconfig = array['search_path=public, pg_temp'], f || ': language, volatility, security mode and search_path are kept')
  from unnest(array['stock_wo_transfers_on', 'stock_reservations_on', 'stock_proof_timing_of', 'stock_transfer_mode_of', 'dsr_stock_issue_on']) f
  join pg_proc p on p.oid = ('public.' || f || '(uuid)')::regprocedure join pg_language l on l.oid = p.prolang;
select ok(has_function_privilege('authenticated', 'public.' || f || '(uuid)', 'execute') and has_function_privilege('service_role', 'public.' || f || '(uuid)', 'execute'), f || ': signed-in people and the service role keep execute')
  from unnest(array['stock_wo_transfers_on', 'stock_reservations_on', 'stock_proof_timing_of', 'stock_transfer_mode_of', 'dsr_stock_issue_on']) f;
select ok(not has_function_privilege('anon', 'public.' || f || '(uuid)', 'execute'), f || ': no other grant is added')
  from unnest(array['stock_wo_transfers_on', 'stock_reservations_on', 'stock_proof_timing_of', 'stock_transfer_mode_of', 'dsr_stock_issue_on']) f;
select * from finish();
rollback;
