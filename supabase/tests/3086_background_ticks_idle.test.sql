-- 3086: the two background ticks start their Edge Function only when the database holds work for it.
-- clickup_webhook_worker_tick: waiting, retryable-failed and abandoned-processing inbox rows (the three kinds the worker claims).
-- email_notify_tick: pending rows, and sending rows whose lease ran out (the claim retries them, or fails the last attempt).
-- Each case counts the calls the tick queued in pg_net; the whole file rolls back.
begin;
create extension if not exists pgtap;
select plan(18);

delete from vault.secrets where name in ('clickup_webhook_worker_url', 'clickup_webhook_worker_secret', 'email_notify_url', 'email_notify_secret');
select vault.create_secret('https://worker.example.test/fn', 'clickup_webhook_worker_url');
select vault.create_secret('worker-secret', 'clickup_webhook_worker_secret');
select vault.create_secret('https://email.example.test/fn', 'email_notify_url');
select vault.create_secret('email-secret', 'email_notify_secret');

set local session_replication_role = replica;
delete from public.clickup_webhook_inbox;
delete from public.email_outbox;

-- The number of calls one run of the tick queues.
create function pg_temp.fires(p_tick text) returns int language plpgsql as $$
declare v_before int; v_after int;
begin
  select count(*) into v_before from net.http_request_queue;
  execute format('select public.%I()', p_tick);
  select count(*) into v_after from net.http_request_queue;
  return v_after - v_before;
end $$;
create function pg_temp.mail(p_status text, p_attempts int, p_lease interval) returns void language sql as $$
  insert into public.email_outbox (org_id, notification_id, recipient_id, event_key, status, attempts, lease_until)
  values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 'approval_request', p_status, p_attempts, case when p_lease is null then null else now() + p_lease end) $$;
create function pg_temp.hook(p_status text, p_attempts int, p_processed interval) returns void language sql as $$
  insert into public.clickup_webhook_inbox (event, task_id, status, attempts, processed_at)
  values ('taskUpdated', gen_random_uuid()::text, p_status, p_attempts, case when p_processed is null then null else now() - p_processed end) $$;

-- ClickUp worker: nothing it would claim.
select is(pg_temp.fires('clickup_webhook_worker_tick'), 0, 'an empty inbox starts no worker');
select pg_temp.hook('done', 0, interval '1 hour');
select pg_temp.hook('failed', 5, interval '1 hour');
select pg_temp.hook('processing', 1, interval '2 minutes');
select is(pg_temp.fires('clickup_webhook_worker_tick'), 0, 'done rows, failed rows past the attempt cap and a run still working start no worker');
-- ClickUp worker: each kind it claims.
select pg_temp.hook('pending', 0, null);
select is(pg_temp.fires('clickup_webhook_worker_tick'), 1, 'a pending row starts the worker');
delete from public.clickup_webhook_inbox where status = 'pending';
select pg_temp.hook('pending', 0, interval '1 minute');
select is(pg_temp.fires('clickup_webhook_worker_tick'), 1, 'a held row (pending, already attempted) starts the worker');
delete from public.clickup_webhook_inbox where status = 'pending';
select pg_temp.hook('failed', 4, interval '1 hour');
select is(pg_temp.fires('clickup_webhook_worker_tick'), 1, 'a failed row under the attempt cap starts the worker');
delete from public.clickup_webhook_inbox where status = 'failed' and attempts = 4;
select pg_temp.hook('processing', 1, interval '11 minutes');
select is(pg_temp.fires('clickup_webhook_worker_tick'), 1, 'a processing row left more than 10 minutes ago starts the worker');
delete from public.clickup_webhook_inbox where status = 'processing' and processed_at < now() - interval '10 minutes';
select pg_temp.hook('processing', 0, null);
select is(pg_temp.fires('clickup_webhook_worker_tick'), 1, 'a processing row with no attempt time starts the worker');
delete from public.clickup_webhook_inbox;

-- The secrets rule is unchanged: with work waiting but no secret, nothing is queued.
select pg_temp.hook('pending', 0, null);
delete from vault.secrets where name = 'clickup_webhook_worker_secret';
select is(pg_temp.fires('clickup_webhook_worker_tick'), 0, 'work waiting but no secret: no call, as before');
select vault.create_secret('worker-secret', 'clickup_webhook_worker_secret');
delete from public.clickup_webhook_inbox;

-- Email: nothing the claim would take or settle.
select is(pg_temp.fires('email_notify_tick'), 0, 'an empty outbox starts no sender');
select pg_temp.mail('sent', 1, null);
select pg_temp.mail('failed', 5, null);
select pg_temp.mail('pending', 5, null);
select pg_temp.mail('sending', 1, interval '3 minutes');
select is(pg_temp.fires('email_notify_tick'), 0, 'sent, failed, past-the-cap and still-leased rows start no sender');
-- Email: each kind the claim takes.
select pg_temp.mail('pending', 0, null);
select is(pg_temp.fires('email_notify_tick'), 1, 'a pending row starts the sender');
delete from public.email_outbox where status = 'pending' and attempts = 0;
select pg_temp.mail('pending', 4, null);
select is(pg_temp.fires('email_notify_tick'), 1, 'a pending row on its last allowed attempt starts the sender');
delete from public.email_outbox where status = 'pending' and attempts = 4;
select pg_temp.mail('sending', 2, interval '-1 minute');
select is(pg_temp.fires('email_notify_tick'), 1, 'a sending row whose lease ran out starts the sender (the claim retries it)');
delete from public.email_outbox where status = 'sending' and attempts = 2;
select pg_temp.mail('sending', 5, interval '-1 minute');
select is(pg_temp.fires('email_notify_tick'), 1, 'a sending row whose lease ran out on the last attempt starts the sender (the claim fails it)');
delete from public.email_outbox where status = 'sending' and attempts = 5 and lease_until < now();

select pg_temp.mail('pending', 0, null);
delete from vault.secrets where name = 'email_notify_secret';
select is(pg_temp.fires('email_notify_tick'), 0, 'work waiting but no secret: no call, as before');

-- Access and shape are unchanged.
select ok(not has_function_privilege('authenticated', 'public.email_notify_tick()', 'execute')
      and not has_function_privilege('anon', 'public.clickup_webhook_worker_tick()', 'execute')
      and has_function_privilege('service_role', 'public.email_notify_tick()', 'execute')
      and has_function_privilege('service_role', 'public.clickup_webhook_worker_tick()', 'execute'), 'only the service role may run the ticks');
select ok((select bool_and(prosecdef and proconfig @> array['search_path=public, vault, net, pg_temp']) from pg_proc
            where proname in ('email_notify_tick', 'clickup_webhook_worker_tick') and pronamespace = 'public'::regnamespace),
          'both ticks stay definer functions with the same search path');
select is((select count(*)::int from cron.job where jobname in ('email-notify-tick', 'clickup-webhook-worker-tick') and schedule = '*/5 * * * *'), 2,
          'both jobs still run every 5 minutes');

select * from finish();
rollback;
