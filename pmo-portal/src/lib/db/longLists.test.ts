import { beforeEach, describe, expect, it, vi } from 'vitest';

/** #3793: the API cuts every list at 1,000 rows without an error: a direct list, a nested list and a function's rows. */
const h = vi.hoisted(() => {
  const CAP = 1000;
  const tables: Record<string, Array<Record<string, unknown>>> = {};
  const state = { failFrom: null as number | null, failCode: '57014' };
  const query = (source: Array<Record<string, unknown>>, single = false) => {
    const filters: Array<[string, unknown]> = [];
    const orders: string[] = [];
    let range: [number, number] = [0, CAP - 1];
    const answer = () => {
      if (state.failFrom !== null && range[0] >= state.failFrom) return { data: null, error: { message: 'page failed', code: state.failCode } };
      const rows = source.filter((row) => filters.every(([k, v]) => !(k in row) || row[k] === v));
      rows.sort((a, b) => orders.map((k) => String(a[k]).localeCompare(String(b[k]))).find((n) => n !== 0) ?? 0);
      const page = rows.slice(range[0], Math.min(range[1] + 1, range[0] + CAP));
      return { data: single ? page[0] ?? null : page, error: null };
    };
    const q: Record<string, unknown> = {
      select: () => q, limit: () => q,
      eq: (k: string, v: unknown) => { filters.push([k, v]); return q; }, is: () => q,
      order: (k: string) => { orders.push(k); return q; },
      range: (from: number, to: number) => { range = [from, to]; return q; },
      single: () => { single = true; return q; },
      then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(answer()).then(ok, bad),
    };
    return q;
  };
  return { CAP, tables, state, from: vi.fn((t: string) => query(tables[t] ?? [])), rpc: vi.fn((f: string, args: Record<string, unknown> = {}) => {
    // A function that takes ids answers for those ids only.
    const ids = Object.entries(args).find(([k]) => /_ids$/.test(k))?.[1] as string[] | undefined;
    return query((tables[f] ?? []).filter((row) => !ids || ids.includes(String(row.procurement_id ?? row.claim_id))));
  }) };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from, rpc: h.rpc } }));

import { getPoPosition, listPoLines, listPoVariations, listSubcontractAcceptances } from './subcontracts';
import { getProcurementDetail } from './procurementLifecycle';
import { attachApprovalRoutes } from './approvalRoutes';
import { listWorkOrderEarnedBilled, readPackEarnedBilled } from './earnedBilled';
import { getExpenseClaimRoutes } from './expenseClaims';
import { listProjectIdleCost } from './idleCost';
import { listOpeningBalances } from './openingBalances';
import { overContract } from './quantityChanges';
import { previewOpeningHistory } from './stockOpening';
import { getPayablesBillHold } from './threeWayMatch';
import { listWorkOrderCostMoney } from './workOrderCostMoney';
import { listAssetMatches } from './equipment';
import { listVisibleLeaveRequests } from './leave';
import { listMedicalReleases, listReleaseHolds } from './medicalRelease';
import { getMovementProofStatus } from './stockTransfers';
import { listManpowerProgress } from './manpowerNeeds';
import { getStandardMatchCounts } from './usageStandards';
import { getMaterialCheck } from './workOrderSectionMaterials';
import { listSectionProgress } from './workOrderSections';
import { listAdminDocumentTypes, listDocumentTypes, listSubjectDocuments } from './documentExpiry';
import { listSavedListViews } from './savedListViews';

const pad = (n: number) => String(n).padStart(5, '0');
const many = (row: (id: string) => Record<string, unknown>) => Array.from({ length: 1500 }, (_, i) => row(pad(i)));
const distinct = (rows: ReadonlyArray<object>, key: string) => new Set(rows.map((r) => (r as Record<string, unknown>)[key])).size;

beforeEach(() => {
  for (const t of Object.keys(h.tables)) delete h.tables[t];
  Object.assign(h.state, { failFrom: null, failCode: '57014' });
  h.from.mockClear();
  h.rpc.mockClear();
});

describe('#3793 purchase line reads return every line past the 1,000-row cap', () => {
  it('the draft order lines that a save replaces', async () => {
    h.tables.purchase_order_lines = many((id) => ({ id, po_id: 'po', revision: 1, boq_item_id: id, created_at: 'same' }));
    expect(distinct(await listPoLines('po', 1), 'boq_item_id')).toBe(1500);
  });

  it('the position an acceptance is prepared from', async () => {
    h.tables.subcontract_po_position = many((id) => ({ boq_item_id: id, item_code: 'same' }));
    expect(distinct(await getPoPosition('po'), 'boq_item_id')).toBe(1500);
  });

  it('the position keeps the order of the server, and one request, while it fits one page', async () => {
    h.tables.subcontract_po_position = [{ boq_item_id: 'b', item_code: 'Z' }, { boq_item_id: 'a', item_code: 'A' }];
    expect((await getPoPosition('po')).map((r) => r.boq_item_id)).toEqual(['b', 'a']);
    expect(h.rpc).toHaveBeenCalledTimes(1);
  });

  it('the nested lines of a long acceptance and of a long variation, and only of those', async () => {
    const lines = many((id) => ({ acceptance_id: 'long', variation_id: 'long', boq_item_id: id }));
    const short = [{ acceptance_id: 'short', variation_id: 'short', boq_item_id: 'x' }];
    const parents = [{ id: 'long', po_id: 'po', confirmed_at: '2026-11-02T00:00:00Z', lines: lines.slice(0, h.CAP) }, { id: 'short', po_id: 'po', confirmed_at: '2026-11-01T00:00:00Z', lines: short }];
    h.tables.subcontract_acceptances = parents;
    h.tables.subcontract_acceptance_lines = [...lines, ...short];
    h.tables.po_variations = parents;
    h.tables.po_variation_lines = [...lines, ...short];
    for (const read of [listSubcontractAcceptances, listPoVariations]) {
      h.from.mockClear();
      const [long, other] = await read('po');
      expect(distinct(long.lines, 'boq_item_id')).toBe(1500);
      expect(other.lines).toEqual(short);
      expect(h.from).toHaveBeenCalledTimes(3); // the parents, then two pages of the one long list
    }
  });

  it('the items of a purchase, which the approver sees and the total adds up', async () => {
    const items = many((id) => ({ id, procurement_id: 'p', created_at: 'same', quantity: 1, rate: 1 }));
    h.tables.procurements = [{ id: 'p', items: items.slice(0, h.CAP) }];
    h.tables.procurement_items = items;
    expect(distinct((await getProcurementDetail('p', { lean: true })).items, 'id')).toBe(1500);
  });

  it('a page that fails rejects the read, so an editor never opens on a part of the list', async () => {
    h.tables.purchase_order_lines = many((id) => ({ id, po_id: 'po', revision: 1, created_at: 'same' }));
    h.state.failFrom = 1000;
    await expect(listPoLines('po', 1)).rejects.toMatchObject({ code: '57014' });
  });
});

describe('#3793 functions that return money rows are read past the 1,000-row cap', () => {
  it('the cost amounts of one project, which price each cost line', async () => {
    h.tables.work_order_cost_amounts = many((id) => ({ source: 'timesheet_entry', record_id: id, amount: '1.00', currency: 'IDR' }));
    const lines = many((id) => ({ source: 'timesheet_entry', recordId: id, projectId: 'p' })) as unknown as Parameters<typeof listWorkOrderCostMoney>[0];
    expect(Object.keys((await listWorkOrderCostMoney(lines)).timesheet_entry ?? {})).toHaveLength(1500);
  });

  it('the contract lines, the earned and billed figures and the idle cost', async () => {
    h.tables.qcr_over_contract = many((id) => ({ boq_item_id: id, rate: 1, contract_quantity: 1, progress_quantity: 1, forecast_quantity: null }));
    h.tables.project_work_order_earned_billed = many((id) => ({ work_order_id: id, currency: 'IDR', earned: '1.00', earned_lines: 1, unrated_lines: 0, billed: null, billed_complete: true }));
    const pack = many((id) => ({ project_id: id, currency: 'IDR', earned: '1.00', earned_lines: 1, unrated_lines: 0, work_orders: 1, work_orders_without_progress: 0 }));
    h.tables.work_order_idle_cost = many((id) => ({ work_order_id: 'w', reason_id: id, reason_label: 'same', minutes: 60, hours: '1.00', headcount_hours: '1.00', hourly_cost: null, people_amount: null, equipment_amount: null, amount: null, currency: 'IDR', reason: 'no-rate' }));
    expect(distinct(await overContract('p'), 'boq_item_id')).toBe(1500);
    expect(distinct(await listWorkOrderEarnedBilled('p') as object[], 'workOrderId')).toBe(1500);
    // One JSON value, so the row cap cannot cut it.
    h.rpc.mockReturnValueOnce(Promise.resolve({ data: { earned: pack, projects: {}, sources: {} }, error: null }) as never);
    expect(distinct((await readPackEarnedBilled()).rows, 'projectId')).toBe(1500);
    expect(distinct(await listProjectIdleCost('p'), 'reasonId')).toBe(1500);
  });

  it('the opening balances, the past work orders and the check of an opening stock file', async () => {
    h.tables.opening_balances_overview = many((id) => ({ id, kind: 'stock', as_of: '2026-01-01', label: 'same', currency: 'IDR', line_count: 1, lines: [], stock_quantity: 1, stock_value: 1 }));
    h.tables.work_order_history_report = many((id) => ({ id: `h${id}`, work_order_id: id, label: 'same', closed_on: '2026-01-01', currency: 'IDR', sales_amount: 1, cost_amount: 1, margin: 0 }));
    h.tables.preview_stock_opening_history = many((id) => ({ row_no: id, verdict: 'ok' }));
    expect(distinct(await listOpeningBalances(), 'id')).toBe(3000);
    expect(distinct(await previewOpeningHistory('2026-01-01', []), 'rowNo')).toBe(1500);
  });

  it('the answer for each id, when a list asks about more ids than one page', async () => {
    const ids = many((id) => ({ id })).map((r) => String(r.id));
    h.tables.get_procurement_approval_routes = ids.map((id) => ({ procurement_id: id, route: 'x', reason: 'x', approvers: [], request_amount: 1 }));
    h.tables.get_expense_claim_approval_routes = ids.map((id) => ({ claim_id: id, route: 'x', reason: 'x', approvers: [], request_amount: 1 }));
    h.tables.payables_bill_hold = ids.map((id) => ({ procurement_id: id, has_held_bill: true, held_bill: 'INV-7' }));
    expect((await attachApprovalRoutes(ids.map((id) => ({ id, status: 'Requested' })))).filter((r) => r.approvalRoute)).toHaveLength(1500);
    expect(await getExpenseClaimRoutes(ids)).toHaveLength(1500);
    const holds = await getPayablesBillHold(ids);
    expect(holds.size).toBe(1500);
    expect(holds.get(ids[0])).toBe('INV-7');
  });

  it('a refusal still reads as restricted, and a page that fails rejects the read', async () => {
    h.tables.project_work_order_earned_billed = [];
    h.state.failFrom = 0;
    await expect(listWorkOrderEarnedBilled('p')).rejects.toMatchObject({ code: '57014' });
    h.state.failCode = '42501';
    expect(await listWorkOrderEarnedBilled('p')).toBe('restricted');
  });
});

it('#3793 leave, medical release, equipment, stock, manpower, standard and section lists are read past the 1,000-row cap', async () => {
  h.tables.leave_requests_visible = many((id) => ({ id, days: 1, status: 'Pending' }));
  h.tables.medical_releases_visible = many((id) => ({ id, status: 'Pending' }));
  h.tables.medical_release_holds = many((id) => ({ person_id: id, state: 'pending' }));
  h.tables.list_equipment_asset_matches = many((id) => ({ external_id: id, kind: 'equipment' }));
  h.tables.get_stock_movement_proof_status = many((id) => ({ movement_id: id, movement_number: 'same', movement_date: '2026-01-01' }));
  expect(distinct(await listVisibleLeaveRequests(), 'id')).toBe(1500);
  expect(distinct(await listMedicalReleases(), 'id')).toBe(1500);
  expect((await listReleaseHolds('2026-01-01')).size).toBe(1500);
  expect(distinct(await listAssetMatches(), 'external_id')).toBe(1500);
  expect(distinct(await getMovementProofStatus(), 'movementId')).toBe(1500);
  h.tables.manpower_need_progress = many((id) => ({ need_id: id }));
  h.tables.cus_standard_match_counts = many((id) => ({ standard_id: id, match_lines: 1 }));
  h.tables.work_order_section_material_check = many((id) => ({ section_id: 's', item_id: id }));
  h.tables.work_order_section_progress = many((id) => ({ section_id: 's', work_order_line_id: id, unit: 'm', quantity: 1 }));
  expect(await listManpowerProgress()).toHaveLength(1500);
  expect(Object.keys(await getStandardMatchCounts())).toHaveLength(1500);
  expect(distinct(await getMaterialCheck('w'), 'itemId')).toBe(1500);
  expect(distinct(await listSectionProgress('w'), 'workOrderLineId')).toBe(1500);
});

describe('#3783 #3786 the reads that a cast or a fixed limit hid', () => {
  it('the documents of one person or machine, and the document types', async () => {
    h.tables.expiry_documents = many((id) => ({ id, type: null }));
    h.tables.document_types = many((id) => ({ id, name: 'same' }));
    expect(distinct(await listSubjectDocuments('equipment', 'a'), 'id')).toBe(1500);
    expect(distinct(await listDocumentTypes('person'), 'id')).toBe(1500);
    expect(distinct(await listAdminDocumentTypes(), 'id')).toBe(1500);
  });
  it('the saved views of one list', async () => {
    h.tables.saved_list_views = many((id) => ({ id, name: id, config: {}, created_at: 'same' }));
    expect(distinct(await listSavedListViews('x'), 'id')).toBe(1500);
  });
});
