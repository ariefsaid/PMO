-- Payment lists, third story: the picker, the lists and one list. Each amount is what the supplier still receives after withheld tax.
-- The amount of a line is its open amount while the line is on the list, plus what was paid from it on this list. A Not now line keeps the amount of
-- the day of its decision. A removed line is in no read. Currencies are never added together.
-- hold is held (the three-way match holds this bill), sibling_held (it holds another bill of the purchase, which stops every payment) or null.
-- No read asks for the switch: a list stays readable, and paused says why nothing can be changed.
-- New internal parts, closed to every role: payment_list_payable, payment_list_holds, payment_list_line_rows, payment_list_totals.
-- drops: payment_list_candidates(uuid,text,jsonb) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_list_index(jsonb,integer) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_list_detail(uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- Test: supabase/tests/3253_payment_list_reads.test.sql. Rollback: rollback/3253_payment_list_reads_down.sql.

-- PayableFacts of contract.ts: the facts of one bill or claim as the picker and a list show them. p_fact is a row of payment_list_item_facts.
create function public.payment_list_payable(p_fact jsonb, p_open numeric, p_hold text, p_project text, p_channels boolean, p_channel text) returns jsonb
  language sql immutable set search_path = public, pg_temp as $$
  select jsonb_build_object('source_kind', p_fact -> 'source_kind', 'source_id', p_fact -> 'source_id', 'title', p_fact -> 'title', 'payee_name', p_fact -> 'party_name',
    'procurement_id', p_fact -> 'procurement_id', 'procurement_code', p_fact -> 'purchase_code', 'project_id', p_fact -> 'project_id', 'project_name', p_project,
    'payment_channel_id', case when p_channels then p_fact ->> 'payment_channel_id' end, 'payment_channel_name', case when p_channels then p_channel end,   -- mut:read_payable_channel
    'invoice_number', p_fact -> 'number', 'invoice_date', p_fact -> 'document_date', 'request_id', p_fact -> 'request_id', 'request_number', p_fact -> 'request_number',
    'urgent', p_fact -> 'urgent', 'fast_track', p_fact -> 'fast_track', 'tax_open', p_fact -> 'tax_open',                               -- mut:read_handling
    'open_amount', p_open, 'currency', p_fact -> 'currency', 'hold', p_hold)
$$;
revoke all on function public.payment_list_payable(jsonb, numeric, text, text, boolean, text) from public, anon, authenticated, service_role;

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
                amount numeric, paid numeric)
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
         coalesce(p.amount, 0)
    from line x
    join public.payment_list_item_facts(p_org, array(select (b.l).source_id from line b where (b.l).source_kind = 'bill'),
                                        array(select (c.l).source_id from line c where (c.l).source_kind = 'claim')) f
      on f.source_kind = (x.l).source_kind and f.source_id = (x.l).source_id
    left join paid p on p.line_id = (x.l).id
    left join postponed n on n.line_id = (x.l).id
$$;
revoke all on function public.payment_list_line_rows(uuid, uuid[]) from public, anon, authenticated, service_role;

-- PaymentListTotals: {currencies, projects, channels}. amount is the sum of the lines and paid the part that this list paid. channels is null when the
-- organisation uses no payment channels.
create function public.payment_list_totals(p_org uuid, p_list_id uuid) returns jsonb
  language sql stable set search_path = public, pg_temp as $$
  with r as materialized (select x.* from public.payment_list_line_rows(p_org, array[p_list_id]) x),
  g as (
    select grouping(r.project_id) as no_project, grouping(r.payment_channel_id) as no_channel, r.currency, r.project_id, r.payment_channel_id,
           jsonb_build_object('currency', r.currency, 'amount', sum(r.amount)) as sums, sum(r.paid) as paid
      from r group by grouping sets ((r.currency), (r.currency, r.project_id), (r.currency, r.payment_channel_id)))                   -- mut:read_currency
  select jsonb_build_object(
    'currencies', coalesce((select jsonb_agg(g.sums || jsonb_build_object('paid', g.paid) order by g.currency) from g where g.no_project = 1 and g.no_channel = 1), '[]'::jsonb),
    'projects', coalesce((select jsonb_agg(g.sums || jsonb_build_object('project_id', g.project_id, 'project_name', p.name)
                                           order by p.code nulls last, g.currency)
                            from g left join public.projects p on p.id = g.project_id where g.no_project = 0), '[]'::jsonb),
    'channels', case when public.payment_request_channels_shown(p_org) then                                                          -- mut:read_channels
       coalesce((select jsonb_agg(g.sums || jsonb_build_object('payment_channel_id', g.payment_channel_id, 'payment_channel_name', c.name)
                                  order by c.sort_order nulls last, c.name, g.currency)
                   from g left join public.org_payment_channels c on c.id = g.payment_channel_id where g.no_channel = 0), '[]'::jsonb) end)
$$;
revoke all on function public.payment_list_totals(uuid, uuid) from public, anon, authenticated, service_role;

-- ── the picker ─────────────────────────────────────────────────────────────────────────────────────
-- 200 rows in a page, the oldest bill first. postponed_by is the title of the list that last marked the bill or claim Not now. on_list_title is the
-- decided list that holds the rest of a bill, which this list may take. The cursor is {invoice_date, id}: a bill without a date comes last.
create or replace function public.payment_list_candidates(p_list_id uuid, p_search text default null, p_cursor jsonb default null) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := (select public.auth_org_id()); v_find text := nullif(lower(btrim(p_search)), ''); v_rows jsonb; v_next jsonb;
        v_date date := coalesce((p_cursor ->> 'invoice_date')::date, 'infinity'); v_id uuid := (p_cursor ->> 'id')::uuid; v_channels boolean := public.payment_request_channels_shown(v_org);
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
  select coalesce(jsonb_agg(public.payment_list_payable(to_jsonb(f), f.open_amount, h.hold, j.name, v_channels, c.name) || jsonb_build_object(
           'on_list_title', (select p.title from public.payment_list_lines l join public.payment_lists p on p.id = l.list_id
                              where l.org_id = v_org and l.source_kind = f.source_kind and l.source_id = f.source_id and l.active),   -- mut:read_on_list
           'postponed_by', (select p.title from public.payment_list_lines l join public.payment_lists p on p.id = l.list_id
                             where l.org_id = v_org and l.source_kind = f.source_kind and l.source_id = f.source_id and l.decision = 'not_now'
                             order by p.sent_at desc limit 1)) order by s.n), '[]'::jsonb),                                           -- mut:read_postponed
         case when (select count(*) from page) > 200 then (select jsonb_build_object('invoice_date', nullif(z.d, 'infinity'), 'id', z.id) from shown z order by z.n desc limit 1) end
    into v_rows, v_next
    from shown s join fact f on f.source_kind = s.kind and f.source_id = s.id
    left join public.projects j on j.id = f.project_id
    left join public.org_payment_channels c on c.id = f.payment_channel_id
    left join hold h on h.invoice_id = s.id
   where f.state = 'live';
  return jsonb_build_object('rows', v_rows, 'next_cursor', v_next);
end $$;

-- ── the lists ──────────────────────────────────────────────────────────────────────────────────────
create or replace function public.payment_list_index(p_cursor jsonb default null, p_limit integer default 200) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := (select public.auth_org_id()); v_uid uuid := (select auth.uid()); v_limit integer := least(greatest(coalesce(p_limit, 200), 1), 1000);
        v_at timestamptz := (p_cursor ->> 'created_at')::timestamptz; v_id uuid := (p_cursor ->> 'id')::uuid; v_rows jsonb; v_next jsonb; v_every boolean;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  v_every := coalesce((select public.auth_role())::text in ('Finance', 'Executive', 'Admin'), false);                                -- mut:read_index_role
  with page as materialized (
    select l.* from public.payment_lists l
     where l.org_id = v_org and (select public.actor_built_in_role()) is distinct from 'operational_manager'                            -- mut:read_index_opm
       and (select public.actor_may_see_prices_now()) and (v_every or v_uid in (l.decider_id, l.sender_id))             -- mut:read_index_org
       and (v_id is null or (l.created_at, l.id) < (v_at, v_id))
     order by l.created_at desc, l.id desc limit v_limit + 1),
  shown as materialized (select p.* from page p order by p.created_at desc, p.id desc limit v_limit),
  line as materialized (select x.list_id, (x.line).active as active, (x.line).paid_at as paid_at, x.currency, x.amount
                          from public.payment_list_line_rows(v_org, array(select s.id from shown s)) x),
  sums as materialized (
    select g.list_id, jsonb_agg(jsonb_build_object('currency', g.currency, 'amount', g.amount) order by g.currency) as totals
      from (select l.list_id, l.currency, sum(l.amount) as amount from line l group by 1, 2) g group by g.list_id),
  counts as materialized (
    select l.list_id, count(*) as lines, count(*) filter (where l.paid_at is not null) as paid from line l group by 1)                -- mut:read_paid_count
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'title', s.title, 'status', s.status, 'planned_date', s.planned_date, 'created_at', s.created_at,
           'sent_at', s.sent_at, 'decided_at', s.decided_at, 'created_by_name', m.full_name, 'sender_name', n.full_name, 'decider_name', d.full_name,
           'decider_role', coalesce(d.built_in_role, d.role::text),
           'line_count', coalesce(k.lines, 0), 'paid_count', coalesce(k.paid, 0), 'totals', coalesce(u.totals, '[]'::jsonb)) order by s.created_at desc, s.id desc), '[]'::jsonb),
         case when (select count(*) from page) > v_limit then (select jsonb_build_object('created_at', z.created_at, 'id', z.id) from shown z order by z.created_at, z.id limit 1) end
    into v_rows, v_next
    from shown s
    left join sums u on u.list_id = s.id
    left join counts k on k.list_id = s.id
    left join public.profiles m on m.id = s.created_by
    left join public.profiles n on n.id = s.sender_id
    left join public.profiles d on d.id = s.decider_id;
  return jsonb_build_object('rows', v_rows, 'paused', public.payment_request_off_reason(v_org) is not null, 'next_cursor', v_next);
end $$;

-- ── one list ───────────────────────────────────────────────────────────────────────────────────────
create or replace function public.payment_list_detail(p_list_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := (select public.auth_org_id()); v_uid uuid := (select auth.uid()); v_role text := (select public.auth_role())::text;
        v_list public.payment_lists; v_paused text; v_edit boolean; v_pay boolean; v_lines jsonb; v_choices jsonb := '[]'::jsonb; v_requesters uuid[]; v_channels boolean := public.payment_request_channels_shown(v_org);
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
  select coalesce(jsonb_agg(public.payment_list_payable(r.fact, r.amount - r.paid, h.hold, j.name, v_channels, c.name) || jsonb_build_object(   -- mut:read_line_open
           'id', (r.line).id, 'position', (r.line).position, 'planned_date', (r.line).planned_date, 'decision', (r.line).decision, 'comment', (r.line).comment,
           'active', (r.line).active, 'paid_at', (r.line).paid_at, 'reference', (r.line).reference, 'paid_amount', r.paid,
           'pay_refusal', case when v_pay and (r.line).active then nullif(split_part(case (r.line).source_kind                        -- mut:read_detail_refusal
                            when 'bill' then public.payment_list_pay_refusal(v_org, r.procurement_id, (r.line).source_id, v_uid)
                            else public.payment_list_claim_refusal((r.line).source_id, v_uid) end, ':', 1), '') end)                  -- mut:read_detail_claim
           order by (r.line).position, (r.line).created_at, (r.line).id), '[]'::jsonb),                                               -- mut:read_detail_order
         array_agg(distinct (r.fact ->> 'requester_id')::uuid)
    into v_lines, v_requesters
    from r
    left join hold h on h.invoice_id = (r.line).source_id
    left join public.projects j on j.id = r.project_id
    left join public.org_payment_channels c on c.id = r.payment_channel_id;
  if v_edit then
    select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name, p.id), '[]'::jsonb) into v_choices
      from public.profiles p
     where p.org_id = v_org and p.role in ('Executive', 'Admin') and p.id <> v_uid and not public.is_light_role_key(p.built_in_role)
       and public.is_active_member(p.id) and not coalesce(p.id = any (v_requesters), false);                                          -- mut:read_detail_choices
  end if;
  return jsonb_build_object(
    'list', to_jsonb(v_list) || jsonb_build_object(
      'created_by_name', (select p.full_name from public.profiles p where p.id = v_list.created_by), 'sender_name', (select p.full_name from public.profiles p where p.id = v_list.sender_id),
      'decider_name', (select p.full_name from public.profiles p where p.id = v_list.decider_id),
      'decider_role', (select coalesce(p.built_in_role, p.role::text) from public.profiles p where p.id = v_list.decider_id)),
    'lines', v_lines,
    'totals', public.payment_list_totals(v_org, v_list.id),
    'events', coalesce((select jsonb_agg(to_jsonb(e) order by e.at, e.id)
                          from (select v.*, p.full_name as actor_name from public.payment_list_events v left join public.profiles p on p.id = v.actor_id
                                 where v.list_id = v_list.id order by v.at desc, v.id desc limit 1000) e), '[]'::jsonb),              -- the newest 1000
    'decider_choices', v_choices, 'paused', v_paused is not null,
    'may', jsonb_build_object('edit', v_edit, 'send', v_edit and exists (select 1 from public.payment_list_lines l where l.list_id = v_list.id and l.active),
      'recall', v_paused is null and coalesce(v_role = 'Finance', false) and v_list.status = 'sent',
      'decide', v_paused is null and v_list.status = 'sent' and v_list.decider_id = v_uid
                and public.payment_list_decider_refusal(v_org, v_list.id, v_list.sender_id, v_uid) is null,
      'pay', v_pay));
end $$;
