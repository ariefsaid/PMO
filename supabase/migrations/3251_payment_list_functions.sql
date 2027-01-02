-- Payment lists, third story: build a list, send it, recall it and decide it. Signatures, answers and refusals are those of 3249.
-- A list moves draft -> sent -> ready -> done. A recall makes it recalled, which is edited as a draft. The last decision makes it ready.
-- A list is done when no Pay line has an amount left. A line is:
--   on the list     active
--   removed         not active and not decided. Finance also takes an unpaid line out of a ready list, with a comment that the history keeps.
--   Not now         not active, decision not_now. The bill can go on a later list.
--   paid            not active, decision pay, paid_at set
--   ended           not active, decision pay, no paid_at: it was paid outside this list, or a part was paid here and the rest went on a later list
-- A decision is for an amount: the open amount of that moment. The line is payable up to that amount and never above what is still open.
-- A payment of a bill or a claim ends its line on a ready list in the same transaction, whoever records the payment and where.
-- The open amount of a bill is what the supplier still receives: gross less withheld tax and back-charges, less Paid payments. Back-charges are in it
-- because guard_payment_net_of_deduction (1186) never lets that part be paid. A Paid payment without a bill applies to the oldest bills first.
-- The requester of a line is the requester of its request. For a bill without a request it is the requester of the purchase, for a claim the claimant.
-- Locks: a list row is locked before its lines change. Additions and recalls of one organisation go one after the other, because both make lines active:
-- payment_list_add_lock comes after the lock of the list row and before the first line. payment_list_lines_active_uq holds the
-- rule that a bill or a claim is active on one list.
-- New internal parts, closed to every role: payment_list_item_facts, payment_list_line_rest, payment_list_lock, payment_list_add_lock, payment_list_may_read,
-- payment_list_log, payment_list_finish, payment_list_source_paid, payment_list_decider_refusal, payment_list_add_sources, payment_list_close_decision.
-- drops: payment_list_create(text,date) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_list_add_from_purchases(uuid,uuid[]) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_list_add_items(uuid,jsonb) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_list_remove(uuid,text) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_list_move(uuid,integer) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_list_set_date(uuid,date) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_list_set_planned_date(uuid,date) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_list_send(uuid,uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_list_recall(uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_list_decide(uuid,text,text) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_list_mark_rest_pay(uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- Test: supabase/tests/3251_payment_list_functions.test.sql. Rollback: rollback/3251_payment_list_functions_down.sql.

-- ── what a line shows ──────────────────────────────────────────────────────────────────────────────
-- One row for each bill and claim of the organisation among the ids. An id of another organisation gives no row.
-- state: live, nothing_open (paid) or not_live (a closed bill or purchase, a claim that is not approved, a claim that a site float pays).
create function public.payment_list_item_facts(p_org uuid, p_bills uuid[], p_claims uuid[])
 returns table (source_kind text, source_id uuid, procurement_id uuid, purchase_code text, title text, number text, party_name text, project_id uuid,
                payment_channel_id uuid, currency text, open_amount numeric, state text, requester_id uuid, request_id uuid, request_number text,
                tax_open boolean, document_date date, urgent boolean, fast_track boolean)
  language sql stable set search_path = public, pg_temp as $$
  with bill as materialized (
    select i.* from public.procurement_invoices i where i.id = any (p_bills) and i.org_id = p_org),                                   -- mut:pl_facts_bill_org
  rest as materialized (
    select o.* from public.payment_list_open_amounts(p_org, array(select distinct b.procurement_id from bill b)) o)
  select 'bill', b.id, b.procurement_id, p.code, p.title, coalesce(b.reference_number, b.vi_number), c.name, p.project_id, p.payment_channel_id,
         b.currency, coalesce(r.open_amount, 0),
         case when r.invoice_id is null or p.status in ('Cancelled', 'Rejected') then 'not_live'                                      -- mut:pl_facts_live
              when r.open_amount <= 0 then 'nothing_open' else 'live' end,                                                            -- mut:pl_facts_nothing
         case when q.id is not null then q.requester_id else p.requested_by_id end, q.id, q.number,                                   -- mut:pl_facts_requester
         coalesce(q.handling = 'fast_track' and q.tax_confirmed_at is null, false), b.invoice_date,
         coalesce(q.handling = 'urgent', false), coalesce(q.handling = 'fast_track', false)
    from bill b
    join public.procurements p on p.id = b.procurement_id
    left join rest r on r.invoice_id = b.id
    left join public.companies c on c.id = p.vendor_id
    left join public.payment_requests q on q.id = b.payment_request_id
  union all
  select 'claim', e.id, null, null, e.title, e.claim_number, f.full_name, e.project_id, null, e.currency, o.open_amount,
         case when e.status not in ('Approved', 'Paid') or e.imprest_float_id is not null then 'not_live'                              -- mut:pl_facts_claim
              when o.open_amount <= 0 then 'nothing_open' else 'live' end,                        -- paid, or covered by the advance
         e.claimant_id, null, null, false, e.submitted_at::date, false, false
    from public.expense_claims e
   cross join lateral (select case when e.status = 'Approved' then e.amount - case when e.advance_id is null then 0                    -- mut:pl_facts_advance
                 else least(e.amount, greatest(coalesce(public.expense_advance_outstanding(e.advance_id), 0), 0)) end else 0 end as open_amount) o
    left join public.profiles f on f.id = e.claimant_id
   where e.id = any (p_claims) and e.org_id = p_org                                                                                   -- mut:pl_facts_claim_org
$$;
revoke all on function public.payment_list_item_facts(uuid, uuid[], uuid[]) from public, anon, authenticated, service_role;

-- What is left to pay of a line: what is open on its bill or claim, and never more than the amount of the decision less what this list paid.
create function public.payment_list_line_rest(p_line public.payment_list_lines, p_open numeric) returns numeric
  language sql immutable set search_path = public, pg_temp as $$
  select greatest(least(p_open, p_line.decided_amount - p_line.paid_amount), 0)                                                       -- mut:pl_rest_decided
$$;
revoke all on function public.payment_list_line_rest(public.payment_list_lines, numeric) from public, anon, authenticated, service_role;

-- ── shared steps ───────────────────────────────────────────────────────────────────────────────────
-- Locks the list and refuses a state that the step does not take. A list of another organisation is a missing list.
create function public.payment_list_lock(p_list_id uuid, p_states text[]) returns public.payment_lists
  language plpgsql volatile set search_path = public, pg_temp as $$
declare v public.payment_lists;
begin
  select * into v from public.payment_lists l where l.id = p_list_id and l.org_id = (select public.auth_org_id()) for update;         -- mut:pl_lock_org
  if v.id is null then raise exception 'payment list not found' using errcode = 'P0002'; end if;
  if not v.status = any (p_states) then                                                                                              -- mut:pl_lock_state
    raise exception 'PR_LIST_STATE: the payment list is %, so this step is not possible', v.status
      using errcode = '23514', detail = jsonb_build_object('status', v.status)::text;
  end if;
  return v;
end $$;
revoke all on function public.payment_list_lock(uuid, text[]) from public, anon, authenticated, service_role;

-- One step of an organisation at a time makes lines active: an addition or a recall. Two lists that take the same bills in another order never wait for each other.
create function public.payment_list_add_lock(p_org uuid) returns void
  language sql volatile set search_path = public, pg_temp as $$
  select pg_advisory_xact_lock(hashtextextended('payment-list-add:' || p_org::text, 0));
$$;
revoke all on function public.payment_list_add_lock(uuid) from public, anon, authenticated, service_role;

-- Whether the caller reads the list: the rule of the policies of payment_lists (3250). The Billing Officer is refused by each function with its reason.
create function public.payment_list_may_read(p_list public.payment_lists) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select coalesce(p_list.org_id = (select public.auth_org_id()) and (select public.is_active_member()) and (select public.actor_may_see_prices_now())
    and (select public.actor_built_in_role()) is distinct from 'operational_manager'                                                  -- mut:pl_read_opm
    and ((select public.auth_role()) in ('Finance', 'Executive', 'Admin') or (select auth.uid()) in (p_list.decider_id, p_list.sender_id)), false)
$$;
revoke all on function public.payment_list_may_read(public.payment_lists) from public, anon, authenticated, service_role;

create function public.payment_list_log(p_org uuid, p_list_id uuid, p_line_id uuid, p_kind text, p_comment text default null, p_data jsonb default '{}'::jsonb) returns void
  language sql volatile set search_path = public, pg_temp as $$
  insert into public.payment_list_events (org_id, list_id, line_id, kind, actor_id, comment, data)
  values (p_org, p_list_id, p_line_id, p_kind, (select auth.uid()), p_comment, p_data);
  update public.payment_lists set updated_at = now() where id = p_list_id;
$$;
revoke all on function public.payment_list_log(uuid, uuid, uuid, text, text, jsonb) from public, anon, authenticated, service_role;

-- Ends each line of a ready list that has nothing left to pay, and the list with its last line.
create function public.payment_list_finish(p_org uuid, p_list_id uuid) returns text
  language plpgsql volatile set search_path = public, pg_temp as $$
declare v_status text;
begin
  update public.payment_list_lines l set active = false
    from public.payment_list_item_facts(p_org,
           array(select x.source_id from public.payment_list_lines x where x.list_id = p_list_id and x.active and x.source_kind = 'bill'),
           array(select x.source_id from public.payment_list_lines x where x.list_id = p_list_id and x.active and x.source_kind = 'claim')) f
   where l.list_id = p_list_id and l.active and l.source_kind = f.source_kind and l.source_id = f.source_id
     and (f.state <> 'live' or public.payment_list_line_rest(l, f.open_amount) <= 0)                                                 -- mut:pl_finish_line
     and exists (select 1 from public.payment_lists p where p.id = p_list_id and p.status = 'ready');
  update public.payment_lists p set status = 'done', updated_at = now()
   where p.id = p_list_id and p.status = 'ready'
     and not exists (select 1 from public.payment_list_lines l where l.list_id = p_list_id and l.active);                             -- mut:pl_finish_open
  if found then perform public.payment_list_log(p_org, p_list_id, null, 'done'); end if;
  select p.status into v_status from public.payment_lists p where p.id = p_list_id;
  return v_status;
end $$;
revoke all on function public.payment_list_finish(uuid, uuid) from public, anon, authenticated, service_role;

-- A payment of a bill or a claim reaches the ready lists that hold it. A payment without a bill applies to the oldest bills of its purchase, so every
-- line of the purchase is read again. The purchase or the claim is locked by its payment, and then the lists in one order.
create function public.payment_list_source_paid() returns trigger
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_list uuid; v_purchase uuid := (to_jsonb(new) ->> 'procurement_id')::uuid;
begin
  for v_list in
    select distinct l.list_id from public.payment_list_lines l join public.payment_lists p on p.id = l.list_id
     where l.org_id = new.org_id and l.active and p.status = 'ready'
       and case when tg_table_name = 'expense_claims' then l.source_kind = 'claim' and l.source_id = new.id
                else l.source_kind = 'bill' and l.source_id in (select i.id from public.procurement_invoices i where i.procurement_id = v_purchase) end
     order by l.list_id
  loop
    perform 1 from public.payment_lists p where p.id = v_list for update;
    perform public.payment_list_finish(new.org_id, v_list);
  end loop;
  return null;
end $$;
revoke all on function public.payment_list_source_paid() from public, anon, authenticated, service_role;
create trigger zzz_payment_list_source_paid after insert or update of status, amount on public.payments                               -- mut:pl_ends_payment
  for each row when (new.status = 'Paid') execute function public.payment_list_source_paid();
create trigger zzz_payment_list_source_paid after update of status on public.expense_claims                                           -- mut:pl_ends_claim
  for each row when (new.status = 'Paid' and old.status is distinct from new.status) execute function public.payment_list_source_paid();

-- Why a person may not decide the list, or null. title names the line that they requested.
create function public.payment_list_decider_refusal(p_org uuid, p_list_id uuid, p_sender uuid, p_decider uuid) returns jsonb
  language plpgsql stable set search_path = public, pg_temp as $$
declare v_title text;
begin
  if p_decider is null or p_decider is not distinct from p_sender then return jsonb_build_object('reason', 'sender'); end if;         -- mut:pl_decider_sender
  if not exists (select 1 from public.profiles p where p.id = p_decider and p.org_id = p_org and p.role in ('Executive', 'Admin')     -- mut:pl_decider_role
                    and not public.is_light_role_key(p.built_in_role))                                                                -- mut:pl_decider_light
     or public.billing_officer_key_held(p_decider)                                                                                    -- mut:pl_decider_billing
     or not coalesce(public.is_active_member(p_decider), false) then                                                                  -- mut:pl_decider_active
    return jsonb_build_object('reason', 'role');
  end if;
  select coalesce(nullif(concat_ws(' · ', f.number, f.title), ''), f.source_id::text) into v_title
    from public.payment_list_lines l
    join public.payment_list_item_facts(p_org,
           array(select x.source_id from public.payment_list_lines x where x.list_id = p_list_id and x.source_kind = 'bill'),
           array(select x.source_id from public.payment_list_lines x where x.list_id = p_list_id and x.source_kind = 'claim')) f
      on f.source_kind = l.source_kind and f.source_id = l.source_id
   where l.list_id = p_list_id and (l.active or l.decision is not null) and f.requester_id = p_decider                                -- mut:pl_decider_requester
   order by l.position limit 1;
  if v_title is not null then return jsonb_build_object('reason', 'requester', 'line', v_title); end if;
  return null;
end $$;
revoke all on function public.payment_list_decider_refusal(uuid, uuid, uuid, uuid) from public, anon, authenticated, service_role;

-- Adds bills and claims in the order of the input. Returns {added, purchases, skipped: [{source_kind, source_id, procurement_id, title, number, reason, list_title}]}.
-- The two functions of the contract take the keys that each answers.
-- A bill that is on another open list stays there and the answer names that list. The exception is a bill of which a part was paid from a decided
-- list: its rest moves to this list, where it needs a new decision.
create function public.payment_list_add_sources(p_org uuid, p_list_id uuid, p_kinds text[], p_ids uuid[]) returns jsonb
  language plpgsql volatile set search_path = public, pg_temp as $$
declare f record; v_other record; v_line uuid; v_pos integer; v_added integer := 0; v_purchases uuid[] := '{}'; v_skipped jsonb := '[]'::jsonb; v_reason text; v_list text;
begin
  if exists (select 1 from unnest(p_kinds, p_ids) s(k, id) where s.k is null or s.k not in ('bill', 'claim') or s.id is null) then
    raise exception 'a line is a bill or a claim with an id' using errcode = '22023';
  end if;
  perform public.payment_list_add_lock(p_org);
  select coalesce(max(l.position), 0) into v_pos from public.payment_list_lines l where l.list_id = p_list_id and (l.active or l.decision is not null);
  if v_pos + cardinality(p_ids) > 1000 then raise exception 'a payment list has at most 1000 lines' using errcode = '22023'; end if;   -- one answer carries a whole list
  for f in
    select s.k, s.id, x.* from unnest(p_kinds, p_ids) with ordinality s(k, id, n)
      left join public.payment_list_item_facts(p_org,
             array(select i.id from unnest(p_kinds, p_ids) i(k, id) where i.k = 'bill'), array(select i.id from unnest(p_kinds, p_ids) i(k, id) where i.k = 'claim')) x
        on x.source_kind = s.k and x.source_id = s.id
     order by s.n
  loop
    if f.source_id is null then raise exception 'bill or claim not found' using errcode = 'P0002'; end if;                            -- mut:pl_add_foreign
    v_reason := case when f.state <> 'live' then f.state end;                                                                         -- mut:pl_add_state
    v_list := null;
    if v_reason is null then
      for attempt in 1..3 loop
        insert into public.payment_list_lines (org_id, list_id, source_kind, source_id, position)
        values (p_org, p_list_id, f.source_kind, f.source_id, v_pos + 1)
        on conflict (org_id, source_kind, source_id) where active do nothing returning id into v_line;
        exit when v_line is not null;
        select l.id, l.list_id, l.decision, l.payment_id, p.title, p.status into v_other
          from public.payment_list_lines l join public.payment_lists p on p.id = l.list_id
         where l.org_id = p_org and l.source_kind = f.source_kind and l.source_id = f.source_id and l.active;
        continue when v_other.id is null;                                                 -- the other line ended meanwhile: try again
        if v_other.status = 'ready' and v_other.decision = 'pay' and v_other.payment_id is not null and v_other.list_id <> p_list_id then   -- mut:pl_add_rest
          perform 1 from public.payment_lists p where p.id = v_other.list_id for update;      -- the lock order of a payment: the list, then its line
          if coalesce(public.payment_request_bill_open_amount(f.source_id), 0) <= 0 then v_reason := 'nothing_open'; exit; end if;   -- paid while this call waited
          update public.payment_list_lines set active = false where id = v_other.id and active;
          perform public.payment_list_log(p_org, v_other.list_id, v_other.id, 'rest_moved', null, jsonb_build_object('moved_to', p_list_id));   -- mut:pl_add_rest_event
          perform public.payment_list_finish(p_org, v_other.list_id);
        else
          exit;
        end if;
      end loop;
      -- The insert may have waited for the payment of this bill or claim on another list, so its state is read again.
      if v_line is not null and not exists (select 1 from public.payment_list_item_facts(p_org, case when f.source_kind = 'bill' then array[f.source_id] end,
                                                                                         case when f.source_kind = 'claim' then array[f.source_id] end) y where y.state = 'live') then
        update public.payment_list_lines set active = false where id = v_line;
        v_line := null; v_reason := 'nothing_open';
      end if;
      if v_line is null and v_reason is null then v_reason := 'on_other_list'; v_list := v_other.title; end if;
    end if;
    if v_reason is null then
      v_pos := v_pos + 1; v_added := v_added + 1; v_purchases := v_purchases || f.procurement_id;
      perform public.payment_list_log(p_org, p_list_id, v_line, 'line_added');
      v_line := null;
    else
      v_skipped := v_skipped || jsonb_build_object('source_kind', f.source_kind, 'source_id', f.source_id, 'procurement_id', f.procurement_id, 'title', f.title,
        'number', f.number, 'reason', v_reason,                                                                                        -- mut:pl_add_number
         'list_title', v_list);
    end if;
  end loop;
  return jsonb_build_object('added', v_added, 'purchases', (select count(distinct u) from unnest(v_purchases) u), 'skipped', v_skipped);
end $$;
revoke all on function public.payment_list_add_sources(uuid, uuid, text[], uuid[]) from public, anon, authenticated, service_role;

-- After a decision: when no line is undecided the list is ready, the sender gets a notice, and a list without a Pay line is done.
create function public.payment_list_close_decision(p_list public.payment_lists) returns text
  language plpgsql volatile set search_path = public, pg_temp as $$
begin
  if exists (select 1 from public.payment_list_lines l where l.list_id = p_list.id and l.active and l.decision is null) then return 'sent'; end if;   -- mut:pl_close_undecided
  update public.payment_lists set status = 'ready', decided_at = now(), updated_at = now() where id = p_list.id;
  perform public.payment_list_log(p_list.org_id, p_list.id, null, 'decided');
  perform public.notify_workflow_user(p_list.org_id, p_list.sender_id, 'A payment list was decided', null, 'info', 'payment_list', p_list.id, p_list.title);
  return public.payment_list_finish(p_list.org_id, p_list.id);
end $$;
revoke all on function public.payment_list_close_decision(public.payment_lists) from public, anon, authenticated, service_role;

-- ── Finance builds the list ────────────────────────────────────────────────────────────────────────
create or replace function public.payment_list_create(p_title text, p_planned_date date default null) returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_org uuid := (select public.auth_org_id()); v_id uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  perform public.payment_request_require_on();
  perform public.payment_request_require_role(array['Finance'], 'makes payment lists');                                             -- mut:pl_create_role
  if coalesce(char_length(btrim(p_title)), 0) not between 1 and 120 then
    raise exception 'a payment list needs a title of 1 to 120 characters' using errcode = '22023';
  end if;
  insert into public.payment_lists (org_id, title, planned_date, created_by) values (v_org, btrim(p_title), p_planned_date, (select auth.uid())) returning id into v_id;
  perform public.payment_list_log(v_org, v_id, null, 'created');
  return v_id;
end $$;

create or replace function public.payment_list_add_from_purchases(p_list_id uuid, p_purchase_ids uuid[]) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_list public.payment_lists; v_ids uuid[]; v_answer jsonb;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  perform public.payment_request_require_on();
  perform public.payment_request_require_role(array['Finance'], 'changes payment lists');                                           -- mut:pl_addp_role
  if coalesce(cardinality(p_purchase_ids), 0) not between 1 and 500 then raise exception 'choose 1 to 500 purchases' using errcode = '22023'; end if;
  v_list := public.payment_list_lock(p_list_id, array['draft', 'recalled']);
  if exists (select 1 from unnest(p_purchase_ids) u(id) where not exists (
               select 1 from public.procurements p where p.id = u.id and p.org_id = v_list.org_id)) then                              -- mut:pl_addp_org
    raise exception 'purchase not found' using errcode = 'P0002';
  end if;
  v_ids := array(select i.id from (select u.id, min(u.n) as n from unnest(p_purchase_ids) with ordinality u(id, n) group by u.id) s
                   join public.procurement_invoices i on i.procurement_id = s.id order by s.n, i.invoice_date nulls last, i.id);
  v_answer := public.payment_list_add_sources(v_list.org_id, v_list.id, array_fill('bill'::text, array[cardinality(v_ids)]), v_ids);
  return v_answer || jsonb_build_object('skipped', coalesce((                                                                         -- mut:pl_addp_keys
    select jsonb_agg(e - 'source_kind' - 'source_id' || jsonb_build_object('invoice_id', e -> 'source_id') order by n) from jsonb_array_elements(v_answer -> 'skipped') with ordinality x(e, n)), '[]'::jsonb));
end $$;

create or replace function public.payment_list_add_items(p_list_id uuid, p_items jsonb) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_list public.payment_lists; v_kinds text[]; v_ids uuid[]; v_answer jsonb;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  perform public.payment_request_require_on();
  perform public.payment_request_require_role(array['Finance'], 'changes payment lists');                                           -- mut:pl_addi_role
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 500 then
    raise exception 'choose 1 to 500 bills or claims' using errcode = '22023';
  end if;
  v_list := public.payment_list_lock(p_list_id, array['draft', 'recalled']);
  select array_agg(e ->> 'source_kind' order by n), array_agg((e ->> 'source_id')::uuid order by n) into v_kinds, v_ids
    from jsonb_array_elements(p_items) with ordinality x(e, n);
  v_answer := public.payment_list_add_sources(v_list.org_id, v_list.id, v_kinds, v_ids) - 'purchases';
  return v_answer || jsonb_build_object('skipped', coalesce((
    select jsonb_agg(e - 'procurement_id' order by n) from jsonb_array_elements(v_answer -> 'skipped') with ordinality x(e, n)), '[]'::jsonb));
end $$;

create or replace function public.payment_list_remove(p_line_id uuid, p_comment text default null) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_list public.payment_lists; v_comment text := nullif(btrim(p_comment), '');
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  perform public.payment_request_require_on();
  perform public.payment_request_require_role(array['Finance'], 'changes payment lists');                                           -- mut:pl_remove_role
  v_list := public.payment_list_lock((select l.list_id from public.payment_list_lines l where l.id = p_line_id), array['draft', 'recalled', 'ready']);
  if char_length(v_comment) > 1000 then raise exception 'a comment has at most 1000 characters' using errcode = '22023'; end if;
  if v_list.status = 'ready' then
    if v_comment is null then raise exception 'PR_COMMENT_REQUIRED: write why the line leaves the list' using errcode = '23514'; end if;   -- mut:pl_remove_comment
    if exists (select 1 from public.payment_list_lines l where l.id = p_line_id and l.active and l.paid_amount > 0) then              -- mut:pl_remove_unpaid
      raise exception 'PR_LIST_STATE: a part of this line is paid, so it stays on the list' using errcode = '23514', detail = '{"status": "paid_in_part"}';
    end if;
  end if;
  update public.payment_list_lines set active = false, decision = null, decided_amount = null where id = p_line_id and active;
  if not found then raise exception 'payment list line not found' using errcode = 'P0002'; end if;
  update public.payment_list_lines l set position = s.n
    from (select x.id, row_number() over (order by x.position, x.created_at, x.id) as n from public.payment_list_lines x where x.list_id = v_list.id and x.active) s
   where l.id = s.id and l.position <> s.n;
  perform public.payment_list_log(v_list.org_id, v_list.id, p_line_id, 'line_removed', v_comment);
  perform public.payment_list_finish(v_list.org_id, v_list.id);                                                                       -- mut:pl_remove_last
end $$;

create or replace function public.payment_list_move(p_line_id uuid, p_position integer) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_list public.payment_lists;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  perform public.payment_request_require_on();
  perform public.payment_request_require_role(array['Finance'], 'changes payment lists');                                           -- mut:pl_move_role
  if p_position is null or p_position < 1 then raise exception 'a position is 1 or higher' using errcode = '22023'; end if;
  v_list := public.payment_list_lock((select l.list_id from public.payment_list_lines l where l.id = p_line_id), array['draft', 'recalled']);
  if not exists (select 1 from public.payment_list_lines l where l.id = p_line_id and l.active) then
    raise exception 'payment list line not found' using errcode = 'P0002';
  end if;
  -- The other lines keep their order. A position after the last line is the last place.
  update public.payment_list_lines l set position = s.n
    from (select o.id, case when o.id = p_line_id then least(p_position, count(*) over ())
                            else o.n + case when o.n >= p_position then 1 else 0 end end as n                                         -- mut:pl_move_shift
            from (select x.id, row_number() over (partition by x.id = p_line_id order by x.position, x.created_at, x.id) as n
                    from public.payment_list_lines x where x.list_id = v_list.id and x.active) o) s
   where l.id = s.id and l.position <> s.n;
  perform public.payment_list_log(v_list.org_id, v_list.id, p_line_id, 'line_moved', null, jsonb_build_object('position', p_position));
end $$;

create or replace function public.payment_list_set_date(p_line_id uuid, p_planned_date date) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_list public.payment_lists;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  perform public.payment_request_require_on();
  perform public.payment_request_require_role(array['Finance'], 'changes payment lists');                                           -- mut:pl_date_role
  v_list := public.payment_list_lock((select l.list_id from public.payment_list_lines l where l.id = p_line_id), array['draft', 'recalled']);
  update public.payment_list_lines set planned_date = p_planned_date where id = p_line_id and active;
  if not found then raise exception 'payment list line not found' using errcode = 'P0002'; end if;
  perform public.payment_list_log(v_list.org_id, v_list.id, p_line_id, 'line_dated', null, jsonb_build_object('planned_date', p_planned_date));
end $$;

create or replace function public.payment_list_set_planned_date(p_list_id uuid, p_planned_date date) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_list public.payment_lists;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  perform public.payment_request_require_on();
  if (select public.auth_role()) is distinct from 'Finance' then raise exception 'only Finance changes a payment list' using errcode = '42501'; end if;   -- mut:pl_plan_role
  perform public.payment_request_refuse_billing_officer('changes payment lists');                                       -- mut:pl_plan_billing
  v_list := public.payment_list_lock(p_list_id, array['draft', 'recalled']);                                                          -- mut:pl_plan_state
  update public.payment_lists set planned_date = p_planned_date where id = v_list.id;
  perform public.payment_list_log(v_list.org_id, v_list.id, null, 'date_set', null, jsonb_build_object('planned_date', p_planned_date));
end $$;

-- ── send and recall ────────────────────────────────────────────────────────────────────────────────
create or replace function public.payment_list_send(p_list_id uuid, p_decider_id uuid) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_list public.payment_lists; v_why jsonb; v_uid uuid := (select auth.uid());
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  perform public.payment_request_require_on();
  perform public.payment_request_require_role(array['Finance'], 'sends payment lists');                                             -- mut:pl_send_role
  v_list := public.payment_list_lock(p_list_id, array['draft', 'recalled']);
  if not exists (select 1 from public.payment_list_lines l where l.list_id = v_list.id and l.active) then                             -- mut:pl_send_empty
    raise exception 'PR_LIST_EMPTY: the payment list has no line' using errcode = '23514';
  end if;
  v_why := public.payment_list_decider_refusal(v_list.org_id, v_list.id, v_uid, p_decider_id);
  if v_why is not null then                                                                                                          -- mut:pl_send_decider
    raise exception 'PR_LIST_DECIDER: this person may not decide the payment list' using errcode = '42501', detail = v_why::text;
  end if;
  update public.payment_lists set status = 'sent', sender_id = v_uid, decider_id = p_decider_id, sent_at = now(), decided_at = null, updated_at = now() where id = v_list.id;
  perform public.payment_list_log(v_list.org_id, v_list.id, null, 'sent', null, jsonb_build_object('decider_id', p_decider_id));
  perform public.notify_workflow_user(v_list.org_id, p_decider_id, 'A payment list waits for your decision', null, 'info', 'payment_list', v_list.id, v_list.title);
  return jsonb_build_object('list_id', v_list.id, 'status', 'sent');
end $$;

-- A recall clears the decisions that were given so far, because another person may decide the next time. A Not now line comes back, except when its
-- bill went on another list meanwhile: then it stays off this list.
create or replace function public.payment_list_recall(p_list_id uuid) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_list public.payment_lists; l record;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  perform public.payment_request_require_on();
  perform public.payment_request_require_role(array['Finance'], 'recalls payment lists');                                           -- mut:pl_recall_role
  v_list := public.payment_list_lock(p_list_id, array['sent']);                                                                       -- mut:pl_recall_state
  perform public.payment_list_add_lock(v_list.org_id);                                                                                -- mut:pl_recall_lock
  for l in select x.id, x.active from public.payment_list_lines x where x.list_id = v_list.id and x.decision is not null order by x.position loop
    update public.payment_list_lines set decision = null, decided_amount = null, comment = null where id = l.id;
    if not l.active then
      begin
        update public.payment_list_lines set active = true where id = l.id;
      exception when unique_violation then
        perform public.payment_list_log(v_list.org_id, v_list.id, l.id, 'line_removed');
      end;
    end if;
  end loop;
  update public.payment_lists set status = 'recalled', updated_at = now() where id = v_list.id;
  perform public.payment_list_log(v_list.org_id, v_list.id, null, 'recalled');
  perform public.notify_workflow_user(v_list.org_id, v_list.decider_id, 'A payment list was recalled', null, 'info', 'payment_list', v_list.id, v_list.title);
  return jsonb_build_object('list_id', v_list.id, 'status', 'recalled');
end $$;

-- ── the decider decides ────────────────────────────────────────────────────────────────────────────
create or replace function public.payment_list_decide(p_line_id uuid, p_decision text, p_comment text default null) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_list public.payment_lists; v_line public.payment_list_lines; v_why jsonb; v_uid uuid := (select auth.uid()); v_status text; v_comment text := nullif(btrim(p_comment), ''); v_amount numeric;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  perform public.payment_request_require_on();
  if p_decision is null or p_decision not in ('pay', 'not_now') then raise exception 'a decision is pay or not_now' using errcode = '22023'; end if;
  if char_length(v_comment) > 1000 then raise exception 'a comment has at most 1000 characters' using errcode = '22023'; end if;
  v_list := public.payment_list_lock((select l.list_id from public.payment_list_lines l where l.id = p_line_id),
                                     array['draft', 'recalled', 'sent', 'ready', 'done']);
  if not public.payment_list_may_read(v_list) then raise exception 'payment list line not found' using errcode = 'P0002'; end if;     -- mut:pl_decide_reader
  v_why := case when v_uid is distinct from v_list.decider_id then jsonb_build_object('reason', 'other_person')                       -- mut:pl_decide_person
                else public.payment_list_decider_refusal(v_list.org_id, v_list.id, v_list.sender_id, v_uid) end;                      -- mut:pl_decide_again
  if v_why is not null then
    raise exception 'PR_LIST_DECIDER: this person may not decide the payment list' using errcode = '42501', detail = v_why::text;
  end if;
  v_list := public.payment_list_lock(v_list.id, array['sent']);                                                                       -- mut:pl_decide_state
  select * into v_line from public.payment_list_lines l where l.id = p_line_id and (l.active or l.decision is not null);
  if v_line.id is null then raise exception 'payment list line not found' using errcode = 'P0002'; end if;
  select f.open_amount into v_amount from public.payment_list_item_facts(v_list.org_id,
    case when v_line.source_kind = 'bill' then array[v_line.source_id] end, case when v_line.source_kind = 'claim' then array[v_line.source_id] end) f;
  begin
    update public.payment_list_lines set decision = p_decision, decided_amount = v_amount, comment = v_comment, active = (p_decision = 'pay') where id = v_line.id;   -- mut:pl_decide_not_now
  exception when unique_violation then
    raise exception 'PR_LIST_STATE: the bill or claim is on another list now' using errcode = '23514', detail = '{"status": "on_other_list"}';
  end;
  perform public.payment_list_log(v_list.org_id, v_list.id, v_line.id, 'line_decided', v_comment,
    jsonb_build_object('decision', p_decision, 'amount', v_amount));
  v_status := public.payment_list_close_decision(v_list);
  return jsonb_build_object('line_id', v_line.id, 'list_id', v_list.id, 'status', v_status,
    'undecided', (select count(*) from public.payment_list_lines l where l.list_id = v_list.id and l.active and l.decision is null));
end $$;

create or replace function public.payment_list_mark_rest_pay(p_list_id uuid) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_list public.payment_lists; v_why jsonb; v_uid uuid := (select auth.uid()); v_status text; v_marked integer;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  perform public.payment_request_require_on();
  v_list := public.payment_list_lock(p_list_id, array['draft', 'recalled', 'sent', 'ready', 'done']);
  if not public.payment_list_may_read(v_list) then raise exception 'payment list not found' using errcode = 'P0002'; end if;          -- mut:pl_rest_reader
  v_why := case when v_uid is distinct from v_list.decider_id then jsonb_build_object('reason', 'other_person')                       -- mut:pl_rest_person
                else public.payment_list_decider_refusal(v_list.org_id, v_list.id, v_list.sender_id, v_uid) end;                      -- mut:pl_rest_again
  if v_why is not null then
    raise exception 'PR_LIST_DECIDER: this person may not decide the payment list' using errcode = '42501', detail = v_why::text;
  end if;
  v_list := public.payment_list_lock(v_list.id, array['sent']);                                                                       -- mut:pl_rest_state
  with fact as materialized (
    select l.id, f.open_amount from public.payment_list_lines l
      join public.payment_list_item_facts(v_list.org_id,
             array(select b.source_id from public.payment_list_lines b where b.list_id = v_list.id and b.active and b.decision is null and b.source_kind = 'bill'),
             array(select c.source_id from public.payment_list_lines c where c.list_id = v_list.id and c.active and c.decision is null and c.source_kind = 'claim')) f
        on f.source_kind = l.source_kind and f.source_id = l.source_id
     where l.list_id = v_list.id and l.active and l.decision is null),                                                                -- mut:pl_rest_empty_only
  marked as (
    update public.payment_list_lines l set decision = 'pay', decided_amount = f.open_amount from fact f where l.id = f.id returning l.id, l.decided_amount)
  insert into public.payment_list_events (org_id, list_id, line_id, kind, actor_id, data)                                            -- each line has its own decision, as in payment_list_decide
  select v_list.org_id, v_list.id, m.id, 'line_decided', v_uid, jsonb_build_object('decision', 'pay', 'amount', m.decided_amount) from marked m;   -- mut:pl_rest_event
  get diagnostics v_marked = row_count;
  perform public.payment_list_log(v_list.org_id, v_list.id, null, 'rest_marked_pay', null, jsonb_build_object('marked', v_marked));   -- mut:pl_rest_mark
  v_status := public.payment_list_close_decision(v_list);
  return jsonb_build_object('list_id', v_list.id, 'status', v_status, 'marked', v_marked);
end $$;
