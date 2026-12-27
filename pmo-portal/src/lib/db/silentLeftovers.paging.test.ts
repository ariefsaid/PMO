import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * #3803 leftovers: lists that stopped at a fixed `.limit(n)` (200, 500, 1,000 ...) and told nobody. Each case below fills
 * the table with MORE rows than the old limit, models the server cap of 1,000 rows per response, and expects every row back.
 * A read that still stops at its old limit returns that many rows and fails here.
 * A second pass of each case holds a short table: the read must then be exactly ONE request.
 */
const h = vi.hoisted(() => {
  type Row = Record<string, unknown>;
  const tables: Record<string, Row[]> = {};
  const calls: Array<{ table: string; range: [number, number] | null; limit: number | null; orders: string[] }> = [];
  const SERVER_CAP = 1000;

  const from = vi.fn((table: string) => {
    const call = { table, range: null as [number, number] | null, limit: null as number | null, orders: [] as string[] };
    let single = false;
    const q: Record<string, unknown> = new Proxy({}, {
      get(_t, prop: string) {
        if (prop === 'then') {
          return (resolve: (v: unknown) => unknown) => {
            calls.push(call);
            const all = tables[table] ?? [];
            if (single) return resolve({ data: all[0] ?? null, error: null });
            const start = call.range ? call.range[0] : 0;
            const asked = call.range ? call.range[1] - call.range[0] + 1 : SERVER_CAP;
            const count = Math.min(asked, SERVER_CAP, call.limit ?? Infinity);
            return resolve({ data: all.slice(start, start + count), error: null });
          };
        }
        if (prop === 'range') return (a: number, b: number) => { call.range = [a, b]; return q; };
        if (prop === 'limit') return (n: number) => { call.limit = n; return q; };
        if (prop === 'order') return (column: string) => { call.orders.push(column); return q; };
        if (prop === 'maybeSingle' || prop === 'single') return () => { single = true; return q; };
        return () => q;
      },
    });
    return q;
  });
  return { tables, calls, from };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from, rpc: () => Promise.resolve({ data: [], error: null }) } }));
vi.mock('@/src/lib/priceReadPath', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/src/lib/priceReadPath')>()),
  arePricesHidden: () => false, isHidePricesActive: () => false, waitForPriceVisibility: () => Promise.resolve(),
}));

import { getPlanSettings } from './billingPlan';
import { listStepTemplates } from './billingSteps';
import { listPlanCategories, listPlansForMonth } from './equipmentPlans';
import { listHeadcountEvidence } from './headcount';
import { listAwaitingImprest } from './imprest';
import { listIssueDepartmentGroups } from './issueClosingReport';
import { getJournal } from './journals';
import { listLabourClasses } from './labourCost';
import { listLeaveTypes } from './leave';
import { getMaterialRequest, listInstalledUsageWarnings, listStandIns } from './materialRequests';
import { listOrgRoleNames } from './orgRoleNames';
import { listPurchaseLineCategories } from './procurementLinePlanning';
import { listProjectClaims } from './progressBilling';
import { getRentalLinks, listPurchaseTypes } from './purchaseTypes';
import { listStageNames } from './stageNames';
import { listProjectIssueLines } from './stockDocuments';
import { listStockMaterialCategories } from './stockMaster';
import { listWorkOrderReservations } from './stockReservations';
import { getSiteSupervisorOf, listHandoverConfirmations } from './stockTransfers';
import { getWorkOrderTransfer } from './stockWorkOrderTransfer';
import { listSubcontractPos } from './subcontractCertificates';
import { listSupplyRiskWarnings } from './supplyRisk';
import { listSurveyRecords } from './surveyRecords';
import { listTaskGroups } from './taskGroups';
import { listTaskTemplates } from './taskTemplates';
import { listWorkOrderInspections } from './thirdPartyInspections';
import { listNonWorkingDates } from './workOrderDailyTarget';
import { listBoqItemAreaRates } from './workOrderLists';
import { listExpensePostings } from '../repositories/expensePostings';

type Row = Record<string, unknown>;
const rows = (n: number, make: (i: number) => Row = () => ({})): Row[] => Array.from({ length: n }, (_, i) => ({ id: `id-${String(i).padStart(5, '0')}`, ...make(i) }));

interface Case {
  name: string;
  table: string;
  /** More rows than the old limit. */
  fill: (n?: number) => Row[];
  run: (n: number) => Promise<number>;
  /** The last sort key the read sends: it must tell two rows apart. */
  lastOrder: string;
}

const cases: Case[] = [
  {
    name: 'plan month targets (billingPlan)', table: 'billing_plan_month_targets', lastOrder: 'month',
    fill: () => rows(130, (i) => ({ month: `m${i}`, target: '5' })),
    run: async () => (await getPlanSettings()).monthTargets.length,
  },
  {
    name: 'step templates (billingSteps)', table: 'billing_step_templates', lastOrder: 'id',
    fill: () => rows(210, (i) => ({ name: `t${i}`, steps: [] })),
    run: async () => (await listStepTemplates()).length,
  },
  {
    name: 'equipment plan categories', table: 'equipment_plan_categories', lastOrder: 'id',
    fill: () => rows(210, (i) => ({ name: `c${i}`, position: i, active: true })),
    run: async () => (await listPlanCategories()).length,
  },
  {
    name: 'equipment plans of a month', table: 'equipment_plans', lastOrder: 'id',
    fill: () => rows(210, () => ({ equipment_plan_lines: [] })),
    run: async () => (await listPlansForMonth('2026-12-01')).length,
  },
  {
    name: 'head count evidence', table: 'headcount_day_documents', lastOrder: 'id',
    fill: () => rows(510, () => ({ headcount_id: 'h1', document_id: 'd1', project_documents: null })),
    run: async () => (await listHeadcountEvidence(['h1'])).length,
  },
  {
    name: 'imprest plans awaiting a decision', table: 'imprest_plans', lastOrder: 'id',
    fill: () => rows(210),
    run: async () => (await listAwaitingImprest()).plans.length,
  },
  {
    name: 'imprest replenishments awaiting a decision', table: 'imprest_replenishments', lastOrder: 'id',
    fill: () => rows(210),
    run: async () => (await listAwaitingImprest()).replenishments.length,
  },
  {
    name: 'issue department groups', table: 'issue_department_groups', lastOrder: 'id',
    fill: () => rows(210, (i) => ({ name: `g${i}` })),
    run: async () => (await listIssueDepartmentGroups()).length,
  },
  {
    name: 'lines of a journal', table: 'journal_entry_lines', lastOrder: 'id',
    fill: () => rows(210, (i) => ({ line_no: i })),
    run: async () => { h.tables.journal_entries = [{ id: 'j1' }]; return (await getJournal('j1'))!.lines.length; },
  },
  {
    name: 'labour classes', table: 'labour_cost_classes', lastOrder: 'id',
    fill: () => rows(210, (i) => ({ code: `c${i}`, name: `n${i}`, archived_at: null })),
    run: async () => (await listLabourClasses()).length,
  },
  {
    name: 'leave types', table: 'leave_types', lastOrder: 'id',
    fill: () => rows(510, (i) => ({ name: `n${i}`, archived_at: null })),
    run: async () => (await listLeaveTypes()).length,
  },
  {
    name: 'approval stand-ins', table: 'approval_stand_ins', lastOrder: 'id',
    fill: () => rows(210, () => ({ delegator_id: 'a', stand_in_id: 'b', starts_on: '2026-01-01', ends_on: '2026-01-02', revoked_at: null })),
    run: async () => (await listStandIns()).length,
  },
  {
    name: 'installed usage warnings of a work order', table: 'material_installed_usage_alerts', lastOrder: 'id',
    fill: () => rows(210, () => ({ item_id: 'i', installed_qty: 1, plan_qty: 1, pct: 1, stock_items: null })),
    run: async () => (await listInstalledUsageWarnings('w1')).length,
  },
  {
    name: 'purchase line categories', table: 'purchase_line_categories', lastOrder: 'id',
    fill: () => rows(210, (i) => ({ name: `c${i}`, position: i })),
    run: async () => (await listPurchaseLineCategories()).length,
  },
  {
    name: 'purchase line categories that are active', table: 'purchase_line_categories', lastOrder: 'id',
    fill: () => rows(210, (i) => ({ name: `c${i}`, position: i })),
    run: async () => (await listPurchaseLineCategories({ activeOnly: true })).length,
  },
  {
    name: 'claims of a project', table: 'progress_claims', lastOrder: 'id',
    fill: () => rows(510, () => ({ lines: [], evidence: [], stages: [] })),
    run: async () => (await listProjectClaims('p1')).length,
  },
  {
    name: 'purchase types', table: 'purchase_types', lastOrder: 'id',
    fill: () => rows(210, (i) => ({ name: `t${i}`, name_id: null, is_rental: false, position: i, active: true })),
    run: async () => (await listPurchaseTypes()).length,
  },
  {
    name: 'extensions of a rental', table: 'procurements', lastOrder: 'id',
    fill: () => rows(60, (i) => ({ title: `p${i}`, rental_from: null, rental_to: null, status: 'Draft' })),
    run: async () => (await getRentalLinks('pr1', null)).extensions.length,
  },
  {
    name: 'stage names', table: 'pipeline_stage_config', lastOrder: 'status',
    fill: () => rows(1010, (i) => ({ status: `s${i}`, label_en: null, label_id: null })),
    run: async () => (await listStageNames()).length,
  },
  {
    name: 'issue lines of a project', table: 'stock_document_lines', lastOrder: 'id',
    fill: () => rows(110, () => ({ quantity: 1 })),
    run: async () => (await listProjectIssueLines('p1')).length,
  },
  {
    name: 'stock material categories', table: 'stock_material_categories', lastOrder: 'id',
    fill: () => rows(510, (i) => ({ code: `c${i}`, name: `n${i}` })),
    run: async () => (await listStockMaterialCategories()).length,
  },
  {
    name: 'reservations of a work order', table: 'stock_reservations', lastOrder: 'id',
    fill: () => rows(210, () => ({ quantity: 1, consumed_qty: 0, released_qty: 0 })),
    run: async () => (await listWorkOrderReservations('w1')).length,
  },
  {
    name: 'work orders at a site (supervisor)', table: 'work_orders', lastOrder: 'id',
    // The last row is a second person: only a read that reaches it can say "more than one".
    fill: (n = 30) => rows(n, (i) => ({ responsible_person_id: i === n - 1 ? 'other' : 'p0' })),
    run: async (n) => ((await getSiteSupervisorOf('wh1')) === null ? n : -1),
  },
  {
    name: 'handover confirmations', table: 'stock_handover_confirmations', lastOrder: 'id',
    fill: () => rows(210, () => ({ transfer_id: 't', stage: 'send', proof_type: 'photo', signer_kind: 'person', signer_name: 'x' })),
    run: async () => (await listHandoverConfirmations('t1')).length,
  },
  {
    name: 'halves of a work order transfer', table: 'stock_documents', lastOrder: 'id',
    fill: () => rows(5, (i) => ({ number: `n${i}`, kind: 'issue', status: 'Posted', work_order_id: null })),
    run: async () => { h.tables.stock_wo_transfers = [{ id: 'x', number: 'N' }]; return (await getWorkOrderTransfer('x'))!.halves.length; },
  },
  {
    name: 'subcontract purchase orders', table: 'purchase_orders', lastOrder: 'id',
    fill: () => rows(210, () => ({ po_number: 'PO', work_order_id: null, currency: 'IDR', procurements: { title: 't', project_id: null, vendor_id: null, is_subcontract: true } })),
    run: async () => (await listSubcontractPos()).length,
  },
  {
    name: 'supply risk warnings of a project', table: 'purchase_orders', lastOrder: 'id',
    fill: () => rows(510, (i) => ({ work_order_id: `w${i}`, procurements: { companies: { id: 'c', name: 'C', supply_risk_status: 'at_risk' } } })),
    run: async () => (await listSupplyRiskWarnings({ projectId: 'p1' })).length,
  },
  {
    name: 'survey records of a work order', table: 'survey_records', lastOrder: 'id',
    fill: () => rows(510, () => ({ surveyed_quantity: 1, quality_ready_quantity: 1, status: 'draft', recorder: null, confirmer: null, participants: [], documents: [] })),
    run: async () => (await listSurveyRecords('w1')).length,
  },
  {
    name: 'task groups of a project', table: 'task_groups', lastOrder: 'id',
    fill: () => rows(510),
    run: async () => (await listTaskGroups('p1')).length,
  },
  {
    name: 'task templates', table: 'task_templates', lastOrder: 'id',
    fill: () => rows(510, () => ({ name: 'n', task_template_items: [{ count: 1 }] })),
    run: async () => (await listTaskTemplates()).length,
  },
  {
    name: 'third party inspections of a work order', table: 'third_party_inspections', lastOrder: 'id',
    fill: () => rows(210),
    run: async () => (await listWorkOrderInspections('w1')).length,
  },
  {
    name: 'non working dates', table: 'org_non_working_dates', lastOrder: 'work_date',
    fill: () => rows(1010, (i) => ({ work_date: `d${i}`, label: null, created_at: 'c' })),
    run: async () => (await listNonWorkingDates()).length,
  },
  {
    name: 'area rates of a contract line', table: 'boq_item_area_rates', lastOrder: 'area_id',
    fill: () => rows(510, (i) => ({ area_id: `a${i}`, rate_text: '1' })),
    run: async () => (await listBoqItemAreaRates('b1')).length,
  },
  {
    name: 'postings of an expense claim', table: 'expense_posting_erp_mirror', lastOrder: 'id',
    fill: () => rows(60, () => ({ posting: 'claim', push_state: 'pushed' })),
    run: async () => (await listExpensePostings('c1')).length,
  },
];

beforeEach(() => { h.calls.length = 0; for (const k of Object.keys(h.tables)) delete h.tables[k]; });

describe.each(cases)('reads every row: $name', (c) => {
  it('returns row n+1 past the old limit and sorts by a key that is total', async () => {
    const all = c.fill(1005);
    h.tables[c.table] = all;
    expect(await c.run(all.length)).toBe(all.length);
    const mine = h.calls.filter((x) => x.table === c.table);
    expect(mine.every((x) => x.range !== null && x.limit === null)).toBe(true);
    expect(mine[0]!.orders.at(-1)).toBe(c.lastOrder);
  });

  it('a short table is one request', async () => {
    h.tables[c.table] = c.fill(3).slice(0, 3);
    expect(await c.run(3)).toBe(3);
    expect(h.calls.filter((x) => x.table === c.table)).toHaveLength(1);
  });
});

describe('the history inside a material request', () => {
  const event = (i: number): Row => ({ id: `e${i}`, action: 'x', created_at: '2026-01-01' });
  it('is read page by page when the server cut it, and costs no request when it is short', async () => {
    h.tables.material_request_events = rows(1005, event);
    h.tables.material_requests = [{ id: 'r1', lines: [], steps: [], events: rows(1000, event) }];
    expect((await getMaterialRequest('r1'))!.events).toHaveLength(1005);
    h.calls.length = 0;
    h.tables.material_requests = [{ id: 'r1', lines: [], steps: [], events: rows(3, event) }];
    expect((await getMaterialRequest('r1'))!.events).toHaveLength(3);
    expect(h.calls).toHaveLength(1);
  });
});

describe('role name overrides', () => {
  it('are read by range, not by a fixed limit', async () => {
    h.tables.org_role_names = [{ role_key: 'engineer', locale: 'en', name: 'Site engineer' }];
    expect((await listOrgRoleNames()).en?.engineer).toBe('Site engineer');
    const mine = h.calls.filter((x) => x.table === 'org_role_names');
    expect(mine).toHaveLength(1);
    expect(mine[0]!.range).not.toBeNull();
    expect(mine[0]!.limit).toBeNull();
  });
});
