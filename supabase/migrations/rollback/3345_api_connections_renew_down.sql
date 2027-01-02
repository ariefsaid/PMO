-- Reverse of 3345_api_connections_renew.sql: the API keeps its connections until they are idle for some time.
-- To stop only the renewal and keep the function: select cron.unschedule('api-connections-renew');
select cron.unschedule('api-connections-renew');
drop function if exists public.api_connections_renew(name, interval);
