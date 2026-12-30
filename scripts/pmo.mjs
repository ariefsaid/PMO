#!/usr/bin/env node
/**
 * pmo — read and write PMO records from the command line, signed in as yourself (issue #728).
 *
 * The CLI signs in through Supabase's OAuth 2.1 server (authorization code + PKCE S256, a
 * pre-registered PUBLIC client, loopback redirect — DD-API-2). The token it holds is an ordinary
 * user session token, so row-level security treats every call exactly like your browser. It never
 * uses a service-role key. Runbook: docs/runbooks/pmo-cli.md.
 *
 *   pmo login | logout | whoami
 *   pmo get <table> [--select a,b] [--filter col=op.value ...] [--limit n]
 *   pmo create <table> <json | @file | ->
 *   pmo update <table> --filter col=op.value [...] <json | @file | ->
 *   pmo rpc <name> [<json | @file | ->]
 *   pmo rpc list_account_reconciliation
 *   pmo rpc dispose_account_reconciliation '{"p_id":"<id>","p_reason":"<reason>","p_absent":true}'
 *   pmo load <file.json | -> [--dry-run]   (active Admin only — #796)
 *   pmo correct project|contract-line|budget-line … --set <field>=<value> [--dry-run]   (active Admin only — #1858)
 *   pmo stages <project> | stage-date <project> <stage> <YYYY-MM-DD> (active Admin — #1835)
 *   pmo bid win|lose|decline <project> ... [--apply]   (active Admin — #1789)
 *   pmo purchases orphans [--include-set-aside] | link <file> [--dry-run] | link-file <json>   (Admin, Executive, PM, Finance — #1319)
 *   pmo purchases set-aside <file> [--undo] [--dry-run]   (Admin, Finance — #1319 AC-13)
 *   pmo purchases receive <procurement-id> [--line <item>=<qty> ...] [--status Partial|Complete] [--date <YYYY-MM-DD>] [--intent <uuid>] [--dry-run]   (#1866)
 *   pmo purchases journals --project <id> | attach-journals <file.json|-> [--dry-run]   (Admin, Executive, PM, Finance — #1919)
 *   pmo erp readiness | list-projects | verify-links
 *   pmo documents list --project <id> | link <json|csv|-> [--dry-run]
 *   pmo documents create --project <id> --category <c> --title <t> [...] [--file <path>] [--confirm] | upload <document-id> <path> [--confirm]   (#1857)
 *   pmo m365 status
 *   pmo budgets activate <version_id> [--source <json | @file | ->]   (Admin, Executive, PM, Finance; #1270; not enabled yet)
 *   pmo budgets link <version_id> --source <json | @file | ->   (Admin, Executive, PM, Finance; Draft versions; #1270)
 *   pmo accounts map set <category> <account...> [--dry-run]   (active Admin; #1270)
 *   pmo attribution preview <file> [--json] | set <file> [--dry-run] | end <rule_key> --to <date> --version <n>   (Admin, Finance; #1271)
 *   pmo attribution list [--history]   (Admin, Finance, Executive, PM; #1271)
 *   pmo equipment usage list (--project <id> | --asset <id>) --from <date> --to <date> [--json]   (#1519)
 *   pmo equipment costing preview <file> [--json] | set <file> [--dry-run] | list [--history]   (#1519)
 *   pmo tm rates list [--project <id>] [--assignees] [--json]   (#1514)
 *   pmo tm claim preview --project <id> --from <date> --to <date> [--json]   (#1514; read-only)
 *   pmo tm claim list --project <id> [--json]   (#1514)
 *   pmo tm rates set <file.json|-> | assign set <file.json|-> | claim assemble|deselect|withdraw | claim sources | signoff prepare ... [--apply]   (#1856; writes are previews unless --apply; Admin, Finance)
 *
 * Output is JSON on stdout; errors are JSON on stderr. Exit 0 = ok, 1 = the server refused or
 * failed, 2 = the CLI refused (usage, allow-list, DD-API-3 guard) before sending anything.
 *
 * ⚑ The allow-lists and the contract_value / project-status refusals below are a CLI-level guard
 *   (DD-API-3) — they keep this surface small. The DATABASE remains the authority: RLS and the
 *   security-definer RPCs decide every write, whatever a caller sends.
 *
 * Node 22 standard library only.
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { applyLoad, countActions, resolveLoad, validateLoadFile } from './lib/pmo-load.mjs';
import { CorrectionError, correct, parseSets, validateSets } from './lib/pmo-correct.mjs';
import { applyMapSet, MAP_COLUMNS, MAP_TABLE, MapSetError, planMapSet } from './lib/pmo-accounts.mjs';
import { ACTIVATION_ENABLED, activateBudget, ActivationRefused, linkBudgetSource, validateSource } from './lib/pmo-budgets.mjs';
import { ATTRIBUTION_READ_RPCS, ATTRIBUTION_WRITE_RPCS, AttributionFileError, explainError, formatPreview, previewRules, readRules, setRules, validateEnd } from './lib/pmo-attribution.mjs';
import { EQUIPMENT_READ_RPCS, EQUIPMENT_USAGE_RPCS, EQUIPMENT_WRITE_RPCS, EquipmentFileError, EquipmentUsageError, explainError as explainEquipmentError, formatAllocations, previewSettings, readSettings, setSettings, validateUsageList } from './lib/pmo-equipment.mjs';
import { RECEIPT_STATUSES, isReceiptDate, parseLineFlags, receiptCommand, receiptHint, receiptLineTierRefusal } from './lib/pmo-receipts.mjs';
import { captureHistory, captureProgressNote, runCaptureAssignments, sourceSettingsNote, MAX_ASSIGN_ROWS } from './lib/pmo-capture.mjs';
import { LinkFileError, MAX_BATCH, PURCHASE_READ_VIEWS, parseCsv, rowsFromCsv, runAttachJournals, readJournalPages, runLink, runSetAside, setAsideRowsFromCsv, validateJournalRows, validateLinkRows, validateSetAsideRows, validateRecordOnlyGroups, runRecordOnly, runUndoRecordOnly, validateHistoryRows, runImportHistory, validateUndoImport, runUndoImport } from './lib/pmo-purchases.mjs';
import { TmOutcomeUnknown, assembleClaim, claimSources, deselectSources, explainWriteError, prepareSignoff, setAssignees, setRates, withdrawClaim, writerRefusal } from './lib/pmo-tm-write.mjs';
import { TM_READ_RPCS, TmQueryError, explainError as explainTmError, formatClaims, formatPreview as formatTmPreview, formatRateCard, listClaims, previewClaim, readRateCard } from './lib/pmo-tm.mjs';
import { OPERATOR_ORG_RPCS, classifyOrgReadiness, orgAdd } from './lib/pmo-org.mjs';
import { BID_OUTCOMES, LOST_REASONS, planBidOutcome } from './lib/pmo-bids.mjs';
import { DOCUMENT_BUCKET, DOCUMENT_WRITE_TABLES, categoryResolutionNote, checkFile, planEntry, storagePath, uploadRefusal } from './lib/pmo-documents.mjs';
import { MATERIAL_LOAD_RPCS, MaterialLoadError, MaterialOutcomeUnknown, runMaterialLoad } from './lib/pmo-owner-material.mjs';

// ── the public surface (DD-API-1 / DD-API-3) ─────────────────────────────────────────────────────

/** The only tables the CLI reads or writes — DD-API-3's "open first" entities. */
export const ALLOWED_TABLES = Object.freeze([
  'projects',
  'project_milestones',
  'tasks',
  'meetings',
  'crm_activities',
  'companies',
  'contacts',
]);

/**
 * Tables the CLI may READ but never write, each through a fixed set of columns (the default
 * `--select`; a narrower one is allowed, `*` is not, and filters are limited to the same columns).
 * `profiles` is here so ids can be looked up for `project_manager_id` / `assignee_id`: the app's
 * people pickers render exactly id → full_name; role, title and status help pick the right person.
 * Contact details and personal settings stay out.
 */
export const READ_ONLY_TABLES = Object.freeze({
  profiles: Object.freeze(['id', 'full_name', 'role', 'title', 'status']),
  // #796: `pmo load` reads whether ERPNext owns companies — the rows the app shows on Integrations.
  external_domain_ownership: Object.freeze(['domain', 'external_tier']),
  budget_category_account_map: Object.freeze(['category', 'erp_account']),
  erp_gl_entry_mirror: Object.freeze(['id', 'project', 'account', 'cost_center', 'fiscal_year', 'posting_date', 'debit', 'credit', 'voucher_type', 'voucher_no', 'is_cancelled']),
  project_documents: Object.freeze(['id', 'project_id', 'code', 'category', 'title', 'revision', 'doc_date', 'status', 'source', 'ms_drive_id', 'ms_item_id', 'ms_web_url', 'ms_item_name', 'ms_item_kind', 'created_at']),
  org_m365_document_settings: Object.freeze(['default_site_id', 'default_site_name', 'default_drive_id', 'default_drive_name', 'updated_at']),
  budget_versions: Object.freeze(['id', 'project_id', 'version', 'name', 'status', 'created_at']),
  budget_line_items: Object.freeze(['id', 'budget_version_id', 'category', 'description', 'budgeted_amount', 'actual_amount', 'fiscal_year']),
  // #1514 T1: the rate card is a plain table read (0518 puts both tables in the guard's operator read tier).
  contract_rate_lines: Object.freeze(['id', 'project_id', 'line_key', 'version', 'is_current', 'kind', 'asset_id', 'label', 'unit', 'rate', 'standby_rate', 'effective_from', 'effective_to', 'applies_to']),
  contract_rate_assignees: Object.freeze(['id', 'project_id', 'line_key', 'user_id', 'effective_from', 'effective_to']),
});

/**
 * The only RPCs the CLI calls. Creating and updating the entities above needs none — the app
 * writes them as plain table rows — so this holds one read helper (SECURITY INVOKER, under RLS).
 * Never a money, transition or budget-activation RPC (DD-API-3).
 */
export const ALLOWED_RPCS = Object.freeze(['get_project_milestones']);
/** The operator read tier (migration 0367): active Admin/Executive/PM/Finance tokens, GET only. Mirrors the guard's `operator_read_tables`. */
export const OPERATOR_READ_TABLES = Object.freeze(['budget_versions', 'budget_line_items', 'budget_category_account_map', 'erp_gl_entry_mirror', 'project_documents', 'org_m365_document_settings', 'm365_record_folder_sweeps', 'contract_rate_lines', 'contract_rate_assignees', 'work_orders']);
export const OPERATOR_READ_RPCS = Object.freeze(['project_mapped_actuals', 'link_m365_documents_batch']);

/**
 * The ACTIVE-ADMIN tier (#796, ADR-0074), used only by `pmo load` — never by get/create/update/rpc.
 * The database guard (migration 0239) allows these only to an active Admin's OAuth token: POST on the
 * RPCs, GET/POST on the tables (budgets and contract lines; never PATCH/DELETE). The RPCs keep their own org, role, SoD and audit rules.
 */
export const LOAD_RPCS = Object.freeze(['set_project_contract_value', 'transition_project', 'import_budget_line_v2']);
export const LOAD_TABLES = Object.freeze(['budget_versions', 'budget_line_items', 'boq_items']);
/** #1835 stage history is available only through the active-Admin stage commands. */
export const STAGE_ADMIN_TABLES = Object.freeze(['project_stage_entries']);
export const STAGE_ADMIN_RPCS = Object.freeze(['redate_stage_entry']);

/**
 * The ACTIVE-ADMIN `pmo rpc` tier (#1326). The database guard (migration 0366) admits these only to an active
 * Admin's OAuth token, POST only; each RPC still re-checks role, membership and org itself.
 * recategorise_budget_lines: move Draft Special-expenses budget lines to Travel & accommodation or Vehicle,
 * e.g. `pmo rpc recategorise_budget_lines '{"p_line_ids":["…"],"p_category":"Vehicle"}'`.
 * load_work_order_opening, load_stock_opening, reverse_opening_balance, opening_balance_report: go-live opening
 * balances (#2588, migrations 1046/1047; docs/specs/opening-balances.spec.md). load_work_order_history, reverse_work_order_history,
 * work_order_history_report: finished work orders as past records, sales against cost (#3234, migration 2903).
 */
export const ADMIN_RPCS = Object.freeze(['recategorise_budget_lines', 'list_account_reconciliation', 'dispose_account_reconciliation', 'load_work_order_opening', 'load_stock_opening', 'reverse_opening_balance', 'opening_balance_report', 'preview_stock_opening_history', 'load_stock_opening_history', 'import_work_orders', 'om_material_config', 'om_material_import', 'om_material_set_scale', 'load_work_order_history', 'reverse_work_order_history', 'work_order_history_report']);

/** The cost attribution tiers (#1271, migration 0376), used only by `pmo attribution`: preview/save/end for active Admin/Finance, list also for Executive/PM. */
export { ATTRIBUTION_READ_RPCS, ATTRIBUTION_WRITE_RPCS };
/** The equipment API-client tiers (#1519), used only by `pmo equipment`. */
export { EQUIPMENT_READ_RPCS, EQUIPMENT_USAGE_RPCS, EQUIPMENT_WRITE_RPCS };
/** The document-register write tier (#1857, migration 0884), used only by `pmo documents create|upload`: POST/PATCH project_documents. */
export { DOCUMENT_WRITE_TABLES };
/** The T&M read tier (#1514, migration 0518), used only by `pmo tm`: the claim list and the read-only preview. */
export { TM_READ_RPCS };
/** Operator RPCs `pmo rpc` refuses by name (#2280), and the readiness classifier `pmo org add` uses (#2257). */
export { OPERATOR_ORG_RPCS, classifyOrgReadiness };
/** The owner-supplied material import RPCs (#3010), used only by `pmo material load`. */
export { MATERIAL_LOAD_RPCS };

/** The verbs. There is deliberately no delete (DD-API-3). */
export const COMMANDS = Object.freeze(['login', 'logout', 'whoami', 'get', 'create', 'update', 'rpc', 'load', 'correct', 'stages', 'stage-date', 'bid', 'archive', 'purchases', 'erp', 'connect', 'documents', 'm365', 'budgets', 'accounts', 'attribution', 'equipment', 'tm', 'org', 'material']);

const DELETE_VERBS = new Set(['delete', 'del', 'rm', 'remove', 'destroy']);

/** A project is originated as one of these; every other status is reached by a transition in the app. */
export const PROJECT_ORIGINATION_STATUSES = Object.freeze(['Leads', 'Internal Project']);

/**
 * The loopback ports the CLI listens on for the OAuth redirect. Supabase Auth matches a redirect
 * URI EXACTLY (it has no RFC 8252 any-port rule for loopback), so these ports are registered with
 * the client (scripts/register-oauth-client.mjs) and the CLI binds the first free one.
 */
export const LOOPBACK_PORTS = Object.freeze([53917, 53918, 53919]);
const CALLBACK_PATH = '/callback';

export const DEFAULT_SUPABASE_URL = 'http://127.0.0.1:54321';
const DEFAULT_LOGIN_TIMEOUT_S = 300;
/** Refresh this many seconds before the access token actually expires. */
const REFRESH_SKEW_S = 60;

const FILTER_OPERATORS = [
  'eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'match', 'imatch',
  'is', 'isdistinct', 'in', 'cs', 'cd', 'ov', 'fts', 'plfts', 'phfts', 'wfts',
];
const FILTER_VALUE = new RegExp(`^(not\\.)?(${FILTER_OPERATORS.join('|')})(\\([a-z_]+\\))?\\.`, 's');
const COLUMN = /^[a-z_][a-z0-9_]*$/;
const SELECT = /^(\*|[a-z_][a-z0-9_]*)(,(\*|[a-z_][a-z0-9_]*))*$/;
const RESERVED_PARAMS = new Set(['select', 'limit', 'offset', 'order', 'on_conflict', 'columns', 'or', 'and', 'not']);

export function loopbackRedirectUris(ports = LOOPBACK_PORTS) {
  return ports.map((p) => `http://127.0.0.1:${p}${CALLBACK_PATH}`);
}

// ── errors ───────────────────────────────────────────────────────────────────────────────────────

class CliError extends Error {
  /** @param {string} message @param {{exit?: number, code?: string, status?: number, details?: unknown, hint?: unknown}} [info] */
  constructor(message, info = {}) {
    super(message);
    this.exit = info.exit ?? 1;
    this.code = info.code;
    this.status = info.status;
    this.details = info.details;
    this.hint = info.hint;
  }
}
const usage = (message) => new CliError(message, { exit: 2 });

/** A result printed on stdout with a non-zero exit (e.g. a link report with refused rows). */
/** Plain text for stdout (a human-readable table) instead of JSON. */
class Printed {
  constructor(text) {
    this.text = text;
  }
}

class Reported {
  constructor(result, exit) {
    this.result = result;
    this.exit = exit;
  }
}

// ── PKCE ─────────────────────────────────────────────────────────────────────────────────────────

export function challengeFor(verifier) {
  return crypto.createHash('sha256').update(verifier).digest('base64url');
}

export function createPkce() {
  const verifier = crypto.randomBytes(48).toString('base64url'); // 64 chars, within RFC 7636's 43..128
  return { verifier, challenge: challengeFor(verifier) };
}

export function buildAuthorizeUrl({ supabaseUrl, clientId, redirectUri, challenge, state }) {
  const url = new URL(`${supabaseUrl}/auth/v1/oauth/authorize`);
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
  }).toString();
  return url.toString();
}

function sameSecret(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// ── query building + write guards ────────────────────────────────────────────────────────────────

/**
 * @param {{select?: string, filters?: string[], limit?: string|number, table?: string, columns?: readonly string[]}} args
 *   `columns` narrows a read-only table: it is the default select, and the only columns that may be
 *   selected or filtered on.
 */
export function buildQuery({ select, filters = [], limit, table = 'this table', columns } = {}) {
  const q = new URLSearchParams();
  if (select !== undefined) {
    if (!SELECT.test(select)) {
      throw usage(`--select takes '*' or comma-separated column names (no embeds): got '${select}'`);
    }
    if (columns && select.split(',').some((c) => !columns.includes(c))) {
      throw usage(`--select on ${table} is limited to: ${columns.join(', ')}`);
    }
    q.set('select', select);
  } else if (columns) {
    q.set('select', columns.join(','));
  }
  for (const f of filters) {
    const eq = f.indexOf('=');
    if (eq <= 0) throw usage(`--filter must be col=op.value (e.g. status=eq.Leads): got '${f}'`);
    const col = f.slice(0, eq);
    const value = f.slice(eq + 1);
    if (RESERVED_PARAMS.has(col)) throw usage(`--filter column '${col}' is a reserved query parameter`);
    if (!COLUMN.test(col)) throw usage(`--filter column '${col}' is not a column name`);
    if (columns && !columns.includes(col)) throw usage(`--filter on ${table} is limited to: ${columns.join(', ')}`);
    if (!FILTER_VALUE.test(value)) {
      throw usage(`--filter '${f}' needs an operator, e.g. ${col}=eq.value (operators: ${FILTER_OPERATORS.join(', ')}, optionally prefixed by not.)`);
    }
    q.append(col, value);
  }
  if (limit !== undefined) {
    if (!/^[1-9]\d*$/.test(String(limit))) throw usage(`--limit must be a positive integer: got '${limit}'`);
    q.set('limit', String(limit));
  }
  return q;
}

function assertTable(table, mode) {
  if (Object.hasOwn(READ_ONLY_TABLES, table)) {
    if (mode === 'read') return;
    throw usage(`${table} is read-only from the CLI. Change it in the app.`);
  }
  if (LOAD_TABLES.includes(table)) {
    if (mode === 'read' && (table === 'budget_versions' || table === 'budget_line_items')) return;
    throw usage(`Table '${table}' is not available to get/create/update; only \`pmo load\` creates it and \`pmo correct\` fixes a loaded value (draft budgets and contract lines). Anything else: use the app.`);
  }
  if (!ALLOWED_TABLES.includes(table)) {
    throw usage(
      `Table '${table}' is not available from the CLI. Available: ${ALLOWED_TABLES.join(', ')}; read-only: ${Object.keys(READ_ONLY_TABLES).join(', ')}`,
    );
  }
}

function assertRpc(name) {
  if (LOAD_RPCS.includes(name)) {
    throw usage(`RPC '${name}' is not available to \`pmo rpc\`; only \`pmo load\` uses it. Move stages and set contract values in the app.`);
  }
  if (OPERATOR_ORG_RPCS.includes(name)) {
    throw usage(`RPC '${name}' is not available to \`pmo rpc\`. Add an organisation with \`pmo org add\`; change an existing one in the app.`);
  }
  if (!ALLOWED_RPCS.includes(name) && !ADMIN_RPCS.includes(name) && !OPERATOR_READ_RPCS.includes(name)) {
    throw usage(`RPC '${name}' is not available from the CLI. Available: ${ALLOWED_RPCS.join(', ')}; active Admin: ${ADMIN_RPCS.join(', ')}; read-only: ${OPERATOR_READ_RPCS.join(', ')}`);
  }
}

/**
 * DD-API-3's closed fields, refused before anything is sent. A CLI-level guard only — the
 * database's grants, RLS and RPCs remain the authority on every write.
 */
export function guardWritePayload(table, body, mode) {
  const rows = Array.isArray(body) ? body : [body];
  if (rows.length === 0) throw usage('The payload is an empty list');
  for (const row of rows) {
    if (row === null || typeof row !== 'object' || Array.isArray(row)) {
      throw usage('Each row must be a JSON object');
    }
    if (Object.hasOwn(row, 'archived_at')) {
      throw usage('archived_at cannot be set here. Archive a project with `pmo archive project <project>`; archive and restore anything else in the app.');
    }
    if (Object.hasOwn(row, 'contract_value')) {
      throw usage('contract_value cannot be set from the CLI (DD-API-3). Set it in the app, where its approval rules apply.');
    }
    if (table === 'projects' && Object.hasOwn(row, 'status')) {
      if (mode === 'update') {
        throw usage('A project status cannot be changed from the CLI (DD-API-3). Move a project through its stages in the app.');
      }
      if (!PROJECT_ORIGINATION_STATUSES.includes(row.status)) {
        throw usage(`A project can only be created as ${PROJECT_ORIGINATION_STATUSES.map((s) => `'${s}'`).join(' or ')} (DD-API-3); got '${row.status}'.`);
      }
    }
  }
}

// ── credentials store ────────────────────────────────────────────────────────────────────────────

function configDir(env) {
  if (env.PMO_CONFIG_DIR) return env.PMO_CONFIG_DIR;
  return path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'pmo');
}

function credentialsFile(env) {
  return path.join(configDir(env), 'credentials.json');
}

function readAll(env) {
  let text;
  try {
    text = fs.readFileSync(credentialsFile(env), 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return {};
    throw e;
  }
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    throw new CliError(`${credentialsFile(env)} is not valid JSON — remove it and run \`pmo login\` again`);
  }
}

/** Write the whole store owner-only: dir 0700, file 0600, atomically (temp file + rename). */
function writeAll(env, all) {
  const dir = configDir(env);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
  const file = credentialsFile(env);
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(all, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, file);
}

export function readCredentials(env, supabaseUrl) {
  return readAll(env)[supabaseUrl] ?? null;
}

export function writeCredentials(env, supabaseUrl, entry) {
  const all = readAll(env);
  all[supabaseUrl] = entry;
  writeAll(env, all);
}

function deleteCredentials(env, supabaseUrl) {
  const all = readAll(env);
  delete all[supabaseUrl];
  writeAll(env, all);
}

// ── HTTP ─────────────────────────────────────────────────────────────────────────────────────────

async function send(ctx, method, url, { headers = {}, body, form, raw } = {}) {
  let res;
  try {
    res = await fetch(url, {
      method,
      redirect: 'error', // never carry the user's token to wherever a redirect points
      headers: {
        apikey: ctx.key,
        accept: 'application/json',
        ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...headers,
      },
      // `raw` is a file's bytes, sent as-is under the caller's own content-type header (`pmo documents upload`).
      body: raw !== undefined ? raw : form ? new URLSearchParams(form).toString() : body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    if (/redirect/i.test(String(e.cause?.message ?? ''))) {
      throw new CliError(`Refused to follow a redirect from ${new URL(url).origin} — check the Supabase URL`);
    }
    throw new CliError(`Could not reach ${ctx.supabaseUrl} (${e.cause?.code ?? e.message})`);
  }
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  return { status: res.status, ok: res.ok, data };
}

function apiError(r) {
  const d = r.data && typeof r.data === 'object' ? r.data : {};
  const message = d.message ?? d.msg ?? d.error_description ?? (typeof d.error === 'string' ? d.error : null) ?? (typeof r.data === 'string' && r.data) ?? `HTTP ${r.status}`;
  const code = typeof d.code === 'string' ? d.code : (d.error_code ?? (typeof d.error === 'string' ? d.error : undefined));
  return new CliError(message, { status: r.status, code, details: d.details ?? (d.complete === false && Array.isArray(d.missing) ? { missing: d.missing } : undefined), hint: d.hint ?? undefined });
}

const nowSeconds = (ctx) => Math.floor(ctx.now() / 1000);

function sessionFrom(ctx, tokens, clientId, user) {
  return {
    client_id: clientId,
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_at: nowSeconds(ctx) + Number(tokens.expires_in ?? 3600),
    user,
    publishable_key: tokens.publishable_key,
  };
}

function requireSession(ctx) {
  const creds = readCredentials(ctx.env, ctx.supabaseUrl);
  if (!creds || !creds.refresh_token) {
    throw new CliError(`Not signed in to ${ctx.supabaseUrl}. Run \`pmo login\`.`);
  }
  return creds;
}

/** Exchange the refresh token (rotation: the server issues a NEW one, which is persisted). */
async function refresh(ctx, creds) {
  const r = await send(ctx, 'POST', `${ctx.supabaseUrl}/auth/v1/oauth/token`, {
    form: { grant_type: 'refresh_token', refresh_token: creds.refresh_token, client_id: creds.client_id },
  });
  if (!r.ok || !r.data?.access_token) {
    const e = apiError(r);
    throw new CliError(`Your session could not be refreshed (${e.message}). Run \`pmo login\` again.`, {
      status: e.status,
      code: e.code,
    });
  }
  const next = sessionFrom(ctx, { ...r.data, publishable_key: creds.publishable_key }, creds.client_id, creds.user);
  writeCredentials(ctx.env, ctx.supabaseUrl, next);
  return next;
}

/** An authenticated call under the user's own token; refreshes when expiring or on one 401. */
async function authed(ctx, method, pathAndQuery, opts = {}) {
  const { errorFrom, ...sendOpts } = opts;
  let creds = requireSession(ctx);
  if (Number(creds.expires_at ?? 0) - REFRESH_SKEW_S <= nowSeconds(ctx)) creds = await refresh(ctx, creds);
  const call = (c) =>
    send(ctx, method, `${ctx.supabaseUrl}${pathAndQuery}`, {
      ...sendOpts,
      headers: { ...sendOpts.headers, authorization: `Bearer ${c.access_token}` },
    });
  let r = await call(creds);
  if (r.status === 401) {
    creds = await refresh(ctx, creds);
    r = await call(creds);
  }
  if (!r.ok) throw (errorFrom ?? apiError)(r);
  return r.data;
}

// ── logout ─────────────────────────────────────────────────────────────────────────────────────

/**
 * End this session on the server, then forget it locally. An expired access token is refreshed
 * first so the revoke is authenticated. If the server does not confirm the revoke, the credentials
 * are KEPT (so `pmo logout` can be retried) and the command fails. A refresh the server refuses
 * (400) means the session has already ended there; then only the local copy is removed.
 */
async function logout(ctx) {
  let creds = readCredentials(ctx.env, ctx.supabaseUrl);
  if (!creds) return { signed_out: true, url: ctx.supabaseUrl };
  if (Number(creds.expires_at ?? 0) - REFRESH_SKEW_S <= nowSeconds(ctx)) {
    try {
      creds = await refresh(ctx, creds);
    } catch (e) {
      if (e.status === 400) {
        deleteCredentials(ctx.env, ctx.supabaseUrl);
        return { signed_out: true, url: ctx.supabaseUrl, already_ended: true };
      }
      throw e;
    }
  }
  // scope=local revokes THIS session only — the user's browser sessions stay signed in.
  const r = await send(ctx, 'POST', `${ctx.supabaseUrl}/auth/v1/logout?scope=local`, {
    headers: { authorization: `Bearer ${creds.access_token}` },
  });
  if (!r.ok) {
    const e = apiError(r);
    throw new CliError(`The server did not confirm the sign-out (${e.message}); your credentials were kept. Run \`pmo logout\` again.`, {
      status: e.status,
      code: e.code,
    });
  }
  deleteCredentials(ctx.env, ctx.supabaseUrl);
  return { signed_out: true, url: ctx.supabaseUrl };
}

// ── login ────────────────────────────────────────────────────────────────────────────────────────

const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

function renderSignInPage({ variant, message, email, error, errorDescription }) {
  const isSuccess = variant === 'success';
  const details = [error, errorDescription]
    .filter((value) => value !== null && value !== undefined && value !== '')
    .map(escapeHtml)
    .join(' — ');
  const content = isSuccess
    ? `<p class="account">Signed in to PMO as <strong>${escapeHtml(email || 'your account')}</strong></p>` +
      `<p>This page is served by the PMO command-line tool on your computer.</p>` +
      `<p>You can close this tab and return to the terminal.</p>`
    : `<p>${escapeHtml(message)}</p>` +
      (details ? `<p class="details">${details}</p>` : '');
  const title = isSuccess ? 'Signed in to PMO' : 'Sign-in was not completed';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>` +
    `<style>` +
    `:root{color-scheme:light;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#172033;background:#f5f7fb}` +
    `*{box-sizing:border-box}body{min-height:100vh;margin:0;padding:48px 20px;display:flex;align-items:center;justify-content:center;background:#f5f7fb}` +
    `.wrap{width:100%;max-width:440px}.brand{display:flex;align-items:center;gap:10px;margin:0 0 24px 4px;font-size:16px;font-weight:650;color:#172033}` +
    `.mark{width:34px;height:34px;display:grid;place-items:center;border-radius:8px;background:#2563eb;color:#fff;font-size:19px;font-weight:750}` +
    `.card{padding:32px;background:#fff;border:1px solid #e2e8f0;border-radius:8px;box-shadow:0 8px 24px rgba(23,32,51,.06)}` +
    `h1{margin:0 0 16px;font-size:22px;line-height:1.3;letter-spacing:-.02em}p{margin:12px 0;color:#526078;font-size:14px;line-height:1.6}` +
    `.account{color:#172033;font-size:15px}.account strong{overflow-wrap:anywhere;color:#172033}.details{padding:10px 12px;border-radius:6px;background:#f8fafc;color:#526078;overflow-wrap:anywhere}` +
    `.error h1{color:#9a3412}@media(max-width:480px){body{padding:28px 16px}.card{padding:24px}}` +
    `</style></head><body><div class="wrap"><header class="brand"><span class="mark" aria-hidden="true">P</span><span>PMO Portal</span></header>` +
    `<main class="card${isSuccess ? '' : ' error'}"><h1>${title}</h1>${content}</main></div></body></html>`;
}

function sendSignInPage(response, status, page, onSent) {
  response.writeHead(status, { 'content-type': 'text/html; charset=utf-8', connection: 'close' });
  return new Promise((resolve) => response.end(page, () => {
    onSent?.();
    resolve();
  }));
}

function listenOnFirstFreePort(server, ports) {
  return new Promise((resolve, reject) => {
    const tryAt = (i) => {
      if (i >= ports.length) {
        reject(new CliError(`None of the sign-in ports are free (${ports.join(', ')}). Close the other \`pmo login\` and retry.`));
        return;
      }
      const onError = (e) => {
        server.off('listening', onListening);
        if (e.code === 'EADDRINUSE') tryAt(i + 1);
        else reject(e);
      };
      const onListening = () => {
        server.off('error', onError);
        resolve(server.address().port);
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(ports[i], '127.0.0.1');
    };
    tryAt(0);
  });
}

async function login(ctx, flags) {
  const clientId = flags['client-id'] ?? ctx.env.PMO_CLIENT_ID;
  if (!clientId) {
    throw usage('Set PMO_CLIENT_ID (or pass --client-id) to the PMO CLI OAuth client id — see docs/runbooks/pmo-cli.md');
  }
  const timeoutS = flags.timeout === undefined ? DEFAULT_LOGIN_TIMEOUT_S : Number(flags.timeout);
  if (!(timeoutS > 0)) throw usage(`--timeout must be a positive number of seconds: got '${flags.timeout}'`);

  const { verifier, challenge } = createPkce();
  const state = crypto.randomBytes(24).toString('base64url');

  let settle;
  let callbackConsumed = false;
  const callback = new Promise((resolve, reject) => (settle = { resolve, reject }));
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname !== CALLBACK_PATH) {
      res.writeHead(404).end();
      return;
    }
    const reply = (status, page, onSent) => sendSignInPage(res, status, page, onSent);
    // Only the genuine redirect settles the login: it must be addressed to the exact registered
    // loopback host and carry this login's state. Anything else is answered 400 and ignored.
    if (req.headers.host !== `127.0.0.1:${server.address().port}` || !sameSecret(url.searchParams.get('state') ?? '', state)) {
      reply(400, renderSignInPage({ variant: 'error', message: 'This response does not match the sign-in in progress. Return to the terminal and try again.' }));
      return;
    }
    if (callbackConsumed) {
      reply(400, renderSignInPage({ variant: 'error', message: 'This sign-in response was already received. Return to the terminal and retry if needed.' }));
      return;
    }
    const error = url.searchParams.get('error');
    if (error) {
      callbackConsumed = true;
      const errorDescription = url.searchParams.get('error_description');
      const denied = error === 'access_denied';
      const page = renderSignInPage({
        variant: 'error',
        message: denied
          ? 'The sign-in request was denied. You can close this tab and return to the terminal.'
          : 'The sign-in response expired or could not be completed. Run pmo login again.',
        error,
        errorDescription,
      });
      const failure = new CliError(`Sign-in was not completed: ${error}${errorDescription ? ` — ${errorDescription}` : ''}`, { code: error });
      reply(400, page, () => settle.reject(failure));
      return;
    }
    const code = url.searchParams.get('code');
    if (!code) {
      callbackConsumed = true;
      const failure = new CliError('Sign-in failed: no authorization code was returned');
      reply(400, renderSignInPage({
        variant: 'error',
        message: 'The sign-in response has expired or is incomplete because no authorization code was returned. Run pmo login again.',
      }), () => settle.reject(failure));
      return;
    }
    callbackConsumed = true;
    settle.resolve({ code, response: res });
  });

  const port = await listenOnFirstFreePort(server, ctx.ports);
  const redirectUri = `http://127.0.0.1:${port}${CALLBACK_PATH}`;
  const authorizeUrl = buildAuthorizeUrl({ supabaseUrl: ctx.supabaseUrl, clientId, redirectUri, challenge, state });
  const timer = setTimeout(
    () => settle.reject(new CliError(`Sign-in timed out after ${timeoutS} s. Run \`pmo login\` again.`)),
    timeoutS * 1000,
  );
  try {
    ctx.stderr.write(`Open this URL in your browser to sign in to PMO:\n${authorizeUrl}\n`);
    if (!flags['no-browser']) {
      Promise.resolve()
        .then(() => ctx.openBrowser(authorizeUrl))
        .catch(() => {});
    }
    const { code, response } = await callback;
    try {
      const r = await send(ctx, 'POST', `${ctx.supabaseUrl}/auth/v1/oauth/token`, {
        form: { grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: clientId, code_verifier: verifier },
      });
      if (!r.ok || !r.data?.access_token) throw apiError(r);
      const user = await send(ctx, 'GET', `${ctx.supabaseUrl}/auth/v1/user`, {
        headers: { authorization: `Bearer ${r.data.access_token}` },
      });
      if (!user.ok) throw apiError(user);
      const who = { id: user.data.id, email: user.data.email };
      writeCredentials(ctx.env, ctx.supabaseUrl, sessionFrom(ctx, { ...r.data, publishable_key: ctx.key }, clientId, who));
      await sendSignInPage(response, 200, renderSignInPage({ variant: 'success', email: who.email }));
      return { signed_in: true, url: ctx.supabaseUrl, user: who };
    } catch (error) {
      if (!response.writableEnded && !response.destroyed) {
        await sendSignInPage(response, 400, renderSignInPage({
          variant: 'error',
          message: 'Sign-in could not be completed. The authorization code may have expired. Run pmo login again.',
        }));
      }
      throw error;
    }
  } finally {
    clearTimeout(timer);
    server.close();
  }
}

function defaultOpenBrowser(url) {
  const [cmd, args] =
    process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['explorer.exe', [url]] : ['xdg-open', [url]];
  const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
  child.on('error', () => {});
  child.unref();
}

const BID_USAGE = `  pmo bid win <project> --ref <client order no> --date <YYYY-MM-DD> --value <contract value> [--apply]
  pmo bid lose|decline <project> --reason <${LOST_REASONS.join('|')}> [--note <text>] [--apply]
                                                   (active Admin: record a bid's outcome; a preview unless --apply)`;

// ── argument parsing ─────────────────────────────────────────────────────────────────────────────

const VALUE_FLAGS = new Set([
  'url', 'key', 'client-id', 'select', 'filter', 'limit', 'timeout', 'project', 'asset', 'from', 'source', 'to', 'version', 'line', 'status', 'date', 'intent', 'reason', 'revision', 'request',
  'invoice-document', 'amount', 'name', 'admin-email', 'admin-name', 'currency', 'locale', 'number-locale', 'timezone', 'plan', 'state', 'feature',
  'tier', 'proposal', 'pmo', 'external', 'category', 'title', 'code', 'file', 'attach', 'ref', 'value', 'note', 'set', 'client', 'line-key', 'work-order', 'document', 'map', 'report', 'python',
]);
const BOOL_FLAGS = new Set(['no-browser', 'help', 'dry-run', 'csv', 'undo', 'include-set-aside', 'json', 'history', 'assignees', 'all', 'apply', 'confirm']);

export function parseArgs(argv) {
  const flags = { filter: [], line: [], feature: [] };
  const positionals = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h') {
      flags.help = true;
      continue;
    }
    if (arg === '-' || !arg.startsWith('--')) {
      positionals.push(arg);
      continue;
    }
    const eq = arg.indexOf('=');
    const name = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
    if (BOOL_FLAGS.has(name)) {
      flags[name] = true;
      continue;
    }
    if (!VALUE_FLAGS.has(name)) throw usage(`Unknown option --${name}`);
    const value = eq === -1 ? argv[++i] : arg.slice(eq + 1);
    if (value === undefined) throw usage(`--${name} needs a value`);
    if (name === 'filter') flags.filter.push(value);
    else if (name === 'line') flags.line.push(value);
    else if (name === 'feature') flags.feature.push(value);
    else if (name === 'set') (flags.set ??= []).push(value);
    else {
      if (name === 'invoice-document' && flags[name] !== undefined) throw usage('--invoice-document may be supplied only once');
      flags[name] = value;
    }
  }
  return { command: positionals[0], positionals: positionals.slice(1), flags };
}

async function readPayload(ctx, arg, { optional = false } = {}) {
  if (arg === undefined) {
    if (optional) return {};
    throw usage('A JSON payload is required (inline JSON, @file, or - for stdin)');
  }
  let text;
  if (arg === '-') {
    const chunks = [];
    for await (const chunk of ctx.stdin) chunks.push(chunk);
    text = Buffer.concat(chunks.map((c) => (typeof c === 'string' ? Buffer.from(c) : c))).toString('utf8');
  } else if (arg.startsWith('@')) {
    try {
      text = fs.readFileSync(arg.slice(1), 'utf8');
    } catch (e) {
      throw usage(`Could not read ${arg.slice(1)}: ${e.code ?? e.message}`);
    }
  } else {
    text = arg;
  }
  try {
    return JSON.parse(text);
  } catch {
    throw usage('The payload is not valid JSON');
  }
}

function resolveTarget(env, flags) {
  const raw = (flags.url ?? env.PMO_SUPABASE_URL ?? DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw usage(`Not a URL: '${raw}'`);
  }
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && loopback)) {
    throw usage(`The Supabase URL must use https (plain http is allowed only for the local stack): '${raw}'`);
  }
  const key = flags.key ?? env.PMO_SUPABASE_KEY ?? readCredentials(env, raw)?.publishable_key;
  if (!key) {
    throw usage("Set PMO_SUPABASE_KEY to the project's publishable (anon) key — for the local stack, `supabase status` prints it");
  }
  assertPublishableKey(key);
  return { supabaseUrl: raw, key };
}

/** The CLI sends this key as `apikey` and persists it, so it must never be a privileged one. */
export function assertPublishableKey(key) {
  const refuse = () => usage('That is a secret (service-role) key, not the publishable key. The CLI never saves or uses it; use the project\'s publishable (anon) key.');
  if (/^sb_secret_/.test(key)) throw refuse();
  const parts = String(key).split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
      if (payload?.role === 'service_role') throw refuse();
    } catch (error) {
      if (error instanceof CliError) throw error;
    }
  }
}

const USAGE = `usage:
  pmo login [--client-id <id>] [--no-browser] [--timeout <seconds>]
  pmo logout
  pmo whoami
  pmo get <table> [--select a,b] [--filter col=op.value ...] [--limit n]
  pmo create <table> <json | @file | ->
  pmo update <table> --filter col=op.value [...] <json | @file | ->
  pmo rpc <name> [<json | @file | ->]
  pmo rpc list_account_reconciliation
  pmo rpc dispose_account_reconciliation '{"p_id":"<id>","p_reason":"<reason>","p_absent":true}'
  pmo load <file.json | -> [--dry-run]   (active Admin: companies, projects, draft budgets, contract lines)
  pmo correct project (--code <code> | --name <name> --client <legal name>) --set <field>=<value> ... [--dry-run]
                                                    (active Admin: fix a loaded project header field; the preview shows before → after)
  pmo correct contract-line <project selector> --line-key <key> --set rate|quantity|unit|description|basis=<value> ... [--dry-run]
                                                    (active Admin: a contract line, i.e. a bill-of-quantities item)
  pmo correct budget-line <project selector> --line '<load row json | @file>' --set budgeted_amount|description=<value> ... [--dry-run]
                                                    (active Admin: a budget line item of a Draft per-year budget, found by its load row)
  pmo stages <project>   (active Admin: read stage history)
  pmo stage-date <project> "<Stage name>" <YYYY-MM-DD>   (active Admin: correct a stage date)
${BID_USAGE}
  pmo archive project <project> [--confirm]   (active Admin, Executive: take a project off the active lists; previews unless --confirm)
  pmo purchases orphans [--project <id>] [--limit n] [--include-set-aside]
  pmo purchases set-aside <file.json | file.csv | -> [--csv] [--undo] [--dry-run]   (Admin, Finance: rows of
                                                   erp_doctype, erp_name, note; hides overhead documents from orphans)
  pmo purchases link <file.json | file.csv | -> [--csv] [--dry-run]   (Admin, Executive, Project Manager, Finance;
                                                                   link sends ${MAX_BATCH} rows per call)
  pmo purchases capture (--all | --project <uuid>) --dry-run
  pmo purchases capture (--all | --project <uuid>) --apply --revision <revision> --request <uuid>
  pmo purchases assign <file.json | -> [--apply --revision <revision>]   (Admin: place invoices that carry no ERP project, or set them
                                                   aside as overhead; a preview unless --apply; at most ${MAX_ASSIGN_ROWS} rows)
  pmo purchases pay-captured <purchase-uuid> --invoice-document <uuid> --amount <decimal> --date <YYYY-MM-DD> --intent <uuid> [--confirm]
  pmo purchases capture-report (--all | --project <uuid>)
  pmo purchases import-history <history.json|-> [--dry-run]   (Admin; PMO-native history, no ERP)
  pmo purchases undo-import <import-key> --reason <text> [--confirm]   (Admin; takes back one imported purchase; previews unless --confirm)
  pmo purchases record-only <history.json|-> [--dry-run] | undo-record-only <purchase> [--attach <request>] --reason <text> [--dry-run]
  pmo purchases journals --project <id>   (the project's accounting-system journal cost lines)
  pmo purchases attach-journals <file.json | -> [--dry-run]   (Admin, Executive, Project Manager, Finance; rows of
                                                   voucher_no, account, project_id, procurement_id; link only)
  pmo purchases receive <procurement-id> [--line <item>=<qty> ...] [--status Partial|Complete] [--date <YYYY-MM-DD>] [--intent <uuid>] [--dry-run]
                                                   (record a goods receipt; --line needs the Full plan and an Odoo-tier org; PMO-only orgs: Admin/PM, whole purchase;
                                                    the intent is printed before sending — re-run with it to retry safely)
  pmo purchases link-file <json | @file | ->
  pmo erp readiness | list-projects | verify-links
  pmo connect stock propose --tier odoo
  pmo connect stock list --tier odoo [--json]
  pmo connect stock accept --tier odoo [--confirm]
  pmo connect stock resolve --tier odoo --proposal <id> --pmo <id> --external <id> [--confirm]
  pmo connect stock dismiss --proposal <id> [--confirm]
  pmo documents list --project <id> | link <json|csv|-> [--dry-run]
  pmo documents create --project <id> --category <c> --title <t> [--code <c>] [--revision <r>] [--date <YYYY-MM-DD>] [--file <path>] [--confirm]
  pmo documents upload <document-id> <path> [--confirm]   (Admin, Executive, Project Manager, Finance; Draft entries; the app's file rules)
  pmo m365 status
  pmo budgets activate <version_id> [--source <json | @file | ->]   (Admin, Executive, Project Manager, Finance; the
                                                                   app's activation and separation-of-duties rules apply)
  pmo budgets link <version_id> --source <json | @file | ->   (attach a SharePoint file to a Draft; host-pinned to the organisation's library)
  pmo accounts map set <category> <account...> [--dry-run]   (active Admin; the first account is the push account)
  pmo attribution preview <file.json | -> [--json]   (Admin, Finance: amount per project, month and category)
  pmo attribution set <file.json | -> [--dry-run]   (Admin, Finance: one rule or an array; --dry-run previews and saves nothing)
  pmo attribution end <rule_key> --to <YYYY-MM-DD> --version <n>   (Admin, Finance: a new version with that end date)
  pmo attribution list [--history]   (Admin, Finance, Executive, Project Manager)
  pmo equipment usage list (--project <id> | --asset <id>) --from <date> --to <date> [--json]
  pmo equipment costing preview <file.json | -> [--json]   (Admin, Finance: amount per project and month)
  pmo equipment costing set <file.json | -> [--dry-run]   (Admin, Finance: --dry-run previews and saves nothing)
  pmo equipment costing list [--history]   (Admin, Finance, Executive, Project Manager)
  pmo tm rates list [--project <id>] [--assignees] [--json]   (Admin, Finance, Executive, project's Project Manager:
                                                    the contract rate card; --assignees adds who holds each line)
  pmo tm claim preview --project <id> --from <date> --to <date> [--json]   (read-only: the approved hours a claim
                                                    would freeze, priced per line, plus the unrated hours and why)
  pmo tm claim list --project <id> [--json]   (a project's T&M claims with their frozen lines)
  pmo tm rates set <file.json|-> [--apply]   (active Admin, Finance; one transaction: every row or none — #1856)
  pmo tm assign set <file.json|-> [--apply]   (active Admin, Finance; row by row)
  pmo tm claim assemble --project <id> --from <date> --to <date> [--work-order <id>] [--apply]   (active Admin, Finance)
  pmo tm claim sources <claim-id>   (each source, and whether the prepared sign-off is current)
  pmo tm claim deselect <claim-id> <source-id>... --project <id> [--apply]   (active Admin, Finance; Draft claims)
  pmo tm claim withdraw <claim-id> --project <id> [--apply]   (active Admin, Finance)
  pmo tm signoff prepare <claim-id> --project <id> --document <document-id> [--note <text>] [--apply]   (active Admin, Finance)
  pmo org add --name <name> --admin-email <email> --admin-name <name> --currency <cur> --locale <loc> [--number-locale <numloc>] --timezone <tz> --plan <plan> [--feature <key>=on|off ...] [--state live|demo|test] [--confirm]
  pmo material load <workbook.xlsx> --project <uuid> --map <mapping.json> [--report <path>] [--python <bin>] [--confirm]   (active Admin: owner-supplied material opening totals; previews unless --confirm)

common options: --url <supabase url> (PMO_SUPABASE_URL, default ${DEFAULT_SUPABASE_URL})
                --key <publishable key> (PMO_SUPABASE_KEY)
tables: ${ALLOWED_TABLES.join(', ')}
read-only: ${Object.entries(READ_ONLY_TABLES).map(([t, c]) => `${t} (${c.join(', ')})`).join('; ')}
rpcs:   ${ALLOWED_RPCS.join(', ')}; active Admin: ${ADMIN_RPCS.join(', ')}
There is no delete. See docs/runbooks/pmo-cli.md.
`;

// ── commands ─────────────────────────────────────────────────────────────────────────────────────

/** The signed-in user and their profile (role, status) — read live, as RLS does. */
async function readMe(ctx, includeJobRole = false) {
  const user = await authed(ctx, 'GET', '/auth/v1/user');
  const q = new URLSearchParams({ id: `eq.${user.id}`, select: `full_name,role,status${includeJobRole ? ',built_in_role' : ''}` });
  const rows = await authed(ctx, 'GET', `/rest/v1/profiles?${q}`);
  return { user, profile: Array.isArray(rows) && rows[0] ? rows[0] : {} };
}

async function requireActiveAdmin(ctx, command) {
  const { profile } = await readMe(ctx);
  if (profile.role !== 'Admin' || profile.status !== 'active') {
    throw usage(`pmo ${command} is for an active Admin. Sign in as the organisation's Admin.`);
  }
}

function validIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

async function readStageEntries(ctx, projectId) {
  const query = new URLSearchParams({
    select: 'id,stage,entered_on,position,source,redated_at',
    project_id: `eq.${projectId}`,
    order: 'position.asc',
  });
  return authed(ctx, 'GET', `/rest/v1/project_stage_entries?${query}`);
}

/**
 * Turn ids into names in ONE read — the same `in.(…)` shape `attribution preview` uses — so a report prints a name
 * where it has an id. Row-level security and the API-client tier decide what comes back; an id the read does not
 * return (left the organisation, another organisation's project) keeps its raw value at the print.
 */
async function readNames(ctx, table, column, ids) {
  const unique = [...new Set(ids)].filter((id) => UUID.test(id ?? ''));
  const names = new Map();
  if (unique.length === 0) return names;
  const q = new URLSearchParams({ select: `id,${column}`, id: `in.(${unique.join(',')})` });
  const rows = await authed(ctx, 'GET', `/rest/v1/${table}?${q}`);
  for (const row of Array.isArray(rows) ? rows : []) names.set(row.id, row[column]);
  return names;
}

/**
 * `pmo bid win|lose|decline` (#1789): the outcome of an existing bid, through transition_project with the user's
 * own token (the active-Admin tier of the database guard). A preview unless --apply; both read the project and run
 * the same checks (scripts/lib/pmo-bids.mjs), and the database re-checks role, stage and the contract-value rule.
 */
async function bidOutcome(ctx, positionals, flags) {
  const [outcome, projectId, ...rest] = positionals;
  if (!Object.hasOwn(BID_OUTCOMES, outcome ?? '') || !UUID.test(projectId ?? '') || rest.length) {
    throw usage(`Use:\n${BID_USAGE}`);
  }
  await requireActiveAdmin(ctx, 'bid');
  const q = new URLSearchParams({ select: 'id,name,status,contract_value,contract_value_set_at', id: `eq.${projectId}` });
  const [project] = await authed(ctx, 'GET', `/rest/v1/projects?${q}`);
  if (!project) throw usage(`No project ${projectId} is visible to you.`);
  // A contract date is refused only after the last calendar day anywhere has passed it (UTC+14).
  const today = new Date(ctx.now() + 14 * 3600 * 1000).toISOString().slice(0, 10);
  const input = { ref: flags.ref, date: flags.date, value: flags.value, reason: flags.reason, note: flags.note };
  const plan = planBidOutcome(outcome, input, project, { today });
  if (plan.problems.length) {
    throw new CliError(`The ${outcome} was not recorded; nothing was sent.`, { exit: 2, code: 'bid_outcome_refused', details: plan.problems });
  }
  const summary = { project_id: project.id, name: project.name, from: plan.from, to: plan.to, contract_value: plan.contract_value };
  if (outcome === 'win') Object.assign(summary, { customer_contract_ref: plan.rpc.p_customer_contract_ref, contract_date: plan.rpc.p_contract_date });
  else Object.assign(summary, { lost_reason: plan.rpc.p_lost_reason, lost_note: plan.rpc.p_lost_note ?? null });
  if (!flags.apply) return { applied: false, ...summary, next: 'Run the same command with --apply to record it.' };
  await authed(ctx, 'POST', '/rest/v1/rpc/transition_project', { body: plan.rpc });
  return {
    applied: true,
    ...summary,
    ...(outcome === 'win' ? { erp_project: 'not linked by the CLI; if ERPNext is connected, link it from the project page' } : {}),
  };
}

/**
 * `pmo archive project` (#1794): the update the app's Archive action makes, under the user's own token. Row security and
 * the archive trigger (migration 0353: Admin and Executive only) decide; the role check here only refuses early.
 * A preview unless --confirm; --dry-run is accepted and always previews. Restoring stays in the app.
 */
async function archiveRecord(ctx, positionals, flags) {
  const [kind, projectId, ...rest] = positionals;
  if (kind !== 'project' || !UUID.test(projectId ?? '') || rest.length) {
    throw usage('archive needs a project UUID: pmo archive project <project> [--confirm]');
  }
  const { profile } = await readMe(ctx);
  if (!['Admin', 'Executive'].includes(profile.role) || profile.status !== 'active') {
    throw usage('pmo archive is for an active Admin or Executive.');
  }
  const q = new URLSearchParams({ select: 'id,name,code,status,archived_at', id: `eq.${projectId}` });
  const [project] = await authed(ctx, 'GET', `/rest/v1/projects?${q}`);
  if (!project) throw usage(`No project ${projectId} is visible to you.`);
  const summary = { project_id: project.id, name: project.name, code: project.code, status: project.status };
  if (project.archived_at) return { applied: false, ...summary, archived_at: project.archived_at, next: 'The project is already archived. Restore it in the app.' };
  if (!flags.confirm || flags['dry-run']) return { applied: false, ...summary, next: 'Preview only: nothing was written. Re-run with --confirm, without --dry-run, to archive it.' };
  const archivedAt = new Date(ctx.now()).toISOString();
  const rows = await authed(ctx, 'PATCH', `/rest/v1/projects?${new URLSearchParams({ id: `eq.${project.id}` })}`, {
    body: { archived_at: archivedAt }, headers: { prefer: 'return=representation' },
  });
  // #541: a row-security denial is a 0-row update with no error, never a success.
  if (!rows?.length) throw new CliError('The project was not archived: it no longer exists, or you are not allowed to change it (the database decides).', { code: 'no_rows' });
  return { applied: true, ...summary, archived_at: archivedAt };
}

/** The LoadApi `pmo load` writes through — the user's own token, nothing else (scripts/lib/pmo-load.mjs). */
function loadApi(ctx) {
  const representation = { prefer: 'return=representation' };
  return {
    get: (table, q) => authed(ctx, 'GET', `/rest/v1/${table}?${q}`),
    post: (table, body) => authed(ctx, 'POST', `/rest/v1/${table}`, { body, headers: representation }),
    // `headers` lets a caller ask for more in the same PATCH (pmo correct's gated tables, #1858); the default keeps
    // every load write and the project correction on the plain header they have always sent.
    patch: (table, q, body, headers = representation) => authed(ctx, 'PATCH', `/rest/v1/${table}?${q}`, { body, headers }),
    rpc: (name, body) => authed(ctx, 'POST', `/rest/v1/rpc/${name}`, { body }),
    // Match Companies → New: the authenticated caller's JWT invokes the same synchronous ERP
    // dispatch command, which creates the ERP party and returns its canonical PMO row.
    createExternalCompany: async ({ name, type }) => {
      const id = crypto.randomUUID();
      const result = await authed(ctx, 'POST', '/functions/v1/adapter-dispatch', {
        body: {
          domain: 'companies',
          operation: 'create',
          record: { id, name, type, erp_doc_kind: type === 'Vendor' ? 'supplier' : 'customer' },
          idempotencyKey: crypto.randomUUID(),
        },
      });
      return result?.canonical;
    },
  };
}

async function dispatch(ctx, command, positionals, flags) {
  switch (command) {
    case 'login':
      return login(ctx, flags);
    case 'logout':
      return logout(ctx);
    case 'whoami': {
      const { user, profile } = await readMe(ctx);
      return {
        url: ctx.supabaseUrl,
        id: user.id,
        email: user.email,
        full_name: profile.full_name ?? null,
        role: profile.role ?? null,
        status: profile.status ?? null,
      };
    }
    case 'get': {
      const [table] = positionals;
      if (!table) throw usage('get needs a table');
      assertTable(table, 'read');
      const q = buildQuery({
        select: flags.select,
        filters: flags.filter,
        limit: flags.limit,
        table,
        columns: Object.hasOwn(READ_ONLY_TABLES, table) ? READ_ONLY_TABLES[table] : undefined,
      });
      const qs = q.toString();
      return authed(ctx, 'GET', `/rest/v1/${table}${qs ? `?${qs}` : ''}`);
    }
    case 'create': {
      const [table, payload] = positionals;
      if (!table) throw usage('create needs a table');
      assertTable(table, 'write');
      let body = await readPayload(ctx, payload);
      guardWritePayload(table, body, 'create');
      if (table === 'projects' && (Array.isArray(body) ? body : [body]).some(row => !row.project_manager_id)) {
        const { user, profile } = await readMe(ctx, true);
        const { withDefaultProjectManager } = await import('../pmo-portal/src/lib/projectManagerDefault.mjs');
        const creator = { ...profile, id: user.id };
        body = Array.isArray(body) ? body.map(row => withDefaultProjectManager(row, creator)) : withDefaultProjectManager(body, creator);
      }
      return authed(ctx, 'POST', `/rest/v1/${table}`, { body, headers: { prefer: 'return=representation' } });
    }
    case 'update': {
      const [table, payload] = positionals;
      if (!table) throw usage('update needs a table');
      assertTable(table, 'write');
      if (flags.filter.length === 0) throw usage('update needs at least one --filter naming the rows to change');
      const q = buildQuery({ filters: flags.filter });
      const body = await readPayload(ctx, payload);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) throw usage('update takes one JSON object');
      guardWritePayload(table, body, 'update');
      const rows = await authed(ctx, 'PATCH', `/rest/v1/${table}?${q}`, { body, headers: { prefer: 'return=representation' } });
      if (Array.isArray(rows) && rows.length === 0) {
        throw new CliError('No row was updated — none matched the filter, or you are not allowed to change it (the database decides).', { code: 'no_rows' });
      }
      return rows;
    }
    case 'rpc': {
      const [name, payload] = positionals;
      if (!name) throw usage('rpc needs a function name');
      assertRpc(name);
      const body = await readPayload(ctx, payload, { optional: true });
      if (body === null || typeof body !== 'object' || Array.isArray(body)) throw usage('rpc takes one JSON object of arguments');
      return authed(ctx, 'POST', `/rest/v1/rpc/${name}`, { body });
    }
    case 'load': {
      const [file] = positionals;
      if (!file) throw usage('load needs a JSON file: pmo load <file.json | -> [--dry-run]');
      const doc = await readPayload(ctx, file === '-' ? '-' : `@${file.replace(/^@/, '')}`);
      const problems = validateLoadFile(doc);
      if (problems.length > 0) {
        throw new CliError(`The load file has ${problems.length} problem(s); nothing was sent.`, { exit: 2, code: 'invalid_load_file', details: problems });
      }
      await requireActiveAdmin(ctx, 'load');
      const api = loadApi(ctx);
      const resolved = await resolveLoad(doc, api);
      if (resolved.problems.length > 0) {
        throw new CliError(`${resolved.problems.length} problem(s) must be fixed before loading; nothing was written.`, { exit: 2, code: 'load_preflight', details: resolved.problems });
      }
      const dryRun = Boolean(flags['dry-run']);
      try {
        const actions = await applyLoad(resolved.plan, api, { dryRun });
        return { dry_run: dryRun, counts: countActions(actions), actions };
      } catch (e) {
        const err = e instanceof CliError ? e : new CliError(e?.message ?? String(e), { code: e?.code });
        err.details = { cause: err.details ?? null, ...(e?.loadReport ?? {}) };
        throw err;
      }
    }
    case 'correct': {
      const [kind, ...extra] = positionals;
      if (!['project', 'contract-line', 'budget-line'].includes(kind) || extra.length > 0) {
        throw usage('correct needs project, contract-line or budget-line: pmo correct <kind> (--code <code> | --name <name> --client <legal name>) [--line-key <key> | --line <row json | @file>] --set <field>=<value> ... [--dry-run]');
      }
      let sets;
      try {
        sets = parseSets(flags.set ?? []);
      } catch (e) {
        throw usage(e.message);
      }
      const misplaced = [['--line-key', kind !== 'contract-line' && flags['line-key'] !== undefined], ['--line', kind !== 'budget-line' && flags.line.length > 0]]
        .filter(([, used]) => used).map(([name]) => name);
      if (misplaced.length > 0) throw usage(`pmo correct ${kind} does not take ${misplaced.join(' or ')}`);
      if (flags.code !== undefined && (flags.name !== undefined || flags.client !== undefined)) throw usage('name the project by --code, or by --name with --client, not both');
      if (flags.line.length > 1) throw usage('--line may be given once');
      const line = flags.line.length ? await readPayload(ctx, flags.line[0]) : undefined;
      const { problems } = validateSets(kind, sets);
      if (problems.length > 0) throw new CliError(`${problems.length} problem(s); nothing was sent.`, { exit: 2, code: 'invalid_correction', details: problems });
      await requireActiveAdmin(ctx, 'correct');
      try {
        return await correct(kind, { code: flags.code, name: flags.name, client: flags.client, key: flags['line-key'], line }, sets, loadApi(ctx), { dryRun: Boolean(flags['dry-run']) });
      } catch (e) {
        if (!(e instanceof CorrectionError)) throw e;
        throw new CliError(e.message, { exit: e.exit, code: e.code, details: e.details });
      }
    }
    case 'stages': {
      const [projectId] = positionals;
      if (!projectId || !UUID.test(projectId)) throw usage('stages needs a project UUID: pmo stages <project>');
      await requireActiveAdmin(ctx, 'stages');
      return readStageEntries(ctx, projectId);
    }
    case 'stage-date': {
      const [projectId, stage, enteredOn] = positionals;
      if (!projectId || !UUID.test(projectId) || !stage || !enteredOn || positionals.length !== 3) {
        throw usage('stage-date needs a project UUID, stage name and date: pmo stage-date <project> "<Stage name>" <YYYY-MM-DD>');
      }
      if (!validIsoDate(enteredOn)) throw usage('stage-date needs a real date in YYYY-MM-DD format');
      await requireActiveAdmin(ctx, 'stage-date');
      const entries = await readStageEntries(ctx, projectId);
      const entry = [...(Array.isArray(entries) ? entries : [])].reverse().find((candidate) => candidate.stage === stage);
      if (!entry) throw usage(`No '${stage}' stage entry was found for project ${projectId}.`);
      await authed(ctx, 'POST', '/rest/v1/rpc/redate_stage_entry', {
        body: { p_entry_id: entry.id, p_entered_on: enteredOn },
      });
      return { project_id: projectId, entry_id: entry.id, stage, entered_on: enteredOn };
    }
    case 'bid':
      return bidOutcome(ctx, positionals, flags);
    case 'archive':
      return archiveRecord(ctx, positionals, flags);
    case 'purchases':
      return purchases(ctx, positionals, flags);
    case 'erp':
      return erp(ctx, positionals);
    case 'connect':
      return connectStock(ctx, positionals, flags);
    case 'documents':
      return documents(ctx, positionals, flags);
    case 'm365':
      return m365(ctx, positionals);
    case 'budgets':
      return budgets(ctx, positionals, flags);
    case 'accounts':
      return accounts(ctx, positionals, flags);
    case 'attribution':
      return attribution(ctx, positionals, flags);
    case 'equipment':
      return equipment(ctx, positionals, flags);
    case 'tm':
      return timeAndMaterials(ctx, positionals, flags);
    case 'org':
      return org(ctx, positionals, flags);
    case 'material':
      return materialCommand(ctx, positionals, flags);
    default:
      throw usage(`Unknown command '${command}'.\n${USAGE}`);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Read a whole file (or stdin for '-') as text. */
async function readText(ctx, arg) {
  if (arg === '-') {
    const chunks = [];
    for await (const c of ctx.stdin) chunks.push(c);
    return Buffer.concat(chunks.map((c) => (typeof c === 'string' ? Buffer.from(c) : c))).toString('utf8');
  }
  const file = arg.replace(/^@/, '');
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (e) {
    throw usage(`Could not read ${file}: ${e.code ?? e.message}`);
  }
}

/**
 * `pmo purchases` (#1319, FR-PFE-060..063). Every check is the database's: the link RPC decides link / skip /
 * refused per row, and --dry-run runs that same RPC with p_dry_run = true (it rolls back every write).
 */
async function erp(ctx, positionals) {
  const [action] = positionals;
  if (!['readiness', 'list-projects', 'verify-links'].includes(action)) throw usage('Use pmo erp readiness, list-projects or verify-links.');
  const invoke = (setupAction) => authed(ctx, 'POST', '/functions/v1/external-set-company', {
    body: { tier: 'erpnext', setupAction },
  });
  if (action === 'readiness') return invoke('readiness');
  if (action === 'list-projects') return invoke('list-projects');
  return invoke('verify-links');
}

/**
 * `pmo connect stock` (#1508, AC-OSP-001). Stock proposing, listing, bulk accepting, resolving and dismissing
 * for an organization bound to Odoo.
 */
async function connectStock(ctx, positionals, flags) {
  const [sub, action] = positionals;
  if (sub !== 'stock' || !['propose', 'list', 'accept', 'resolve', 'dismiss'].includes(action)) {
    throw usage('Use pmo connect stock propose|list|accept|resolve|dismiss ...');
  }
  const tier = flags.tier;
  if (['propose', 'list', 'accept', 'resolve'].includes(action) && !tier) {
    throw usage(`pmo connect stock ${action} requires --tier <tier>`);
  }

  const STOCK_KINDS = ['stock_item', 'stock_warehouse'];
  const countLine = (kind, c = {}) => `  ${kind}: link=${c[kind]?.link ?? 0}, review=${c[kind]?.review ?? 0}`;
  const stockList = (body = {}) => authed(ctx, 'POST', '/functions/v1/external-set-company', { body: { tier, setupAction: 'stock-list', ...body } });

  if (action === 'propose') {
    const data = await authed(ctx, 'POST', '/functions/v1/external-set-company', {
      body: { tier, setupAction: 'stock-propose' },
    });
    if (flags.json) return data;
    const { runId, stagedCounts = {}, proposedCounts = {} } = data;
    const lines = [
      `Stock proposals generated (run: ${runId ?? 'unknown'}).`,
      `Staged: stock_item=${stagedCounts.stock_item ?? 0}, stock_warehouse=${stagedCounts.stock_warehouse ?? 0}`,
      `Proposed counts (link = ready to accept, review = needs a decision):`,
      ...STOCK_KINDS.map((k) => countLine(k, proposedCounts)),
      ``,
      `Next: run 'pmo connect stock list --tier ${tier}' to inspect rows, or 'pmo connect stock accept --tier ${tier}' to preview accepting links.`,
    ];
    return new Printed(`${lines.join('\n')}\n`);
  }

  if (action === 'list') {
    const first = await stockList();
    const proposals = [...(first.proposals ?? [])];
    for (let page = first; page.nextAfterId; ) {
      page = await stockList({ afterId: page.nextAfterId });
      proposals.push(...(page.proposals ?? []));
    }
    if (flags.json) return { ...first, proposals, nextAfterId: null };
    const lines = [
      `Stock proposals for tier ${tier}:`,
      `Counts (whole run):`,
      ...STOCK_KINDS.map((k) => countLine(k, first.counts)),
      ``,
    ];
    if (proposals.length === 0) {
      lines.push('No open proposals.');
    } else {
      lines.push(`Open rows (${proposals.length}):`);
      for (const p of proposals) {
        const pmoDesc = [p.pmo_code, p.pmo_name].filter(Boolean).join(' ') || p.pmo_ids?.join(',') || 'none';
        const extDesc = [p.erp_code, p.erp_name].filter(Boolean).join(' ') || p.external_ids?.join(',') || 'none';
        lines.push(`- [${p.kind}] ${pmoDesc} (proposal ${p.id})`);
        lines.push(`  outcome: ${p.outcome}`);
        lines.push(`  reason: ${p.reason_text || (p.outcome === 'link' ? `Proposed link with ${extDesc}` : 'Needs a decision')}`);
        if (p.outcome === 'review') {
          if (p.external_ids?.length) {
            const pmoId = p.pmo_ids?.[0] ?? '<pmo-id>';
            lines.push(`  candidates: PMO=${pmoDesc} (${pmoId}), ERP=${extDesc} (${p.external_ids[0]})`);
            lines.push(`  next command to resolve:`);
            lines.push(`    pmo connect stock resolve --tier ${tier} --proposal ${p.id} --pmo ${pmoId} --external ${p.external_ids[0]} --confirm`);
          }
          lines.push(`  or to dismiss:`);
          lines.push(`    pmo connect stock dismiss --proposal ${p.id} --confirm`);
        } else if (p.outcome === 'link') {
          lines.push(`  next command: pmo connect stock accept --tier ${tier} --confirm`);
        }
      }
    }
    return new Printed(`${lines.join('\n')}\n`);
  }

  if (action === 'accept') {
    if (!flags.confirm) {
      // A preview is the list: accepting has no dry run, so nothing here may call it.
      const { counts = {} } = await stockList();
      if (flags.json) return { dry_run: true, counts };
      const link = STOCK_KINDS.reduce((n, k) => n + (counts[k]?.link ?? 0), 0);
      const review = STOCK_KINDS.reduce((n, k) => n + (counts[k]?.review ?? 0), 0);
      const lines = [
        `Preview: ${link} would be linked, ${review} need a decision.`,
        ...STOCK_KINDS.map((k) => `  ${k}: ${counts[k]?.link ?? 0} would be linked, ${counts[k]?.review ?? 0} need a decision`),
        ``,
        `Pass --confirm to apply these links.`,
      ];
      return new Printed(`${lines.join('\n')}\n`);
    }
    // One call per stock kind: a call without a kind would accept every open proposal of every kind.
    const results = [];
    for (const kind of STOCK_KINDS) {
      results.push(await authed(ctx, 'POST', '/functions/v1/external-set-company', { body: { tier, setupAction: 'accept-proposals', kind } }));
    }
    if (flags.json) return results;
    const linked = results.reduce((n, r) => n + STOCK_KINDS.reduce((m, k) => m + (r.counts?.[k]?.link ?? 0), 0), 0);
    const open = results.reduce((n, r) => n + STOCK_KINDS.reduce((m, k) => m + (r.counts?.[k]?.left_open ?? 0), 0), 0);
    const remaining = results.reduce((n, r) => n + (r.remaining ?? 0), 0);
    const lines = [`Applied: ${linked} linked, ${open} stay open.`];
    STOCK_KINDS.forEach((k, i) => lines.push(`  ${k}: ${results[i].counts?.[k]?.link ?? 0} linked, ${results[i].counts?.[k]?.left_open ?? 0} stay open`));
    if (remaining > 0) lines.push(``, `${remaining} more are waiting: run the same command again.`);
    if (open > 0) lines.push(``, `Next: run 'pmo connect stock list --tier ${tier}' to inspect rows left open.`);
    return new Printed(`${lines.join('\n')}\n`);
  }

  if (action === 'resolve') {
    if (!flags.proposal) throw usage('pmo connect stock resolve requires --proposal <id>');
    if (!flags.pmo) throw usage('pmo connect stock resolve requires --pmo <id>');
    if (!flags.external) throw usage('pmo connect stock resolve requires --external <id>');
    if (!flags.confirm) {
      const msg = [
        `Dry run: would resolve proposal ${flags.proposal} linking PMO ${flags.pmo} to ERP ${flags.external}.`,
        `Pass --confirm to apply.`,
      ].join('\n');
      return flags.json ? { dry_run: true, proposal: flags.proposal, pmo: flags.pmo, external: flags.external } : new Printed(`${msg}\n`);
    }
    const data = await authed(ctx, 'POST', '/functions/v1/external-set-company', {
      body: {
        tier,
        setupAction: 'decide-review',
        id: flags.proposal,
        choice: { action: 'link', pmoId: flags.pmo, externalId: flags.external },
      },
    });
    if (flags.json) return data;
    return new Printed(`Resolved proposal ${flags.proposal} linking PMO ${flags.pmo} to ERP ${flags.external}.\n`);
  }

  if (action === 'dismiss') {
    if (!flags.proposal) throw usage('pmo connect stock dismiss requires --proposal <id>');
    if (!flags.confirm) {
      const msg = [
        `Dry run: would dismiss proposal ${flags.proposal}.`,
        `Pass --confirm to apply.`,
      ].join('\n');
      return flags.json ? { dry_run: true, proposal: flags.proposal } : new Printed(`${msg}\n`);
    }
    const data = await authed(ctx, 'POST', '/functions/v1/external-set-company', {
      body: {
        tier: tier ?? 'odoo',
        setupAction: 'decide-review',
        id: flags.proposal,
        choice: { action: 'dismiss' },
      },
    });
    if (flags.json) return data;
    return new Printed(`Dismissed proposal ${flags.proposal}.\n`);
  }
}

const DOCUMENT_COLUMNS = ['project_id', 'budget_version_id', 'procurement_id', 'drive_id', 'item_id', 'web_url', 'name', 'kind'];
async function documents(ctx, positionals, flags) {
  const [sub, arg] = positionals;
  if (sub === 'list') {
    if (!flags.project || !UUID.test(String(flags.project))) throw usage('documents list requires --project <uuid>');
    const q = new URLSearchParams({ select: READ_ONLY_TABLES.project_documents.join(','), project_id: `eq.${flags.project}`, order: 'created_at.desc' });
    return authed(ctx, 'GET', `/rest/v1/project_documents?${q}`);
  }
  if (sub === 'create') return documentCreate(ctx, flags);
  if (sub === 'upload') return documentUpload(ctx, arg, positionals[2], flags);
  if (sub !== 'link' || !arg) throw usage(`Use pmo documents list --project <id>, documents link <json|csv|-> [--dry-run],\n${DOCUMENT_CREATE_USAGE},\nor ${DOCUMENT_UPLOAD_USAGE}.`);
  let rows;
  if (Boolean(flags.csv) || /\.csv$/i.test(arg)) {
    const parsed = parseCsv(await readText(ctx, arg));
    const [header, ...body] = parsed;
    if (!header) throw usage('The document link file has no rows');
    const names = header.map((x) => x.trim());
    const problems = names.filter((x) => !DOCUMENT_COLUMNS.includes(x)).map((x) => `unknown column '${x}'`);
    if (new Set(names).size !== names.length) problems.push('duplicate CSV column');
    body.forEach((cells, i) => { if (cells.length > names.length) problems.push(`row ${i + 1} has more cells than the header`); });
    if (problems.length) throw new CliError(`The link file has ${problems.length} problem(s); nothing was sent.`, { exit: 2, code: 'invalid_document_links', details: problems });
    rows = body.map((cells) => Object.fromEntries(names.map((n, i) => [n, (cells[i] ?? '').trim()]).filter(([, v]) => v)));
  } else rows = await readPayload(ctx, arg === '-' ? '-' : `@${arg.replace(/^@/, '')}`);
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_BATCH) throw usage(`Document link file must contain 1 to ${MAX_BATCH} rows`);
  const problems = [];
  rows.forEach((r, i) => {
    if (!r || typeof r !== 'object' || Array.isArray(r)) { problems.push(`row ${i + 1}: expected object`); return; }
    const targets = ['project_id','budget_version_id','procurement_id'].filter((k) => typeof r[k] === 'string' && r[k]);
    if (targets.length !== 1) problems.push(`row ${i + 1}: specify exactly one project_id, budget_version_id or procurement_id`);
    for (const k of Object.keys(r)) if (!DOCUMENT_COLUMNS.includes(k)) problems.push(`row ${i + 1}: unknown field '${k}'`);
    for (const k of [...targets, 'drive_id','item_id','web_url','name']) if (typeof r[k] !== 'string' || !r[k].trim()) problems.push(`row ${i + 1}: ${k} is required`);
    if (!['file','folder'].includes(r.kind)) problems.push(`row ${i + 1}: kind must be file or folder`);
  });
  if (problems.length) throw new CliError(`The link file has ${problems.length} problem(s); nothing was sent.`, { exit: 2, code: 'invalid_document_links', details: problems });
  const dryRun = Boolean(flags['dry-run']);
  const result = await authed(ctx, 'POST', '/rest/v1/rpc/link_m365_documents_batch', { body: { p_rows: rows, p_dry_run: dryRun } });
  return result;
}

const DOCUMENT_CREATE_USAGE = 'documents create --project <id> --category <c> --title <t> [--code <c>] [--revision <r>] [--date <YYYY-MM-DD>] [--file <path>] [--confirm]';
const DOCUMENT_UPLOAD_USAGE = 'documents upload <document-id> <path> [--confirm]';

/** Read a local file for upload and check it against the app's file rules; refused before any request. */
function readUploadFile(file) {
  const name = path.basename(file);
  let bytes;
  try {
    // the size is checked from the file's metadata first, so a huge file is never read into memory
    const check = checkFile(name, fs.statSync(file).size);
    if (check.problem) throw new CliError(`${check.problem}; nothing was sent.`, { exit: 2, code: 'invalid_document_file' });
    bytes = fs.readFileSync(file);
    return { name, bytes, contentType: check.contentType };
  } catch (e) {
    if (e instanceof CliError) throw e;
    throw usage(`Could not read ${file}: ${e.code ?? e.message}`);
  }
}

/**
 * `pmo documents create` (#1857): one register entry, previewed unless --confirm. The guard (0884) admits the POST for
 * active Admin, Executive, Project Manager and Finance; the table's row policy is the authority.
 */
async function documentCreate(ctx, flags) {
  const { problems, entry } = planEntry({ project: flags.project, category: flags.category, title: flags.title, code: flags.code, revision: flags.revision, date: flags.date }, (v) => UUID.test(v));
  if (problems.length) throw new CliError(`The entry has ${problems.length} problem(s); nothing was sent.`, { exit: 2, code: 'invalid_document', details: problems });
  const upload = flags.file ? readUploadFile(String(flags.file)) : null;
  const q = new URLSearchParams({ select: 'id,name,code', id: `eq.${entry.project_id}` });
  const [project] = (await authed(ctx, 'GET', `/rest/v1/projects?${q}`)) ?? [];
  if (!project) throw new CliError('Project not found, or you cannot see it; nothing was written.', { code: 'project_not_found' });
  const filePreview = upload ? { name: upload.name, bytes: upload.bytes.length, content_type: upload.contentType } : null;
  if (!flags.confirm) return { dry_run: true, project, document: { ...entry, status: 'Draft' }, file: filePreview, next: 'Pass --confirm to create this entry.' };
  const creds = requireSession(ctx);
  const created = await authed(ctx, 'POST', '/rest/v1/project_documents', { headers: { prefer: 'return=representation' }, body: { ...entry, author_id: creds.user?.id ?? null } });
  const document = Array.isArray(created) ? created[0] : created;
  // the database resolves the name against the organisation's live categories; say so when it fell back to Other (#2579)
  const note = categoryResolutionNote(entry.category, document);
  const extra = note ? { category_note: note } : {};
  if (!upload) return { dry_run: false, document, file: null, ...extra };
  try {
    return { dry_run: false, document, file: await storeDocumentFile(ctx, document.id, upload, document), ...extra };
  } catch (e) {
    // the entry exists: name it, so the next step finishes it instead of creating a second one
    throw new CliError(`The entry was created (${document.id}) but its file was not stored: ${e.message} Finish with: pmo documents upload ${document.id} <file> --confirm`,
      { code: 'document_created_file_not_stored', details: { document_id: document.id, cause: e.code ?? null } });
  }
}

/** `pmo documents upload` (#1857): attach a private file to a Draft entry, previewed unless --confirm. */
async function documentUpload(ctx, documentId, file, flags) {
  if (!documentId || !UUID.test(String(documentId)) || !file) throw usage(`Use pmo ${DOCUMENT_UPLOAD_USAGE}`);
  const upload = readUploadFile(String(file));
  const doc = await readUploadTarget(ctx, documentId);
  const target = storagePath(doc.org_id, doc.project_id, doc.id, upload.name);
  // the store is create-only (x-upsert false): the same name as the current file would be refused, so refuse it here
  if (doc.file_path === target) throw new CliError('The entry already holds a file with this name; upload it under a new file name. Nothing was uploaded.', { code: 'document_file_name_in_use' });
  const document = { id: doc.id, title: doc.title, status: doc.status };
  if (!flags.confirm) {
    // only the author or an Admin may upload; the CLI does not know the caller's role, so a non-author gets a warning
    const warning = doc.author_id !== requireSession(ctx).user?.id ? { warning: 'You did not create this entry. Only its author or an Admin can upload; the upload is refused otherwise.' } : {};
    return { dry_run: true, document, file: { name: upload.name, bytes: upload.bytes.length, content_type: upload.contentType, path: target, replaces: doc.file_path ?? null }, ...warning, next: 'Pass --confirm to upload this file.' };
  }
  return { dry_run: false, document, file: await storeDocumentFile(ctx, documentId, upload, doc) };
}

async function readUploadTarget(ctx, documentId) {
  const q = new URLSearchParams({ select: 'id,org_id,project_id,title,status,source,file_path,author_id', id: `eq.${documentId}` });
  const [doc] = (await authed(ctx, 'GET', `/rest/v1/project_documents?${q}`)) ?? [];
  const refusal = uploadRefusal(doc);
  if (refusal) throw new CliError(`${refusal.message} Nothing was uploaded.`, { code: refusal.code });
  return doc;
}

/**
 * Store the object, then record it on the entry (the app's order: prepareUpload, then confirmUpload), then remove the
 * replaced object. The path comes from the row the server returned. A record step that fails or lands on no row removes
 * the object just stored (best effort, as the app does), so a rerun is not blocked by it. When the record step's reply
 * is lost (no HTTP answer, or a 5xx), the entry is read back first: if it names the new path the object is kept and the
 * upload reported complete; if the read-back also fails the object is kept and the command exits non-zero (#2337).
 */
async function storeDocumentFile(ctx, documentId, upload, known) {
  const doc = known ?? (await readUploadTarget(ctx, documentId));
  const target = storagePath(doc.org_id, doc.project_id, doc.id, upload.name);
  await authed(ctx, 'POST', `/storage/v1/object/${DOCUMENT_BUCKET}/${target}`, {
    headers: { 'content-type': upload.contentType, 'x-upsert': 'false' },
    raw: upload.bytes,
  });
  const removeStored = () => authed(ctx, 'DELETE', `/storage/v1/object/${DOCUMENT_BUCKET}`, { body: { prefixes: [target] } }).then(() => true, () => false);
  let confirmedByReadBack = false;
  let updated;
  try {
    updated = await authed(ctx, 'PATCH', `/rest/v1/project_documents?id=eq.${doc.id}`, { headers: { prefer: 'return=representation' }, body: { file_path: target, source: 'upload' } });
  } catch (e) {
    // A refusal (4xx) means the record did not commit. A dropped connection or a 5xx may have lost the reply of a record
    // step that did commit, and removing the object then would leave the entry naming a file that is gone (#2337).
    if (e instanceof CliError && e.status !== undefined && e.status < 500) {
      await removeStored();
      throw e;
    }
    let named;
    try {
      named = (await readUploadTarget(ctx, doc.id)).file_path;
    } catch {
      throw new CliError(`The record step's reply was lost and the entry could not be read back, so it is not known whether the entry names the new file. The file is kept at ${target}. Check the entry in the app, then run the upload again.`, { code: 'document_upload_unconfirmed' });
    }
    if (named !== target) {
      await removeStored();
      throw e;
    }
    // The record step committed: keep the object, and finish as a success below.
    updated = [{ id: doc.id }];
    confirmedByReadBack = true;
  }
  if (!Array.isArray(updated) || updated.length !== 1) {
    const where = (await removeStored()) ? 'the stored file was removed' : `the file is still stored at ${target}`;
    throw new CliError(`The document entry was not updated, and ${where}. Check the entry in the app.`, { code: 'document_not_updated' });
  }
  const replaced = doc.file_path && doc.file_path !== target ? doc.file_path : null;
  if (replaced) {
    try {
      await authed(ctx, 'DELETE', `/storage/v1/object/${DOCUMENT_BUCKET}`, { body: { prefixes: [replaced] } });
    } catch {
      // non-fatal, as in the app: the entry already points at the new file
    }
  }
  return { path: target, bytes: upload.bytes.length, replaced, ...(confirmedByReadBack ? { note: 'The record step reply was lost; the entry was read back and names the new file, so the upload is complete.' } : {}) };
}

async function m365(ctx, positionals) {
  if (positionals[0] !== 'status') throw usage('Use pmo m365 status.');
  const [settings, sweeps, connection] = await Promise.all([
    authed(ctx, 'GET', '/rest/v1/org_m365_document_settings?select=default_site_id,default_site_name,default_drive_id,default_drive_name,updated_at'),
    authed(ctx, 'GET', '/rest/v1/m365_record_folder_sweeps?select=state,counts,unmatched,unmatched_truncated,updated_at'),
    authed(ctx, 'POST', '/functions/v1/m365-token-custody', { body: { action: 'connection_status' } }),
  ]);
  return { default_library: settings?.[0] ?? null, connection, last_folder_sweep: sweeps?.[0] ?? null };
}

/**
 * A PMO-owned organisation (no connected ERP) records the receipt through the RPC the app uses (#1866 B). Whole purchase
 * only: the RPC takes no lines. The intent is the import batch id, so a retry with it is refused by the unique index
 * instead of recording twice. Role, org and feature rules are the RPC's (and the guard's).
 */
async function receiveNative(ctx, { procurementId, status, date, intent, lines, dryRun }) {
  if (lines.length) {
    throw new CliError('--line is not available on an organisation that records purchases in PMO: the receipt covers the whole purchase.', {
      exit: 2, code: 'receipt_lines_unsupported_tier', hint: 'Run again without --line, or enter the line quantities in the app: Procurement, open the purchase, Record goods receipt.' });
  }
  const body = { p_procurement_id: procurementId, p_status: status, p_receipt_date: date, p_import_key: 'cli-receipt', p_import_batch_id: intent, p_imported_at: new Date(ctx.now()).toISOString() };
  if (dryRun) return { dry_run: true, intent, rpc: 'create_procurement_receipt', body };
  ctx.stderr.write(`intent: ${intent}\n`);
  try {
    return { intent, receipt: await authed(ctx, 'POST', '/rest/v1/rpc/create_procurement_receipt', { body }) };
  } catch (e) {
    if (!(e instanceof CliError)) throw e;
    e.hint ??= e.code === '42501' ? 'Only an Admin or Project Manager can record a goods receipt, and only in their own organisation.'
      : e.code === '23505' ? 'This intent is already recorded: the receipt exists. Run again without --intent to record another.' : undefined;
    e.details = { ...(e.details && typeof e.details === 'object' ? e.details : {}), intent };
    throw e;
  }
}

/** `pmo purchases receive` (#1866): the app's goods-receipt command, under one intent (record id = idempotency key). */
async function receive(ctx, procurementId, flags) {
  if (!procurementId || !UUID.test(procurementId)) throw usage('purchases receive needs a purchase id: pmo purchases receive <procurement-id (uuid)> [--line <item>=<qty> ...] [--dry-run]');
  const parsed = parseLineFlags(flags.line);
  const status = flags.status ?? (parsed.lines?.length ? 'Partial' : 'Complete');
  const date = flags.date ?? new Date(ctx.now()).toISOString().slice(0, 10);
  const intent = flags.intent ?? crypto.randomUUID();
  const problems = [...(parsed.problems ?? [])];
  if (!RECEIPT_STATUSES.includes(status)) problems.push(`--status must be ${RECEIPT_STATUSES.join(' or ')}`);
  if (!isReceiptDate(date)) problems.push('--date must be a real calendar date (YYYY-MM-DD)');
  if (!UUID.test(intent)) problems.push('--intent must be a uuid (the one printed by an earlier run)');
  if (problems.length) throw new CliError(`The receipt has ${problems.length} problem(s); nothing was sent.`, { exit: 2, code: 'invalid_receipt', details: problems });
  const owned = await authed(ctx, 'GET', '/rest/v1/external_domain_ownership?select=domain,external_tier&domain=eq.procurement');
  if (!Array.isArray(owned) || owned.length === 0) return receiveNative(ctx, { procurementId, status, date, intent, lines: parsed.lines ?? [], dryRun: Boolean(flags['dry-run']) });
  // Per-line quantities are a tier capability, not a plan detail: only the Odoo receipt shape carries them.
  // On any other tier the server would ignore them and receive the whole open purchase.
  const lineRefusal = receiptLineTierRefusal(owned[0]?.external_tier, parsed.lines ?? []);
  if (lineRefusal) throw new CliError(lineRefusal.message, { exit: 2, code: 'receipt_lines_unsupported_tier', hint: lineRefusal.hint });
  const command = receiptCommand({ procurementId, status, date, lines: parsed.lines ?? [], intent });
  if (flags['dry-run']) return { dry_run: true, intent, command };
  // Printed BEFORE the dispatch: a hung run still leaves the retry id to re-run with the same --intent.
  ctx.stderr.write(`intent: ${intent}\n`);
  try {
    const result = await authed(ctx, 'POST', '/functions/v1/adapter-dispatch', { body: command });
    return { intent, external_id: result?.externalRecordId, receipt: result?.canonical };
  } catch (e) {
    if (!(e instanceof CliError)) throw e;
    e.hint ??= receiptHint(e.code, e.message);
    e.details = { ...(e.details && typeof e.details === 'object' ? e.details : {}), intent };
    throw e;
  }
}

async function purchases(ctx, positionals, flags) {
  const [sub, arg] = positionals;
  if (sub === 'pay-captured') {
    const allowed = new Set(['invoice-document', 'amount', 'date', 'intent', 'confirm', 'dry-run', 'url', 'key', 'timeout', 'filter', 'line', 'feature']);
    if (positionals.length !== 2 || !UUID.test(String(arg ?? '')) || !UUID.test(String(flags['invoice-document'] ?? '')) || !UUID.test(String(flags.intent ?? '')) ||
        typeof flags.amount !== 'string' || !/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(flags.amount) || !Number.isFinite(Number(flags.amount)) || Number(flags.amount) <= 0 ||
        !validIsoDate(flags.date) || (flags.confirm && flags['dry-run']) ||
        Object.keys(flags).some(key => !allowed.has(key)) || flags.filter.length || flags.line.length || flags.feature.length) {
      throw usage('purchases pay-captured needs a purchase UUID, --invoice-document UUID, positive --amount, --date YYYY-MM-DD and --intent UUID');
    }
    const request = { domain: 'procurement', operation: 'create', idempotencyKey: flags.intent,
      record: { id: flags.intent, procurementId: arg, erp_doc_kind: 'payment', capturedInvoiceDocumentId: flags['invoice-document'], paid_amount: Number(flags.amount), date: flags.date } };
    if (!flags.confirm) return { dry_run: true, request };
    return authed(ctx, 'POST', '/functions/v1/adapter-dispatch', { body: request });
  }
  if (sub === 'assign') {
    if (!arg) throw usage('purchases assign needs a file: pmo purchases assign <file.json|-> [--apply --revision <revision>]');
    if (flags.apply && (typeof flags.revision !== 'string' || !flags.revision.trim())) throw usage('purchases assign --apply needs --revision from the preview');
    if (!flags.apply && flags.revision !== undefined) throw usage('--revision only goes with --apply');
    let rows;
    try { rows = JSON.parse(await readText(ctx, arg)); }
    catch { throw new CliError('The assignment file is not valid JSON; nothing was sent.', { exit: 2, code: 'invalid_assignment_file' }); }
    const api = { capture: (body) => authed(ctx, 'POST', '/functions/v1/purchase-capture', { body }) };
    try {
      const report = await runCaptureAssignments(api, rows, { dryRun: !flags.apply, revision: flags.revision, file: arg });
      return report.complete === false || report.counts.refused > 0 ? new Reported(report, 2) : report;
    } catch (error) {
      if (error.problems) throw new CliError(error.message, { exit: 2, code: 'invalid_assignment_file', details: error.problems });
      if (error instanceof CliError) {
        if (error.status && error.status >= 400 && error.status < 500) error.exit = 2;
        else if (flags.apply) {
          error.details = { revision: flags.revision, file: arg };
          error.hint = 'The result is unknown; retry the same command with the same file and revision. Rows already applied are skipped.';
        }
      }
      throw error;
    }
  }
  if (sub === 'capture-report') {
    if (arg || Boolean(flags.all) === (flags.project !== undefined)) throw usage('purchases capture-report needs exactly one of --all or --project');
    if (flags.project !== undefined && !UUID.test(String(flags.project))) throw usage('--project must be a project UUID');
    try {
      const report = await authed(ctx, 'POST', '/functions/v1/purchase-capture', { body: { action: 'report', scope: { projectId: flags.project ?? null } } });
      const note = sourceSettingsNote(report);
      if (note) ctx.stderr.write(`${note}\n`);
      return report.complete === false ? new Reported(report, 2) : report;
    } catch (error) {
      if (error instanceof CliError && error.status >= 400 && error.status < 500) error.exit = 2;
      throw error;
    }
  }
  if (sub === 'capture') {
    if (arg || Boolean(flags.all) === (flags.project !== undefined) || Boolean(flags['dry-run']) === Boolean(flags.apply)) {
      throw usage('purchases capture needs exactly one of --all or --project and one of --dry-run or --apply');
    }
    if (flags.project !== undefined && !UUID.test(String(flags.project))) throw usage('--project must be a project UUID');
    if (flags.apply && (typeof flags.revision !== 'string' || !flags.revision.trim() || !UUID.test(String(flags.request ?? '')))) {
      throw usage('purchases capture --apply needs --revision and --request UUID from the preview');
    }
    const api = { capture: (body) => authed(ctx, 'POST', '/functions/v1/purchase-capture', { body }) };
    try {
      const run = { projectId: flags.project ?? null, dryRun: Boolean(flags['dry-run']), revision: flags.revision, requestId: flags.request };
      const report = await captureHistory(api, run);
      for (const note of [sourceSettingsNote(report), captureProgressNote(report, run)]) if (note) ctx.stderr.write(`${note}\n`);
      return report.complete === false ? new Reported(report, 2) : report;
    } catch (error) {
      if (error instanceof CliError) {
        if (error.status && error.status >= 400 && error.status < 500) error.exit = 2;
        else if (flags.apply) {
          error.details = { request_id: flags.request, revision: flags.revision, project_id: flags.project ?? null };
          error.hint = 'The result is unknown; retry the same command with the same request and revision.';
        }
      }
      throw error;
    }
  }
  if (sub === 'orphans') {
    const view = flags['include-set-aside'] ? 'erp_purchase_orphans_all' : 'erp_purchase_orphans';
    const q = new URLSearchParams({ select: PURCHASE_READ_VIEWS[view].join(','), order: 'doc_date.desc,id.asc' });
    if (flags.project !== undefined) {
      if (!UUID.test(String(flags.project))) throw usage(`--project must be a project id (uuid): got '${flags.project}'`);
      q.set('project_ids', `cs.{${flags.project}}`);
    }
    if (flags.limit !== undefined) {
      if (!/^[1-9]\d*$/.test(String(flags.limit))) throw usage(`--limit must be a positive integer: got '${flags.limit}'`);
      q.set('limit', String(flags.limit));
    }
    return authed(ctx, 'GET', `/rest/v1/${view}?${q}`);
  }
  if (sub === 'link') {
    if (!arg) throw usage('purchases link needs a file: pmo purchases link <file.json|file.csv|-> [--dry-run]');
    const invalid = (problems) =>
      new CliError(`The link file has ${problems.length} problem(s); nothing was sent.`, { exit: 2, code: 'invalid_link_file', details: problems });
    let rows;
    if (Boolean(flags.csv) || /\.csv$/i.test(arg)) {
      try {
        rows = rowsFromCsv(await readText(ctx, arg));
      } catch (e) {
        if (e instanceof LinkFileError) throw invalid(e.problems);
        throw e;
      }
    } else {
      rows = await readPayload(ctx, arg === '-' ? '-' : `@${arg.replace(/^@/, '')}`);
    }
    const problems = validateLinkRows(rows);
    if (problems.length > 0) throw invalid(problems);
    const dryRun = Boolean(flags['dry-run']);
    const api = { rpc: (name, body) => authed(ctx, 'POST', `/rest/v1/rpc/${name}`, { body }) };
    const report = await runLink(api, rows, { dryRun });
    // Exit 1 when a call failed, or a real run refused a row (as `pmo load` does for a refused write).
    const failed = report.error !== undefined || (!dryRun && report.counts.refused > 0);
    return failed ? new Reported(report, 1) : report;
  }
  if (sub === 'set-aside') {
    if (!arg) throw usage('purchases set-aside needs a file: pmo purchases set-aside <file.json|file.csv|-> [--undo] [--dry-run]');
    const invalid = (problems) =>
      new CliError(`The set-aside file has ${problems.length} problem(s); nothing was sent.`, { exit: 2, code: 'invalid_set_aside_file', details: problems });
    let rows;
    if (Boolean(flags.csv) || /\.csv$/i.test(arg)) {
      try {
        rows = setAsideRowsFromCsv(await readText(ctx, arg));
      } catch (e) {
        if (e instanceof LinkFileError) throw invalid(e.problems);
        throw e;
      }
    } else {
      rows = await readPayload(ctx, arg === '-' ? '-' : `@${arg.replace(/^@/, '')}`);
    }
    const undo = Boolean(flags.undo);
    const problems = validateSetAsideRows(rows, { undo });
    if (problems.length > 0) throw invalid(problems);
    const dryRun = Boolean(flags['dry-run']);
    const api = { rpc: (name, body) => authed(ctx, 'POST', `/rest/v1/rpc/${name}`, { body }) };
    const report = await runSetAside(api, rows, { undo, dryRun });
    const failed = report.error !== undefined || (!dryRun && report.counts.refused > 0);
    return failed ? new Reported(report, 1) : report;
  }
  if (sub === 'journals') {
    // #1919: the project's accounting-system journal cost lines (the same read as the Procurement tab).
    if (flags.project === undefined || !UUID.test(String(flags.project))) throw usage('purchases journals needs --project <id (uuid)>: pmo purchases journals --project <id>');
    return readJournalPages((from, to) => authed(ctx, 'POST', '/rest/v1/rpc/project_erp_journal_lines',
      { body: { p_project_id: flags.project }, headers: { 'range-unit': 'items', range: `${from}-${to}` } }));
  }
  if (sub === 'attach-journals') {
    if (!arg) throw usage('purchases attach-journals needs a file: pmo purchases attach-journals <file.json|-> [--dry-run]');
    const rows = await readPayload(ctx, arg === '-' ? '-' : `@${arg.replace(/^@/, '')}`);
    const problems = validateJournalRows(rows);
    if (problems.length > 0) throw new CliError(`The journal file has ${problems.length} problem(s); nothing was sent.`, { exit: 2, code: 'invalid_journal_file', details: problems });
    const dryRun = Boolean(flags['dry-run']);
    const api = { rpc: (name, body) => authed(ctx, 'POST', `/rest/v1/rpc/${name}`, { body }) };
    const report = await runAttachJournals(api, rows, { dryRun });
    const failed = report.error !== undefined || (!dryRun && report.counts.refused > 0);
    return failed ? new Reported(report, 1) : report;
  }
  if (sub === 'record-only') {
    if (!arg) throw usage('purchases record-only needs a JSON file');
    const groups = await readPayload(ctx, arg === '-' ? '-' : `@${arg.replace(/^@/, '')}`);
    const problems = validateRecordOnlyGroups(groups);
    if (problems.length) throw new CliError('Invalid record-only file; nothing was sent.', { exit: 2, code: 'invalid_record_only_file', details: problems });
    const api = { rpc: (name, body) => authed(ctx, 'POST', `/rest/v1/rpc/${name}`, { body }) };
    const report = await runRecordOnly(api, groups, { dryRun: Boolean(flags['dry-run']) });
    return report.error ? new Reported(report, 1) : report.counts.refused ? new Reported(report, 2) : report;
  }
  if (sub === 'import-history') {
    if (!arg) throw usage('purchases import-history needs a JSON file: pmo purchases import-history <history.json|-> [--dry-run]');
    const rows = await readPayload(ctx, arg === '-' ? '-' : `@${arg.replace(/^@/, '')}`);
    const problems = validateHistoryRows(rows);
    if (problems.length) throw new CliError(`The history file has ${problems.length} problem(s); nothing was sent.`, { exit: 2, code: 'invalid_history_file', details: problems });
    const api = { rpc: (name, body) => authed(ctx, 'POST', `/rest/v1/rpc/${name}`, { body }) };
    const report = await runImportHistory(api, rows, { dryRun: Boolean(flags['dry-run']) });
    return report.error ? new Reported(report, report.denied ? 2 : 1) : report.counts.refused && !flags['dry-run'] ? new Reported(report, 1) : report;
  }
  if (sub === 'undo-import') {
    const bad = validateUndoImport(arg, flags.reason);
    if (bad) throw usage(bad);
    const api = { rpc: (name, body) => authed(ctx, 'POST', `/rest/v1/rpc/${name}`, { body }) };
    // A preview unless --confirm; --dry-run is accepted and always previews.
    let result;
    try {
      result = await runUndoImport(api, arg, flags.reason, { confirm: Boolean(flags.confirm) && !flags['dry-run'] });
    } catch (error) {
      // A definite refusal (not an Admin): nothing was changed. Exit 2, as for import-history.
      if (error?.status === 403 || error?.code === '42501') throw new CliError(error.message ?? 'Only an active Admin can undo an imported purchase.', { exit: 2, code: 'forbidden' });
      throw error;
    }
    return result?.outcome === 'refused' ? new Reported(result, 1) : result;
  }
  if (sub === 'undo-record-only') {
    if (!UUID.test(String(arg ?? '')) || typeof flags.reason !== 'string' || !flags.reason.trim()) throw usage('purchases undo-record-only needs a purchase UUID and --reason');
    if (flags.attach !== undefined && !UUID.test(String(flags.attach))) throw usage('purchases undo-record-only --attach needs the request_id (a UUID) of the order-family row that attached the invoices');
    const api = { rpc: (name, body) => authed(ctx, 'POST', `/rest/v1/rpc/${name}`, { body }) };
    return runUndoRecordOnly(api, arg, flags.reason, { dryRun: Boolean(flags['dry-run']), attachRequestId: flags.attach ?? null });
  }
  if (sub === 'receive') return receive(ctx, arg, flags);
  if (sub === 'link-file') {
    const body = await readPayload(ctx, arg);
    if (!body || typeof body !== 'object' || Array.isArray(body) || !body.procurement_id || !body.item) {
      throw usage('link-file takes {"procurement_id": "...", "record_kind": "vendor_invoice|erp_document|...", "record_id": "...", "item": {drive_id, item_id, web_url, name, kind}}');
    }
    return authed(ctx, 'POST', '/rest/v1/rpc/link_procurement_sharepoint_item', {
      body: { p_procurement_id: body.procurement_id, p_record_kind: body.record_kind ?? null, p_record_id: body.record_id ?? null, p_item: body.item },
    });
  }
  throw usage(`Unknown purchases command '${sub ?? ''}'. Use orphans, link, set-aside, journals, attach-journals, record-only, import-history, undo-import, receive or link-file.`);
}

/**
 * `pmo budgets activate` (#1270 B). The database decides: the same activation RPC and separation-of-duties rules as the
 * app. `--source` attaches the SharePoint file to the Draft version first (same row shape as `purchases link-file`).
 */
async function budgets(ctx, positionals, flags) {
  const [sub, versionId] = positionals;
  if (sub !== 'activate' && sub !== 'link') throw usage(`Unknown budgets command '${sub ?? ''}'. Use activate or link.`);
  if (!versionId || !UUID.test(versionId)) throw usage(`budgets ${sub} needs a budget version id (uuid): pmo budgets ${sub} <version_id> ${sub === 'link' ? '--source <json>' : '[--source <json>]'}`);
  if (sub === 'link' && flags.source === undefined) throw usage('budgets link needs --source <json | @file | ->: {drive_id, item_id, web_url, name, kind}');
  let source;
  if (flags.source !== undefined) {
    source = await readPayload(ctx, flags.source);
    const problems = validateSource(source);
    if (problems.length > 0) throw new CliError(`The --source row has ${problems.length} problem(s); nothing was sent.`, { exit: 2, code: 'invalid_source', details: problems });
  }
  if (sub === 'link') {
    // One budget_version_id row through link_m365_documents_batch: host-pinned to the org's SharePoint, Draft versions only.
    return linkBudgetSource({ rpc: (name, body) => authed(ctx, 'POST', `/rest/v1/rpc/${name}`, { body }) }, versionId.toLowerCase(), source);
  }
  if (!ACTIVATION_ENABLED) {
    throw new CliError('budget activation from the CLI is not enabled yet — activate in the app', { exit: 2, code: 'activation_not_enabled' });
  }
  const api = { rpc: (name, body) => authed(ctx, 'POST', `/rest/v1/rpc/${name}`, { body }) };
  try {
    return await activateBudget(api, versionId.toLowerCase(), { source });
  } catch (e) {
    if (e instanceof ActivationRefused) throw new CliError(e.message, { code: e.code, details: { activation_mode: e.mode } });
    if (e instanceof CliError && e.sourceLinkId) e.details = { cause: e.details ?? null, source_link_id: e.sourceLinkId, note: 'The source file stays linked to the Draft.' };
    throw e;
  }
}

/**
 * `pmo accounts map set` (#1270 B): the Admin screen's own checks, then its own writes. Active Admin only (RLS
 * decides regardless). The ERP chart is read through the same function the screen's picker uses.
 */
async function accounts(ctx, positionals, flags) {
  const [area, sub, category, ...names] = positionals;
  if (area !== 'map' || sub !== 'set') throw usage(`Unknown accounts command '${[area, sub].filter(Boolean).join(' ')}'. Use: accounts map set <category> <account...>`);
  if (!category || names.length === 0) throw usage('accounts map set needs a category and at least one ERP account: pmo accounts map set <category> <push account> [<count-only account>...] [--dry-run]');
  const { profile } = await readMe(ctx);
  if (profile.role !== 'Admin' || profile.status !== 'active') {
    throw usage("pmo accounts map set is for an active Admin. Sign in as the organisation's Admin.");
  }
  const q = new URLSearchParams({ select: MAP_COLUMNS.join(','), order: 'category.asc,erp_account.asc' });
  const rows = await authed(ctx, 'GET', `/rest/v1/${MAP_TABLE}?${q}`);
  const chart = await authed(ctx, 'POST', '/functions/v1/external-items', { body: { purpose: 'budget-accounts' } });
  if (!chart || !Array.isArray(chart.accounts)) throw new CliError('The ERP account chart response was incomplete; nothing was changed.', { code: 'chart_unavailable' });
  let plan;
  try {
    plan = planMapSet({ category, accounts: names, rows: Array.isArray(rows) ? rows : [], catalogue: chart.accounts });
  } catch (e) {
    if (e instanceof MapSetError) throw new CliError(`The account map was not changed: ${e.problems.length} problem(s).`, { exit: 2, code: 'invalid_account_map', details: e.problems });
    throw e;
  }
  const api = {
    post: (table, body) => authed(ctx, 'POST', `/rest/v1/${table}`, { body, headers: { prefer: 'return=representation' } }),
    rpc: (name, body) => authed(ctx, 'POST', `/rest/v1/rpc/${name}`, { body }),
  };
  try {
    return await applyMapSet(plan, api, { dryRun: Boolean(flags['dry-run']) });
  } catch (e) {
    if (e instanceof CliError && e.applied) e.details = { cause: e.details ?? null, applied: e.applied };
    throw e;
  }
}

/**
 * `pmo attribution` (#1271): cost attribution rules. The database validates, refuses ties and stale versions, and
 * decides who may call (Admin/Finance; list also Executive/PM). Errors keep the database's reason, with a plain lead-in.
 */
async function attribution(ctx, positionals, flags) {
  const [sub, arg] = positionals;
  const api = { rpc: (name, body) => authed(ctx, 'POST', `/rest/v1/rpc/${name}`, { body }) };
  const explain = (e) => {
    if (e instanceof AttributionFileError) {
      return new CliError(`Nothing was sent: ${e.problems.length} problem(s).`, { exit: 2, code: 'invalid_attribution', details: e.problems });
    }
    if ((e instanceof CliError && e.exit === 2) || e?.code === undefined) return e;
    const err = new CliError(`${e.ruleIndex ? `Rule ${e.ruleIndex}: ` : ''}${explainError(e)}`, { code: e.code, status: e.status, hint: e.hint });
    if (e.applied) err.details = { applied: e.applied, note: 'Rules listed in applied were saved; fix the failing rule and run set again for the rest.' };
    return err;
  };
  const rulesFrom = async () => {
    if (!arg) throw usage(`attribution ${sub} needs a rule file: pmo attribution ${sub} <file.json | ->`);
    return readRules(await readPayload(ctx, arg === '-' ? '-' : `@${arg.replace(/^@/, '')}`));
  };
  try {
    if (sub === 'preview') {
      const previews = await previewRules(api, await rulesFrom());
      if (flags.json) return { previews };
      const ids = previews.flatMap((p) => p.rows.map((r) => r.project_id));
      return new Printed(formatPreview(previews, await readNames(ctx, 'projects', 'name', ids)));
    }
    if (sub === 'set') return await setRules(api, await rulesFrom(), { dryRun: Boolean(flags['dry-run']) });
    if (sub === 'end') {
      return await api.rpc('end_cost_attribution_rule', validateEnd({ ruleKey: arg, to: flags.to, version: flags.version }));
    }
    if (sub === 'list') return await api.rpc('list_cost_attribution_rules', { p_include_history: Boolean(flags.history) });
  } catch (e) {
    throw explain(e);
  }
  throw usage(`Unknown attribution command '${sub ?? ''}'. Use preview, set, end or list.`);
}

/**
 * `pmo equipment` (#1519): usage totals and costing settings. The database owns content validation and role checks.
 */
async function equipment(ctx, positionals, flags) {
  const [area, action, arg] = positionals;
  const api = { rpc: (name, body) => authed(ctx, 'POST', `/rest/v1/rpc/${name}`, { body }) };
  const explain = (error) => {
    if (error instanceof EquipmentFileError) {
      return new CliError(`Nothing was sent: ${error.problems.length} problem(s).`, {
        exit: 2,
        code: 'invalid_equipment_costing_file',
        details: error.problems,
      });
    }
    if (error instanceof EquipmentUsageError) {
      return new CliError(`Nothing was sent: ${error.problems.length} problem(s).`, {
        exit: 2,
        code: 'invalid_equipment_usage_query',
        details: error.problems,
      });
    }
    if ((error instanceof CliError && error.exit === 2) || error?.code === undefined) return error;
    const err = new CliError(`${error.settingIndex ? `Setting ${error.settingIndex}: ` : ''}${explainEquipmentError(error)}`, {
      code: error.code,
      status: error.status,
      hint: error.hint,
    });
    if (error.applied) {
      err.details = {
        applied: error.applied,
        note: 'Settings listed in applied were saved; fix the refused setting and run set again for the rest.',
      };
    }
    return err;
  };
  const settingsFrom = async () => {
    if (!arg) throw usage(`equipment costing ${action} needs a settings file: pmo equipment costing ${action} <file.json | ->`);
    return readSettings(await readPayload(ctx, arg === '-' ? '-' : `@${arg.replace(/^@/, '')}`));
  };

  try {
    if (area === 'usage' && action === 'list') {
      const rows = await api.rpc('list_equipment_usage_totals', validateUsageList({
        project: flags.project,
        asset: flags.asset,
        from: flags.from,
        to: flags.to,
      }));
      return flags.json ? rows : new Printed(formatAllocations(Array.isArray(rows) ? rows : []));
    }
    if (area === 'costing' && action === 'preview') {
      const previews = await previewSettings(api, await settingsFrom());
      if (flags.json) return { previews };
      return new Printed(formatAllocations(previews.flatMap((preview) => preview.rows)));
    }
    if (area === 'costing' && action === 'set') {
      return await setSettings(api, await settingsFrom(), { dryRun: Boolean(flags['dry-run']) });
    }
    if (area === 'costing' && action === 'list') {
      return await api.rpc('list_equipment_costing', { p_include_history: Boolean(flags.history) });
    }
  } catch (error) {
    throw explain(error);
  }
  throw usage(`Unknown equipment command '${[area, action].filter(Boolean).join(' ')}'. Use usage list or costing preview, set or list.`);
}

/** The `pmo tm` commands that write (each a preview unless --apply), for an active Admin or Finance member only. */
const TM_WRITE_COMMANDS = new Set(['rates set', 'assign set', 'claim assemble', 'claim deselect', 'claim withdraw', 'signoff prepare']);

async function tmFile(ctx, arg) {
  if (!arg) throw usage('Give a JSON file of rows (or - for stdin).');
  const text = await readText(ctx, arg);
  try {
    return JSON.parse(text);
  } catch (e) {
    throw usage(`${arg} is not valid JSON (${e.message})`);
  }
}

async function tmWrite(ctx, api, command, args, flags) {
  const opts = { apply: Boolean(flags.apply) };
  const [claim, ...rest] = args;
  switch (command) {
    case 'rates set': return setRates(api, await tmFile(ctx, args[0]), opts);
    case 'assign set': return setAssignees(api, await tmFile(ctx, args[0]), opts);
    case 'claim deselect': return deselectSources(api, { claim, project: flags.project, sources: rest }, opts);
    case 'claim withdraw': return withdrawClaim(api, { claim, project: flags.project }, opts);
    case 'signoff prepare': return prepareSignoff(api, { claim, project: flags.project, document: flags.document, note: flags.note }, opts);
    case 'claim assemble': return assembleClaim(api, { project: flags.project, from: flags.from, to: flags.to, workOrder: flags['work-order'] }, opts);
    default: throw usage(`Unknown tm command '${command}'.`);
  }
}

/**
 * `pmo tm` (#1514): the contract rate card and time-and-materials claims. Every amount, role and sign-off rule is the
 * database's; reads never write; every `tm` write previews unless `--apply` (#1856).
 */
async function timeAndMaterials(ctx, positionals, flags) {
  const [area, action] = positionals;
  const api = {
    rpc: (name, body, query) => authed(ctx, 'POST', `/rest/v1/rpc/${name}${query ? `?${query}` : ''}`, { body }),
    get: (table, query) => authed(ctx, 'GET', `/rest/v1/${table}?${query}`),
    names: (ids) => readNames(ctx, 'profiles', 'full_name', ids),
  };
  const explain = (error, describe = explainTmError) => {
    if (error instanceof TmQueryError) {
      return new CliError(`Nothing was sent: ${error.problems.length} problem(s).`, {
        exit: 2,
        code: 'invalid_tm_query',
        details: error.problems,
      });
    }
    if (error instanceof TmOutcomeUnknown) return new CliError(error.message, { code: 'outcome_unknown', details: { check: error.check } });
    if ((error instanceof CliError && error.exit === 2) || error?.code === undefined) return error;
    return new CliError(describe(error), { code: error.code, status: error.status, hint: error.hint });
  };
  const command = [area, action].filter(Boolean).join(' ');
  if (TM_WRITE_COMMANDS.has(command)) {
    try {
      const { profile } = await readMe(ctx);
      const refusal = writerRefusal(profile, command);
      if (refusal) throw new CliError(refusal, { exit: 2, code: 'tm_role_refused' });
      const outcome = await tmWrite(ctx, api, command, positionals.slice(2), flags);
      return new Reported(outcome.result, outcome.exit);
    } catch (error) {
      throw explain(error, explainWriteError);
    }
  }

  try {
    if (area === 'rates' && action === 'list') {
      const card = await readRateCard(api, { project: flags.project, assignees: Boolean(flags.assignees) });
      if (flags.json) return card;
      const names = await readNames(ctx, 'profiles', 'full_name', card.assignees.map((person) => person.user_id));
      return new Printed(formatRateCard(card, names));
    }
    if (area === 'claim' && action === 'preview') {
      const preview = await previewClaim(api, { project: flags.project, from: flags.from, to: flags.to });
      if (flags.json) return preview;
      const names = await readNames(ctx, 'profiles', 'full_name', preview.unrated.map((row) => row.user_id));
      return new Printed(formatTmPreview(preview, names));
    }
    if (area === 'claim' && action === 'sources') return await claimSources(api, { claim: positionals[2] });
    if (area === 'claim' && action === 'list') {
      const claims = await listClaims(api, { project: flags.project });
      return flags.json ? { claims } : new Printed(formatClaims(claims));
    }
  } catch (error) {
    throw explain(error);
  }
  throw usage(`Unknown tm command '${[area, action].filter(Boolean).join(' ')}'. Use rates list|set, assign set, claim preview|list|assemble|sources|deselect|withdraw or signoff prepare.`);
}

// Refusals the operator can act on, in plain words (the code stays in `error.code`).
const FUNCTION_ERROR_MESSAGES = {
  // #2264: the database holds one organization per name.
  ORG_NAME_TAKEN:
    'Another organization already has this name. Names match ignoring letter case and spacing; choose a different --name.',
};

function functionError(r) {
  const d = r.data && typeof r.data === 'object' ? r.data : {};
  const code = d.error ?? d.code ?? `HTTP_${r.status}`;
  const step = d.step ? ` (step: ${d.step})` : '';
  const details = {};
  if (d.error !== undefined) details.error = d.error;
  if (d.step !== undefined) details.step = d.step;
  if (d.org_id !== undefined) details.org_id = d.org_id;
  return new CliError(FUNCTION_ERROR_MESSAGES[code] ?? `Function error: ${code}${step}`, {
    status: r.status,
    code,
    details: Object.keys(details).length > 0 ? details : undefined,
  });
}

function orgApi(ctx) {
  return {
    operatorOrg: async (body) => {
      return authed(ctx, 'POST', '/functions/v1/operator-org', { body, errorFrom: functionError });
    },
  };
}

async function org(ctx, positionals, flags) {
  return orgAdd(ctx, positionals, flags, orgApi(ctx), { usage, CliError, Printed });
}

/**
 * `pmo material load` (#3010): load owner-supplied material opening stage totals from an untrusted XLSX workbook
 * through an isolated Python venv (`-I`) and the ordinary signed-in active Admin session. Previews by default;
 * only `--confirm` writes.
 */
async function materialCommand(ctx, positionals, flags) {
  const [sub, workbookPath, ...extra] = positionals;
  if (sub !== 'load' || !workbookPath || extra.length > 0) {
    throw usage('Use: pmo material load <workbook.xlsx> --project <uuid> --map <mapping.json> [--report <path>] [--python <bin>] [--confirm]');
  }
  if (!flags.project) throw usage('material load requires --project <uuid>');
  if (!flags.map) throw usage('material load requires --map <mapping.json>');
  const mapRaw = await readText(ctx, flags.map);
  let mapping;
  try {
    mapping = JSON.parse(mapRaw);
  } catch (e) {
    throw usage(`Mapping file '${flags.map}' is not valid JSON (${e.message})`);
  }
  const { user, profile } = await readMe(ctx);
  if (profile.role !== 'Admin' || profile.status !== 'active') {
    throw usage("pmo material load is for an active Admin. Sign in as the organisation's Admin.");
  }
  const api = {
    get: (table, q) => authed(ctx, 'GET', `/rest/v1/${table}?${q}`),
    rpc: (name, body) => authed(ctx, 'POST', `/rest/v1/rpc/${name}`, { body }),
  };
  try {
    const { report, exit } = await runMaterialLoad(
      {
        workbookPath,
        mappingPath: flags.map,
        mapping,
        projectId: flags.project,
        confirm: Boolean(flags.confirm),
        reportPath: flags.report,
        pythonBin: flags.python ?? ctx.env.PMO_OWNER_MATERIAL_PYTHON,
        target: { url: ctx.supabaseUrl, user: user?.email ?? null },
      },
      api,
    );
    return new Reported(report, exit);
  } catch (err) {
    if (err instanceof MaterialLoadError) {
      throw new CliError(err.message, { exit: err.exit, code: err.code, details: err.details });
    }
    if (err instanceof MaterialOutcomeUnknown) {
      throw new CliError(err.message, {
        exit: 1,
        code: err.code,
        details: { source_key: err.sourceKey, entity_key: err.entityKey, stage: err.stage },
      });
    }
    throw err;
  }
}

/**
 * Run the CLI. Returns the exit code; never calls process.exit (so tests can drive it).
 * @param {string[]} argv
 * @param {{env?: Record<string,string|undefined>, stdout?: {write(s:string):unknown}, stderr?: {write(s:string):unknown},
 *   stdin?: AsyncIterable<Buffer|string>, openBrowser?: (url:string)=>unknown, ports?: number[], now?: ()=>number}} [io]
 */
export async function run(argv, io = {}) {
  const env = io.env ?? process.env;
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;
  const fail = (e) => {
    const error = { message: e.message };
    for (const k of ['code', 'status', 'details', 'hint']) if (e[k] !== undefined && e[k] !== null) error[k] = e[k];
    stderr.write(`${JSON.stringify({ error })}\n`);
    return e.exit ?? 1;
  };
  try {
    const { command, positionals, flags } = parseArgs(argv);
    if (flags.help || command === 'help') {
      stdout.write(USAGE);
      return 0;
    }
    if (!command) {
      stderr.write(USAGE);
      return 2;
    }
    if (DELETE_VERBS.has(command)) {
      throw usage('The PMO CLI offers no delete (DD-API-3). Archive a project with `pmo archive project <project>`; otherwise archive or delete records in the app, where the rules for removing them apply.');
    }
    if (!COMMANDS.includes(command)) throw usage(`Unknown command '${command}'.\n${USAGE}`);
    const ctx = {
      env,
      stdout,
      stderr,
      stdin: io.stdin ?? process.stdin,
      openBrowser: io.openBrowser ?? defaultOpenBrowser,
      ports: io.ports ?? [...LOOPBACK_PORTS],
      now: io.now ?? Date.now,
      ...resolveTarget(env, flags),
    };
    const result = await dispatch(ctx, command, positionals, flags);
    if (result instanceof Printed) {
      stdout.write(result.text);
      return 0;
    }
    if (result instanceof Reported) {
      stdout.write(`${JSON.stringify(result.result, null, 2)}\n`);
      return result.exit;
    }
    stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return 0;
  } catch (e) {
    if (e instanceof CliError) return fail(e);
    return fail(new CliError(e?.message ?? String(e)));
  }
}

const invokedDirectly = (() => {
  try {
    return import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1] ?? '')).href;
  } catch {
    return false;
  }
})();

if (invokedDirectly) {
  run(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
