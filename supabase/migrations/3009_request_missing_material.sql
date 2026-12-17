-- 3009_request_missing_material.sql — a requester can ask the people who maintain the material catalogue to add a missing material (#3564).
-- Owner decision 16 Dec 2026: requesters may send a missing-material request to the catalogue administrator; catalogue creation rights stay as they are.
-- request_missing_material(request id, name, detail, context) writes one in-app notification to each person who can ALREADY add a material to the catalogue in the caller's own
-- organisation, never to the caller and never across organisations. "Can already add" is the exact authority of the stock_items insert policy, evaluated for each recipient by
-- material_request_recipients (below): an active member (is_active_member(uuid), the same check stock_master_writer uses), whose role passes stock_master_writer's own rank
-- expression, in an organisation where the stock feature is on. supabase/tests/3009_request_missing_material.test.sql proves it person by person: a profile receives the request
-- exactly when stock_master_writer() is true for that profile. It creates NO catalogue item and changes no permission. The same request id again (a lost reply) adds nothing.
-- Refused with feature_off (P0001) when the stock module is off for the organisation. At most 20 distinct requests per person per hour. Returns the number of people notified; raises P0002 when nobody in the organisation can add materials.
-- The notification is in the recipient's own language (profile locale, else the organisation default; Indonesian or English) and opens the Materials screen with the New item form
-- holding the requested name (metadata.entity.type = missing_material_request; the bell routes it).
-- Reversal: rollback/3009_request_missing_material_down.sql.
create or replace function public.material_request_recipients(p_org uuid, p_exclude uuid)
 returns setof uuid
 language sql
 stable
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select p.id from public.profiles p
   where p.org_id = p_org and p.id <> p_exclude
     and public.org_feature_enabled(p_org, 'stock')
     and public.is_active_member(p.id)
     and coalesce(public.role_rank(p.role) >= 20, false)
$function$;
revoke all on function public.material_request_recipients(uuid, uuid) from public, anon, authenticated;
comment on function public.material_request_recipients(uuid, uuid) is '#3564: the people who can already add a catalogue item (stock_items insert authority) in an organisation. Called only from request_missing_material.';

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
  -- Same refusal the stock writes give when the module is off for the organisation: there is no catalogue to add to.
  if not public.org_feature_enabled(v_org, 'stock') then raise exception 'feature_off' using errcode = 'P0001'; end if;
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
  select v_org, r.id,
         'info',
         case when lower(coalesce(rp.locale, o.default_locale, 'en')) like 'id%' then 'Permintaan material yang belum ada' else 'Missing material requested' end,
         case when lower(coalesce(rp.locale, o.default_locale, 'en')) like 'id%'
              then v_sender || ' meminta material ini ditambahkan: ' || v_name || coalesce(' · ' || v_detail, '') || coalesce(' (untuk ' || v_context || ')', '') || '. Buka untuk menambahkannya di layar Material.'
              else v_sender || ' asks for this material to be added: ' || v_name || coalesce(' · ' || v_detail, '') || coalesce(' (for ' || v_context || ')', '') || '. Open it to add it on the Materials screen.' end,
         jsonb_build_object('kind', 'missing_material', 'request_id', p_request_id, 'requested_by', v_uid,
                            'entity', jsonb_build_object('type', 'missing_material_request', 'id', p_request_id, 'label', v_name))
    from public.material_request_recipients(v_org, v_uid) r(id)
    join public.profiles rp on rp.id = r.id
    join public.organizations o on o.id = v_org;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'nobody in this organisation can add materials' using errcode = 'P0002'; end if;
  return v_n;
end;
$function$;
revoke all on function public.request_missing_material(uuid, text, text, text) from public, anon;
grant execute on function public.request_missing_material(uuid, text, text, text) to authenticated;
comment on function public.request_missing_material(uuid, text, text, text) is '#3564: notify the organisation''s material maintainers that a requester needs a material that is not in the catalogue. Creates no item and grants nothing.';
