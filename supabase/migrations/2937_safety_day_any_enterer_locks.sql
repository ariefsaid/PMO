-- #3126: any role that may enter the safety day can lock it, not only the person who started it.
-- drops: submit_safety_day(uuid) | "if d.author_id is distinct from auth.uid() then" | the lock is open to anyone who may enter the safety day (#3126)
-- drops: submit_safety_day(uuid) | "raise exception 'only the author submits a safety day' using errcode = '42501';" | the lock is open to anyone who may enter the safety day (#3126)
-- drops: submit_safety_day(uuid) | "end if;" | the lock is open to anyone who may enter the safety day (#3126)
create or replace function public.submit_safety_day(p_day uuid) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare d public.safety_days%rowtype;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  select * into d from public.safety_days where id = p_day and org_id = public.auth_org_id();
  if not found or not public.safety_may_enter(d.project_id) then
    raise exception 'not allowed to submit this safety day' using errcode = '42501';
  end if;
  if d.status <> 'draft' then
    raise exception 'this safety day is already locked' using errcode = '23514';
  end if;
  if exists (select 1 from public.safety_checklist_answers c where c.day_id = d.id and c.answer = 'no' and btrim(coalesce(c.note, '')) = '') then
    raise exception 'a checklist item answered no needs a note' using errcode = '23514';
  end if;
  perform set_config('pmo.safety_internal', 'on', true);
  update public.safety_days set status = 'locked', submitted_at = now() where id = d.id;
  perform set_config('pmo.safety_internal', 'off', true);
end $$;
