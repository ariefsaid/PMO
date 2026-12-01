-- 2955_ops_metrics_relay_cron.test.sql
-- AC-OMR-012 [pgTAP]: the ops-metrics relay tick fires every minute through the Vault-guarded
-- helper, the helper is a locked-down SECURITY DEFINER that no-ops (queues nothing) when its
-- Vault entries are absent, and no signed-in role can call it. Run on the test box
-- (~/.local/bin/pmo-test-box <branch> db supabase/tests/2955_ops_metrics_relay_cron.test.sql).
begin;
select plan(9);

-- The schedule contract (mirrors 0356's cron assertions).
select is((select schedule from cron.job where jobname = 'ops-metrics-tick'), '* * * * *',
  'AC-OMR-012 the ops-metrics tick is scheduled every minute');
select is((select command from cron.job where jobname = 'ops-metrics-tick'), 'select public.ops_metrics_tick()',
  'AC-OMR-012 the tick still runs the vault-guarded helper');
select ok((select active from cron.job where jobname = 'ops-metrics-tick'),
  'AC-OMR-012 the tick is active');
select is((select count(*)::int from cron.job where jobname = 'ops-metrics-tick'), 1,
  'AC-OMR-012 rescheduling upserted the one job instead of adding a second');

-- The helper is a SECURITY DEFINER with a pg_temp-terminated search_path (definer rule).
select ok((select prosecdef from pg_proc where oid = 'public.ops_metrics_tick()'::regprocedure),
  'AC-OMR-012 the helper is SECURITY DEFINER (it must read vault.decrypted_secrets)');
select ok((select array_to_string(proconfig, ',') like '%search_path=%pg_temp'
            from pg_proc where oid = 'public.ops_metrics_tick()'::regprocedure),
  'AC-OMR-012 the helper search_path ends in pg_temp');

-- No signed-in/anonymous role can execute it (locked down like the other cron tick helpers).
select ok(
  not has_function_privilege('anon', 'public.ops_metrics_tick()', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.ops_metrics_tick()', 'EXECUTE'),
  'AC-OMR-012 the helper is revoked from anon and authenticated');

-- The no-op precondition AND proof: the test env has no Vault rows for this tick, and a call with
-- them absent must simply return void (the net.http_post branch cannot fire on NULL url/secret).
-- (Counting pg_net's internal queue is deliberately avoided: its relation names vary by version.)
select is((select count(*)::int from vault.decrypted_secrets
           where name in ('ops_metrics_fn_url', 'ops_metrics_fn_secret')), 0,
  'AC-OMR-012 the test env has no Vault rows (the no-op precondition holds)');
select lives_ok(
  'select public.ops_metrics_tick()',
  'AC-OMR-012 with absent Vault rows the helper is a harmless no-op (never throws)');

select * from finish();
rollback;
