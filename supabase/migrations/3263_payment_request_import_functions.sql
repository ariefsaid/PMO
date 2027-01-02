-- Payment request history, fifth story: an Admin loads earlier requests from a file. They are records that add no purchase, bill, cost or payment.
-- Each row is {n, source_row_id, request_number, status, requested_on, decided_on, paid_on, requester_name, approver_names, project_code, supplier_name,
-- invoice_number, invoice_date, amount, currency, tax_amount, description, document_links}. n is the row number in the file. approver_names and
-- document_links are lists of texts. Every row is answered as {n, case, reason, warning}: case is new, unchanged, refused or left_out. reason says why a row
-- is refused or left out. warning is number_ahead_of_counter on a new row whose number the counter of the organisation has not reached. The counter never moves.
-- A closed row becomes a request with the status imported. An open row becomes a draft that a member sends. Its requester is the one active member with
-- that full name, or the importing Admin. An open row that a member entered by hand already (same supplier and invoice number) is left out
-- with the reason already_entered. A key that is stored already is unchanged, so a call or a file that is sent again adds nothing,
-- and a batch takes a known key once.
-- The client makes one batch id for a file and sends it with each call. The batch keeps the outcome of each source row and the hosts for the link check.
-- New internal parts, closed to every role: payment_request_import_rows_judged, payment_request_import_store.
-- drops: payment_request_import_preview(jsonb) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_import_save(jsonb,uuid,text[]) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- Test: supabase/tests/3263_payment_request_import_functions.test.sql. Rollback: rollback/3263_payment_request_import_functions_down.sql.

-- What a save does with each row. The preview and the save read the same answer here. p_batch_id is null in the preview.
create function public.payment_request_import_rows_judged(p_org uuid, p_rows jsonb, p_batch_id uuid)
 returns table (place bigint, n integer, answer text, reason text, warning text, source jsonb, request_id uuid, project_id uuid, supplier_id uuid, closed_as text)
  language plpgsql stable set search_path = public, pg_temp as $$
declare v_keys text[] := '{}'; v_numbers text[] := '{}'; v_prefix text; v_next bigint; r record; v_why text; v_state text;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 500 then                       -- mut:im_limit
    raise exception 'send 1 to 500 rows' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_rows) e where jsonb_typeof(e) <> 'object' or coalesce(e ->> 'n', '') !~ '^[1-9]\d{0,8}$') then
    raise exception 'each row needs its number' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_rows) e cross join unnest(array['approver_names', 'document_links']) k
              where jsonb_typeof(e -> k) not in ('array', 'null')) then                                                              -- mut:im_lists
    raise exception 'the approvers and the links of a row are lists' using errcode = '22023';
  end if;
  select s.number_prefix, s.next_number into v_prefix, v_next from public.payment_request_settings s where s.org_id = p_org;
  for r in
    with source as materialized (
      -- Each text without the spaces around it. A blank text is null.
      select x.place, (select jsonb_object_agg(k.key, nullif(btrim(k.value), '')) from jsonb_each_text(x.e) k) as s
        from jsonb_array_elements(p_rows) with ordinality x(e, place)),
    project as materialized (select p.id, p.code from public.projects p where p.org_id = p_org and p.code in (select z.s ->> 'project_code' from source z)),        -- mut:im_project_org
    supplier as materialized (
      select lower(btrim(c.name)) as name, (array_agg(c.id))[1] as id from public.companies c
       where c.org_id = p_org and c.type = 'Vendor' and c.archived_at is null and lower(btrim(c.name)) in (select lower(z.s ->> 'supplier_name') from source z)     -- mut:im_supplier
       group by 1 having count(*) = 1),                                                   -- two suppliers with one name: the text is kept, mut:im_supplier_one
    wanted as materialized (select distinct lower(z.s ->> 'invoice_number') as invoice from source z where z.s ->> 'invoice_number' is not null),
    -- The supplier invoices that a member entered by hand: a native request or draft, or a live bill. payment_request_duplicate_blocks names the requests that
    -- stand in the way. A draft stands in the way here too, because two drafts for one invoice are the same request twice.
    entered as materialized (
      select lower(btrim(coalesce(c.name, q.new_supplier_name))) as supplier, lower(btrim(q.invoice_number)) as invoice
        from public.payment_requests q left join public.companies c on c.id = q.supplier_id
       where q.org_id = p_org and q.origin = 'native' and lower(btrim(q.invoice_number)) in (select w.invoice from wanted w)         -- mut:im_entered_native
         and (q.status = 'draft' or public.payment_request_duplicate_blocks('request', q.status, 'request', false) = 'block')         -- mut:im_entered_state
      union
      select lower(btrim(c.name)), lower(btrim(i.reference_number))
        from public.procurement_invoices i join public.procurements p on p.id = i.procurement_id join public.companies c on c.id = p.vendor_id
       where p.org_id = p_org and lower(btrim(i.reference_number)) in (select w.invoice from wanted w)
         and i.erp_cancelled_at is null and coalesce(i.erp_docstatus, 1) <> 2)                                                       -- mut:im_entered_bill
    select z.place, z.s, k.id as stored_id, j.id as project_id, c.id as supplier_id,
           exists (select 1 from public.payment_requests q where q.org_id = p_org and q.number = z.s ->> 'request_number') as number_used,                          -- mut:im_number_org
           exists (select 1 from public.payment_request_import_rows w where w.batch_id = p_batch_id and w.source_row_id = z.s ->> 'source_row_id'
                      and w.outcome in ('loaded', 'unchanged') and w.n <> (z.s ->> 'n')::integer) as other_row,                                             -- mut:im_other_call
           exists (select 1 from entered y where y.supplier = lower(z.s ->> 'supplier_name') and y.invoice = lower(z.s ->> 'invoice_number')) as by_hand   -- mut:im_entered_supplier
      from source z
      left join public.payment_requests k on k.org_id = p_org and k.import_key = z.s ->> 'source_row_id'                                                            -- mut:im_key_org
      left join project j on j.code = z.s ->> 'project_code'
      left join supplier c on c.name = lower(z.s ->> 'supplier_name')
     order by z.place
  loop
    v_state := case lower(r.s ->> 'status') when 'paid' then 'paid' when 'lunas' then 'paid' when 'rejected' then 'rejected' when 'ditolak' then 'rejected'
                 when 'cancelled' then 'cancelled' when 'dibatalkan' then 'cancelled' when 'open' then 'open' when 'menunggu' then 'open' end;
    v_why := case
      when r.s ->> 'source_row_id' = any (v_keys) or r.other_row then 'duplicate_in_file'                                             -- mut:im_repeat
      when r.stored_id is not null then null                                                                                         -- mut:im_stored
      when r.s ->> 'source_row_id' is null or r.s ->> 'request_number' is null or r.s ->> 'status' is null or r.s ->> 'requested_on' is null
        or r.s ->> 'requester_name' is null or r.s ->> 'supplier_name' is null or r.s ->> 'amount' is null or r.s ->> 'currency' is null
        or r.s ->> 'description' is null then 'required_blank'                                                                        -- mut:im_blank
      when char_length(r.s ->> 'source_row_id') > 200 or char_length(r.s ->> 'request_number') > 60 or char_length(r.s ->> 'requester_name') > 200
        or char_length(r.s ->> 'supplier_name') > 200 or char_length(r.s ->> 'invoice_number') > 100 or char_length(r.s ->> 'description') > 200
        or exists (select 1 from jsonb_array_elements_text(coalesce((r.s ->> 'approver_names')::jsonb, '[]')) a where char_length(btrim(a)) > 200)
        or exists (select 1 from jsonb_array_elements_text(coalesce((r.s ->> 'document_links')::jsonb, '[]')) u where char_length(btrim(u)) > 2000) then 'text_too_long'      -- mut:im_long
      when v_state is null then 'status_unknown'                                                                                     -- mut:im_status
      when exists (select 1 from unnest(array[r.s ->> 'requested_on', r.s ->> 'decided_on', r.s ->> 'paid_on', r.s ->> 'invoice_date']) d
                    where d is not null and (d !~ '^\d{4}-\d{2}-\d{2}$' or not pg_input_is_valid(d, 'date'))) then 'date_unreadable'                     -- mut:im_date
      when r.s ->> 'project_code' is not null and r.project_id is null then 'project_unknown'                                         -- mut:im_project
      when r.s ->> 'amount' !~ '^\d{1,12}(\.\d{1,2})?$' or coalesce(r.s ->> 'tax_amount', '0') !~ '^\d{1,12}(\.\d{1,2})?$' then 'amount_invalid'         -- mut:im_amount
      when (r.s ->> 'amount')::numeric = 0 then 'amount_invalid'                                                                      -- mut:im_zero
      when upper(r.s ->> 'currency') !~ '^[A-Z]{3}$' or upper(r.s ->> 'currency') = 'XXX' then 'currency_invalid'                     -- mut:im_currency
      when r.number_used or r.s ->> 'request_number' = any (v_numbers) then 'number_taken'                                            -- mut:im_number
      when v_state = 'open' and r.by_hand then 'already_entered' end;                                                                                                  -- mut:im_entered
    place := r.place; n := (r.s ->> 'n')::integer; source := r.s; request_id := r.stored_id; project_id := r.project_id; supplier_id := r.supplier_id; closed_as := v_state;
    answer := case when v_why = 'already_entered' then 'left_out' when v_why is not null then 'refused'                               -- mut:im_left_out
                   when r.stored_id is not null then 'unchanged' else 'new' end;
    reason := v_why; warning := null;
    if answer = 'new' then
      v_numbers := v_numbers || (r.s ->> 'request_number');
      if left(r.s ->> 'request_number', char_length(coalesce(v_prefix, ''))) = coalesce(v_prefix, '')
         and substr(r.s ->> 'request_number', char_length(coalesce(v_prefix, '')) + 1) ~ '^\d{1,18}$'
         and substr(r.s ->> 'request_number', char_length(coalesce(v_prefix, '')) + 1)::bigint >= coalesce(v_next, 1) then                        -- mut:im_ahead
        warning := 'number_ahead_of_counter';
      end if;
    end if;
    if r.s ->> 'source_row_id' is not null then v_keys := v_keys || (r.s ->> 'source_row_id'); end if;
    return next;
  end loop;
end $$;
revoke all on function public.payment_request_import_rows_judged(uuid, jsonb, uuid) from public, anon, authenticated, service_role;

-- Stores one good row: the request, its links and its event. It makes no purchase, bill, cost or payment.
create function public.payment_request_import_store(p_org uuid, p_batch_id uuid, p_source jsonb, p_project_id uuid, p_supplier_id uuid, p_state text) returns uuid
  language plpgsql volatile set search_path = public, pg_temp as $$
declare v_id uuid; v_uid uuid := (select auth.uid()); v_open boolean := p_state = 'open'; v_requester uuid; v_at timestamptz;
begin
  v_at := (p_source ->> 'requested_on')::date::timestamp at time zone coalesce((select o.default_timezone from public.organizations o where o.id = p_org), 'UTC');
  if v_open then
    select (array_agg(p.id))[1] into v_requester from public.profiles p
     where p.org_id = p_org and lower(btrim(p.full_name)) = lower(p_source ->> 'requester_name') and public.is_active_member(p.id)     -- mut:im_requester
       and not public.is_light_role_key(p.built_in_role) having count(*) = 1;                                                        -- mut:im_requester_one
    v_requester := coalesce(v_requester, v_uid);
  end if;
  insert into public.payment_requests (org_id, number, status, origin, requester_id, project_id, supplier_id, new_supplier_name, invoice_number, invoice_date, amount, tax_amount, currency,
      description, sent_at, created_at, import_key, import_batch_id, imported_at, imported_requester_name, imported_supplier_name, imported_status, imported_people)
  values (p_org, p_source ->> 'request_number', case when v_open then 'draft' else 'imported' end, 'imported', v_requester, p_project_id, p_supplier_id,
      case when v_open and p_supplier_id is null then p_source ->> 'supplier_name' end, p_source ->> 'invoice_number', (p_source ->> 'invoice_date')::date,
      (p_source ->> 'amount')::numeric, coalesce(p_source ->> 'tax_amount', '0')::numeric, upper(p_source ->> 'currency'), p_source ->> 'description',
      case when not v_open then v_at end, v_at, p_source ->> 'source_row_id', p_batch_id, now(), p_source ->> 'requester_name', p_source ->> 'supplier_name', p_state,
      jsonb_build_object('approver_names', to_jsonb(array(select btrim(a) from jsonb_array_elements_text(coalesce((p_source ->> 'approver_names')::jsonb, '[]')) with ordinality x(a, n) where btrim(a) <> '' order by n)),
        'decided_on', p_source ->> 'decided_on', 'paid_on', p_source ->> 'paid_on'))
  returning id into v_id;
  insert into public.payment_request_import_links (org_id, request_id, url)
  select distinct p_org, v_id, btrim(u) from jsonb_array_elements_text(coalesce((p_source ->> 'document_links')::jsonb, '[]')) u where btrim(u) <> '';
  if v_open then
    insert into public.payment_request_readers (org_id, request_id, user_id, reason) values (p_org, v_id, v_requester, 'requester') on conflict do nothing;
  end if;
  insert into public.payment_request_events (org_id, request_id, kind, actor_id, data) values (p_org, v_id, 'imported', v_uid, jsonb_build_object('batch_id', p_batch_id));
  return v_id;
end $$;
revoke all on function public.payment_request_import_store(uuid, uuid, jsonb, uuid, uuid, text) from public, anon, authenticated, service_role;

create or replace function public.payment_request_import_preview(p_rows jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  if (select public.auth_role()) is distinct from 'Admin' then raise exception 'only an Admin imports earlier requests' using errcode = '42501'; end if;            -- mut:im_preview_role
  return (select jsonb_agg(jsonb_build_object('n', r.n, 'case', r.answer, 'reason', r.reason, 'warning', r.warning) order by r.place)
            from public.payment_request_import_rows_judged((select public.auth_org_id()), p_rows, null) r);
end $$;

create or replace function public.payment_request_import_save(p_rows jsonb, p_batch_id uuid default null, p_allowed_hosts text[] default '{}') returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_org uuid := (select public.auth_org_id()); v_batch uuid := coalesce(p_batch_id, gen_random_uuid()); v_hosts text[]; v_answers jsonb := '[]'::jsonb; r record; v_id uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  perform public.payment_request_require_on();
  if (select public.auth_role()) is distinct from 'Admin' then raise exception 'only an Admin imports earlier requests' using errcode = '42501'; end if;            -- mut:im_save_role
  v_hosts := array(select distinct lower(btrim(h)) from unnest(coalesce(p_allowed_hosts, '{}')) h where btrim(h) <> '' order by 1);
  if cardinality(v_hosts) > 50 or exists (select 1 from unnest(v_hosts) h where char_length(h) > 253 or h !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$') then   -- mut:im_hosts
    raise exception 'an allowed host is a name such as files.example.com, at most 50 of them' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('payment-request-import:' || v_org::text, 0));         -- one import of the organisation at a time
  -- The first call of a file makes the batch and fixes its hosts.
  insert into public.payment_request_import_batches (id, org_id, created_by, allowed_hosts) values (v_batch, v_org, (select auth.uid()), v_hosts) on conflict (id) do nothing;
  if not exists (select 1 from public.payment_request_import_batches b where b.id = v_batch and b.org_id = v_org) then                -- mut:im_batch_org
    raise exception 'import not found' using errcode = 'P0002';
  end if;
  for r in select * from public.payment_request_import_rows_judged(v_org, p_rows, v_batch) x order by x.place loop
    v_id := r.request_id;
    if r.answer = 'new' then
      begin
        v_id := public.payment_request_import_store(v_org, v_batch, r.source, r.project_id, r.supplier_id, r.closed_as);
      exception when unique_violation then                                                -- a member took the number at the same moment
        r.answer := 'refused'; r.reason := 'number_taken'; r.warning := null;
      end;
    end if;
    insert into public.payment_request_import_rows as w (org_id, batch_id, n, source_row_id, outcome, reason, request_id, project_code, currency, source_amount)
    values (v_org, v_batch, r.n, r.source ->> 'source_row_id',
      case when r.answer = 'new' then 'loaded' else r.answer end, r.reason, case when r.answer in ('new', 'unchanged') then v_id end, r.source ->> 'project_code', upper(r.source ->> 'currency'),
      case when r.source ->> 'amount' ~ '^\d{1,12}(\.\d{1,2})?$' then (r.source ->> 'amount')::numeric end)
    on conflict (batch_id, n) do update set source_row_id = excluded.source_row_id, outcome = excluded.outcome, reason = excluded.reason, request_id = excluded.request_id,
      project_code = excluded.project_code, currency = excluded.currency, source_amount = excluded.source_amount
      where w.outcome <> 'loaded';                                                                                                   -- mut:im_keep_loaded
    v_answers := v_answers || jsonb_build_object('n', r.n, 'case', r.answer, 'reason', r.reason, 'warning', r.warning);
  end loop;
  return jsonb_build_object('batch_id', v_batch, 'rows', v_answers);
end $$;
