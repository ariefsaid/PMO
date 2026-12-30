import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// A flexible chainable mock of the supabase query builder (mirrors companies.test.ts) plus an `rpc`
// spy for the select-quote RPC path. Each terminal (awaited) call resolves `result.value`; we assert
// the recorded calls.
const h = vi.hoisted(() => {
  const result = {
    value: { data: null as unknown, error: null as unknown },
    queue: [] as { data: unknown; error: unknown }[],
  };
  const rpcResult = { value: { data: null as unknown, error: null as unknown } };
  const calls = {
    from: [] as unknown[],
    select: [] as unknown[],
    eq: [] as unknown[],
    is: [] as unknown[],
    order: [] as unknown[],
    insert: [] as unknown[],
    update: [] as unknown[],
    delete: 0,
    single: 0,
    maybeSingle: 0,
    rpc: [] as unknown[],
  };
  const builder: Record<string, unknown> = {};
  const chain = (name: keyof typeof calls) => (...args: unknown[]) => {
    if (name === 'delete' || name === 'single' || name === 'maybeSingle') {
      (calls[name] as number)++;
    } else {
      (calls[name] as unknown[]).push(args.length === 1 ? args[0] : args);
    }
    return builder;
  };
  builder.select = chain('select');
  builder.eq = chain('eq');
  builder.is = chain('is');
  builder.order = chain('order');
  builder.insert = chain('insert');
  builder.update = chain('update');
  builder.delete = chain('delete');
  builder.single = chain('single');
  builder.maybeSingle = chain('maybeSingle');
  builder.then = (resolve: (v: unknown) => unknown) => resolve(result.queue.shift() ?? result.value);
  const from = vi.fn((table: string) => {
    calls.from.push(table);
    return builder;
  });
  const rpc = vi.fn((name: string, args: unknown) => {
    calls.rpc.push([name, args]);
    return Promise.resolve(rpcResult.value);
  });
  return { from, rpc, calls, result, rpcResult };
});

vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from, rpc: h.rpc } }));

import {
  createProcurement,
  updateProcurementHeader,
  updateProcurementVendor,
  createProcurementItem,
  updateProcurementItem,
  deleteProcurementItem,
  selectProcurementQuote,
  listProcurementDocuments,
  createProcurementDocument,
  createMicrosoftProcurementDocument,
  linkMicrosoftProcurementDocument,
  unlinkMicrosoftProcurementDocument,
  clearProcurementDocumentLink,
  deleteProcurementDocument,
} from './procurementCrud';
import { ProcurementError } from './procurementLifecycle';
import { setPricesHidden, setHidePricesActive } from '@/src/lib/priceReadPath';
import { AppError } from '@/src/lib/appError';
import i18next from 'i18next';
import en from '@/public/locales/en/ui.json';
import id from '@/public/locales/id/ui.json';
import { classifyMutationError } from '@/src/lib/classifyMutationError';

beforeEach(() => {
  setPricesHidden(false);
  setHidePricesActive(false);
  h.from.mockClear();
  h.rpc.mockClear();
  for (const k of Object.keys(h.calls) as (keyof typeof h.calls)[]) {
    if (typeof h.calls[k] === 'number') (h.calls[k] as unknown) = 0;
    else (h.calls[k] as unknown[]).length = 0;
  }
  h.result.value = { data: null, error: null };
  h.result.queue.length = 0;
  h.rpcResult.value = { data: null, error: null };
});

describe('vendor recovery writes only vendor_id', () => {
  it('updates only the vendor_id field and requires a landed row', async () => {
    h.result.value = { data: [{ id: 'pr1' }], error: null };
    await updateProcurementVendor('pr1', 'vendor-1');
    expect(h.calls.from).toEqual(['procurements']);
    expect(h.calls.update).toEqual([{ vendor_id: 'vendor-1' }]);
    expect(h.calls.eq).toEqual([['id', 'pr1']]);
    expect(h.calls.is).toEqual([['vendor_id', null]]);
    expect(h.calls.select).toEqual(['id']);
  });

  it('a person who orders purchases names the supplier through set_procurement_supplier, never a table write', async () => {
    h.rpcResult.value = { data: null, error: null };
    await updateProcurementVendor('pr1', 'vendor-1', true);
    expect(h.calls.rpc).toEqual([['set_procurement_supplier', { p_procurement: 'pr1', p_vendor: 'vendor-1' }]]);
    expect(h.calls.update).toEqual([]);
  });

  it.each(['PRC_SUPPLIER_SET: this purchase already names its supplier', 'PRC_SUPPLIER_SET: reworded'])('the command\'s already-named refusal reads as the typed vendor-already-set outcome: %s', async (message) => {
    h.rpcResult.value = { data: null, error: { message, code: '23514' } };
    await expect(updateProcurementVendor('pr1', 'vendor-1', true)).rejects.toMatchObject({ code: 'VENDOR_ALREADY_SET' });
  });

  it.each(['PRC_SUPPLIER_STEP: the supplier is named here only on an approved purchase', 'PRC_SUPPLIER_INVALID: choose a supplier'])('another refusal of the command is not read as already named: %s', async (message) => {
    h.rpcResult.value = { data: null, error: { message, code: '23514' } };
    await expect(updateProcurementVendor('pr1', 'vendor-1', true)).rejects.toMatchObject({ code: '23514', message });
  });

  it('returns the typed vendor-already-set outcome when the conditional update lands no row', async () => {
    h.result.value = { data: [], error: null };
    await expect(updateProcurementVendor('pr1', 'vendor-1')).rejects.toMatchObject({
      code: 'VENDOR_ALREADY_SET',
      name: 'ProcurementVendorAlreadySetError',
      message: 'A supplier was already set.',
    });
  });
});

describe('AC-PROC-001 createProcurement (New PR header → Draft, requester stamped, no org_id)', () => {
  it('AC-PROC-001: inserts a Draft PR with requested_by_id and returns its client-known id without reading the raw row', async () => {
    h.result.value = {
      data: null,
      error: null,
    };
    const row = await createProcurement(
      { title: 'Welding consumables', projectId: 'proj1', vendorId: null },
      'user-uid-1',
    );
    expect(h.calls.from).toContain('procurements');
    const insert = h.calls.insert[0] as Record<string, unknown>;
    expect(insert.title).toBe('Welding consumables');
    expect(insert.project_id).toBe('proj1');
    expect(insert.requested_by_id).toBe('user-uid-1');
    // `status` must NOT be sent. Migration 0174 revoked the table-wide INSERT grant on
    // `procurements` and re-granted a narrower column list that omits `status`, so naming the column
    // is a hard 42501 at the privilege check — every PR create would fail in production. The column
    // default is 'Draft' (the sole origination status), so omitting it is also behaviourally
    // identical. This assertion used to read `status === undefined || status === 'Draft'`, which
    // both branches satisfied and which would have let a refactor re-adding `status: 'Draft'` ship
    // green.
    expect(insert.status).toBeUndefined();
    // org_id is NEVER sent (RLS stamps it from auth_org_id()).
    expect(JSON.stringify(h.calls.insert)).not.toContain('org_id');
    expect(insert.id).toBe(row.id);
    expect(h.calls.select).toEqual([]);
    expect(h.calls.single).toBe(0);
  });

  it('AC-PROC-001: omits a null vendor (no vendor_id key) and includes one when provided', async () => {
    h.result.value = { data: { id: 'pr2', title: 'X', status: 'Draft' }, error: null };
    await createProcurement({ title: 'X', projectId: null, vendorId: 'vend1' }, 'u1');
    const insert = h.calls.insert[0] as Record<string, unknown>;
    expect(insert.vendor_id).toBe('vend1');
  });

  it('AC-PROC-001: throws ProcurementError preserving the code on a denied insert', async () => {
    h.result.value = { data: null, error: { message: 'denied', code: '42501' } };
    await expect(
      createProcurement({ title: 'X', projectId: null, vendorId: null }, 'u1'),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      createProcurement({ title: 'X', projectId: null, vendorId: null }, 'u1'),
    ).rejects.toBeInstanceOf(ProcurementError);
  });
});

describe('AC-PROC-002 updateProcurementHeader (requester edits while Draft, no org_id)', () => {
  it('AC-PROC-002: updates only the editable header fields by id, never org_id', async () => {
    h.rpcResult.value = { data: true, error: null };
    await updateProcurementHeader('pr1', { title: 'New title', projectId: 'p2', vendorId: 'v2' });
    const [name, args] = h.calls.rpc[0] as [string, { p_id: string; p_patch: Record<string, unknown> }];
    expect(name).toBe('update_procurement_header');
    const patch = args.p_patch;
    expect(patch.title).toBe('New title');
    expect(patch.project_id).toBe('p2');
    expect(patch.vendor_id).toBe('v2');
    expect(JSON.stringify(patch)).not.toContain('org_id');
    expect(JSON.stringify(patch)).not.toContain('"status"');
    expect(args.p_id).toBe('pr1');
  });

  it('AC-PROC-002: throws ProcurementError with code on a denied update', async () => {
    h.rpcResult.value = { data: null, error: { message: 'denied', code: '42501' } };
    await expect(
      updateProcurementHeader('pr1', { title: 'x', projectId: null, vendorId: null }),
    ).rejects.toMatchObject({ code: '42501' });
  });
});

describe('AC-PROC-003 line items CRUD (procurement_items, no org_id, no generated amount)', () => {
  it('AC-PROC-003: createProcurementItem inserts name/quantity/rate + procurement_id, never org_id or amount', async () => {
    h.result.value = { data: { id: 'it1', name: 'Wire', quantity: 24, rate: 86 }, error: null };
    const row = await createProcurementItem('pr1', { name: 'Wire', quantity: 24, rate: 86 });
    expect(h.calls.from).toContain('procurement_items');
    const insert = h.calls.insert[0] as Record<string, unknown>;
    expect(insert.procurement_id).toBe('pr1');
    expect(insert.name).toBe('Wire');
    expect(insert.quantity).toBe(24);
    expect(insert.rate).toBe(86);
    // amount is a generated stored column — never written.
    expect(insert.amount).toBeUndefined();
    expect(JSON.stringify(h.calls.insert)).not.toContain('org_id');
    expect(row.id).toBe('it1');
  });

  it('AC-HPG-059 a visible draft line without an estimate sends zero', async () => {
    h.result.value = { data: { id: 'it1' }, error: null };
    await createProcurementItem('pr1', { name: 'Material', quantity: 2, rate: null });
    expect(h.calls.insert[0]).toMatchObject({ rate: 0 });
  });

  it('AC-HPG-059 an unpriced draft line retry converges on the saved zero estimate', async () => {
    const saved = { id: 'stable-id', procurement_id: 'pr1', name: 'Material', quantity: '2.00', rate: '0.00', description: null };
    h.result.queue.push({ data: null, error: { code: '23505', message: 'duplicate' } }, { data: saved, error: null });
    await expect(createProcurementItem('pr1', { id: 'stable-id', name: 'Material', quantity: 2, rate: null })).resolves.toEqual(saved);
  });

  it('AC-PROC-003 retry converges after a committed insert response is lost', async () => {
    const stableId = '1caab0c8-b1d7-45a3-8b80-1dfd441fbf55';
    const savedRow = {
      id: stableId, procurement_id: 'pr1', name: 'Wire', quantity: '24.00', rate: '86.00', description: null,
    };
    h.result.queue.push(
      { data: null, error: { message: 'connection lost', code: 'FETCH_ERROR' } },
      { data: null, error: { message: 'duplicate key', code: '23505' } },
      { data: savedRow, error: null },
    );
    const input = { id: stableId, name: 'Wire', quantity: 24.004, rate: 86 };

    await expect(createProcurementItem('pr1', input)).rejects.toMatchObject({ code: 'FETCH_ERROR' });
    await expect(createProcurementItem('pr1', input)).resolves.toEqual(savedRow);

    expect(h.calls.insert).toEqual([
      { procurement_id: 'pr1', name: 'Wire', quantity: 24.004, rate: 86, id: stableId },
      { procurement_id: 'pr1', name: 'Wire', quantity: 24.004, rate: 86, id: stableId },
    ]);
    expect(h.calls.eq).toContainEqual(['id', stableId]);
    expect(h.calls.eq).toContainEqual(['procurement_id', 'pr1']);
  });

  it.each([
    ['a different parent', { id: 'stable-id', procurement_id: 'pr2', name: 'Wire', quantity: '24.00', rate: '86.00', description: null }],
    ['a different name', { id: 'stable-id', procurement_id: 'pr1', name: 'Cable', quantity: '24.00', rate: '86.00', description: null }],
    ['a different quantity', { id: 'stable-id', procurement_id: 'pr1', name: 'Wire', quantity: '25.00', rate: '86.00', description: null }],
    ['a different rate', { id: 'stable-id', procurement_id: 'pr1', name: 'Wire', quantity: '24.00', rate: '87.00', description: null }],
    ['a different description', { id: 'stable-id', procurement_id: 'pr1', name: 'Wire', quantity: '24.00', rate: '86.00', description: 'other' }],
    ['a different stock item', { id: 'stable-id', procurement_id: 'pr1', name: 'Wire', quantity: '24.00', rate: '86.00', description: null, stock_item_id: 'si-other' }],
  ])('AC-PROC-003 does not treat a duplicate ID with %s as success', async (_case, row) => {
    h.result.queue.push(
      { data: null, error: { message: 'duplicate key', code: '23505' } },
      { data: row, error: null },
    );
    await expect(createProcurementItem('pr1', {
      id: 'stable-id', name: 'Wire', quantity: 24, rate: 86,
    })).rejects.toThrow(/open the saved request to reconcile/i);
  });

  it('AC-PSI-001 persists stock_item_id on createProcurementItem and updateProcurementItem', async () => {
    h.result.value = { data: { id: 'it-si', stock_item_id: 'si-1' }, error: null };
    await createProcurementItem('pr1', { name: 'Welding Electrode E7018', quantity: 5, rate: 10, stockItemId: 'si-1' });
    expect(h.calls.insert[0]).toMatchObject({ procurement_id: 'pr1', name: 'Welding Electrode E7018', stock_item_id: 'si-1' });

    h.result.value = { data: [{ id: 'it-si' }], error: null };
    await updateProcurementItem('it-si', { name: 'Custom wire', stockItemId: null });
    expect(h.calls.update[0]).toEqual({ name: 'Custom wire', stock_item_id: null });
  });

  it('AC-PROC-003 requires comparable finite numeric values when reconciling a line', async () => {
    h.result.queue.push(
      { data: null, error: { message: 'duplicate key', code: '23505' } },
      { data: { id: 'stable-id', procurement_id: 'pr1', name: 'Wire', quantity: 'NaN', rate: '86.00', description: null }, error: null },
    );
    await expect(createProcurementItem('pr1', {
      id: 'stable-id', name: 'Wire', quantity: Number.NaN, rate: 86,
    })).rejects.toThrow(/open the saved request to reconcile/i);
  });

  it('AC-PROC-003 refuses a duplicate ID not visible under RLS and the same parent filter', async () => {
    h.result.queue.push(
      { data: null, error: { message: 'duplicate key', code: '23505' } },
      { data: null, error: null },
    );
    await expect(createProcurementItem('pr1', {
      id: 'stable-id', name: 'Wire', quantity: 24, rate: 86,
    })).rejects.toThrow(/open the saved request to reconcile/i);
    expect(h.calls.eq).toContainEqual(['id', 'stable-id']);
    expect(h.calls.eq).toContainEqual(['procurement_id', 'pr1']);
  });

  it('AC-PROC-003 does not acknowledge when the reconciliation read fails', async () => {
    h.result.queue.push(
      { data: null, error: { message: 'duplicate key', code: '23505' } },
      { data: null, error: { message: 'read unavailable', code: '503' } },
    );
    await expect(createProcurementItem('pr1', {
      id: 'stable-id', name: 'Wire', quantity: 24, rate: 86,
    })).rejects.toMatchObject({ code: '503' });
  });

  it('AC-PROC-003 does not perform a reconciliation read for a non-duplicate insert error', async () => {
    h.result.value = { data: null, error: { message: 'temporarily unavailable', code: '503' } };
    await expect(createProcurementItem('pr1', {
      id: 'stable-id', name: 'Wire', quantity: 24, rate: 86,
    })).rejects.toMatchObject({ code: '503' });
    expect(h.calls.from).toEqual(['procurement_items']);
    expect(h.calls.insert).toHaveLength(1);
    expect(h.calls.eq).toHaveLength(0);
  });

  it('AC-PROC-003: updateProcurementItem patches name/quantity/rate by id, never amount/org_id', async () => {
    h.result.value = { data: [{ id: 'it1' }], error: null };
    await updateProcurementItem('it1', { name: 'Wire 1.2mm', quantity: 30, rate: 90 });
    const patch = h.calls.update[0] as Record<string, unknown>;
    expect(patch.name).toBe('Wire 1.2mm');
    expect(patch.quantity).toBe(30);
    expect(patch.rate).toBe(90);
    expect(patch.amount).toBeUndefined();
    expect(JSON.stringify(patch)).not.toContain('org_id');
    expect(h.calls.eq).toContainEqual(['id', 'it1']);
  });

  it('AC-PROC-003: deleteProcurementItem deletes by id, never org_id', async () => {
    h.result.value = { data: [{ id: 'it1' }], error: null };
    await deleteProcurementItem('it1');
    expect(h.calls.from).toContain('procurement_items');
    expect(h.calls.delete).toBe(1);
    expect(h.calls.eq).toContainEqual(['id', 'it1']);
  });

  it('AC-PROC-003: surfaces a Draft-freeze 42501 as ProcurementError preserving the code', async () => {
    h.result.value = { data: null, error: { message: 'new row violates RLS', code: '42501' } };
    await expect(
      createProcurementItem('pr1', { name: 'x', quantity: 1, rate: 1 }),
    ).rejects.toMatchObject({ code: '42501' });
  });
});

describe('AC-PROC-004 selectProcurementQuote (RPC, no org_id, code preserved)', () => {
  it('AC-PROC-004: calls the select_procurement_quote RPC with the quotation id only', async () => {
    h.rpcResult.value = { data: null, error: null };
    await selectProcurementQuote('q1');
    expect(h.calls.rpc).toContainEqual(['select_procurement_quote', { p_quotation_id: 'q1' }]);
    // org_id is never part of the RPC args (the RPC re-asserts it internally).
    expect(JSON.stringify(h.calls.rpc)).not.toContain('org_id');
  });

  it('AC-PROC-004: throws ProcurementError preserving P0001 (illegal stage) from the RPC', async () => {
    h.rpcResult.value = { data: null, error: { message: 'cannot select from stage', code: 'P0001' } };
    await expect(selectProcurementQuote('q1')).rejects.toMatchObject({ code: 'P0001' });
    await expect(selectProcurementQuote('q1')).rejects.toBeInstanceOf(ProcurementError);
  });
});

describe('AC-M365DOC-051/062 procurement Microsoft references', () => {
  const reference = {
    drive_id: 'synthetic-drive', item_id: 'synthetic-item',
    web_url: 'https://example.invalid/item', name: 'Synthetic item', item_kind: 'folder' as const,
  };

  it('creates a metadata-only Microsoft reference using the canonical link and one insert', async () => {
    h.result.value = { data: { id: 'doc-1' }, error: null };
    await createMicrosoftProcurementDocument('case-1', reference, { referenceNumber: 'REF-1', date: '2026-10-14' });
    expect(h.calls.from).toEqual(['procurement_documents']);
    expect(h.calls.insert).toEqual([{
      procurement_id: 'case-1', type: 'Microsoft reference', status: 'Draft', link: reference.web_url,
      source: 'onedrive', ms_drive_id: reference.drive_id, ms_item_id: reference.item_id,
      ms_item_name: reference.name, ms_item_kind: 'folder', reference_number: 'REF-1', date: '2026-10-14',
    }]);
    expect(JSON.stringify(h.calls.insert)).not.toMatch(/org_id|ms_linked_by|ms_linked_at/);
  });

  it('AC-PFE-009: a reference attached to a document carries its record kind and id; none without a target', async () => {
    h.result.value = { data: { id: 'doc-1' }, error: null };
    await createMicrosoftProcurementDocument('case-1', reference, undefined, { recordKind: 'erp_document', recordId: 'd1' });
    expect(h.calls.insert.at(-1)).toMatchObject({ procurement_id: 'case-1', record_kind: 'erp_document', record_id: 'd1' });
    await createMicrosoftProcurementDocument('case-1', reference);
    expect(h.calls.insert.at(-1)).not.toHaveProperty('record_kind');
    expect(h.calls.insert.at(-1)).not.toHaveProperty('record_id');
  });

  it('links/unlinks a row with single canonical updates and does not overwrite unrelated metadata', async () => {
    h.result.value = { data: [{ id: 'doc-1' }], error: null };
    await linkMicrosoftProcurementDocument('doc-1', reference);
    expect(h.calls.update[0]).toEqual({
      link: reference.web_url, source: 'onedrive', ms_drive_id: reference.drive_id,
      ms_item_id: reference.item_id, ms_item_name: reference.name, ms_item_kind: 'folder',
    });
    await unlinkMicrosoftProcurementDocument('doc-1');
    expect(h.calls.update[1]).toEqual({
      link: null, source: null, ms_drive_id: null, ms_item_id: null, ms_item_name: null, ms_item_kind: null,
    });
    expect(h.calls.eq).toEqual([['id', 'doc-1'], ['id', 'doc-1']]);
  });
});

describe('AC-M365DOC-062/063 legacy plain-link clear', () => {
  it('clears only `link`, only on a row with no Microsoft source, retaining all other metadata', async () => {
    h.calls.update.length = 0; h.calls.eq.length = 0; h.calls.is.length = 0;
    h.result.value = { data: [{ id: 'doc-1' }], error: null };
    await clearProcurementDocumentLink('doc-1');
    expect(h.calls.from).toContain('procurement_documents');
    expect(h.calls.update).toEqual([{ link: null }]);
    expect(h.calls.eq).toEqual([['id', 'doc-1']]);
    expect(h.calls.is).toEqual([['source', null]]);
  });

  it('a zero-row (denied or already-Microsoft) clear is a 42501 write failure, not silent success', async () => {
    h.result.value = { data: [], error: null };
    await expect(clearProcurementDocumentLink('doc-1')).rejects.toMatchObject({ code: '42501' });
  });
});

describe('AC-PROC-005 procurement documents metadata CRUD (procurement_documents)', () => {
  it('AC-PROC-005: listProcurementDocuments selects by procurement_id, never org_id', async () => {
    h.result.value = { data: [{ id: 'd1', type: 'PO', status: 'Draft' }], error: null };
    const rows = await listProcurementDocuments('pr1');
    expect(h.calls.from).toContain('procurement_documents');
    expect(h.calls.eq).toContainEqual(['procurement_id', 'pr1']);
    expect(JSON.stringify(h.calls)).not.toContain('org_id');
    expect(rows[0].id).toBe('d1');
  });

  it('AC-PROC-005: createProcurementDocument inserts type/reference/status + procurement_id, never org_id', async () => {
    h.result.value = { data: { id: 'd2', type: 'Spec sheet', status: 'Draft' }, error: null };
    const row = await createProcurementDocument('pr1', {
      type: 'Spec sheet',
      referenceNumber: 'DOC-001',
      status: 'Draft',
    });
    const insert = h.calls.insert[0] as Record<string, unknown>;
    expect(insert.procurement_id).toBe('pr1');
    expect(insert.type).toBe('Spec sheet');
    expect(insert.reference_number).toBe('DOC-001');
    expect(insert.status).toBe('Draft');
    expect(JSON.stringify(h.calls.insert)).not.toContain('org_id');
    expect(row.id).toBe('d2');
  });

  it('AC-PROC-005: deleteProcurementDocument deletes by id', async () => {
    h.result.value = { data: [{ id: 'd1' }], error: null };
    await deleteProcurementDocument('d1');
    expect(h.calls.from).toContain('procurement_documents');
    expect(h.calls.delete).toBe(1);
    expect(h.calls.eq).toContainEqual(['id', 'd1']);
  });

  it('AC-PROC-005: throws ProcurementError with code on a denied document insert', async () => {
    h.result.value = { data: null, error: { message: 'denied', code: '42501' } };
    await expect(
      createProcurementDocument('pr1', { type: 'X', referenceNumber: null, status: 'Draft' }),
    ).rejects.toMatchObject({ code: '42501' });
  });
});

// ---------------------------------------------------------------------------
// #541 — the silent-no-op class on the PROCUREMENT money path. An RLS `using` denial (wrong org,
// non-writer role, or the 0019 Draft-only restrictive UPDATE/DELETE policies) HIDES the row: the
// statement affects 0 rows and returns `error === null`. Two-sided per call site — a positive
// control that must resolve, and a denial that must REJECT 42501 *and* prove the write was really
// attempted. The guard throws the shared `AppError` (see the ERROR-TYPE NOTE in procurementCrud.ts).
// ---------------------------------------------------------------------------

describe('#541 procurement CRUD writes reject a using-denied 0-row no-op', () => {
  it('#541: updateProcurementHeader resolves when the row comes back (positive control)', async () => {
    h.rpcResult.value = { data: true, error: null };
    await expect(
      updateProcurementHeader('pr1', { title: 'x', projectId: null, vendorId: null }),
    ).resolves.toBeUndefined();
  });

  it('#541: updateProcurementHeader rejects 42501 when 0 rows matched and no error was reported', async () => {
    h.rpcResult.value = { data: false, error: null };
    const err = await updateProcurementHeader('pr1', { title: 'x', projectId: null, vendorId: null })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe('42501');
    expect(h.calls.rpc.length).toBeGreaterThan(0);
  });

  it('#541: updateProcurementItem resolves when the row comes back (positive control)', async () => {
    h.result.value = { data: [{ id: 'it1' }], error: null };
    await expect(updateProcurementItem('it1', { quantity: 30 })).resolves.toBeUndefined();
  });

  it('#541: updateProcurementItem rejects 42501 when the Draft-only policy hides the row', async () => {
    h.result.value = { data: [], error: null };
    const err = await updateProcurementItem('it1', { quantity: 30 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe('42501');
    expect(h.calls.update.length).toBeGreaterThan(0);
  });

  it('#541: deleteProcurementItem resolves when the row comes back (positive control)', async () => {
    h.result.value = { data: [{ id: 'it1' }], error: null };
    await expect(deleteProcurementItem('it1')).resolves.toBeUndefined();
  });

  it('#541: deleteProcurementItem rejects 42501 when 0 rows matched and no error was reported', async () => {
    h.result.value = { data: [], error: null };
    const err = await deleteProcurementItem('it1').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe('42501');
    expect(h.calls.delete).toBeGreaterThan(0);
  });

  it('#541: deleteProcurementDocument resolves when the row comes back (positive control)', async () => {
    h.result.value = { data: [{ id: 'd1' }], error: null };
    await expect(deleteProcurementDocument('d1')).resolves.toBeUndefined();
  });

  it('#541: deleteProcurementDocument rejects 42501 when 0 rows matched and no error was reported', async () => {
    h.result.value = { data: [], error: null };
    const err = await deleteProcurementDocument('d1').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe('42501');
    expect(h.calls.delete).toBeGreaterThan(0);
  });
});

describe('#2788 a requester who may not see prices edits their draft lines through the line functions', () => {
  afterEach(() => setPricesHidden(false));
  it('AC-HPG-059 a hidden draft line without an estimate sends zero', async () => {
    setPricesHidden(true);
    h.rpcResult.value = { data: { id: 'l1', rate: null }, error: null };
    await createProcurementItem('p1', { name: 'Material', quantity: 2, rate: null });
    expect(h.calls.rpc).toEqual([['procurement_item_add', { p_procurement_id: 'p1', p_line: { name: 'Material', quantity: 2, rate: 0 } }]]);
  });
  it('adds a line through procurement_item_add and returns the masked row', async () => {
    setPricesHidden(true);
    h.rpcResult.value = { data: { id: 'l1', procurement_id: 'p1', name: 'Bolt', quantity: 2, rate: null, amount: null }, error: null };
    const row = await createProcurementItem('p1', { id: 'l1', name: 'Bolt', quantity: 2, rate: 5 });
    expect(h.calls.rpc).toEqual([['procurement_item_add', { p_procurement_id: 'p1', p_line: { id: 'l1', name: 'Bolt', quantity: 2, rate: 5 } }]]);
    expect(h.calls.from).not.toContain('procurement_items');
    expect(row.rate).toBeNull();
  });
  it('a retry with different saved data is the reconcile conflict', async () => {
    setPricesHidden(true);
    h.rpcResult.value = { data: null, error: { code: '23505', message: 'This line ID already has different saved data.' } };
    await expect(createProcurementItem('p1', { id: 'l1', name: 'Bolt', quantity: 2, rate: 5 })).rejects.toMatchObject({ code: '23505' });
  });
  it('edits through procurement_item_edit and removes through procurement_item_remove, keeping the refusal code', async () => {
    setPricesHidden(true);
    h.rpcResult.value = { data: null, error: null };
    await updateProcurementItem('l1', { quantity: 3, description: 'M8' });
    await deleteProcurementItem('l1');
    expect(h.calls.rpc).toEqual([
      ['procurement_item_edit', { p_id: 'l1', p_patch: { quantity: 3, description: 'M8' } }],
      ['procurement_item_remove', { p_id: 'l1' }],
    ]);
    expect(h.calls.from).not.toContain('procurement_items');
    h.rpcResult.value = { data: null, error: { code: 'P0002', message: 'Line item not found or you do not have permission to edit it.' } };
    await expect(updateProcurementItem('l1', { quantity: 4 })).rejects.toMatchObject({ code: 'P0002' });
  });
});

// #2984: a refusal this file rewords still carries the database detail, and the person reads the same sentence.
describe('reworded refusals keep the database detail', () => {
  const thrownBy = (run: Promise<unknown>) => run.then(() => null, (e: ProcurementError) => e);
  const line = { id: 'l1', name: 'Bolt', quantity: 2, rate: 5 };
  const duplicate = { message: 'duplicate key', code: '23505', details: 'kept-detail' };

  beforeEach(() => {
    i18next.addResourceBundle('en', 'ui', en, true, true);
    i18next.addResourceBundle('id', 'ui', id, true, true);
  });
  afterEach(async () => {
    setPricesHidden(false);
    await i18next.changeLanguage('en');
    i18next.removeResourceBundle('en', 'ui');
    i18next.removeResourceBundle('id', 'ui');
  });

  it.each([['with prices', false], ['without prices', true]])('a line saved with other data, %s', async (_name, hidden) => {
    setPricesHidden(hidden);
    h.rpcResult.value = { data: null, error: duplicate };
    h.result.queue.push({ data: null, error: duplicate }, { data: null, error: null });
    const err = await thrownBy(createProcurementItem('p1', line));
    expect(err).toBeInstanceOf(ProcurementError);
    expect(err).toMatchObject({
      code: '23505', details: 'kept-detail',
      message: 'This line ID already has different saved data. Open the saved request to reconcile it before retrying.',
    });
    const read = () => { const { headline, detail } = classifyMutationError(err, undefined, { suppressCapture: true }); return [headline, detail]; };
    await i18next.changeLanguage('en');
    expect(read()).toEqual(['That already exists.', 'Another record already uses one of these values. Change it and try again.']);
    await i18next.changeLanguage('id');
    expect(read()).toEqual(['Data itu sudah ada.', 'Catatan lain sudah memakai salah satu nilai ini. Ubah nilainya lalu coba lagi.']);
  });

  it('a supplier that is already set keeps the code and message the screens read', async () => {
    h.rpcResult.value = { data: null, error: { message: 'PRC_SUPPLIER_SET: this purchase already names its supplier', code: '23514', details: 'kept-detail' } };
    expect(await thrownBy(updateProcurementVendor('pr1', 'vendor-1', true))).toMatchObject({
      name: 'ProcurementVendorAlreadySetError', code: 'VENDOR_ALREADY_SET', message: 'A supplier was already set.', details: 'kept-detail',
    });
  });
});
