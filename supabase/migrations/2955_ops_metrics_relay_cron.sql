-- 2955_ops_metrics_relay_cron.sql — PostHog database/capacity metrics relay (#3304, spec
-- docs/specs/ops-metrics-relay.spec.md). pg_cron registration for the ops-metrics relay tick:
-- every minute it POSTs {} to the ops-metrics edge function, which scrapes the Supabase
-- privileged metrics endpoint and exports an ALLOWLIST of ~12 series to PostHog Application
-- Metrics (open alpha) over OTLP/HTTP. No new vendor, no Grafana (ADR: OBS-decisions-draft §3,
-- Option B — in-stack relay; private).
--
-- Mirrors migration 0102's corrected Vault pattern EXACTLY (least privilege): the tick reads the
-- function URL + a DEDICATED relay secret from Vault (encrypted, access-controlled) and presents
-- that secret as the bearer to ops-metrics, which validates it via its OPS_METRICS_SECRET env
-- (constant-time). The master service-role key NEVER lives in the database. A leaked relay secret
-- can at worst trigger a relay pass (reads the provider's own metrics feed; exports aggregates to
-- PostHog), never grant DB access.
--
-- Vault secrets are DATA, created per-environment at enable-time (NEVER committed), e.g.:
--   select vault.create_secret('<ops-metrics-fn-url>', 'ops_metrics_fn_url');
--   select vault.create_secret('<random-relay-secret>', 'ops_metrics_fn_secret');
-- Until those rows exist, the helper reads NULL and does nothing — a harmless no-op (identical
-- fail-safe to 0102). Registration only; the fire against a real function URL is live-verified in
-- a deployed environment. (The function env must ALSO set OPS_METRICS_SECRET to the same value,
-- plus POSTHOG_PROJECT_KEY / POSTHOG_HOST and either SUPABASE_METRICS_API_KEY (an sb_secret_…
-- Secret API key) or the legacy SUPABASE_SERVICE_ROLE_KEY for the source basic-auth read.)
--
-- Reversibility (pre-production, ADR-0006): `supabase db reset`. Manual rollback:
--   select cron.unschedule('ops-metrics-tick');
--   drop function if exists public.ops_metrics_tick();
-- or rollback/2955_ops_metrics_relay_cron_down.sql. Disabling without a migration: delete the two
-- Vault rows (the tick then no-ops) — the relay is off without a schema change.
--
-- pg_cron / pg_net caveat (mirrors 0102): `cron.schedule()` is idempotent and MUST succeed in
-- `supabase db reset` (the pgTAP env). The job body's `net.http_post` reads Vault secrets that are
-- absent in CI/local-dev until an operator creates them — the helper no-ops when either is NULL.

create extension if not exists pg_cron;
create extension if not exists pg_net;
create extension if not exists supabase_vault;

-- Null-safe relay tick helper: reads url + the DEDICATED relay secret from Vault and POSTs to
-- ops-metrics ONLY when both are present. security definer so it runs as the (privileged) owner
-- that can read vault.decrypted_secrets; locked down (revoke from public) so only the cron/owner
-- can invoke it; search_path ends in pg_temp (the definer search-path rule).
create or replace function public.ops_metrics_tick()
returns void
language plpgsql
security definer
set search_path = public, vault, net, pg_temp
as $$
declare
  v_url text;
  v_secret text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'ops_metrics_fn_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'ops_metrics_fn_secret';
  if v_url is not null and v_url <> '' and v_secret is not null and v_secret <> '' then
    perform net.http_post(
      url := v_url,
      headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret, 'Content-Type', 'application/json'),
      body := '{}'::jsonb
    );
  end if;
end;
$$;

revoke all on function public.ops_metrics_tick() from public;
revoke all on function public.ops_metrics_tick() from authenticated;

-- Schedule the tick (cron.schedule upserts by name) every minute — the Supabase Metrics API
-- refreshes at 60 s (https://supabase.com/docs/guides/telemetry/metrics).
select cron.schedule('ops-metrics-tick', '* * * * *', 'select public.ops_metrics_tick()');
