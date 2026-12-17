-- drops: request_missing_material(uuid,text,text,text) | "declare" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "v_org uuid; v_uid uuid := auth.uid(); v_name text; v_detail text; v_context text; v_sender text; v_n integer;" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "begin" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "perform public.assert_not_light();" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "perform public.assert_is_active_member();" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "v_org := public.auth_org_id();" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "if not public.org_feature_enabled(v_org, 'stock') then raise exception 'feature_off' using errcode = 'P0001'; end if;" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "if p_request_id is null then raise exception 'a request id is required' using errcode = '22023'; end if;" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "v_name := btrim(coalesce(p_name, '')); v_detail := nullif(btrim(coalesce(p_detail, '')), ''); v_context := nullif(btrim(coalesce(p_context, '')), '');" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "if char_length(v_name) < 2 or char_length(v_name) > 200 then raise exception 'name the missing material (2 to 200 characters)' using errcode = '22023'; end if;" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "if char_length(coalesce(v_detail, '')) > 1000 or char_length(coalesce(v_context, '')) > 200 then raise exception 'the request text is too long' using errcode = '22023'; end if;" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "if exists (select 1 from public.notifications n where n.org_id = v_org and n.metadata->>'kind' = 'missing_material' and n.metadata->>'request_id' = p_request_id::text and n.metadata->>'requested_by' = v_uid::text) then" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "return 0;" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "end if;" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "if (select count(distinct n.metadata->>'request_id') from public.notifications n" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "where n.org_id = v_org and n.metadata->>'kind' = 'missing_material' and n.metadata->>'requested_by' = v_uid::text and n.created_at > now() - interval '1 hour') >= 20 then" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "raise exception 'too many material requests, try again later' using errcode = '54000';" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "end if;" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "select coalesce(nullif(btrim(p.full_name), ''), 'A colleague') into v_sender from public.profiles p where p.id = v_uid and p.org_id = v_org;" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "insert into public.notifications (org_id, owner_id, severity, title, body, metadata)" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "select v_org, r.id," | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "'info'," | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "case when lower(coalesce(rp.locale, o.default_locale, 'en')) like 'id%' then 'Permintaan material yang belum ada' else 'Missing material requested' end," | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "case when lower(coalesce(rp.locale, o.default_locale, 'en')) like 'id%'" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "then v_sender || ' meminta material ini ditambahkan: ' || v_name || coalesce(' \u00b7 ' || v_detail, '') || coalesce(' (untuk ' || v_context || ')', '') || '. Buka untuk menambahkannya di layar Material.'" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "else v_sender || ' asks for this material to be added: ' || v_name || coalesce(' \u00b7 ' || v_detail, '') || coalesce(' (for ' || v_context || ')', '') || '. Open it to add it on the Materials screen.' end," | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "jsonb_build_object('kind', 'missing_material', 'request_id', p_request_id, 'requested_by', v_uid," | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "'entity', jsonb_build_object('type', 'missing_material_request', 'id', p_request_id, 'label', v_name))" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "from public.material_request_recipients(v_org, v_uid) r(id)" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "join public.profiles rp on rp.id = r.id" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "join public.organizations o on o.id = v_org;" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "get diagnostics v_n = row_count;" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "if v_n = 0 then raise exception 'nobody in this organisation can add materials' using errcode = 'P0002'; end if;" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "return v_n;" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "end;" | the four-argument form now delegates to the five-argument form
-- drops: request_missing_material(uuid,text,text,text) | "exact trimmed SQL" | the four-argument form now delegates to the five-argument form
-- 3011_answer_missing_material.sql — a maintainer's answer to a missing-material request reaches the requester once (#3564).
-- 1. request_missing_material (3009) now takes a transaction advisory lock per organisation and requester before its duplicate and rate checks, so two retries at once cannot both notify.
-- 2. material_request_answers records, once per request, which same-organisation catalogue item answered it. The table has no policies: only answer_missing_material writes it.
-- 3. answer_missing_material(request id, item id) is for a person who can ALREADY add a catalogue item (stock_master_writer(): active member, same rank rule as the stock_items insert policy).
--    The requester is read from the stored request, never from the caller. The item must be in the caller's organisation and not archived. The first answer tells the requester once, in their language,
--    to select the item in the draft they kept; the same answer again, or another maintainer answering the same request, adds nothing. It creates no item and grants no right.
-- 4. The request also takes the screen the requester was on (an in-app path), and the answer notification opens it: the requester returns to the retained draft. The 4-argument form stays and passes no screen.
-- Reversal: rollback/3011_answer_missing_material_down.sql drops 2 and 3 and the 5-argument form. The lock in 1 is harmless and stays.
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
  -- Two sends of the same person's requests at once (a retry racing the first try) take turns: the checks below read committed rows, so without this both would pass them and notify twice.
  perform pg_advisory_xact_lock(hashtextextended('missing_material:' || v_org::text || ':' || v_uid::text, 0));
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
revoke all on function public.request_missing_material(uuid, text, text, text, text) from public, anon;
grant execute on function public.request_missing_material(uuid, text, text, text, text) to authenticated;
comment on function public.request_missing_material(uuid, text, text, text, text) is '#3564: notify the organisation''s material maintainers that a requester needs a material that is not in the catalogue. Creates no item and grants nothing.';

-- The four-argument form of 3009 stays for callers that have no screen to return to.
create or replace function public.request_missing_material(p_request_id uuid, p_name text, p_detail text, p_context text)
 returns integer
 language sql
 security invoker
 set search_path to 'public', 'pg_temp'
as $function$ select public.request_missing_material(p_request_id, p_name, p_detail, p_context, null::text) $function$;
revoke all on function public.request_missing_material(uuid, text, text, text) from public, anon;
grant execute on function public.request_missing_material(uuid, text, text, text) to authenticated;

create table public.material_request_answers (
  org_id       uuid not null references public.organizations(id),
  request_id   uuid not null,
  requested_by uuid not null,
  item_id      uuid not null references public.stock_items(id),
  answered_by  uuid not null,
  created_at   timestamptz not null default now(),
  primary key (org_id, request_id)
);
alter table public.material_request_answers enable row level security;
revoke all on public.material_request_answers from public, anon, authenticated;

create or replace function public.answer_missing_material(p_request_id uuid, p_item_id uuid)
 returns integer
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_org uuid; v_uid uuid := auth.uid(); v_requester uuid; v_item text; v_n integer; v_return text;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  if not public.org_feature_enabled(v_org, 'stock') then raise exception 'feature_off' using errcode = 'P0001'; end if;
  if p_request_id is null or p_item_id is null then raise exception 'a request id and an item id are required' using errcode = '22023'; end if;
  -- Same authority as adding a catalogue item.
  if not public.stock_master_writer() then raise exception 'not allowed to maintain the material catalogue' using errcode = '42501'; end if;

  select (n.metadata->>'requested_by')::uuid, n.metadata->>'return_path' into v_requester, v_return from public.notifications n
   where n.org_id = v_org and n.metadata->>'kind' = 'missing_material' and n.metadata->>'request_id' = p_request_id::text limit 1;
  if v_requester is null then raise exception 'no such material request' using errcode = 'P0002'; end if;
  if v_requester = v_uid then raise exception 'a request is answered by someone else' using errcode = '42501'; end if;

  select i.name into v_item from public.stock_items i where i.id = p_item_id and i.org_id = v_org and i.archived_at is null;
  if v_item is null then raise exception 'no such catalogue item' using errcode = 'P0002'; end if;

  insert into public.material_request_answers (org_id, request_id, requested_by, item_id, answered_by) values (v_org, p_request_id, v_requester, p_item_id, v_uid)
    on conflict (org_id, request_id) do nothing;
  get diagnostics v_n = row_count;
  if v_n = 0 then return 0; end if;

  insert into public.notifications (org_id, owner_id, severity, title, body, metadata)
  select v_org, p.id, 'info',
         case when lower(coalesce(p.locale, o.default_locale, 'en')) like 'id%' then 'Material yang Anda minta sudah ada' else 'The material you asked for is added' end,
         case when lower(coalesce(p.locale, o.default_locale, 'en')) like 'id%'
              then v_item || ' sudah ada di katalog material. Buka draf Anda dan pilih material ini.'
              else v_item || ' is now in the material catalogue. Open your draft and select it.' end,
         jsonb_build_object('kind', 'missing_material_answer', 'request_id', p_request_id, 'item_id', p_item_id)
         || case when v_return is null then '{}'::jsonb else jsonb_build_object('entity', jsonb_build_object('type', 'missing_material_answer', 'id', p_item_id, 'label', v_item, 'path', v_return)) end
    from public.profiles p join public.organizations o on o.id = v_org
   where p.id = v_requester and p.org_id = v_org and public.is_active_member(p.id);
  get diagnostics v_n = row_count;
  return v_n;
end;
$function$;
revoke all on function public.answer_missing_material(uuid, uuid) from public, anon;
grant execute on function public.answer_missing_material(uuid, uuid) to authenticated;
comment on function public.answer_missing_material(uuid, uuid) is '#3564: a catalogue maintainer links a missing-material request to a same-organisation item; the requester is told once. Creates no item and grants nothing.';
