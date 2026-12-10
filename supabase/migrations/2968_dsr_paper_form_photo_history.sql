-- 2968_dsr_paper_form_photo_history.sql
-- #3297: removing a submitted report's paper-form photo leaves a report-history entry.
-- The report history (dsr_events) names the caller and the moment; the reason carries the file name.
-- The removal itself is 2944's rule and does not change: uploader or Admin, and the report keeps one.
-- Rollback: rollback/2968_dsr_paper_form_photo_history_down.sql.

alter table public.dsr_events drop constraint dsr_events_action_check;
alter table public.dsr_events add constraint dsr_events_action_check
  check (action in ('created','submitted','validated','returned','corrected','superseded','withdrawn','photo_removed'));

create or replace function public.dsr_remove_paper_form_photo(p_photo uuid) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v dsr_photos; v_status text;
begin
  perform public.assert_not_light();
  select * into v from public.dsr_photos where id = p_photo and org_id = public.auth_org_id();
  if v.id is null or not public.is_active_member() then
    raise exception 'photo not found' using errcode = '42501';
  end if;
  select d.status into v_status from public.daily_site_reports d where d.id = v.report_id for update;
  if v_status <> 'submitted' or v.kind <> 'paper_form'
     or not (v.uploaded_by_id = auth.uid() or public.auth_role() = 'Admin') then
    raise exception 'photo cannot be removed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.dsr_photos o where o.report_id = v.report_id and o.kind = 'paper_form' and o.id <> v.id) then
    raise exception 'a submitted report keeps one paper-form photo' using errcode = '23514';
  end if;
  delete from public.dsr_photos where id = v.id;
  -- The entry follows the delete in the same transaction: a refused removal writes nothing, and the
  -- reason names the file alone (the path's org and report ids are noise in the history).
  perform public.dsr_log(v.report_id, v.org_id, 'photo_removed', left(regexp_replace(v.file_path, '^.*/', ''), 500));
end $$;
revoke all on function public.dsr_remove_paper_form_photo(uuid) from public, anon;
grant execute on function public.dsr_remove_paper_form_photo(uuid) to authenticated;
