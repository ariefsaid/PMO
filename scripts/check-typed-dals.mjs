#!/usr/bin/env node
// Guard: a database-access module must read and write through the GENERATED types (ADR-0003).
//
// ⛔ WHY THIS GATE EXISTS. `database.types.ts` is the source of row and argument types, so a renamed
// column or RPC argument is supposed to fail `tsc`. Two casts remove that property, silently:
//
//   `supabase as unknown as Loose`  — the whole client is untyped, so every read and write in the
//                                     file is unchecked.
//   `supabase.rpc('x' as never)`    — the call name is unchecked, so `{ p_amount }` may be renamed
//                                     to `{ p_amt }` and `tsc` stays green.
//
// The 15-Dec build round shipped 55 `as unknown as` and 24 `as never` casts across the DAL files it
// added: the DALs were written before the types were regenerated, and the casts were never removed
// afterwards. A builder could rename an RPC argument in the next migration and the screen would
// break at runtime for every user of that feature — found by the release e2e run, the most expensive
// CI job, or by a user. `check-shadow-types.mjs` covers the nullability of hand-written row types;
// it cannot see an untyped client.
//
// WHAT IS FLAGGED: `as unknown as` and `as never` in any non-test `.ts` under `src/lib/db/`
// (`database.types.ts` excluded), and in any other non-test `.ts`/`.tsx` under `src/lib/repositories/`, `src/lib/viewspec/` or `pages/` that imports
// the Supabase client. Comments are stripped first, so a note ABOUT a cast is fine.
//
// THE EXEMPTIONS, each with its own reason:
//   • SHAPE_NOT_IN_TYPES— a checked object whose generated type cannot carry the real contract: an
//                         RPC declared `returns jsonb`, or a `numeric` argument that this module
//                         sends as exact decimal TEXT. `until` is a regex that must STILL match the
//                         generated file; when it stops, the entry is stale and someone must look.
//
// ⚑ THERE IS NO "the types are stale" EXEMPTION, on purpose. A file whose objects are missing from
// `database.types.ts` is why this gate exists: regenerate the types. The 21 round files that once
// carried such an entry are on the generated types now (ARCH-C6).
//
// ⚠️ WHAT THIS GATE DOES NOT CATCH: a row shape asserted with a plain `as Foo` where the generated row
// agrees structurally, and an `any`-typed VALUE (not a cast) reaching the client. It stops the two
// shapes that switch the typechecker off; it is not a proof that every DAL is well typed.
//
// Run:  node scripts/check-typed-dals.mjs
//       node scripts/check-typed-dals.mjs --self-test
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, relative, resolve } from 'node:path';

// ⚑ pathToFileURL, NOT a hand-built `file://` string: the hand-built form silently fails to match a
// path needing percent-encoding, so main() never runs and the gate reports success having scanned
// nothing (that bug shipped once, #399).
const isRunAsMain = import.meta.url === pathToFileURL(process.argv[1] ?? '').href;

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES_FILE = 'pmo-portal/src/lib/supabase/database.types.ts';

const CASTS = ['as unknown as', 'as never'];
/** The client itself cast to `any` (#2979): `(supabase as any).rpc(...)` or `supabase.from('t' as any)`. */
const ANY_CLIENT_CAST = /\bsupabase\s+as\s+any\b|\b(?:from|rpc)\(\s*['"\w]+['"]?\s+as\s+any\b/;
/** Outside the DAL folder, only a file that imports the Supabase client can hold an untyped client. */
const SCAN_ROOTS = ['pmo-portal/src/lib/db', 'pmo-portal/src/lib/repositories', 'pmo-portal/src/lib/viewspec', 'pmo-portal/pages'];
const CLIENT_IMPORT = /from\s+['"][^'"]*supabase\/client(?:\.ts)?['"]/;

/** Pure: does the guard read this file? Everything in the DAL folder, plus any client importer elsewhere. */
export function inScope(rel, src) {
  if (/(^|\/)(__tests__|node_modules)\//.test(rel) || /\.test\.tsx?$/.test(rel) || rel.endsWith('database.types.ts')) return false;
  if (rel.startsWith('src/lib/db/')) return rel.endsWith('.ts');
  return /\.tsx?$/.test(rel) && CLIENT_IMPORT.test(src);
}

/**
 * A checked object whose generated type cannot carry the real contract. `until` must still match the
 * generated file — when it stops matching, the exemption is stale and the cast has to go.
 * `casts` is the number of lines with a cast. One more is a new cast, and one fewer lowers the number.
 * @type {Array<{file: string, casts: number, reason: string, until: string}>}
 */
const SHAPE_NOT_IN_TYPES = [
  { file: 'src/lib/db/documents.ts', casts: 1, until: 'project_document_register_page: \\{[\\s\\S]*?Returns: Json',
    reason: '`project_document_register_page` is declared `returns jsonb`; the module checks the page shape before using it.' },
  { file: 'src/lib/db/equipmentAvailability.ts', casts: 2, until: 'change_equipment_rental_rate: \\{[\\s\\S]*?p_new_rate: number',
    reason: 'A rental rate goes on the wire as exact decimal TEXT, which the generated argument type (`number`) cannot state.' },
  { file: 'src/lib/viewspec/executor.ts', casts: 1, until: '\\n      projects: \\{\\n        Row',
    reason: 'The table name is chosen at run time from the entity whitelist, so no literal table type can state it.' },
  { file: 'src/lib/db/supplyRisk.ts', casts: 2, until: 'vendor_supply_risk_suggestion: \\{[\\s\\S]*?Returns: Json',
    reason: '`vendor_supply_risk_suggestion` is declared `returns jsonb`, so its shape is stated in the module, not by the compiler.' },
  { file: 'src/lib/db/thirdPartyInspections.ts', casts: 1, until: 'work_order_inspection_prerequisites: \\{[\\s\\S]*?Returns: Json',
    reason: '`work_order_inspection_prerequisites` is declared `returns jsonb`, so its shape is stated in the module, not by the compiler.' },
  { file: 'src/lib/db/subcontractCertificates.ts', casts: 4, until: 'bill_subcontract_certificate: \\{[\\s\\S]*?Returns: Json',
    reason: '`subcontract_certificate_view`/`bill_subcontract_certificate` are declared `returns jsonb`; their shapes are stated in the module.' },
  { file: 'src/lib/db/usageStandards.ts', casts: 1, until: 'cus_adjust_plan_line: \\{[\\s\\S]*?p_adjusted_qty: number',
    reason: 'A `numeric` argument goes on the wire as exact decimal TEXT (NFR-CUS-002), which the generated argument type (`number`) cannot state.' },
  { file: 'src/lib/db/dsrStockIssue.ts', casts: 1, until: 'dsr_stock_status: \\{ Args: \\{ p_report: string \\}; Returns: Json',
    reason: '`dsr_stock_status` is declared `returns jsonb`, so its lines and decimal-string quantities are stated in the module.' },
  { file: 'src/lib/db/myHome.ts', casts: 2, until: 'my_home: \\{ Args: never; Returns: Json',
    reason: '`my_home` and `org_seat_report` are declared `returns jsonb`, so their shapes are stated in the module.' },
  { file: 'src/lib/db/phoneCheckIn.ts', casts: 1, until: 'phone_check_in: \\{[\\s\\S]*?Returns: Json',
    reason: '`phone_check_in` is declared `returns jsonb`, so its status/outcome shape is stated in the module.' },
  { file: 'src/lib/db/quantityChanges.ts', casts: 1, until: 'record_quantity_forecast: \\{[\\s\\S]*?p_quantity: number',
    reason: 'A `numeric` quantity goes on the wire as exact decimal TEXT, which the generated argument type (`number`) cannot state.' },
  { file: 'src/lib/db/safetyDays.ts', casts: 2, until: 'work_order_roster: \\{[\\s\\S]*?members: Json',
    reason: '`work_order_roster.members` and `get_safety_summary_detail` are declared `jsonb`, so their shapes are stated in the module.' },
  { file: 'src/lib/db/stockReservations.ts', casts: 2, until: 'reserve_stock: \\{[\\s\\S]*?p_quantity: number',
    reason: 'A `numeric` quantity goes on the wire as exact decimal TEXT (NFR-STK-007), and `get_stock_free_reserved` is `returns jsonb`; the generated types can state neither.' },
  { file: 'src/lib/db/stockWorkOrderTransfer.ts', casts: 2, until: 'get_work_order_returnable: \\{[\\s\\S]*?Returns: Json',
    reason: '`get_work_order_returnable` is declared `returns jsonb`, so its decimal-string lines are stated in the module.' },
  { file: 'src/lib/db/workOrderRevenuePlan.ts', casts: 1, until: 'wo_revenue_plan_set_day: \\{[\\s\\S]*?p_amount: number',
    reason: 'A `numeric` plan amount goes on the wire as exact decimal TEXT, which the generated argument type (`number`) cannot state.' },
  { file: 'src/lib/db/workOrderLists.ts', casts: 1, until: 'set_boq_item_area_rate: \\{[\\s\\S]*?p_area: string; p_boq_item: string; p_rate\\?: number',
    reason: 'An area rate numeric argument goes on the wire as exact decimal TEXT to preserve all eight fractional places and large integer values.' },
  { file: 'src/lib/db/attendance.ts', casts: 2, until: 'attendance_generate_timesheet: \\{[\\s\\S]*?Returns: Json',
    reason: '`attendance_record` takes its rows as `Json` and `attendance_generate_timesheet` is declared `returns jsonb`.' },
  { file: 'src/lib/db/crews.ts', casts: 1, until: 'work_order_roster: \\{[\\s\\S]*?members: Json',
    reason: '`work_order_roster.members` and `.roles` are declared `jsonb`; the module checks that both are lists.' },
  { file: 'src/lib/db/dashboard.ts', casts: 6, until: 'get_executive_dashboard: \\{[\\s\\S]*?Returns: Json',
    reason: 'The six dashboard functions are declared `returns jsonb`, so their shapes are stated in the module.' },
  { file: 'src/lib/db/equipment.ts', casts: 7, until: 'save_equipment_costing: \\{ Args: \\{ p_setting: Json',
    reason: 'The usage, costing and matching functions take and return `Json`.' },
  { file: 'src/lib/db/journals.ts', casts: 2, until: 'list_journals: \\{[\\s\\S]*?Returns: Json',
    reason: '`list_journals` is declared `returns jsonb`, and `save_journal_draft` takes its lines as `Json`.' },
  { file: 'src/lib/db/orgs.ts', casts: 3, until: 'set_procurement_gates: \\{ Args: \\{ p_gates: Json',
    reason: 'The procurement gate functions take and return `Json`.' },
  { file: 'src/lib/db/procurementCrud.ts', casts: 1, until: '\\n      procurement_items: \\{[\\s\\S]*?rate: number\\n',
    reason: 'While prices are hidden a line carries null for its rate and amount, and the table type states a number.' },
  { file: 'src/lib/db/procurementFiles.ts', casts: 1, until: '\\n      procurement_invoice_files: \\{',
    reason: 'The table and its parent column are chosen at run time from the phase, so no single insert type can state the row.' },
  { file: 'src/lib/db/procurementImportSkip.ts', casts: 2, until: '\\n      purchase_requests: \\{',
    reason: 'The table is chosen at run time, and an optional filter column exists on some of the tables only.' },
  { file: 'src/lib/db/procurementLifecycle.ts', casts: 1, until: '\\n      procurements: \\{',
    reason: 'The column list is built at run time from the price setting, so no literal select type can state it.' },
  { file: 'src/lib/db/stockAllowances.ts', casts: 1, until: '\\n      boq_material_allowances: \\{[\\s\\S]*?planned_quantity: number',
    reason: 'A `numeric` quantity goes on the wire as exact decimal TEXT, which the generated column type (`number`) cannot state.' },
  { file: 'src/lib/db/stockMaster.ts', casts: 2, until: '\\n      stock_warehouses: \\{[\\s\\S]*?cover_value: number',
    reason: 'A `numeric` cover value goes on the wire as exact decimal TEXT, which the generated column type (`number`) cannot state.' },
  { file: 'src/lib/db/stockReorder.ts', casts: 1, until: 'set_stock_reorder_level: \\{[\\s\\S]*?p_level: number',
    reason: 'A `numeric` level goes on the wire as exact decimal TEXT, which the generated argument type (`number`) cannot state.' },
  { file: 'src/lib/db/timeAndMaterials.ts', casts: 1, until: 'save_contract_rate_line: \\{ Args: \\{ p_line: Json',
    reason: '`save_contract_rate_line` takes its line as `Json`.' },
  { file: 'src/lib/db/vendorWithholdingSlips.ts', casts: 1, until: 'record_vendor_withholding_slip: \\{[\\s\\S]*?p_\\w+: number',
    reason: 'A `numeric` amount goes on the wire as exact decimal TEXT, which the generated argument type (`number`) cannot state.' },
  { file: 'src/lib/db/workOrderFinance.ts', casts: 1, until: 'work_order_dashboard_costs: \\{[\\s\\S]*?Returns: Json',
    reason: '`work_order_dashboard_costs` is declared `returns jsonb`, so its shape is stated in the module.' },
  { file: 'src/lib/repositories/costAttribution.ts', casts: 2, until: 'save_cost_attribution_rule: \\{ Args: \\{ p_rule: Json',
    reason: 'The preview and the save take the rule as `Json`.' },
  { file: 'src/lib/repositories/erpJournalLines.ts', casts: 2, until: 'attach_erp_journal_lines: \\{[\\s\\S]*?Returns: Json',
    reason: '`attach_erp_journal_lines` takes its rows as `Json` and is declared `returns jsonb`.' },
  { file: 'src/lib/repositories/erpPurchases.ts', casts: 2, until: 'link_erp_purchase_documents: \\{[\\s\\S]*?Returns: Json',
    reason: '`link_erp_purchase_documents` takes its rows as `Json` and is declared `returns jsonb`.' },
  { file: 'src/lib/repositories/recordHistory.ts', casts: 1, until: '\\n      purchase_requests: \\{',
    reason: 'The table and its number column are chosen together at run time, so no literal select type can state them.' },
];

/** Strip comments so a note ABOUT a cast does not count as one. Strings are left alone. */
export function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\w])\/\/[^\n]*/g, '$1');
}

/** Pure core: the casts in one file's text, as `line  snippet` records. */
export function findCasts(src) {
  const out = [];
  stripComments(src).split('\n').forEach((line, i) => {
    if (CASTS.some((c) => line.includes(c)) || ANY_CLIENT_CAST.test(line)) out.push({ line: i + 1, snippet: line.trim() });
  });
  return out;
}

/** The public-schema object names `database.types.ts` knows. The gate refuses to run on zero. */
export function parseTypeNames(src) {
  const names = new Set();
  const pub = src.split('\n  public: {')[1];
  if (!pub) return names;
  for (const section of ['Tables', 'Views', 'Functions']) {
    const start = pub.indexOf(`\n    ${section}: {`);
    if (start < 0) continue;
    const body = pub.slice(start + 1).split('\n    }')[0];
    // ⚑ `\{` and not `\{$`: the generator writes short entries on ONE line
    // (`save_idle_cost_setting: { Args: …; Returns: … }`), and a line-end anchor silently skips them.
    for (const m of body.matchAll(/^ {6}(\w+): \{/gm)) names.add(m[1]);
  }
  return names;
}

/** Split found casts and exemptions into what is new and what is stale. */
export function compare(found, exempt = {}) {
  const shapes = new Map((exempt.shapes ?? []).map((s) => [s.file, s]));
  const byFile = Map.groupBy(found, (f) => f.file);

  const fresh = [];
  for (const [file, casts] of byFile) if (casts.length > (shapes.get(file)?.casts ?? 0)) fresh.push(...casts);
  const stale = [];
  for (const [file, s] of shapes) {
    const count = byFile.get(file)?.length ?? 0;
    if (count === 0) stale.push(`${file} (no cast left — delete the exemption)`);
    else if (count < s.casts) stale.push(`${file} (${count} cast(s) left — lower \`casts\` from ${s.casts})`);
    else if (!new RegExp(s.until).test(exempt.typesText ?? '')) stale.push(`${file} (the generated contract changed; ${s.reason})`);
  }
  return { fresh, stale };
}

function walk(dir, acc = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p, acc); }
    else acc.push(p);
  }
  return acc;
}

function main() {
  const typesText = readFileSync(resolve(REPO, TYPES_FILE), 'utf8');
  const typeNames = parseTypeNames(typesText);
  if (typeNames.size === 0) {
    console.error('check-typed-dals: parsed ZERO names out of database.types.ts — the generated format changed and this gate is blind.');
    process.exit(1);
  }
  const found = [];
  for (const root of SCAN_ROOTS) for (const abs of walk(resolve(REPO, root))) {
    // Key = `src/lib/db/<name>`, the form the exemptions use, so a lookup can never miss on a prefix.
    const file = relative(resolve(REPO, 'pmo-portal'), abs);
    const text = readFileSync(abs, 'utf8');
    if (!inScope(file, text)) continue;
    for (const c of findCasts(text)) found.push({ file, ...c });
  }
  const { fresh, stale } = compare(found, { shapes: SHAPE_NOT_IN_TYPES, typesText });
  for (const f of fresh) {
    console.error(`UNTYPED DB ACCESS: ${f.file}:${f.line}\n  ${f.snippet}\n  call the generated type instead: drop the cast, or regenerate database.types.ts.`);
  }
  for (const s of stale) console.error(`STALE EXEMPTION: ${s}`);
  if (fresh.length || stale.length) {
    console.error(`\ncheck-typed-dals: ${fresh.length} new cast(s), ${stale.length} stale exemption(s).`);
    process.exit(1);
  }
  console.log(`✓ the data layer reads and writes through the generated types (${typeNames.size} generated objects, 0 unexcused casts, ${SHAPE_NOT_IN_TYPES.length} documented exemption(s))`);
}

if (isRunAsMain && process.argv.includes('--self-test')) {
  const fails = [];
  const t = (name, cond) => { if (!cond) fails.push(name); };
  const src = [
    'const db = supabase as unknown as Loose;',
    "const x = await supabase.rpc('thing' as never);",
    '// the table is not in the types yet: supabase.from(t as never)',
    '/* supabase as unknown as Loose — see the note */',
    "const ok = await supabase.from('companies').select('id');",
  ].join('\n');
  const casts = findCasts(src);
  t('catches a Loose client cast', casts.length === 2);
  t('ignores a cast in a line comment', !casts.some((c) => c.line === 3));
  t('ignores a cast in a block comment', !casts.some((c) => c.line === 4));
  t('catches the client cast to any', findCasts('const { error } = await (supabase as any).rpc("x", {});').length === 1);
  t('catches a table name cast to any', findCasts("supabase.from('t' as any)").length === 1);
  t('ignores a typed call', !casts.some((c) => c.line === 5));

  const client = "import { supabase } from '@/src/lib/supabase/client';";
  t('a DAL file is in scope', inScope('src/lib/db/a.ts', 'x'));
  t('a client importer outside the DAL is in scope', inScope('src/lib/repositories/a.ts', client) && inScope('pages/leave/F.tsx', client));
  t('a file that never imports the client is out of scope', !inScope('src/components/reui/gantt/gantt.tsx', 'x as never'));
  t('a test file is out of scope', !inScope('src/lib/repositories/a.test.ts', client) && !inScope('src/lib/db/a.test.ts', client));
  t('the generated file is out of scope', !inScope('src/lib/supabase/database.types.ts', client));
  t('a cast in an in-scope page is found', findCasts(client + '\nconst r = (supabase as unknown as Loose).rpc;').length === 1);

  const types = parseTypeNames([
    'export type Database = {',
    '  public: {',
    '    Tables: {',
    '      companies: {',
    '        Row: { id: string }',
    '      }',
    '    }',
    '    Views: {',
    '      [_ in never]: never',
    '    }',
    '    Functions: {',
    '      get_thing: {',
    '        Args: { p_id: string }',
    '      }',
    '      one_liner: { Args: { p: string }; Returns: undefined }',
    '    }',
    '    Enums: {',
    '      [_ in never]: never',
    '    }',
    '  }',
    '}',
  ].join('\n'));
  t('parses a table name', types.has('companies'));
  t('parses a multi-line function name', types.has('get_thing'));
  t('parses a ONE-LINE function name', types.has('one_liner'));
  t('does not invent names', types.size === 3);

  const at = (file) => [{ file, line: 1, snippet: 'supabase as unknown as Loose' }];
  const c1 = compare(at('a.ts'));
  t('a new cast is fresh', c1.fresh.length === 1 && c1.stale.length === 0);
  const shapes = [{ file: 'c.ts', casts: 1, reason: 'jsonb', until: 'one_liner: \\{[\\s\\S]*?Args' }];
  const c6 = compare(at('c.ts'), { shapes, typesText: 'one_liner: { Args: { p: string }; Returns: undefined }' });
  t('a shape exemption whose regex still matches is not stale', c6.fresh.length === 0 && c6.stale.length === 0);
  t('one cast more than the exemption names is fresh', compare([...at('c.ts'), ...at('c.ts')], { shapes, typesText: 'one_liner: { Args' }).fresh.length === 2);
  t('one cast fewer than the exemption names is stale', compare(at('c.ts'), { shapes: [{ ...shapes[0], casts: 2 }], typesText: 'one_liner: { Args' }).stale.length === 1);
  t('a shape exemption with no cast left is stale', compare([], { shapes, typesText: 'one_liner: { Args' }).stale.length === 1);
  const c7 = compare(at('c.ts'), { shapes, typesText: 'one_liner: { Args: { p: string }; Returns: undefined } }'.replace('Args', 'XX') });
  t('a shape exemption whose regex stopped matching IS stale', c7.stale.length === 1);

  if (fails.length) {
    console.error('check-typed-dals self-test FAILED:\n  ' + fails.join('\n  '));
    process.exit(1);
  }
  console.log('✓ check-typed-dals self-test passed');
}

if (isRunAsMain && !process.argv.includes('--self-test')) main();
