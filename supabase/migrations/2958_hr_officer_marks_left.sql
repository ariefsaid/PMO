-- 2958_hr_officer_marks_left.sql — #3291 (owner ruling, 1 Dec 2026): the HR Officer job role marks a person as left,
-- and undoes it. Two places decide the right, and both move together; nothing else widens:
--   1. the person_mark_left RPC (1610) — the "Mark as left" button's server. Own-organisation scope, date validation,
--      crew-roster effects and the audit line are restated verbatim from 1610; only the role test changes.
--   2. the people_archive_admin_only trigger (1042) — the archived_at column guard on every other write path (the
--      register's own updates). It guards BOTH directions of the column change, so the undo (a person is current
--      again) follows the same rule. The trigger itself is unchanged; only its function body moves.
-- Other roles stay as they are: a Project Manager or an Engineer with no job role is still refused (42501), a field
-- account keeps its light-account refusal, and a person in another organisation stays out of reach (23514
-- PPL_NOT_FOUND). Reversible: rollback/2958_hr_officer_marks_left_down.sql restores both bodies.
-- drops: person_mark_left(uuid,date) | "if v_org is null or coalesce(public.auth_role()::text, '') <> 'Admin' then" | the HR Officer job role marks a person as having left too (#3291)
-- drops: person_mark_left(uuid,date) | "raise exception 'PPL_FORBIDDEN: only an Admin marks a person as having left' using errcode = '42501';" | the refusal names both holders of the right now
-- drops: people_archive_admin_only() | "and current_user = 'authenticated' and coalesce(public.auth_role()::text, '') <> 'Admin' then" | the HR Officer job role archives or restores a person too (#3291)
-- drops: people_archive_admin_only() | "raise exception 'only an Admin archives a person' using errcode = '42501';" | the refusal names both holders of the right now
-- Restated from the live definitions: person_mark_left (1610), people_archive_admin_only (1042).
-- MUTATION NOTES (remove the condition tagged here; the named assertion in supabase/tests/2958_hr_officer_marks_left.test.sql must go red; restore):
--   mut:rr_hr_left_rpc .. 'HR-LEFT-03 a Storekeeper cannot mark a person as left' and 'HR-LEFT-03 an Engineer with no job role cannot'
--   mut:rr_hr_left_trg .. 'HR-LEFT-04 a Project Manager without the key cannot set archived_at' and 'HR-LEFT-05 the HR Officer restores the person'
-- Proven by supabase/tests/2958_hr_officer_marks_left.test.sql.

-- ── §1 the RPC: 1610's body, one change (the role test) ──────────────────────────────────────────────────────────────────────
create or replace function public.person_mark_left(p_person_id uuid, p_left_on date)
  returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := public.auth_org_id();
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if v_org is null or (coalesce(public.auth_role()::text, '') <> 'Admin'
                       and not public.actor_holds_job_role('hr_officer')) then                                -- mut:rr_hr_left_rpc
    raise exception 'PPL_FORBIDDEN: only an Admin or the HR Officer marks a person as having left' using errcode = '42501';
  end if;
  if p_left_on is null then
    raise exception 'PPL_DATE: choose the day the person left' using errcode = '23514';
  end if;
  update public.people set archived_at = p_left_on::timestamp at time zone 'UTC'
    where id = p_person_id and org_id = v_org and archived_at is null;
  if not found then
    raise exception 'PPL_NOT_FOUND: the person was not found, or has already left' using errcode = '23514';
  end if;
  delete from public.crew_members where worker_id = p_person_id and org_id = v_org and valid_from >= p_left_on;
  update public.crew_members set valid_to = p_left_on - 1
    where worker_id = p_person_id and org_id = v_org and (valid_to is null or valid_to >= p_left_on);
  perform public.log_audit('person.left', v_org, auth.uid(), p_person_id, jsonb_build_object('left_on', p_left_on));
end $$;
revoke all on function public.person_mark_left(uuid, date) from public, anon;
grant execute on function public.person_mark_left(uuid, date) to authenticated;

-- ── §2 the trigger: 1042's body, one change (the role test); the trigger on people is unchanged ──────────────────────────────
create or replace function public.people_archive_admin_only() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if new.archived_at is distinct from old.archived_at
     and current_user = 'authenticated'
     and coalesce(public.auth_role()::text, '') <> 'Admin'
     and not public.actor_holds_job_role('hr_officer') then                                                    -- mut:rr_hr_left_trg
    raise exception 'only an Admin or the HR Officer archives a person' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.people_archive_admin_only() from public, anon, authenticated;
