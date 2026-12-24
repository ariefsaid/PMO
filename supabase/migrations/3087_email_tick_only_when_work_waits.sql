-- 3087: the email delivery tick starts the Edge Function only when the outbox holds a row the claim would take or settle.
-- Before, the function started every 5 minutes, found nothing and ended. The check names what claim_email_outbox (1222) acts on:
-- pending rows under 5 attempts, and sending rows whose lease ran out, whatever the attempts (the claim retries them, or fails
-- the one on its last attempt). Vault secrets, the call, its headers, the schedule, the grants and the search path are unchanged.
-- Rollback: rollback/3087_email_tick_only_when_work_waits_down.sql.
CREATE OR REPLACE FUNCTION public.email_notify_tick()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'vault', 'net', 'pg_temp'
AS $function$
declare v_url text; v_secret text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'email_notify_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'email_notify_secret';
  if v_url is not null and v_url <> '' and v_secret is not null and v_secret <> '' then
    if exists (
      select 1 from public.email_outbox o
       where (o.status = 'pending' and o.attempts < 5)
          or (o.status = 'sending' and o.lease_until < now())
    ) then
    perform net.http_post(url := v_url, headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret));
    end if;
  end if;
end $function$;

revoke all on function public.email_notify_tick() from public, anon, authenticated;
grant execute on function public.email_notify_tick() to service_role;
