-- Drops the index of the failed rows of the waiting list.
drop index if exists public.external_command_outbox_failed_idx;
