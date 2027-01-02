-- Payment lists, third story: the picker, the lists and one list. Each amount is what the supplier still receives after withheld tax.
-- The amount of a line is its open amount while the line is on the list, plus what was paid from it on this list. A Not now line keeps the amount of
-- the day of its decision. A removed line is in no read. Currencies are never added together.
-- hold is held (the three-way match holds this bill), sibling_held (it holds another bill of the purchase, which stops every payment) or null.
-- No read asks for the switch: a list stays readable, and paused says why nothing can be changed.
-- New internal parts, closed to every role: payment_list_holds, payment_list_line_rows, payment_list_totals.
-- drops: payment_list_candidates(uuid,text,jsonb) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_list_index(jsonb,integer) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_list_detail(uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- Test: supabase/tests/3253_payment_list_reads.test.sql. Rollback: rollback/3253_payment_list_reads_down.sql.

create function public.payment_list_holds(p_org uuid, p_bills uuid[]) returns table (invoice_id uuid, hold text)
  language sql stable set search_path = public, pg_temp as $$
  with bill as (select i.id, i.procurement_id from public.procurement_invoices i where i.id = any (p_bills) and i.org_id = p_org),
  held as materialized (
    select h.procurement_id from public.payables_bill_hold(array(select distinct b.procurement_id from bill b)) h where h.has_held_bill)
  select b.id, case when public.bill_match_evaluate(b.id) ->> 'status' = 'held' then 'held' else 'sibling_held' end                   -- mut:read_sibling
    from bill b join held h on h.procurement_id = b.procurement_id
$$;
revoke all on function public.payment_list_holds(uuid, uuid[]) from public, anon, authenticated, service_role;

create function public.payment_list_line_rows(p_org uuid, p_lists uuid[])
 returns table (list_id uuid, line public.payment_list_lines, fact jsonb, procurement_id uuid, project_id uuid, payment_channel_id uuid, currency text,
                amount numeric, paid numeric, open_amount numeric)
  language sql stable set search_path = public, pg_temp as $$
  with line as materialized (
    select l from public.payment_list_lines l where l.list_id = any (p_lists) and l.org_id = p_org and (l.active or l.decision is not null)),   -- mut:read_removed
  paid as materialized (
    select e.line_id, sum((e.data ->> 'amount')::numeric) as amount from public.payment_list_events e
     where e.list_id = any (p_lists) and e.kind = 'line_paid' group by e.line_id),
  postponed as materialized (
    select distinct on (e.line_id) e.line_id, (e.data ->> 'amount')::numeric as amount from public.payment_list_events e
     where e.list_id = any (p_lists) and e.kind = 'line_decided' order by e.line_id, e.at desc)
  select (x.l).list_id, x.l, to_jsonb(f), f.procurement_id, f.project_id, f.payment_channel_id, f.currency,
         coalesce(p.amount, 0) + case when (x.l).active then f.open_amount when (x.l).decision = 'not_now' then coalesce(n.amount, 0) else 0 end,   -- mut:read_amount
         coalesce(p.amount, 0), case when (x.l).active then f.open_amount else 0 end
    from line x
    join public.payment_list_item_facts(p_org, array(select (b.l).source_id from line b where (b.l).source_kind = 'bill'),
                                        array(select (c.l).source_id from line c where (c.l).source_kind = 'claim')) f
      on f.source_kind = (x.l).source_kind and f.source_id = (x.l).source_id
    left join paid p on p.line_id = (x.l).id
    left join postponed n on n.line_id = (x.l).id
$$;
revoke all on function public.payment_list_line_rows(uuid, uuid[]) from public, anon, authenticated, service_role;

-- {currencies, projects, channels}. Each group has its currency and the amounts total, pay, not_now, undecided, paid and open. channels is null when
-- the organisation uses no payment channels.
create function public.payment_list_totals(p_org uuid, p_list_id uuid) returns jsonb
  language sql stable set search_path = public, pg_temp as $$
  with r as materialized (select x.*, (x.line).decision as decision from public.payment_list_line_rows(p_org, array[p_list_id]) x),
  g as (
    select grouping(r.project_id) as no_project, grouping(r.payment_channel_id) as no_channel, r.currency, r.project_id, r.payment_channel_id,
           jsonb_build_object('currency', r.currency, 'lines', count(*), 'total', sum(r.amount),
             'pay', coalesce(sum(r.amount) filter (where r.decision = 'pay'), 0), 'not_now', coalesce(sum(r.amount) filter (where r.decision = 'not_now'), 0),
             'undecided', coalesce(sum(r.amount) filter (where r.decision is null), 0), 'paid', sum(r.paid), 'open', sum(r.open_amount)) as sums
      from r group by grouping sets ((r.currency), (r.currency, r.project_id), (r.currency, r.payment_channel_id)))                   -- mut:read_currency
  select jsonb_build_object(
    'currencies', coalesce((select jsonb_agg(g.sums order by g.currency) from g where g.no_project = 1 and g.no_channel = 1), '[]'::jsonb),
    'projects', coalesce((select jsonb_agg(g.sums || jsonb_build_object('project_id', g.project_id, 'project_code', p.code, 'project_name', p.name)
                                           order by p.code nulls last, g.currency)
                            from g left join public.projects p on p.id = g.project_id where g.no_project = 0), '[]'::jsonb),
    'channels', case when public.payment_request_channels_shown(p_org) then                                                          -- mut:read_channels
       coalesce((select jsonb_agg(g.sums || jsonb_build_object('channel_id', g.payment_channel_id, 'channel_name', c.name)
                                  order by c.sort_order nulls last, c.name, g.currency)
                   from g left join public.org_payment_channels c on c.id = g.payment_channel_id where g.no_channel = 0), '[]'::jsonb) end)
$$;
revoke all on function public.payment_list_totals(uuid, uuid) from public, anon, authenticated, service_role;

-- ── the picker ─────────────────────────────────────────────────────────────────────────────────────
-- 200 rows in a page, the oldest bill first. postponed_by is the list that last marked the bill or claim Not now.
create or replace function public.payment_list_candidates(p_list_id uuid, p_search text default null, p_cursor jsonb default null) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := (select public.auth_org_id()); v_find text := nullif(lower(btrim(p_search)), ''); v_rows jsonb; v_next jsonb;
        v_date date := (p_cursor ->> 'date')::date; v_id uuid := (p_cursor ->> 'id')::uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  if (select public.auth_role()) is distinct from 'Finance' then raise exception 'only Finance changes a payment list' using errcode = '42501'; end if;   -- mut:read_cand_role
  if not exists (select 1 from public.payment_lists l where l.id = p_list_id and public.payment_list_may_read(l)) then                -- mut:read_cand_list
    raise exception 'payment list not found' using errcode = 'P0002';
  end if;
  with taken as materialized (
    select l.source_id from public.payment_list_lines l join public.payment_lists p on p.id = l.list_id
     where l.org_id = v_org and l.active and not (p.status = 'ready' and l.decision = 'pay' and l.payment_id is not null and l.list_id <> p_list_id)),   -- mut:read_cand_taken
  found as materialized (
    select 'bill' as kind, o.invoice_id as id, coalesce(i.invoice_date, 'infinity') as d
      from public.payment_list_open_amounts(v_org, array(select p.id from public.procurements p
                                                          where p.org_id = v_org and p.status not in ('Cancelled', 'Rejected', 'Requested'))) o   -- mut:read_cand_state
      join public.procurement_invoices i on i.id = o.invoice_id
      join public.procurements p on p.id = o.procurement_id
      left join public.companies c on c.id = p.vendor_id
      left join public.payment_requests q on q.id = i.payment_request_id
     where o.open_amount > 0
       and (v_find is null or position(v_find in lower(concat_ws(' ', p.code, p.title, c.name, i.reference_number, i.vi_number, q.number))) > 0)
    union all
    select 'claim', e.id, coalesce((e.submitted_at)::date, 'infinity')
      from public.expense_claims e left join public.profiles f on f.id = e.claimant_id
     where e.org_id = v_org and e.status = 'Approved' and e.imprest_float_id is null
       and (v_find is null or position(v_find in lower(concat_ws(' ', e.claim_number, e.title, f.full_name))) > 0)),
  page as materialized (
    select x.* from found x
     where not exists (select 1 from taken t where t.source_id = x.id)
       and (v_id is null or (x.d, x.id) > (v_date, v_id))
     order by x.d, x.id limit 201),                                                                                                  -- mut:read_cand_page
  shown as materialized (select p.*, row_number() over (order by p.d, p.id) as n from page p order by p.d, p.id limit 200),
  fact as materialized (
    select f.* from public.payment_list_item_facts(v_org, array(select s.id from shown s where s.kind = 'bill'), array(select s.id from shown s where s.kind = 'claim')) f),
  hold as materialized (select h.* from public.payment_list_holds(v_org, array(select s.id from shown s where s.kind = 'bill')) h)
  select coalesce(jsonb_agg(jsonb_build_object('source_kind', f.source_kind, 'source_id', f.source_id, 'procurement_id', f.procurement_id,
           'purchase_code', f.purchase_code, 'title', f.title, 'number', f.number, 'party_name', f.party_name, 'project_id', f.project_id,
           'project_code', j.code, 'currency', f.currency, 'open_amount', f.open_amount, 'document_date', f.document_date, 'request_id', f.request_id,
           'request_number', f.request_number, 'tax_open', f.tax_open, 'hold', h.hold,
           'postponed_by', (select jsonb_build_object('list_id', p.id, 'title', p.title) from public.payment_list_lines l join public.payment_lists p on p.id = l.list_id
                             where l.org_id = v_org and l.source_kind = f.source_kind and l.source_id = f.source_id and l.decision = 'not_now'
                             order by p.sent_at desc limit 1)) order by s.n), '[]'::jsonb),                                           -- mut:read_postponed
         case when (select count(*) from page) > 200 then (select jsonb_build_object('date', z.d, 'id', z.id) from shown z order by z.n desc limit 1) end
    into v_rows, v_next
    from shown s join fact f on f.source_kind = s.kind and f.source_id = s.id
    left join public.projects j on j.id = f.project_id
    left join hold h on h.invoice_id = s.id
   where f.state = 'live';
  return jsonb_build_object('rows', v_rows, 'next_cursor', v_next);
end $$;

-- ── the lists ──────────────────────────────────────────────────────────────────────────────────────
create or replace function public.payment_list_index(p_cursor jsonb default null, p_limit integer default 200) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := (select public.auth_org_id()); v_uid uuid := (select auth.uid()); v_limit integer := least(greatest(coalesce(p_limit, 200), 1), 1000);
        v_at timestamptz := (p_cursor ->> 'at')::timestamptz; v_id uuid := (p_cursor ->> 'id')::uuid; v_rows jsonb; v_next jsonb; v_every boolean;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  v_every := coalesce((select public.auth_role())::text in ('Finance', 'Executive', 'Admin'), false);                                -- mut:read_index_role
  with page as materialized (
    select l.* from public.payment_lists l
     where l.org_id = v_org and (select public.actor_shown_prices()) and (v_every or v_uid in (l.decider_id, l.sender_id))             -- mut:read_index_org
       and (v_id is null or (l.created_at, l.id) < (v_at, v_id))
     order by l.created_at desc, l.id desc limit v_limit + 1),
  shown as materialized (select p.* from page p order by p.created_at desc, p.id desc limit v_limit),
  line as materialized (select x.list_id, (x.line).active as active, (x.line).decision as decision, x.currency, x.amount, x.paid
                          from public.payment_list_line_rows(v_org, array(select s.id from shown s)) x),
  sums as materialized (
    select g.list_id, jsonb_agg(jsonb_build_object('currency', g.currency, 'total', g.total, 'paid', g.paid) order by g.currency) as amounts
      from (select l.list_id, l.currency, sum(l.amount) as total, sum(l.paid) as paid from line l group by 1, 2) g group by g.list_id),
  counts as materialized (
    select l.list_id, count(*) as lines, count(*) filter (where l.active and l.decision is null) as undecided from line l group by 1)
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'title', s.title, 'status', s.status, 'planned_date', s.planned_date, 'created_at', s.created_at,
           'sent_at', s.sent_at, 'decided_at', s.decided_at, 'created_by_name', c.full_name, 'sender_name', n.full_name, 'decider_name', d.full_name,
           'lines', coalesce(k.lines, 0), 'undecided', coalesce(k.undecided, 0), 'amounts', coalesce(u.amounts, '[]'::jsonb),
           'waits_for_me', s.status = 'sent' and s.decider_id = v_uid) order by s.created_at desc, s.id desc), '[]'::jsonb),
         case when (select count(*) from page) > v_limit then (select jsonb_build_object('at', z.created_at, 'id', z.id) from shown z order by z.created_at, z.id limit 1) end
    into v_rows, v_next
    from shown s
    left join sums u on u.list_id = s.id
    left join counts k on k.list_id = s.id
    left join public.profiles c on c.id = s.created_by
    left join public.profiles n on n.id = s.sender_id
    left join public.profiles d on d.id = s.decider_id;
  return jsonb_build_object('rows', v_rows, 'paused', public.payment_request_off_reason(v_org), 'next_cursor', v_next);
end $$;

-- ── one list ───────────────────────────────────────────────────────────────────────────────────────
create or replace function public.payment_list_detail(p_list_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := (select public.auth_org_id()); v_uid uuid := (select auth.uid()); v_role text := (select public.auth_role())::text;
        v_list public.payment_lists; v_paused text; v_edit boolean; v_pay boolean; v_lines jsonb; v_choices jsonb := '[]'::jsonb; v_requesters uuid[];
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  select * into v_list from public.payment_lists l where l.id = p_list_id and public.payment_list_may_read(l);                        -- mut:read_detail_reader
  if v_list.id is null then raise exception 'payment list not found' using errcode = 'P0002'; end if;
  v_paused := public.payment_request_off_reason(v_org);
  v_edit := v_paused is null and coalesce(v_role = 'Finance', false) and v_list.status in ('draft', 'recalled');
  v_pay := v_paused is null and coalesce(v_role in ('Finance', 'Admin'), false) and v_list.status = 'ready';
  with r as materialized (select x.* from public.payment_list_line_rows(v_org, array[v_list.id]) x),
  hold as materialized (select h.* from public.payment_list_holds(v_org, array(select (r.line).source_id from r where (r.line).active and (r.line).source_kind = 'bill')) h)
  select coalesce(jsonb_agg(jsonb_build_object('id', (r.line).id, 'source_kind', (r.line).source_kind, 'source_id', (r.line).source_id, 'position', (r.line).position,
           'planned_date', (r.line).planned_date, 'decision', (r.line).decision, 'comment', (r.line).comment, 'active', (r.line).active,
           'paid_on', case when (r.line).paid_at is not null then public.org_date(v_org, (r.line).paid_at) end, 'payment_id', (r.line).payment_id,
           'payment_number', y.pay_number, 'reference', (r.line).reference, 'amount', r.amount, 'paid_amount', r.paid, 'open_amount', r.open_amount,
           'currency', r.currency, 'procurement_id', r.procurement_id, 'purchase_code', r.fact -> 'purchase_code', 'title', r.fact -> 'title',
           'number', r.fact -> 'number', 'party_name', r.fact -> 'party_name', 'project_id', r.project_id, 'project_code', j.code,
           'channel_id', r.payment_channel_id, 'channel_name', c.name, 'document_date', r.fact -> 'document_date', 'request_id', r.fact -> 'request_id',
           'request_number', r.fact -> 'request_number', 'requester_id', r.fact -> 'requester_id', 'requester_name', q.full_name, 'tax_open', r.fact -> 'tax_open',
           'hold', h.hold, 'pay_refusal', case when v_pay and (r.line).active and (r.line).source_kind = 'bill'                       -- mut:read_detail_refusal
                                                 then public.payment_list_pay_refusal(v_org, r.procurement_id, (r.line).source_id, v_uid) end)
           order by (r.line).position, (r.line).created_at, (r.line).id), '[]'::jsonb),                                               -- mut:read_detail_order
         array_agg(distinct (r.fact ->> 'requester_id')::uuid)
    into v_lines, v_requesters
    from r
    left join hold h on h.invoice_id = (r.line).source_id
    left join public.projects j on j.id = r.project_id
    left join public.org_payment_channels c on c.id = r.payment_channel_id
    left join public.payments y on y.id = (r.line).payment_id
    left join public.profiles q on q.id = (r.fact ->> 'requester_id')::uuid;
  if v_edit then
    select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'role', p.role) order by p.full_name, p.id), '[]'::jsonb) into v_choices
      from public.profiles p
     where p.org_id = v_org and p.role in ('Executive', 'Admin') and p.id <> v_uid and not public.is_light_role_key(p.built_in_role)
       and public.is_active_member(p.id) and not coalesce(p.id = any (v_requesters), false);                                          -- mut:read_detail_choices
  end if;
  return jsonb_build_object(
    'list', jsonb_build_object('id', v_list.id, 'title', v_list.title, 'status', v_list.status, 'planned_date', v_list.planned_date, 'created_at', v_list.created_at,
      'sent_at', v_list.sent_at, 'decided_at', v_list.decided_at, 'created_by', v_list.created_by, 'sender_id', v_list.sender_id, 'decider_id', v_list.decider_id,
      'created_by_name', (select p.full_name from public.profiles p where p.id = v_list.created_by), 'sender_name', (select p.full_name from public.profiles p where p.id = v_list.sender_id),
      'decider_name', (select p.full_name from public.profiles p where p.id = v_list.decider_id)),
    'lines', v_lines,
    'totals', public.payment_list_totals(v_org, v_list.id),
    'events', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'line_id', e.line_id, 'kind', e.kind, 'at', e.at, 'comment', e.comment, 'data', e.data, 'actor_name', e.full_name) order by e.at, e.id)
                          from (select v.*, p.full_name from public.payment_list_events v left join public.profiles p on p.id = v.actor_id
                                 where v.list_id = v_list.id order by v.at desc, v.id desc limit 1000) e), '[]'::jsonb),              -- the newest 1000
    'decider_choices', v_choices, 'paused', v_paused,
    'may', jsonb_build_object('edit', v_edit, 'send', v_edit and exists (select 1 from public.payment_list_lines l where l.list_id = v_list.id and l.active),
      'recall', v_paused is null and coalesce(v_role = 'Finance', false) and v_list.status = 'sent',
      'decide', v_paused is null and v_list.status = 'sent' and v_list.decider_id = v_uid
                and public.payment_list_decider_refusal(v_org, v_list.id, v_list.sender_id, v_uid) is null,
      'pay', v_pay));
end $$;
