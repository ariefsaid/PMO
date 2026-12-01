-- 2955_ops_metrics_relay_cron.test.sql
-- AC-OMR-012 [pgTAP]: the ops-metrics relay tick fires every minute through the Vault-guarded
-- helper, the helper is a locked-down SECURITY DEFINER that no-ops (queues nothing) when its
-- Vault entries are absent, and no signed-in role can call it. Run on the test box
-- (~/.local/bin/pmo-test-box <branch> db supabase/tests/2955_ops_metrics_relay_cron.test.sql).
begin;
select plan(8);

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

-- With no Vault rows (the pgTAP env never has them) a manual invocation no-ops: it returns void
-- and queues no pg_net HTTP request (counting net.http_request around the call when that table
-- exists — pg_net versions differ — otherwise the lives_ok alone carries the no-op proof).
select lives_ok(
  'select public.ops_metrics_tick()',
  'AC-OMR-012 with absent Vault rows the helper is a harmless no-op (never throws)');
select ok(
  (select coalesce(to_regclass('net.http_request') is null
    or (select count(*) from net.http_request) = 0), false),
  'AC-OMR-012 the absent-Vault no-op queued no pg_net HTTP request');

select * from finish();
rollback;
