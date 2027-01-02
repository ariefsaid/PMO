-- 3345_api_connections_renew.test.sql
-- The API gives the memory of its database connections back: a job asks it for new connections while it is at work.
-- Everything here is rolled back, so the message to the API is never sent.
begin;
select plan(13);

-- The job.
select is((select schedule from cron.job where jobname = 'api-connections-renew'), '30 seconds', 'the job runs every 30 seconds');
select is((select command from cron.job where jobname = 'api-connections-renew'), 'select public.api_connections_renew()', 'the job calls the function with its own values');
select is((select count(*)::int from cron.job where jobname = 'api-connections-renew' and active), 1, 'there is one active job');

-- Who may call it: the job only.
select ok(not has_function_privilege('anon', 'public.api_connections_renew(name, interval)', 'execute'), 'a visitor may not ask for new connections');
select ok(not has_function_privilege('authenticated', 'public.api_connections_renew(name, interval)', 'execute'), 'a signed-in person may not ask for new connections');
select ok(not has_function_privilege('service_role', 'public.api_connections_renew(name, interval)', 'execute'), 'the service key may not ask for new connections');
select ok(not (select prosecdef from pg_proc where oid = 'public.api_connections_renew(name, interval)'::regprocedure), 'the function has only the rights of its caller');
select is((select proconfig from pg_proc where oid = 'public.api_connections_renew(name, interval)'::regprocedure), array['search_path=""'], 'the function names every object in full');
select ok(pg_has_role((select username from cron.job where jobname = 'api-connections-renew'), 'pg_read_all_stats', 'member'), 'the owner of the job may see the connections of the API');

-- When it asks. This connection stands for a connection of the API: it works now, and it is as old as the test needs.
select ok(public.api_connections_renew(session_user, '0 seconds'), 'a connection at work that is old enough is renewed');
select ok(not public.api_connections_renew(session_user, '1 day'), 'a young connection is left alone');
select ok(not public.api_connections_renew('pg_monitor', '0 seconds'), 'without a connection of the API nothing is asked');
select lives_ok('select public.api_connections_renew()', 'the call of the job runs');

select * from finish();
rollback;
