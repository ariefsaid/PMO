-- Rollback of 2975_crew_replace_and_tool_kit.sql: drops the two functions and the kit table. Crew tool lines already
-- created from a kit stay (they are ordinary lines).
begin;
drop function if exists public.apply_tool_kit(uuid);
drop function if exists public.roster_crew_replacing(uuid, uuid, date, date, boolean);
drop table if exists public.org_tool_kit_items;
commit;
