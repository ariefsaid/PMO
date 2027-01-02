-- Accounting references, fourth story: Finance or an Admin sets the number that the accounting system gave, one by one or from a file.
-- A blank reference removes it. Each change writes an event with the old and the new reference.
-- Import: each row is {n, request_number, accounting_reference, entity}. n is the row number in the file and comes back with the answer, and
-- entity is request (also when it is blank), bill or payment. Every row is answered as {n, case, reason}: case is new, changed, unchanged or refused, and
-- reason is the reason of a refusal. A bill or a payment is found through its request, which has one live bill. A request without that one record, or with
-- several payments, has no single row to take the reference and answers entity_unknown. A Paid payment of a request is found by its own payment number too,
-- so request_number holds the payment number when the request has several payments. A call that is sent again answers unchanged for each saved row.
-- New internal parts, closed to every role: accounting_reference_store, accounting_reference_rows.
-- drops: accounting_reference_set(text,uuid,text) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: accounting_reference_import_preview(jsonb) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: accounting_reference_import_save(jsonb) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- Test: supabase/tests/3258_accounting_reference_functions.test.sql. Rollback: rollback/3258_accounting_reference_functions_down.sql.

-- The one place that writes a reference. An equal reference changes nothing. Two people who set one record wait for each other.
create function public.accounting_reference_store(p_org uuid, p_entity_type text, p_entity_id uuid, p_reference text) returns void
  language plpgsql volatile set search_path = public, pg_temp as $$
declare v_old text; v_new text := nullif(btrim(p_reference), '');
begin
  perform pg_advisory_xact_lock(hashtextextended('accounting-reference:' || p_entity_type || ':' || p_entity_id::text, 0));
  select r.reference into v_old from public.accounting_references r where r.org_id = p_org and r.entity_type = p_entity_type and r.entity_id = p_entity_id;
  if v_old is not distinct from v_new then return; end if;                                                                            -- mut:ar_equal
  merge into public.accounting_references r using (select 1) one on r.org_id = p_org and r.entity_type = p_entity_type and r.entity_id = p_entity_id
    when matched and v_new is null then delete
    when matched then update set reference = v_new, set_by = (select auth.uid()), set_at = now()
    when not matched then insert (org_id, entity_type, entity_id, reference, set_by) values (p_org, p_entity_type, p_entity_id, v_new, (select auth.uid()));
  insert into public.accounting_reference_events (org_id, entity_type, entity_id, old_reference, new_reference, actor_id)             -- mut:ar_event
  values (p_org, p_entity_type, p_entity_id, v_old, v_new, (select auth.uid()));
end $$;
revoke all on function public.accounting_reference_store(uuid, text, uuid, text) from public, anon, authenticated, service_role;

-- What a save does with each row of a file. The preview and the save read the same answer here.
create function public.accounting_reference_rows(p_org uuid, p_rows jsonb)
 returns table (place bigint, n integer, answer text, reason text, entity_type text, entity_id uuid, reference text)
  language plpgsql stable set search_path = public, pg_temp as $$
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 500 then                       -- mut:ar_rows_limit
    raise exception 'send 1 to 500 rows' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_rows) e where jsonb_typeof(e) <> 'object' or coalesce(e ->> 'n', '') !~ '^[1-9]\d{0,8}$') then
    raise exception 'each row needs its number' using errcode = '22023';
  end if;
  return query
  with source as materialized (
    select x.place, (x.e ->> 'n')::integer as i, coalesce(btrim(x.e ->> 'request_number'), '') as number, coalesce(btrim(x.e ->> 'accounting_reference'), '') as ref,
           coalesce(nullif(lower(btrim(x.e ->> 'entity')), ''), 'request') as kind
      from jsonb_array_elements(p_rows) with ordinality x(e, place)),
  request as materialized (
    select s.place, q.id,
           case s.kind when 'request' then q.id when 'bill' then b.id
                       when 'payment' then (select (array_agg(y.id))[1] from public.payments y
                                             where y.invoice_id = b.id and y.status = 'Paid' and coalesce(y.erp_docstatus, 1) <> 2 and y.erp_cancelled_at is null
                                            having count(*) = 1) end as target                                                        -- mut:ar_one_payment
      from source s
      join public.payment_requests q on q.org_id = p_org and q.number = s.number                                                      -- mut:ar_rows_org
      left join public.procurement_invoices b on b.payment_request_id = q.id and b.org_id = p_org and b.erp_cancelled_at is null and coalesce(b.erp_docstatus, 1) <> 2
    union all
    select s.place, (array_agg(y.id))[1], case when count(*) = 1 then (array_agg(y.id))[1] end                                        -- mut:ar_pay_single
      from source s join public.payments y on y.org_id = p_org and y.pay_number = s.number                                            -- mut:ar_pay_number
     where s.kind = 'payment' and y.status = 'Paid' and coalesce(y.erp_docstatus, 1) <> 2 and y.erp_cancelled_at is null              -- mut:ar_pay_live
       and public.payment_request_of_payment(y.procurement_id, y.invoice_id) is not null                                              -- mut:ar_pay_request
       and not exists (select 1 from public.payment_requests q where q.org_id = p_org and q.number = s.number)
     group by s.place),
  judged as (
    select s.*, r.target, a.reference as stored,
           case when s.kind not in ('request', 'bill', 'payment') then 'entity_unknown'                                               -- mut:ar_kind
                when r.id is null then 'number_unknown'                                                                               -- mut:ar_number
                when r.target is null then 'entity_unknown'                                                                           -- mut:ar_target
                when row_number() over (partition by r.target, s.kind order by s.place) > 1 then 'repeated_in_file'                        -- mut:ar_repeated
                when s.ref = '' then 'reference_blank'                                                                                -- mut:ar_blank
                when char_length(s.ref) > 60 then 'reference_too_long' end as why                                                     -- mut:ar_long
      from source s left join request r on r.place = s.place
      left join public.accounting_references a on a.org_id = p_org and a.entity_type = s.kind and a.entity_id = r.target)
  select j.place, j.i, case when j.why is not null then 'refused' when j.stored is null then 'new' when j.stored = j.ref then 'unchanged' else 'changed' end,   -- mut:ar_case
         j.why, j.kind, j.target, j.ref
    from judged j order by j.place;
end $$;
revoke all on function public.accounting_reference_rows(uuid, jsonb) from public, anon, authenticated, service_role;

create or replace function public.accounting_reference_set(p_entity_type text, p_entity_id uuid, p_reference text) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_org uuid := (select public.auth_org_id());
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  perform public.payment_request_require_on();
  if coalesce((select public.auth_role())::text, '') not in ('Finance', 'Admin') then                                                 -- mut:ar_set_role
    raise exception 'only Finance or an Admin sets an accounting reference' using errcode = '42501';
  end if;
  if p_entity_type is null or p_entity_type not in ('request', 'bill', 'payment') then
    raise exception 'an accounting reference belongs to a request, a bill or a payment' using errcode = '22023';
  end if;
  if char_length(btrim(p_reference)) > 60 then raise exception 'an accounting reference has at most 60 characters' using errcode = '22023'; end if;
  if not (case p_entity_type when 'request' then exists (select 1 from public.payment_requests q where q.id = p_entity_id and q.org_id = v_org)           -- mut:ar_set_request
                            when 'bill' then exists (select 1 from public.procurement_invoices i where i.id = p_entity_id and i.org_id = v_org)          -- mut:ar_set_bill
                            else exists (select 1 from public.payments y where y.id = p_entity_id and y.org_id = v_org) end) then                       -- mut:ar_set_payment
    raise exception 'record not found' using errcode = 'P0002';
  end if;
  perform public.accounting_reference_store(v_org, p_entity_type, p_entity_id, p_reference);
end $$;

create or replace function public.accounting_reference_import_preview(p_rows jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  if coalesce((select public.auth_role())::text, '') not in ('Finance', 'Admin') then                                                 -- mut:ar_preview_role
    raise exception 'only Finance or an Admin imports accounting references' using errcode = '42501';
  end if;
  return (select jsonb_agg(jsonb_build_object('n', r.n, 'case', r.answer, 'reason', r.reason) order by r.place)
            from public.accounting_reference_rows((select public.auth_org_id()), p_rows) r);
end $$;

create or replace function public.accounting_reference_import_save(p_rows jsonb) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_org uuid := (select public.auth_org_id()); v_answers jsonb := '[]'::jsonb; r record;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  perform public.payment_request_require_on();
  if coalesce((select public.auth_role())::text, '') not in ('Finance', 'Admin') then                                                 -- mut:ar_save_role
    raise exception 'only Finance or an Admin imports accounting references' using errcode = '42501';
  end if;
  for r in select * from public.accounting_reference_rows(v_org, p_rows) x order by x.place loop
    if r.answer in ('new', 'changed') then perform public.accounting_reference_store(v_org, r.entity_type, r.entity_id, r.reference); end if;
    v_answers := v_answers || jsonb_build_object('n', r.n, 'case', r.answer, 'reason', r.reason);
  end loop;
  return v_answers;
end $$;
