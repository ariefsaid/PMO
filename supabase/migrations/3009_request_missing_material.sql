-- 3009_request_missing_material.sql — a requester can ask the people who maintain the material catalogue to add a missing material (#3564).
-- Owner decision 16 Dec 2026: requesters may send a missing-material request to the catalogue administrator; catalogue creation rights stay as they are.
-- request_missing_material(request id, name, detail, context) writes one in-app notification (the existing notifications table, owner-only read) to each ACTIVE member of the
-- caller's own organisation who may already add materials (stock_master_writer: role rank >= 20, the same rule as the "New item" button), never to the caller and
-- never across organisations. It creates NO catalogue item and changes no permission. The same request id sent again (a lost reply) adds nothing.
-- At most 20 distinct requests per person per hour. Returns the number of people notified; raises P0002 when nobody in the organisation can add materials, so the screen can say so.
-- RECIPIENT RULE (security review): "the existing material-catalogue administrator" has no single holder in the schema; the people able to answer are the stock master writers. To narrow it to Admins, change `>= 20` to `>= 50`.
-- Reversal: rollback/3009_request_missing_material_down.sql. Proven by supabase/tests/3009_request_missing_material.test.sql.
create or replace function public.request_missing_material(p_request_id uuid, p_name text, p_detail text, p_context text)
 returns integer
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_org uuid; v_uid uuid := auth.uid(); v_name text; v_detail text; v_context text; v_sender text; v_n integer;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  if p_request_id is null then raise exception 'a request id is required' using errcode = '22023'; end if;
  v_name := btrim(coalesce(p_name, '')); v_detail := nullif(btrim(coalesce(p_detail, '')), ''); v_context := nullif(btrim(coalesce(p_context, '')), '');
  if char_length(v_name) < 2 or char_length(v_name) > 200 then raise exception 'name the missing material (2 to 200 characters)' using errcode = '22023'; end if;
  if char_length(coalesce(v_detail, '')) > 1000 or char_length(coalesce(v_context, '')) > 200 then raise exception 'the request text is too long' using errcode = '22023'; end if;

  -- The same request sent again (a lost reply) adds nothing.
  if exists (select 1 from public.notifications n where n.org_id = v_org and n.metadata->>'kind' = 'missing_material' and n.metadata->>'request_id' = p_request_id::text and n.metadata->>'requested_by' = v_uid::text) then
    return 0;
  end if;
  if (select count(distinct n.metadata->>'request_id') from public.notifications n
       where n.org_id = v_org and n.metadata->>'kind' = 'missing_material' and n.metadata->>'requested_by' = v_uid::text and n.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'too many material requests, try again later' using errcode = '54000';
  end if;

  select coalesce(nullif(btrim(p.full_name), ''), 'A colleague') into v_sender from public.profiles p where p.id = v_uid and p.org_id = v_org;
  insert into public.notifications (org_id, owner_id, severity, title, body, metadata)
  select v_org, p.id, 'info', 'Missing material requested',
         v_sender || ' asks for this material to be added: ' || v_name || coalesce(' · ' || v_detail, '') || coalesce(' (for ' || v_context || ')', '') || '. Add it on the Materials screen.',
         jsonb_build_object('kind', 'missing_material', 'request_id', p_request_id, 'requested_by', v_uid)
    from public.profiles p
   where p.org_id = v_org and p.status = 'active' and p.id <> v_uid and coalesce(public.role_rank(p.role) >= 20, false);
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'nobody in this organisation can add materials' using errcode = 'P0002'; end if;
  return v_n;
end;
$function$;
revoke all on function public.request_missing_material(uuid, text, text, text) from public, anon;
grant execute on function public.request_missing_material(uuid, text, text, text) to authenticated;
comment on function public.request_missing_material(uuid, text, text, text) is '#3564: notify the organisation''s material maintainers that a requester needs a material that is not in the catalogue. Creates no item and grants nothing.';
