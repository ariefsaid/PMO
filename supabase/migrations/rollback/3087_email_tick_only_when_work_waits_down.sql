-- Restores the 1222 body of email_notify_tick (search path as set in 2690).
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
    perform net.http_post(url := v_url, headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret));
  end if;
end $function$;
