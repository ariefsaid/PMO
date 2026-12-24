-- 3086: the ClickUp webhook worker tick starts the Edge Function only when the inbox holds a row the worker would claim.
-- Before, the function started every 5 minutes, found nothing and ended. The check names the same three kinds of row as the
-- worker's claim (clickup-webhook-worker/index.ts, claimPendingLive): pending rows (a held row is pending), failed rows under
-- MAX_INBOX_ATTEMPTS (5), and processing rows with no attempt time or one older than CLICKUP_PROCESSING_STALE_MS (10 minutes).
-- Vault secrets, the call, its headers, its body, the schedule, the grants and the search path are unchanged.
-- Rollback: rollback/3086_clickup_worker_tick_only_when_work_waits_down.sql.
CREATE OR REPLACE FUNCTION public.clickup_webhook_worker_tick()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'vault', 'net', 'pg_temp'
AS $function$
declare
  v_url text;
  v_secret text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'clickup_webhook_worker_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'clickup_webhook_worker_secret';
  if v_url is not null and v_url <> '' and v_secret is not null and v_secret <> '' then
    if exists (
      select 1 from public.clickup_webhook_inbox i
       where i.status = 'pending'
          or (i.status = 'failed' and i.attempts < 5)
          or (i.status = 'processing' and (i.processed_at is null or i.processed_at < now() - interval '10 minutes'))
    ) then
    perform net.http_post(
      url := v_url,
      headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret, 'Content-Type', 'application/json'),
      body := '{}'::jsonb
    );
    end if;
  end if;
end;
$function$;

revoke all on function public.clickup_webhook_worker_tick() from public, anon, authenticated;
grant execute on function public.clickup_webhook_worker_tick() to service_role;
