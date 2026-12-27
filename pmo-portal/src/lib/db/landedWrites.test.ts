import { beforeEach, describe, expect, it, vi } from 'vitest';

// #3799 REQ-05: PostgREST answers 200 with no error when row-level security or a filter leaves 0 rows.
// Every save below must then say that nothing was saved, and must succeed when a row was changed.
const h = vi.hoisted(() => {
  const state = { rows: [] as unknown[] };
  const result = () => ({ data: state.rows, error: null });
  const one = () => Promise.resolve({ data: { id: 'row-1', tax_number: '123' }, error: null });
  const builder: Record<string, unknown> = {};
  for (const m of ['select', 'insert', 'update', 'delete', 'upsert', 'eq', 'is', 'in', 'neq', 'order', 'limit', 'range']) builder[m] = () => builder;
  builder.maybeSingle = one;
  builder.single = one;
  builder.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(result()).then(res, rej);
  return { state, from: vi.fn(() => builder), rpc: vi.fn(() => Promise.resolve({ data: null, error: null })) };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from, rpc: h.rpc, storage: { from: vi.fn() } } }));

import * as clearance from './clearance';
import * as companies from './companies';
import * as crewTools from './crewTools';
import * as dsr from './dailySiteReports';
import * as stockIssue from './dsrStockIssue';
import * as incidentTypes from './incidentTypes';
import * as labour from './labourCost';
import * as leave from './leave';
import * as manpower from './manpowerNeeds';
import * as qcr from './quantityChanges';
import * as safety from './safetyDays';
import * as materials from './workOrderSectionMaterials';
import * as sections from './workOrderSections';

const SECTION = { code: 'A', name: 'A', locationNote: null, foremanId: null, sortOrder: 1 } as Parameters<typeof sections.updateSection>[1];
const writes: [string, () => Promise<unknown>][] = [
  ['clearClearanceState', () => clearance.clearClearanceState('p', 'i')],
  ['setCompanyTaxNumber (clear)', () => companies.setCompanyTaxNumber('c', null)],
  ['archiveKitItem', () => crewTools.archiveKitItem('i')],
  ['updateToolLine', () => crewTools.updateToolLine('i', { archived_at: null })],
  ['renameListItem', () => dsr.renameListItem('idle', 'i', 'x')],
  ['setListItemArchived', () => dsr.setListItemArchived('idle', 'i', true)],
  ['setItemConsumable', () => stockIssue.setItemConsumable('i', true)],
  ['renameIncidentType', () => incidentTypes.renameIncidentType('i', 'x')],
  ['setIncidentTypeArchived', () => incidentTypes.setIncidentTypeArchived('i', true)],
  ['renameLabourClass', () => labour.renameLabourClass('i', 'x')],
  ['setLabourClassArchived', () => labour.setLabourClassArchived('i', true)],
  ['archiveLeaveType', () => leave.archiveLeaveType('i')],
  ['unlinkManpowerPerson', () => manpower.unlinkManpowerPerson('i')],
  ['archiveFile', () => qcr.archiveFile('i')],
  ['renameItem (safety)', () => safety.renameItem('i', 'x')],
  ['setItemArchived (safety)', () => safety.setItemArchived('i', true)],
  ['updateFitness', () => safety.updateFitness('i', { result: 'fit' })],
  ['deleteFitness', () => safety.deleteFitness('i')],
  ['answerChecklist', () => safety.answerChecklist('i', 'yes', null)],
  ['deleteTalk', () => safety.deleteTalk('i')],
  ['setPermitState', () => safety.setPermitState('i', 'closed')],
  ['deletePermit', () => safety.deletePermit('i')],
  ['deletePhoto', () => safety.deletePhoto('i')],
  ['setAllocation (remove)', () => materials.setAllocation('w', 's', 'i', null)],
  ['setAllocation (change)', () => materials.setAllocation('w', 's', 'i', '5')],
  ['updateSection', () => sections.updateSection('i', SECTION)],
];

describe('a write that changes no row says that nothing was saved (#3799 REQ-05)', () => {
  beforeEach(() => { h.state.rows = []; });
  it.each(writes)('%s refuses 0 rows', async (_name, run) => {
    await expect(run()).rejects.toMatchObject({ code: 'SAV01', message: expect.stringContaining('SAV_NOT_SAVED') });
  });
  it.each(writes)('%s succeeds when a row changed', async (_name, run) => {
    h.state.rows = [{ id: 'row-1', item_id: 'i' }];
    await expect(run()).resolves.not.toThrow();
  });
});
