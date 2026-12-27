#!/usr/bin/env node
/**
 * Guard: no NEW SQL function that replaces a list without a stale check (#3797, REQ-03).
 *
 * A function that deletes the rows of a parent and inserts the saved list writes the WHOLE list. Two people who opened the list
 * before either saved then lose each other's lines: the later save deletes what the earlier one added. The functions that
 * already refuse an older copy (STK_STALE, DSR_STALE, TTPL_CONFLICT, PRG_STALE, ...) raise a `FAMILY_STALE` / `FAMILY_CONFLICT` /
 * `FAMILY_CHANGED` refusal under a lock, from a version or from the rows the caller opened.
 *
 * Scope: the newest `create [or replace] function` of each public function in `supabase/migrations`, after later `drop function`s.
 * Offender (key = `name(argument types)`): the body has a `delete from T` and an `insert into T` of the same table T, and none of
 *   - a refusal code `FAMILY_STALE`, `FAMILY_CONFLICT` or `FAMILY_CHANGED` (`raise exception 'XXX_STALE: ...'`),
 *   - a parameter named `p_expected...` (the rows or the version the caller opened),
 *   - a function name that ends in `_if_unchanged`.
 *
 * Known ceilings: textual, like check-restated-functions (dynamic SQL is invisible); a delete and an insert of the same table in one
 * body counts even when they do not belong to one list (the allowlist then states why); a refusal code anywhere in the body counts as
 * the check.
 *
 * Every present offender is in ALLOWLIST with a reason, grouped by reason. A NEW offender fails; a STALE entry (the function was
 * dropped, fixed or gained a check) fails too, so the allowlist shrinks as the open items close.
 *
 * Run: node scripts/check-replaced-lists.mjs [--self-test]
 */
import { readMigrations, parseDefinitions, normaliseArgs, blankComments } from './check-restated-functions.mjs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const STALE_CODE = /['"][A-Z][A-Z0-9]{1,5}_(?:STALE|CONFLICT|CHANGED)\b/;
const EXPECTED_PARAM = /\bp_expected\w*/i;

/** The newest definition of each public function after the later drops: Map key -> { name, args, body, file }. */
export function currentFunctions(migrations) {
  const heads = new Map();
  for (const m of migrations) {
    const { definitions } = parseDefinitions(m.sql);
    // A drop that comes before a create in one file removes the old definition; one that follows removes the new one.
    const text = blankComments(m.sql);
    const events = [];
    for (const d of definitions) events.push({ at: text.search(new RegExp(`function\\s+(?:public\\.)?"?${d.name}"?\\s*\\(`, 'i')), d });
    for (const x of text.matchAll(/drop\s+function\s+(?:if\s+exists\s+)?(?:public\.)?"?([a-z0-9_]+)"?\s*\(([^)]*)\)/gi)) events.push({ at: x.index, drop: `${x[1].toLowerCase()}(${normaliseArgs(x[2])})` });
    events.sort((a, b) => a.at - b.at);
    for (const e of events) {
      if (e.drop) heads.delete(e.drop);
      else heads.set(`${e.d.name}(${e.d.args})`, { ...e.d, file: m.name });
    }
  }
  return heads;
}

/** Offender keys among the functions: they delete and insert the same table and carry no stale check. */
export function findOffenders(heads) {
  const out = [];
  for (const [key, d] of heads) {
    const deletes = [...d.body.matchAll(/delete\s+from\s+(?:public\.)?"?([a-z0-9_]+)"?/gi)].map((x) => x[1].toLowerCase());
    const inserts = new Set([...d.body.matchAll(/insert\s+into\s+(?:public\.)?"?([a-z0-9_]+)"?/gi)].map((x) => x[1].toLowerCase()));
    if (!deletes.some((t) => inserts.has(t))) continue;
    if (STALE_CODE.test(d.body) || EXPECTED_PARAM.test(d.body) || /_if_unchanged$/.test(d.name)) continue;
    out.push(key);
  }
  return out.sort();
}

/** Returns { fresh, stale } given offender keys and the allowlist keys. */
export function compare(offenders, allowKeys) {
  const allow = new Set(allowKeys);
  const found = new Set(offenders);
  return { fresh: offenders.filter((k) => !allow.has(k)), stale: [...allow].filter((k) => !found.has(k)) };
}

/** Reason -> the functions it covers (`name(argument types)`). */
const GROUPS = {
  'pending #3798: a money list that needs the same check (another worker owns it); remove each entry when its function refuses an older copy': [
    'set_subcontract_po_lines(uuid,jsonb)', 'prepare_work_order_acceptance(uuid,date,boolean,jsonb,uuid,text,uuid)', 'record_bill_match_lines(uuid,jsonb)',
    'record_receipt_match_lines(uuid,jsonb)', 'save_journal_draft(uuid,public.journal_kind,date,text,jsonb)', 'set_shared_cost_split(uuid,jsonb)',
  ],
  'the other system owns the rows (ERP, Odoo): the function mirrors a feed, a snapshot or a link, and no person edits the list': [
    'admin_change_domain_ownership(uuid,text,text,text,uuid)', 'apply_odoo_ledger_page(uuid,jsonb,text)', 'mark_erp_purchase_documents(jsonb,text,boolean)',
    'mark_odoo_ledger_census_seen(uuid,timestamptz,text[])', 'mark_odoo_revenue_census_seen(uuid,text,timestamptz,text[])',
    'mark_odoo_stock_cost_census_seen(uuid,timestamptz,text[])', 'om_material_import(text,integer,jsonb,boolean)', 'open_erp_statement_report_batch(uuid,uuid,jsonb)',
    'operator_set_domain_ownership(uuid,text,text,text)', 'publish_erp_financial_statements(uuid,uuid,uuid)',
    'record_odoo_ledger_check(uuid,timestamptz,jsonb,text,text,integer,text)', 'record_odoo_stock_cost_check(uuid,timestamptz,jsonb,text,text,integer,integer)',
    'recover_external_connect_trap(uuid,text,boolean,boolean,uuid)', 'replace_connect_proposals(uuid,text,uuid,text,jsonb,boolean)',
    'replace_erp_account_chart(uuid,text,jsonb)', 'replace_erp_cost_centre_mirror(uuid,text,jsonb)', 'replace_erp_gl_voucher_rows(uuid,text,text,text,jsonb,text[])',
    'replace_erp_ple_voucher_rows(uuid,text,text,text,jsonb,text[])', 'replace_erp_snapshot(text,uuid,jsonb)', 'sync_erpnext_payment_inflight_bills()',
  ],
  'a counter, a log or a derived row that the database rewrites itself: no person opened a list': [
    'attendance_generate_timesheet(uuid,date)', 'cus_adjust_plan_line(uuid,uuid,numeric,text)', 'cus_generate_plan(uuid)', 'mrq_sync_step_notifications(uuid)',
    'qcr_evaluate_items(uuid[])', 'rate_limit_hit(text,int,int)', 'record_changes_write()', 'scheduled_report_tick()', 'set_stock_issue_cost_date(date)',
  ],
  'one key, one row or one link per call: the person opened a single value, and the later save replaces that key': [
    'admin_move_credit_allocation(uuid,uuid,numeric)', 'map_order_stock(uuid,uuid)', 'mrq_set_step_pin(uuid,integer,uuid)', 'set_billing_plan_month_target(date,numeric)',
    'set_boq_item_area_rate(uuid,uuid,numeric)', 'set_certificate_backcharge(uuid,uuid,boolean)', 'set_certificate_deselection(uuid,date,uuid,uuid,boolean,text)',
    'set_stock_reorder_level(uuid,uuid,numeric,numeric)', 'set_stock_warehouse_keeper(uuid,uuid,boolean)', 'wo_revenue_plan_set_month(uuid,date,numeric,boolean)',
  ],
  'already refuses a changed row or goes through a conditional function: save_timesheet_week refuses a changed entry (40001, "timesheet entry changed; reload the week"), set_task_template is written through set_task_template_if_unchanged': [
    'save_timesheet_week(uuid,date,jsonb,uuid[])', 'set_task_template(uuid,jsonb)',
  ],
  'replaces a list on an explicit "load template" action: the person asks for the replacement, no opened copy exists': [
    'load_billing_step_template_onto_claim(uuid,uuid)', 'load_billing_step_template_onto_project(uuid,uuid)',
  ],
  'called only by dsr_save_draft, which refuses an older report (DSR_STALE) before it replaces the lines': [
    'dsr_replace_lines(public.daily_site_reports,jsonb)',
  ],
  'OPEN, not money: a list that one person maintains and saves whole, so the later save wins today; each needs its own opened copy, listed in the #3797 report': [
    'load_billing_step_template_onto_claim(uuid,uuid)', 'load_billing_step_template_onto_project(uuid,uuid)', 'mrq_save_draft(uuid,jsonb,jsonb,uuid)', 'mrq_set_chain(jsonb)',
    'prepare_subcontract_acceptance(uuid,date,jsonb,uuid,text,uuid)', 'qcr_update_draft(uuid,jsonb,text)', 'save_billing_step_template(uuid,text,jsonb)',
    'save_budget_distribution(uuid,text,jsonb,jsonb,jsonb,jsonb)', 'save_equipment_plan(uuid,uuid,date,jsonb)', 
    'set_billing_stage_template(uuid,jsonb)', 'set_closeout_checklist(jsonb)', 'set_document_category_roles(uuid,public.user_role[])',
    'set_site_checkpoint_list(jsonb)',  'set_work_order_plan(uuid,uuid,jsonb)',
  ],
};
export const ALLOWLIST = Object.fromEntries(Object.entries(GROUPS).flatMap(([reason, keys]) => keys.map((k) => [k, reason])));

function selfTest() {
  const fails = [];
  const run = (sqls) => findOffenders(currentFunctions(sqls.map((sql, i) => ({ name: `${i}.sql`, sql }))));
  const fn = (name, args, body) => `create or replace function public.${name}(${args}) returns void language plpgsql as $f$ begin ${body} end; $f$;`;
  const replace = 'delete from public.things where parent = p_parent; insert into public.things (parent) select p_parent;';
  const cases = [
    ['a function that replaces a list', [fn('save_things', 'p_parent uuid', replace)], 'save_things(uuid)'],
    ['a refusal of an older copy', [fn('save_things', 'p_parent uuid', `${replace} raise exception 'THG_STALE: changed' using errcode = '40001';`)], ''],
    ['a conflict refusal', [fn('save_things', 'p_parent uuid', `${replace} raise exception 'THG_CONFLICT: changed';`)], ''],
    ['an opened copy as a parameter', [fn('save_things', 'p_parent uuid, p_expected_rows jsonb default null', `${replace} if p_expected_rows is not null then null; end if;`)], ''],
    ['a conditional function', [fn('save_things_if_unchanged', 'p_parent uuid', replace)], ''],
    ['a delete and an insert of different tables', [fn('move_things', 'p_parent uuid', 'delete from public.a where x = 1; insert into public.b (x) values (1);')], ''],
    ['a later definition that adds the check', [fn('save_things', 'p_parent uuid', replace), fn('save_things', 'p_parent uuid', `${replace} raise exception 'THG_STALE: x';`)], ''],
    ['a later drop', [fn('save_things', 'p_parent uuid', replace), 'drop function if exists public.save_things(uuid);'], ''],
    ['a comment that names a refusal', [fn('save_things', 'p_parent uuid', `-- raise exception 'THG_STALE: x'\n${replace}`)], 'save_things(uuid)'],
  ];
  for (const [name, sqls, want] of cases) { const got = run(sqls).join(); if (got !== want) fails.push(`${name}: got "${got}", want "${want}"`); }
  if (compare(['a(uuid)'], []).fresh.length !== 1) fails.push('new offender not reported');
  if (compare([], ['gone(uuid)']).stale.length !== 1) fails.push('stale entry not reported');
  if (fails.length) { console.error('check-replaced-lists self-test FAILED:\n  ' + fails.join('\n  ')); process.exit(1); }
  console.log('check-replaced-lists self-test OK');
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  if (process.argv.includes('--self-test')) selfTest();
  else {
    const offenders = findOffenders(currentFunctions(readMigrations()));
    const { fresh, stale } = compare(offenders, Object.keys(ALLOWLIST));
    if (fresh.length || stale.length) {
      for (const k of fresh) console.error(`NEW list replace without a stale check: ${k}\n  Send what the person opened (p_expected_...), refuse under a lock with 'FAMILY_STALE: ...' (see 3104_progress_assessment_stale_check.sql), or allowlist it in scripts/check-replaced-lists.mjs with the reason.`);
      for (const k of stale) console.error(`STALE allowlist entry (no longer an offender): ${k}`);
      process.exit(1);
    }
    console.log(`replaced lists: ${offenders.length} function(s) replace a list without a stale check, all allowlisted with a reason`);
  }
}
