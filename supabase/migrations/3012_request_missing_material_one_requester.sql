-- 3012_request_missing_material_one_requester.sql — one request id has one requester (#3564, private write-boundary correction to 3011).
-- The replay check was scoped to the requester but the answer (answer_missing_material) finds the requester by organisation and request id alone, so two people sending the same
-- client-chosen request id could leave the answer ambiguous. request_missing_material now serialises sends of one organisation and request id on an advisory lock (taken before the
-- per-requester lock, always in that order, so it cannot deadlock), and refuses a different caller whose id already has a requester with 42501 and one plain message. The same caller
-- sending again still adds nothing. No recipient comes from the client. Reversal: rollback/3012_request_missing_material_one_requester_down.sql restores the 3011 body by re-running 3011's function.
create or replace function public.request_missing_material(p_request_id uuid, p_name text, p_detail text, p_context text, p_return_path text)
 returns integer
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_org uuid; v_uid uuid := auth.uid(); v_name text; v_detail text; v_context text; v_sender text; v_n integer; v_return text;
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

  -- The screen the requester was on, so the answer can bring them back to their retained draft. Only an in-app path is kept: it starts with one slash, has no control characters and is at most 300 long.
  v_return := case when p_return_path ~ '^/[^/\\[:cntrl:]][^[:cntrl:]]*$' and char_length(p_return_path) <= 300 then p_return_path else null end;
  -- One request id has one requester. Competing sends of the same id take turns on this lock (taken before the requester's own lock, always in this order), and a different caller is refused below.
  perform pg_advisory_xact_lock(hashtextextended('missing_material_request:' || v_org::text || ':' || p_request_id::text, 0));
  -- Two sends of the same person's requests at once (a retry racing the first try) take turns: the checks below read committed rows, so without this both would pass them and notify twice.
  perform pg_advisory_xact_lock(hashtextextended('missing_material:' || v_org::text || ':' || v_uid::text, 0));
  -- The id already belongs to another person's request: refused, with the same plain message whoever holds it (nothing says whose it is).
  if exists (select 1 from public.notifications n where n.org_id = v_org and n.metadata->>'kind' = 'missing_material' and n.metadata->>'request_id' = p_request_id::text and n.metadata->>'requested_by' <> v_uid::text) then
    raise exception 'this request could not be sent' using errcode = '42501';
  end if;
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
         jsonb_build_object('kind', 'missing_material', 'request_id', p_request_id, 'requested_by', v_uid, 'return_path', v_return,
                            'entity', jsonb_build_object('type', 'missing_material_request', 'id', p_request_id, 'label', v_name))
    from public.material_request_recipients(v_org, v_uid) r(id)
    join public.profiles rp on rp.id = r.id
    join public.organizations o on o.id = v_org;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'nobody in this organisation can add materials' using errcode = 'P0002'; end if;
  return v_n;
end;
$function$;
