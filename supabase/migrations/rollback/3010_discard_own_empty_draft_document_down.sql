-- Rollback of 3010: remove the narrow discard action. Table policies are untouched by 3010.
drop function if exists public.discard_own_empty_draft_document(uuid);
