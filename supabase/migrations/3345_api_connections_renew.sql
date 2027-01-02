-- 3345_api_connections_renew.sql: the API gives the memory of its database connections back.
--
-- A connection keeps the query trees, compiled functions and table descriptions of every read it has served, and the process keeps the
-- memory that it needed to plan them: 80 to 98 MB for each of the three API connections, on a server with 320 MB. No statement gives this
-- back. `discard plans` frees about 1 MB. Only a new connection starts small.
--
-- The life of an API connection is a start option of the API, which a hosted project cannot set. The message 'reload schema' has the same
-- effect: the API opens a new set of connections and closes each old one after the call that it serves. No call fails and no call waits.
-- Measurements: docs/perf-connection-memory-2027-01-02.md. Proof: supabase/tests/3345_api_connections_renew.test.sql.
--
-- The job sends the message only while the API works. It reads no business data and changes no right.
-- Rollback (staged, not automatic): supabase/migrations/rollback/3345_api_connections_renew_down.sql

create extension if not exists pg_cron;

-- True when it asked for new connections. The arguments are for the test; the job uses the defaults.
create or replace function public.api_connections_renew(p_role name default 'authenticator', p_min_age interval default '20 seconds')
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  -- An API connection that is older than the last renewal and did something since. The connection on which the API only waits for
  -- messages does nothing, so a server without visitors is left alone.
  if not exists (
    select 1 from pg_catalog.pg_stat_activity a
     where a.usename = p_role
       and a.backend_start <= clock_timestamp() - p_min_age
       and a.state_change > clock_timestamp() - interval '30 seconds'
  ) then
    return false;
  end if;
  perform pg_catalog.pg_notify('pgrst', 'reload schema');
  return true;
end;
$$;

comment on function public.api_connections_renew(name, interval) is
  'Asks the API for new database connections while it works, so that each connection gives its memory back (job api-connections-renew).';

revoke all on function public.api_connections_renew(name, interval) from public, anon, authenticated, service_role;

select cron.schedule('api-connections-renew', '30 seconds', 'select public.api_connections_renew()');
