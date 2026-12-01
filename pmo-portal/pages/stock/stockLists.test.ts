/**
 * The Stock lists' floor (#3285). Every page this ticket owns is defined, every collection keeps
 * the map's baseline (#3277 rule 3), every label the config names exists in the reader's bundle,
 * and the journeys today's page relies on (newest document first, the three transfer groups in
 * the order a person acts on them, worst exposure first) still hold in the config.
 */
import { describe, it, expect } from 'vitest';
import { missingBaseline, type ListDefinition } from '@/src/lib/lists/listDefinition';
import { STOCK_LISTS, STOCK_PAGE_KINDS } from './stockLists';
import stockEn from '@/public/locales/en/stock.json';
import statusEn from '@/public/locales/en/status.json';
import usageStandardsEn from '@/public/locales/en/usageStandards.json';
import type { StockAtRiskRow, StockLedgerRow, StockOnHandRow } from '@/src/lib/db/stockReports';
import type { BelowReorderRow } from '@/src/lib/db/stockReorder';
import type { StockDocumentListRow } from '@/src/lib/db/stockDocuments';
import type { UsageStandardRow } from '@/src/lib/db/usageStandards';
import type { StockTransfer } from '@/src/lib/db/stockTransfers';

/** Every definition as one shape: none of the fields the floor checks mention the row type. */
const DEFINITIONS = Object.entries(STOCK_LISTS) as Array<[keyof typeof STOCK_LISTS, ListDefinition<never>]>;

const BUNDLES: Record<string, unknown> = { stock: stockEn, status: statusEn, usageStandards: usageStandardsEn };
const resolve = (key: string): unknown => {
  const [namespace, path] = key.split(':');
  return path.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], BUNDLES[namespace]);
};

/** Every label a definition names, so a typo cannot ship as an empty chip. */
type AnyDefinition = {
  filters: ReadonlyArray<{ labelKey: string; options?: ReadonlyArray<{ labelKey: string }> }>;
  sorts: ReadonlyArray<{ labelKey: string }>;
  groups: ReadonlyArray<{ labelKey: string }>;
  presets: ReadonlyArray<{ labelKey: string }>;
  search: { placeholderKey: string } | null;
};
const labelKeys = (d: AnyDefinition): string[] => [
  ...d.filters.flatMap((f) => [f.labelKey, ...(f.options ?? []).map((o) => o.labelKey)]),
  ...d.sorts.map((s) => s.labelKey),
  ...d.groups.map((g) => g.labelKey),
  ...d.presets.map((p) => p.labelKey),
  ...(d.search ? [d.search.placeholderKey] : []),
];

const onHand = (over: Partial<StockOnHandRow> = {}): StockOnHandRow => ({
  itemId: 'i1', itemCode: 'CEM-9', itemName: 'Cement 50kg', unitCode: 'bag', wholeOnly: false,
  warehouseId: 'w1', warehouseCode: 'CEN', warehouseName: 'Central store', warehouseKind: 'central',
  qtyOnHand: '70', ...over,
});
const documentRow = (over: Partial<StockDocumentListRow> = {}): StockDocumentListRow => ({
  id: 'd1', number: 'DOC-2', kind: 'receive', status: 'Posted', occurred_on: '2026-12-01', created_at: '2026-12-01T02:00:00Z',
  warehouse: { id: 'w1', code: 'CEN', name: 'Central store' }, to_warehouse: null, project: null, author: null,
  ...over,
} as unknown as StockDocumentListRow);
const ledgerRow = (over: Partial<StockLedgerRow> = {}): StockLedgerRow => ({
  seq: 2, id: 'l2', documentId: 'd1', documentNumber: 'DOC-2', documentStatus: 'Posted', kind: 'receive',
  postedAt: '2026-12-01T02:00:00Z', occurredOn: '2026-12-01', postedBy: 'u1', actorName: 'Sari',
  itemId: 'i1', itemCode: 'CEM-9', itemName: 'Cement 50kg', unitCode: 'bag', warehouseId: 'w1', warehouseCode: 'CEN',
  projectId: null, projectName: null, boqItemId: null, boqItemCode: null, qtyDelta: '10', qtyAfter: '70', ...over,
});
const reorderRow = (over: Partial<BelowReorderRow> = {}): BelowReorderRow => ({
  itemId: 'i1', itemCode: 'CEM-9', itemName: 'Cement 50kg', unitCode: 'bag', warehouseId: 'w1', warehouseCode: 'CEN',
  qtyOnHand: '2', reorderLevel: '20', reorderQuantity: '18', ...over,
});
const atRiskRow = (over: Partial<StockAtRiskRow> = {}): StockAtRiskRow => ({
  warehouseId: 'w1', warehouseCode: 'CEN', warehouseName: 'Central store', warehouseKind: 'central',
  projectId: null, projectName: null, stockValue: '100', coverValue: '40', atRisk: '60', ...over,
});
const standard = (over: Partial<UsageStandardRow> = {}): UsageStandardRow => ({
  id: 's1', itemId: 'i1', workUnit: 'dia-inch', boqCodePrefix: 'PIPE', qtyPerUnit: '0.5', marginPct: '0', archivedAt: null, ...over,
});
const transfer = (over: Partial<StockTransfer> = {}): StockTransfer => ({
  id: 't1', number: 'TST-1', fromWarehouseId: 'w1', toWarehouseId: 'w2', transitWarehouseId: 'w3', workOrderId: null,
  toUserId: null, note: null, status: 'Sent', sentBy: 'u1', sentAt: '2026-12-01T02:00:00Z', receivedBy: null, receivedAt: null,
  cancelReason: null, lines: [], ...over,
});

describe('every Stock page of #3285 is mapped', () => {
  it('defines each page, with the rule-1 kind the ticket gave it', () => {
    for (const [id, kind] of Object.entries(STOCK_PAGE_KINDS)) {
      expect(STOCK_LISTS[id as keyof typeof STOCK_LISTS].kind, id).toBe(kind);
    }
  });

  it('hands the block the whole baseline on every collection, or a stated reason', () => {
    for (const [id, definition] of DEFINITIONS) {
      expect(missingBaseline(definition), id).toEqual([]);
    }
  });

  it('names only labels that exist in the reader’s bundle', () => {
    for (const [id, definition] of DEFINITIONS) {
      for (const key of labelKeys(definition)) {
        expect(resolve(key), `${id} → ${key}`).toBeTypeOf('string');
      }
    }
  });

  it('opens on a sort it actually offers, and every collection can be grouped and columned', () => {
    for (const [id, definition] of DEFINITIONS) {
      if (definition.sorts.length > 0) expect(definition.sorts.map((s) => s.key), id).toContain(definition.defaultSort);
      if (definition.kind === 'collection') expect(definition.columns.length, id).toBeGreaterThan(0);
    }
  });

  it('states a row predicate for every filter that narrows the loaded rows', () => {
    for (const [id, definition] of DEFINITIONS) {
      for (const filter of definition.filters) {
        if ((filter.appliesTo ?? 'rows') === 'rows') expect(filter.matches, `${id} → ${filter.key}`).toBeTypeOf('function');
      }
    }
  });
});

describe('the journeys the pages rely on survive in the config', () => {
  it('searches the balances on item code, name, tag and warehouse', () => {
    const search = STOCK_LISTS.onHand.search!;
    expect(search.serverSide).toBe(true);
    expect(search.text(onHand({ tagName: 'Client supplied' }))).toBe('cem-9 cement 50kg client supplied central store cen');
    expect(search.text(onHand())).toContain('cem-9');
  });

  it('narrows balances by warehouse and by tag', () => {
    const [warehouse, tag] = STOCK_LISTS.onHand.filters;
    expect(warehouse!.matches!(onHand(), 'w1')).toBe(true);
    expect(warehouse!.matches!(onHand(), 'w2')).toBe(false);
    expect(tag!.matches!(onHand({ tagName: 'Client' }), 'Client')).toBe(true);
    expect(tag!.matches!(onHand(), 'Client')).toBe(false);
  });

  it('keeps the below-reorder and zero-stock views as presets, not chips', () => {
    expect(STOCK_LISTS.onHand.presets.map((p) => p.key)).toEqual(['belowReorder', 'includeZero']);
    expect(STOCK_LISTS.onHand.filters.map((f) => f.key)).not.toContain('belowReorder');
  });

  it('reads the documents register newest first on its default sort', () => {
    const sort = STOCK_LISTS.documents.sorts.find((s) => s.key === STOCK_LISTS.documents.defaultSort)!;
    const older = documentRow({ number: 'DOC-1', occurred_on: '2026-11-30' });
    const newer = documentRow({ number: 'DOC-2', occurred_on: '2026-12-01' });
    expect([older, newer].sort(sort.compare)[0]).toBe(newer);
  });

  it('reads two documents of the same day by number, highest first', () => {
    const sort = STOCK_LISTS.documents.sorts.find((s) => s.key === 'number')!;
    const nine = documentRow({ number: 'DOC-9' });
    const ten = documentRow({ number: 'DOC-10' });
    expect([nine, ten].sort(sort.compare)[0]).toBe(ten);
  });

  it('scopes the ledger by date and document through the read, not a row predicate', () => {
    for (const key of ['from', 'to']) {
      const filter = STOCK_LISTS.ledger.filters.find((f) => f.key === key)!;
      expect(filter.appliesTo).toBe('read');
    }
    const document = STOCK_LISTS.ledger.filters.find((f) => f.key === 'document')!;
    expect(document.matches!(ledgerRow(), 'd1')).toBe(true);
  });

  it('keeps the transfer groups in the order a person acts: short, in transit, closed', () => {
    const group = STOCK_LISTS.transfers.groups[0]!;
    expect(group.of(transfer({ status: 'Received' }))).toBe('short');
    expect(group.of(transfer({ status: 'Sent' }))).toBe('inTransit');
    expect(group.of(transfer({ status: 'Closed' }))).toBe('closed');
    expect(group.order).toEqual(['short', 'inTransit', 'closed']);
  });

  it('opens the at-risk report on the worst exposure, and its exposed chip agrees with the figure', () => {
    const sort = STOCK_LISTS.atRisk.sorts.find((s) => s.key === STOCK_LISTS.atRisk.defaultSort)!;
    const worse = atRiskRow({ warehouseId: 'w2', atRisk: '90' });
    const better = atRiskRow({ atRisk: '10' });
    expect([better, worse].sort(sort.compare)[0]).toBe(worse);
    const exposed = STOCK_LISTS.atRisk.filters.find((f) => f.key === 'exposed')!;
    expect(exposed.matches!(atRiskRow({ atRisk: '0' }), '1')).toBe(false);
    expect(exposed.matches!(atRiskRow({ atRisk: '60' }), '1')).toBe(true);
    expect(exposed.matches!(atRiskRow({ atRisk: '0' }), '')).toBe(true);
  });

  it('narrows the reorder worklist by warehouse and keeps its action column', () => {
    const warehouse = STOCK_LISTS.reorder.filters[0]!;
    expect(warehouse.matches!(reorderRow(), 'w1')).toBe(true);
    expect(STOCK_LISTS.reorder.columns).toContain('actions');
  });

  it('hides archived usage standards until the person asks for them', () => {
    const archived = STOCK_LISTS.usageStandards.filters.find((f) => f.key === 'archived')!;
    expect(archived.matches!(standard({ archivedAt: '2026-01-01T00:00:00Z' }), 'true')).toBe(true);
    expect(archived.matches!(standard({ archivedAt: '2026-01-01T00:00:00Z' }), '')).toBe(false);
  });
});
