-- 3280_claim_line_purchase.sql — a line of an expense claim can name the purchase that it paid, and daily profit counts that spending once.
-- The link is optional. It follows the line: who may write the line may write the link, in the same states of the claim. No new right.
--   The Operational Manager links only a purchase that they may write: a project that they manage (2952).
--   The purchase is one of the same organisation and of the project of the claim, and the writer can read it. A wrong one is refused in words.
--   The project of a claim stays while a line names a purchase. The change is refused, so no link is lost without notice.
--   A purchase that a line names cannot be deleted (foreign key), and it stays on its project: its cost would leave the project of the claim.
-- The daily profit rule of such a line is dp_lines_paid_by_purchase (3290).
-- Test: supabase/tests/3280_claim_line_purchase.test.sql. Rollback: rollback/3280_claim_line_purchase_down.sql.

alter table public.expense_claim_lines add column procurement_id uuid,
  add constraint expense_claim_lines_procurement_fk foreign key (org_id, procurement_id) references public.procurements (org_id, id);
create index expense_claim_lines_procurement_idx on public.expense_claim_lines (org_id, procurement_id) where procurement_id is not null;
comment on column public.expense_claim_lines.procurement_id is 'The purchase that this line paid. Daily profit then counts the spending once. Null: the line paid no purchase of the app.';
grant insert (procurement_id), update (procurement_id) on public.expense_claim_lines to authenticated;

-- The line is now keyed to a purchase, so it carries the two rules of every such table (2952): the Operational Manager links only a purchase
-- that they may write, and no write reaches an overhead purchase that they cannot read. A line without a purchase passes both.
create policy opm_writes_managed_insert on public.expense_claim_lines as restrictive for insert to authenticated
  with check ((select public.actor_built_in_role()) is distinct from 'operational_manager' or public.actor_writes_procurement(expense_claim_lines.procurement_id));
create policy opm_writes_managed_update on public.expense_claim_lines as restrictive for update to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager' or public.actor_writes_procurement(expense_claim_lines.procurement_id))
  with check ((select public.actor_built_in_role()) is distinct from 'operational_manager' or public.actor_writes_procurement(expense_claim_lines.procurement_id));
create policy opm_writes_managed_delete on public.expense_claim_lines as restrictive for delete to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager' or public.actor_writes_procurement(expense_claim_lines.procurement_id));
create trigger zz_opm_spend_guard before insert or update or delete on public.expense_claim_lines for each row execute function public.opm_spend_write_guard();

-- ── the guards ──────────────────────────────────────────────────────────────────────────────────────
-- Runs as the writer, after the organisation is stamped. The masked view gives the rows that the writer can read, also when prices are hidden.
create function public.check_expense_line_purchase() returns trigger
  language plpgsql set search_path = public, pg_temp as $$
declare v_found boolean; v_purchase_project uuid; v_claim_project uuid;
begin
  if new.procurement_id is null or (tg_op = 'UPDATE' and new.procurement_id is not distinct from old.procurement_id and new.claim_id = old.claim_id) then
    return new;
  end if;
  select c.project_id into v_claim_project from public.expense_claims c where c.id = new.claim_id and c.org_id = new.org_id;
  -- A claim that is hidden from the writer: the write rule of the table refuses the line.
  if not found then return new; end if;
  if public.actor_bypasses_rls() then
    select true, p.project_id into v_found, v_purchase_project from public.procurements p where p.id = new.procurement_id and p.org_id = new.org_id;
  else
    select true, p.project_id into v_found, v_purchase_project from public.procurements_masked p where p.id = new.procurement_id and p.org_id = new.org_id;  -- mut:clp_read
  end if;
  if v_found is not true then
    raise exception 'EXPL_PURCHASE_NOT_FOUND: this purchase does not exist, or you cannot open it' using errcode = '23514';
  end if;
  if v_claim_project is null or v_purchase_project is distinct from v_claim_project then  -- mut:clp_project
    raise exception 'EXPL_PURCHASE_PROJECT: choose a purchase of the project of this claim' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.check_expense_line_purchase() from public, anon, authenticated;
create trigger expense_claim_lines_zz_check_purchase before insert or update of procurement_id, claim_id on public.expense_claim_lines
  for each row execute function public.check_expense_line_purchase();

-- The edit of a line locks its claim (lock_expense_claim_line_edit), so a new link and a change of the project wait for each other.
create function public.check_expense_claim_project_purchases() returns trigger
  language plpgsql set search_path = public, pg_temp as $$
begin
  if new.project_id is distinct from old.project_id
     and exists (select 1 from public.expense_claim_lines l where l.claim_id = new.id and l.org_id = new.org_id and l.procurement_id is not null) then  -- mut:clp_claim_project
    raise exception 'EXPL_CLAIM_PROJECT: a line of this claim names a purchase of the current project; remove the purchase from the line before you change the project' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.check_expense_claim_project_purchases() from public, anon, authenticated;
create trigger expense_claims_zz_zcheck_purchases before update of project_id on public.expense_claims
  for each row execute function public.check_expense_claim_project_purchases();

-- Definer: the person who moves the purchase may not read the claim of another person. The refusal names no claim.
create function public.check_purchase_project_claim_lines() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.project_id is distinct from old.project_id
     and exists (select 1 from public.expense_claim_lines l where l.org_id = old.org_id and l.procurement_id = old.id) then  -- mut:clp_purchase_project
    raise exception 'EXPL_PURCHASE_MOVE: an expense claim names this purchase; remove the purchase from the claim before you change the project' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.check_purchase_project_claim_lines() from public, anon, authenticated;
create trigger procurements_aa_check_claim_lines before update of project_id on public.procurements
  for each row execute function public.check_purchase_project_claim_lines();

-- ── the capture function takes the optional purchase of the first line ──────────────────────────────
-- drops: create_expense_capture(uuid,uuid,jsonb,jsonb) | "or (p_first_line - array['expenseDate','expenseType','description','amount']) <> '{}'::jsonb" | the same line, with the purchase of the first line
-- drops: create_expense_capture(uuid,uuid,jsonb,jsonb) | "or jsonb_typeof(p_first_line->'amount') <> 'number' then" | the same line, with the purchase of the first line
-- drops: create_expense_capture(uuid,uuid,jsonb,jsonb) | "or v_line.amount is distinct from v_line_amount then" | the same line, with the purchase of the first line
-- drops: create_expense_capture(uuid,uuid,jsonb,jsonb) | "insert into public.expense_claim_lines (id, claim_id, expense_date, expense_type, description, amount)" | the same line, with the purchase of the first line
-- drops: create_expense_capture(uuid,uuid,jsonb,jsonb) | "values (p_line_id, p_claim_id, v_line_date, v_line_type, v_line_description, v_line_amount);" | the same line, with the purchase of the first line
-- drops: create_expense_capture(uuid,uuid,jsonb,jsonb) | "if v_claim.org_id is distinct from public.auth_org_id()" | the same test, with the caller read once per statement.
-- drops: create_expense_capture(uuid,uuid,jsonb,jsonb) | "or v_claim.claimant_id is distinct from auth.uid()" | the same test, with the caller read once per statement.
create or replace function public.create_expense_capture(
  p_claim_id uuid,
  p_line_id uuid,
  p_header jsonb,
  p_first_line jsonb default null
) returns uuid
  language plpgsql
  security invoker
  set search_path = public, pg_temp
as $$
declare
  v_org_id uuid;
  v_title text;
  v_purpose text;
  v_project_id uuid;
  v_budget_category public.budget_category;
  v_advance_id uuid;
  v_line_date date;
  v_line_type public.expense_type;
  v_line_description text;
  v_line_amount numeric;
  v_line_purchase uuid;
  v_claim public.expense_claims%rowtype;
  v_line public.expense_claim_lines%rowtype;
  v_inserted integer;
begin
  if auth.uid() is null or public.auth_org_id() is null or not public.is_active_member() then
    raise exception 'active organization membership is required' using errcode = '42501';
  end if;
  if p_claim_id is null then
    raise exception 'stable claim ID is required' using errcode = '22023';
  end if;
  if p_header is null or jsonb_typeof(p_header) <> 'object'
     or (p_header - array['title','purpose','projectId','budgetCategory','advanceId']) <> '{}'::jsonb
     or not (p_header ? 'title')
     or jsonb_typeof(p_header->'title') <> 'string' then
    raise exception 'claim header keys are invalid' using errcode = '22023';
  end if;

  v_title := btrim(p_header->>'title');
  if v_title = '' then
    raise exception 'claim title is required' using errcode = '22023';
  end if;
  if p_header ? 'purpose' and jsonb_typeof(p_header->'purpose') not in ('string','null') then
    raise exception 'claim purpose must be text or null' using errcode = '22023';
  end if;
  v_purpose := nullif(btrim(p_header->>'purpose'), '');

  if p_header ? 'projectId' and jsonb_typeof(p_header->'projectId') not in ('string','null') then
    raise exception 'claim project ID must be text or null' using errcode = '22023';
  end if;
  v_project_id := nullif(p_header->>'projectId', '')::uuid;
  if p_header ? 'budgetCategory' and jsonb_typeof(p_header->'budgetCategory') not in ('string','null') then
    raise exception 'claim budget category must be text or null' using errcode = '22023';
  end if;
  v_budget_category := nullif(p_header->>'budgetCategory', '')::public.budget_category;
  if p_header ? 'advanceId' and jsonb_typeof(p_header->'advanceId') not in ('string','null') then
    raise exception 'claim advance ID must be text or null' using errcode = '22023';
  end if;
  v_advance_id := nullif(p_header->>'advanceId', '')::uuid;

  if p_first_line is null or jsonb_typeof(p_first_line) = 'null' then
    if p_line_id is not null then
      raise exception 'line ID must be null when no first line is supplied' using errcode = '22023';
    end if;
  else
    if p_line_id is null or jsonb_typeof(p_first_line) <> 'object'
       or (p_first_line - array['expenseDate','expenseType','description','amount','procurementId']) <> '{}'::jsonb
       or not (p_first_line ?& array['expenseDate','expenseType','description','amount'])
       or jsonb_typeof(p_first_line->'expenseDate') <> 'string'
       or jsonb_typeof(p_first_line->'expenseType') <> 'string'
       or jsonb_typeof(p_first_line->'description') <> 'string'
       or jsonb_typeof(p_first_line->'amount') <> 'number'
       or coalesce(jsonb_typeof(p_first_line->'procurementId'), 'null') not in ('string','null') then
      raise exception 'first expense line keys are invalid' using errcode = '22023';
    end if;
    v_line_date := (p_first_line->>'expenseDate')::date;
    v_line_type := (p_first_line->>'expenseType')::public.expense_type;
    v_line_description := p_first_line->>'description';
    v_line_amount := (p_first_line->>'amount')::numeric;
    v_line_purchase := nullif(p_first_line->>'procurementId', '')::uuid;
    if v_line_amount <> round(v_line_amount, 2) then
      raise exception 'expense amount must have at most two decimal places' using errcode = '22023';
    end if;
  end if;

  -- Serializes replay of one stable claim ID. A foreign collision remains hidden by RLS and is refused below.
  perform pg_advisory_xact_lock(hashtextextended('expense-capture:' || p_claim_id::text, 0));
  select * into v_claim from public.expense_claims where id = p_claim_id for update;
  if found then
    if v_claim.org_id is distinct from (select public.auth_org_id())
       or v_claim.claimant_id is distinct from (select auth.uid())
       or v_claim.kind is distinct from 'claim'::public.expense_kind
       or v_claim.status is distinct from 'Draft'::public.expense_claim_status then
      raise exception 'saved claim intent cannot be reused' using errcode = '42501';
    end if;
    if v_claim.title is distinct from v_title
       or v_claim.purpose is distinct from v_purpose
       or v_claim.project_id is distinct from v_project_id
       or v_claim.budget_category is distinct from v_budget_category
       or v_claim.advance_id is distinct from v_advance_id then
      raise exception 'saved claim intent conflicts with this retry' using errcode = '55000';
    end if;

    if p_first_line is null or jsonb_typeof(p_first_line) = 'null' then
      if exists (select 1 from public.expense_claim_lines where claim_id = p_claim_id) then
        raise exception 'saved claim intent conflicts with this retry' using errcode = '55000';
      end if;
    else
      select * into v_line from public.expense_claim_lines where id = p_line_id for update;
      if found then
        if v_line.claim_id is distinct from p_claim_id
           or v_line.expense_date is distinct from v_line_date
           or v_line.expense_type is distinct from v_line_type
           or v_line.description is distinct from v_line_description
           or v_line.amount is distinct from v_line_amount
           or v_line.procurement_id is distinct from v_line_purchase then  -- mut:clp_replay
          raise exception 'saved line intent conflicts with this retry' using errcode = '55000';
        end if;
      else
        if exists (select 1 from public.expense_claim_lines where claim_id = p_claim_id) then
          raise exception 'saved line intent conflicts with this retry' using errcode = '55000';
        end if;
        raise exception 'saved claim intent conflicts with this retry' using errcode = '55000';
      end if;
    end if;
    return p_claim_id;
  end if;

  insert into public.expense_claims (id, kind, title, purpose, project_id, budget_category, advance_id)
  values (p_claim_id, 'claim', v_title, v_purpose, v_project_id, v_budget_category, v_advance_id)
  on conflict (id) do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted <> 1 then
    raise exception 'saved claim intent cannot be reused' using errcode = '42501';
  end if;

  if p_first_line is not null then
    insert into public.expense_claim_lines (id, claim_id, expense_date, expense_type, description, amount, procurement_id)
    values (p_line_id, p_claim_id, v_line_date, v_line_type, v_line_description, v_line_amount, v_line_purchase);
  end if;
  return p_claim_id;
end;
$$;

revoke all on function public.create_expense_capture(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.create_expense_capture(uuid, uuid, jsonb, jsonb) to authenticated;
