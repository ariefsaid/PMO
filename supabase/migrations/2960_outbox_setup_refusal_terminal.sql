-- 2960_outbox_setup_refusal_terminal.sql — a command refused for a missing organisation SETTING is left to a person.
--
-- A body that cannot state its ERP company (the binding names none) is refused before any ERP call. Nothing retried
-- by the sweep can fix that: the setting is an Admin's act. The refused row is failed with its automatic attempt
-- budget spent, so neither `outbox_reconcile_candidates` nor `outbox_retry_pending` lists it again; a person's Retry
-- (a claim of the failed row, which never reads attempt_count) re-drives it once the setting is made.
--
-- Fenced on the claimant's generation and on `committing`, like every other post-claim write. Same shape as
-- `fail_captured_invoice_payment` (0868) and `fail_refused_payment_claim` (0682).
-- Rollback: rollback/2960_outbox_setup_refusal_terminal_down.sql
create or replace function public.fail_outbox_setup_refusal(p_id uuid, p_generation integer, p_error text)
returns integer language plpgsql security definer set search_path = public, pg_catalog, pg_temp as $$
declare v_count integer;
begin
  update public.external_command_outbox
     set state = 'failed', last_error = p_error,
         attempt_count = greatest(attempt_count, public.outbox_max_auto_attempts()), updated_at = now()
   where id = p_id and claim_generation = p_generation and state = 'committing';
  get diagnostics v_count = row_count;
  return v_count;
end $$;

revoke all on function public.fail_outbox_setup_refusal(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.fail_outbox_setup_refusal(uuid, integer, text) to service_role;
