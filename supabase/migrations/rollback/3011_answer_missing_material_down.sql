-- Reverses 3011: drops the answer function and its table (the advisory lock in request_missing_material is harmless and stays).
drop function if exists public.answer_missing_material(uuid, uuid);
drop function if exists public.request_missing_material(uuid, text, text, text);
drop function if exists public.request_missing_material(uuid, text, text, text, text);
-- Restore the 3009 four-argument body by re-running it after this rollback.
drop table if exists public.material_request_answers;
