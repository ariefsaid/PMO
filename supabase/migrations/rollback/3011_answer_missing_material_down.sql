-- Reverses 3011: drops the answer function and its table (the advisory lock in request_missing_material is harmless and stays).
drop function if exists public.answer_missing_material(uuid, uuid);
drop table if exists public.material_request_answers;
