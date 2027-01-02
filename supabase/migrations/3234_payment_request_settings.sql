-- Payment requests: the settings section, the required documents, and the next number.
-- set_payment_request_settings is the one way to the switch. It goes on only when payment_request_off_reason finds nothing against it, and only
-- after payment_request_release says that the checks exist. Every change writes one audit event with the old and the new values.
-- A number is the prefix and the next number, filled with zeros to the width. payment_request_mint_number takes it by an update of the settings
-- row in the transaction of the send, so two sends wait for each other, no number repeats and a failed send leaves no gap. A number that an
-- imported request already holds is passed over.
-- drops: set_payment_request_settings(boolean,text,integer,bigint,boolean,boolean,boolean,boolean) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_required_document_save(text,text,numeric,text,boolean,integer,uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_required_document_archive(uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_settings_read() | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_mint_number(uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- Test: supabase/tests/3234_payment_request_settings.test.sql. Rollback: rollback/3234_payment_request_settings_down.sql.

-- The highest number in use that is p_prefix and digits, or null. Internal.
create function public.payment_request_highest_number(p_org uuid, p_prefix text) returns numeric
  language sql stable set search_path = public, pg_temp as $$
  select max(substr(r.number, char_length(p_prefix) + 1)::numeric) from public.payment_requests r
   where r.org_id = p_org and starts_with(r.number, p_prefix) and substr(r.number, char_length(p_prefix) + 1) ~ '^[0-9]+$'
$$;
revoke all on function public.payment_request_highest_number(uuid, text) from public, anon, authenticated, service_role;

-- The roles that open the setup page in Administration read the settings. Only an Admin saves them.
create or replace function public.payment_request_settings_read() returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); s public.payment_request_settings;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  if coalesce(public.auth_role()::text, '') not in ('Admin', 'Executive') then raise exception 'not authorized' using errcode = '42501'; end if; -- mut:settings_read_role
  select * into s from public.payment_request_settings x where x.org_id = v_org;
  return jsonb_build_object(
    'enabled', (select o.payment_requests_enabled from public.organizations o where o.id = v_org),
    'ready', coalesce((select r.checks_ready from public.payment_request_release r), false),
    'erp_owned', public.domain_externally_owned(v_org, 'procurement'),
    'erp_ready', not exists (select 1 from public.external_domain_ownership x left join public.payment_request_erp_release r on r.kind = x.external_tier
                                  where x.org_id = v_org and x.domain = 'procurement' and not coalesce(r.ready, false)),   -- mut:settings_erp_ready
    'number_prefix', coalesce(s.number_prefix, ''), 'number_width', coalesce(s.number_width, 4), 'next_number', coalesce(s.next_number, 1),
    'number_used', public.payment_request_highest_number(v_org, coalesce(s.number_prefix, '')),                                        -- mut:settings_number_used
    'skip_project_approval', coalesce(s.skip_project_approval, false), 'documents_check_on', coalesce(s.documents_check_on, true),
    'tax_check_on', coalesce(s.tax_check_on, true), 'fast_track_enabled', coalesce(s.fast_track_enabled, false),
    'required_documents', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'name', d.name, 'min_amount', d.min_amount, 'note', d.note,
                                             'tax_document', d.tax_document, 'sort', d.sort) order by d.kind, d.sort, d.name, d.id)
                                      from public.payment_required_documents d where d.org_id = v_org and d.archived_at is null), '[]'::jsonb),
    'step_people', (select jsonb_object_agg(k.step, coalesce((select jsonb_agg(jsonb_build_object('id', p.user_id, 'name', f.full_name) order by f.full_name, p.user_id)
                                                                from public.payment_request_step_people p join public.profiles f on f.id = p.user_id
                                                               where p.org_id = v_org and p.step = k.step), '[]'::jsonb))
                      from unnest(array['documents', 'tax', 'finance']) k(step)));
end $$;

create or replace function public.set_payment_request_settings(p_enabled boolean default null, p_number_prefix text default null, p_number_width integer default null, p_next_number bigint default null, p_skip_project_approval boolean default null, p_documents_check_on boolean default null, p_tax_check_on boolean default null, p_fast_track_enabled boolean default null) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); o public.payment_request_settings; s public.payment_request_settings; v_was boolean; v_reason text;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  if public.auth_role() is distinct from 'Admin' then raise exception 'not authorized' using errcode = '42501'; end if;                 -- mut:settings_admin
  insert into public.payment_request_settings (org_id) values (v_org) on conflict (org_id) do nothing;
  select * into o from public.payment_request_settings x where x.org_id = v_org for update;
  update public.payment_request_settings x
     set number_prefix = coalesce(p_number_prefix, x.number_prefix), number_width = coalesce(p_number_width, x.number_width),
         next_number = coalesce(p_next_number, x.next_number), skip_project_approval = coalesce(p_skip_project_approval, x.skip_project_approval),
         documents_check_on = coalesce(p_documents_check_on, x.documents_check_on), tax_check_on = coalesce(p_tax_check_on, x.tax_check_on),
         fast_track_enabled = coalesce(p_fast_track_enabled, x.fast_track_enabled)
   where x.org_id = v_org returning * into s;
  if (p_next_number is not null or p_number_prefix is not null)
     and s.next_number <= public.payment_request_highest_number(v_org, s.number_prefix) then                                            -- mut:number_used
    raise exception 'PR_NUMBER_USED: a request already has this number or a higher one' using errcode = '23514';
  end if;
  if s.skip_project_approval and not s.documents_check_on and not s.tax_check_on then                                                   -- mut:skip_needs_checks
    raise exception 'PR_SKIP_NEEDS_CHECKS: the project approval can be skipped only while a check is on' using errcode = '23514';
  end if;
  if p_fast_track_enabled and public.domain_externally_owned(v_org, 'procurement') then                                                 -- mut:fast_erp
    raise exception 'PR_FAST_ERP: the fast track is not available while a connected system owns purchases' using errcode = '23514';
  end if;
  -- FOR NO KEY UPDATE: a send adds rows that point at the organisation, and neither of the two waits for the other on this row.
  select x.payment_requests_enabled into v_was from public.organizations x where x.id = v_org for no key update;                        -- mut:settings_org_lock
  if p_enabled is not null and p_enabled is distinct from v_was then
    if p_enabled and not coalesce((select r.checks_ready from public.payment_request_release r), false) then                            -- mut:not_ready
      raise exception 'PR_NOT_READY: payment requests cannot be turned on before their checks exist' using errcode = 'P0001';
    end if;
    update public.organizations x set payment_requests_enabled = p_enabled where x.id = v_org;
    v_reason := case when p_enabled then public.payment_request_off_reason(v_org) end;                                                  -- mut:settings_erp
    if v_reason is not null then raise exception '%', v_reason using errcode = 'P0001'; end if;
  end if;
  if o is distinct from s then
    perform public.log_audit('payment_request.settings', v_org, auth.uid(), v_org, jsonb_build_object('from', to_jsonb(o) - 'org_id', 'to', to_jsonb(s) - 'org_id'));
  end if;
  return public.payment_request_settings_read();
end $$;

create or replace function public.payment_required_document_save(p_kind text, p_name text, p_min_amount numeric default null, p_note text default '', p_tax_document boolean default false, p_sort integer default 0, p_id uuid default null) returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_id uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  if public.auth_role() is distinct from 'Admin' then raise exception 'not authorized' using errcode = '42501'; end if;                 -- mut:document_admin
  if p_id is null then
    insert into public.payment_required_documents (org_id, kind, name, min_amount, note, tax_document, sort)
    values (v_org, p_kind, btrim(p_name), p_min_amount, coalesce(btrim(p_note), ''), coalesce(p_tax_document, false), coalesce(p_sort, 0)) returning id into v_id;
  else
    update public.payment_required_documents d
       set kind = p_kind, name = btrim(p_name), min_amount = p_min_amount, note = coalesce(btrim(p_note), ''),
           tax_document = coalesce(p_tax_document, false), sort = coalesce(p_sort, 0)
     where d.id = p_id and d.org_id = v_org and d.archived_at is null returning d.id into v_id;                                          -- mut:document_org
    if v_id is null then raise exception 'required document not found' using errcode = 'P0002'; end if;
  end if;
  perform public.log_audit('payment_request.required_document', v_org, auth.uid(), v_id,
    (select to_jsonb(d) - 'org_id' from public.payment_required_documents d where d.id = v_id));
  return v_id;
end $$;

create or replace function public.payment_required_document_archive(p_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_id uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  if public.auth_role() is distinct from 'Admin' then raise exception 'not authorized' using errcode = '42501'; end if;                 -- mut:archive_admin
  update public.payment_required_documents d set archived_at = coalesce(d.archived_at, now()) where d.id = p_id and d.org_id = v_org returning d.id into v_id;
  if v_id is null then raise exception 'required document not found' using errcode = 'P0002'; end if;
  perform public.log_audit('payment_request.required_document_archived', v_org, auth.uid(), v_id, '{}'::jsonb);
end $$;

create or replace function public.payment_request_mint_number(p_org uuid) returns text
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare s public.payment_request_settings; v_number text;
begin
  insert into public.payment_request_settings (org_id) values (p_org) on conflict (org_id) do nothing;
  loop
    update public.payment_request_settings x set next_number = x.next_number + 1 where x.org_id = p_org returning * into s;
    v_number := s.number_prefix || lpad((s.next_number - 1)::text, greatest(s.number_width, char_length((s.next_number - 1)::text)), '0');
    exit when not exists (select 1 from public.payment_requests r where r.org_id = p_org and r.number = v_number);                      -- mut:mint_passes_used
  end loop;
  return v_number;
end $$;
