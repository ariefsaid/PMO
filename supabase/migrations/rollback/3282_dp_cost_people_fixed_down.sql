-- Rollback of 3282: its internal functions go. Run the rollbacks of 3296, 3295, 3292, 3284 and 3283 first. No table changed.
drop function if exists public.dp_person_days(uuid, uuid[], date, date);
drop function if exists public.dp_person_spans(uuid, uuid[], date, date);
drop function if exists public.dp_people_scope(uuid, uuid[], date, date);
drop function if exists public.dp_person_rows(uuid);
drop function if exists public.dp_people_places(uuid, uuid[], date, date);
drop function if exists public.dp_people_worked(uuid, uuid[], date, date);
drop function if exists public.dp_people_homes(uuid, uuid[], date, date);
