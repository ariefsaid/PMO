-- Rollback of 3093.
select cron.unschedule('checkin-photo-purge-tick');
drop function if exists public.checkin_photo_purge_tick();
drop function if exists public.checkin_photo_clear(text[]);
drop function if exists public.checkin_photos_due(text, integer);
