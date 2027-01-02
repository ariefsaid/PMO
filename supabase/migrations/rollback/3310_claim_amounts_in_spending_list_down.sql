-- Rollback of 3310: removes the two functions. No table changed.
begin;
drop function if exists public.project_claim_carried_amounts(uuid);
drop function if exists public.claim_lines_carried_in_cost(uuid);
commit;
