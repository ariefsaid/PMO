-- Payment request history, fifth story: what an import did. Each source row has its outcome and its reason, a link that did not open is listed with its
-- address, and the amounts of the file stand beside the stored amounts for each project and currency. Nothing is added across currencies.
-- It also says who imported and when. A call without an import answers the newest import of the organisation, and batch_id is null when there is none.
-- source_amount is every readable amount of the file and stored_amount is what the loaded and the unchanged rows hold.
-- drops: payment_request_import_result(uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- Test: supabase/tests/3264_payment_request_import_result.test.sql. Rollback: rollback/3264_payment_request_import_result_down.sql.
create or replace function public.payment_request_import_result(p_batch_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := (select public.auth_org_id()); v_answer jsonb; v_batch public.payment_request_import_batches;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  if (select public.auth_role()) is distinct from 'Admin' then raise exception 'only an Admin reads an import' using errcode = '42501'; end if;                     -- mut:ir_role
  select b.* into v_batch from public.payment_request_import_batches b where b.org_id = v_org and (p_batch_id is null or b.id = p_batch_id)                        -- mut:ir_org
   order by b.created_at desc, b.id desc limit 1;                                                                                     -- mut:ir_last
  if v_batch.id is null and p_batch_id is not null then
    raise exception 'import not found' using errcode = 'P0002';
  end if;
  with r as materialized (
    select w.*, q.amount as stored, q.number from public.payment_request_import_rows w left join public.payment_requests q on q.id = w.request_id where w.batch_id = v_batch.id),
  link as materialized (
    select k.*, r.number, r.n from r join public.payment_request_import_links k on k.request_id = r.request_id)
  select jsonb_build_object('batch_id', v_batch.id, 'created_at', v_batch.created_at,
    'created_by_name', (select p.full_name from public.profiles p where p.id = v_batch.created_by),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('n', r.n, 'source_row_id', r.source_row_id, 'outcome', r.outcome, 'reason', r.reason, 'request_id', r.request_id) order by r.n) from r), '[]'::jsonb),
    'links', coalesce((select jsonb_agg(jsonb_build_object('request_id', k.request_id, 'number', k.number, 'url', k.url, 'reason', k.reason) order by k.n, k.url)
                         from link k where k.state = 'not_reached'), '[]'::jsonb),                                                   -- mut:ir_links
    'totals', coalesce((select jsonb_agg(jsonb_build_object('project_code', t.project_code, 'currency', t.currency, 'source_amount', t.source, 'stored_amount', t.stored)
                                         order by t.project_code nulls last, t.currency)
                          from (select r.project_code, r.currency, coalesce(sum(r.source_amount), 0) as source, coalesce(sum(r.stored), 0) as stored
                                  from r group by r.project_code, r.currency) t), '[]'::jsonb))                                       -- mut:ir_currency
    into v_answer;
  return v_answer;
end $$;
