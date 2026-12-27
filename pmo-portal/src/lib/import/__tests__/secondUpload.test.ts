import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  company: { create: vi.fn(), listOptions: vi.fn() },
  contact: { create: vi.fn(), list: vi.fn() },
  project: { create: vi.fn(), listIdentity: vi.fn() },
  procurement: { create: vi.fn(), list: vi.fn() },
  budget: { findImportTargetDraft: vi.fn(), createVersion: vi.fn(), importLine: vi.fn(), listImportedDraftLines: vi.fn() },
  req: { create: vi.fn(), updateDraft: vi.fn() },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { company: h.company, contact: h.contact, project: h.project, procurement: h.procurement, budget: h.budget } }));
vi.mock('@/src/lib/repositories/clientRequisitions', () => ({ clientRequisitionRepository: h.req }));

import { companyImportDescriptor } from '../companyDescriptor';
import { makeContactImportDescriptor } from '../contactDescriptor';
import { makeProjectImportDescriptor } from '../projectDescriptor';
import { makeProcurementImportDescriptor } from '../procurementDescriptor';
import { makeClientTakeoffImportDescriptor } from '../clientTakeoffDescriptor';
import { makeWorkOrderImportDescriptor, workOrderUntaggedKey } from '../workOrderDescriptor';
import { makeBudgetImportDescriptor } from '../budgetDescriptor';
import type { ImportDescriptor } from '../types';

/** What the wizard does with `existingKeys`: read once, then a row whose key is in the set is "already there". */
async function alreadyThere<I>(d: ImportDescriptor<I>, rows: Record<string, string>[]): Promise<boolean[]> {
  const keys = new Set(await d.existingKeys!.load());
  return rows.map((c) => keys.has(d.existingKeys!.keyOf(c)));
}

beforeEach(() => vi.clearAllMocks());

describe('a second upload of the same file is marked as existing (REQ-15)', () => {
  it('companies: the same name and type; another type is a new row', async () => {
    h.company.listOptions.mockResolvedValue([{ id: 'c1', name: 'Acme Corp', short_name: null, type: 'Client' }]);
    expect(await alreadyThere(companyImportDescriptor, [
      { name: ' acme corp ', type: 'Client' }, { name: 'Acme Corp', type: 'Vendor' }, { name: 'Other', type: 'Client' },
    ])).toEqual([true, false, false]);
  });

  it('contacts: the same person at the same company', async () => {
    const d = makeContactImportDescriptor([{ id: 'c1', name: 'Acme' }, { id: 'c2', name: 'Beta' }]);
    h.contact.list.mockResolvedValue([{ id: 'p1', company_id: 'c1', full_name: 'Jane Doe' }]);
    expect(await alreadyThere(d, [
      { full_name: 'jane doe ', company_id: 'Acme' }, { full_name: 'Jane Doe', company_id: 'Beta' },
    ])).toEqual([true, false]);
  });

  it('projects: the same name and the same customer', async () => {
    const d = makeProjectImportDescriptor([{ id: 'c1', name: 'Acme' }, { id: 'c2', name: 'Beta' }], []);
    h.project.listIdentity.mockResolvedValue([{ id: 'p1', name: 'Apollo', client_id: 'c1' }, { id: 'p2', name: 'Solo', client_id: null }]);
    expect(await alreadyThere(d, [
      { name: ' APOLLO', client_id: 'acme' }, { name: 'Borealis', client_id: 'Acme' }, { name: 'Solo', client_id: '' },
    ])).toEqual([true, false, true]);
  });

  it('projects: the same name for another customer stays importable', async () => {
    const d = makeProjectImportDescriptor([{ id: 'c1', name: 'Acme' }, { id: 'c2', name: 'Beta' }], []);
    h.project.listIdentity.mockResolvedValue([{ id: 'p1', name: 'Apollo', client_id: 'c1' }, { id: 'p2', name: 'Solo', client_id: null }]);
    expect(await alreadyThere(d, [
      { name: 'Apollo', client_id: 'Beta' }, { name: 'Apollo', client_id: '' }, { name: 'Solo', client_id: 'Acme' },
    ])).toEqual([false, false, false]);
  });

  it('purchases: the same title, project and supplier', async () => {
    const d = makeProcurementImportDescriptor([{ id: 'pr1', name: 'Apollo' }], [{ id: 've1', name: 'Bolt' }], 'u1');
    h.procurement.list.mockResolvedValue([{ id: 'x1', title: 'Cables', status: 'Draft', currency: 'IDR', project_id: 'pr1', vendor: { name: 'Bolt' } }]);
    expect(await alreadyThere(d, [
      { title: 'cables', projectId: 'Apollo', vendorId: 'Bolt' }, { title: 'Cables', projectId: '', vendorId: 'Bolt' },
    ])).toEqual([true, false]);
  });

  it('take-off lines: an item that already sits on a draft requisition of the work order', async () => {
    const d = makeClientTakeoffImportDescriptor({ workOrderId: 'wo1', items: [{ id: 'i1', code: 'CEM', name: 'Cement', wholeOnly: false }], existingItemCodes: async () => ['CEM'] });
    expect(await alreadyThere(d, [{ itemCode: 'cem' }, { itemCode: 'SND' }])).toEqual([true, false]);
  });

  it('take-off lines: the first draft is created with one request id, so a retry cannot make a second', async () => {
    h.req.create.mockResolvedValue('r1');
    const d = makeClientTakeoffImportDescriptor({ workOrderId: 'wo1', items: [{ id: 'i1', code: 'CEM', name: 'Cement', wholeOnly: false }] });
    await d.create({ stockItemId: 'i1', takeoffQuantity: '1' });
    expect(h.req.create).toHaveBeenCalledWith({ workOrderId: 'wo1', clientReference: null }, expect.any(Array), expect.stringMatching(/^[0-9a-f-]{36}$/));
  });

  it('work orders with no client reference: the same title and dates', async () => {
    const d = makeWorkOrderImportDescriptor({
      projectId: 'p1', currency: 'IDR', areas: [], boqLines: [], existingReferences: async () => [],
      existingUntagged: async () => [workOrderUntaggedKey({ title: 'Pump pad', startDate: '2026-12-01', endDate: '2026-12-31' })],
    });
    expect(await alreadyThere(d, [
      { title: ' pump PAD', clientPoNumber: '', startDate: '2026-12-01', endDate: '2026-12-31' },
      { title: 'Pump pad', clientPoNumber: '', startDate: '2027-01-01', endDate: '' },
      { title: 'Pump pad', clientPoNumber: 'PO-1', startDate: '2026-12-01', endDate: '2026-12-31' },
    ])).toEqual([true, false, false]);
  });

  it('budget lines without a Reference: the same project, category, description and year, even with another amount', async () => {
    const d = makeBudgetImportDescriptor([{ id: 'prj-1', name: 'Apollo' }], 'b1');
    h.budget.listImportedDraftLines.mockResolvedValue([{ project_id: 'prj-1', category: 'Labor', description: 'Site crew', fiscal_year: '2026', import_key: 'bimp2:["f"]' }]);
    const row = { projectId: 'Apollo', category: 'Labor', description: 'site crew', fiscalYear: '2026', budgetedAmount: '1200', importKey: '' };
    expect(await alreadyThere(d, [row, { ...row, fiscalYear: '2027' }, { ...row, importKey: 'REF-1' }])).toEqual([true, false, false]);
  });
});

describe('every import descriptor has a rule for a second upload (REQ-20)', () => {
  const dir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const files = readdirSync(dir).filter((f) => /Descriptor\.ts$/.test(f));

  it('finds the descriptors', () => expect(files.length).toBeGreaterThan(10));

  it.each(files)('%s names its rule: existingKeys, matchExisting, or a "second-upload:" note with the reason', (file) => {
    const src = readFileSync(resolve(dir, file), 'utf8');
    const ruled = /\b(existingKeys|matchExisting|keyedAlready)\b/.test(src) || /second-upload:\s*\S+/.test(src);
    expect(ruled, `${file} has no rule for a record that already exists. Add existingKeys or matchExisting, or a "// second-upload: <why a repeat is safe>" note.`).toBe(true);
  });
});
