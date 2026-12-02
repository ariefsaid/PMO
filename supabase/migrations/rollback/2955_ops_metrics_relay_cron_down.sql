-- Rollback for 2955_ops_metrics_relay_cron.sql (#3304): unschedule the relay tick and drop its
-- Vault-guarded helper. The ops-metrics edge function and the enable-time Vault rows are
-- environment state (not schema) — remove them separately if a full teardown is wanted:
--   select cron.unschedule('ops-metrics-tick');
--   select vault.delete_secret('ops_metrics_fn_url');  -- by secret id, per the vault API
--   select vault.delete_secret('ops_metrics_fn_secret');
--   supabase functions delete ops-metrics (or leave the function; without the tick it never runs).
select cron.unschedule('ops-metrics-tick');
drop function if exists public.ops_metrics_tick();
