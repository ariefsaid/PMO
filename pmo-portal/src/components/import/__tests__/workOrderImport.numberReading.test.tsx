import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import ExcelJS from 'exceljs';
import { useImportWizard } from '../useImportWizard';
import { buildTemplateWorkbook } from '@/src/lib/import/templateFile';
import { makeWorkOrderImportDescriptor } from '@/src/lib/import/workOrderDescriptor';

const importBatch = vi.fn();
vi.mock('@/src/lib/repositories', () => ({ repositories: { workOrder: { importBatch: (...a: unknown[]) => importBatch(...a) } } }));

const descriptor = makeWorkOrderImportDescriptor({
  projectId: 'p1', currency: 'IDR',
  areas: [{ id: 'a1', code: 'N1', name: 'North' }],
  boqLines: [{ id: 'b1', itemCode: 'B-1', quantity: 5_000_000 }],
  existingReferences: async () => [],
});
const ORDER = ['Pump pad', 'PO-1', 'North', '2026-12-01', '2026-12-31', '1000', 'exclusive', '', 'IDR'];

/** A real workbook: every cell is written as text. The first sheet has no dotted number; only the scope sheet may. */
async function fileWith(scopeQuantity: string) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await buildTemplateWorkbook(descriptor));
  const [main, second] = wb.worksheets;
  main.spliceRows(2, 1);
  main.addRow(ORDER);
  second.spliceRows(2, 1);
  second.addRow(['PO-1', 'B-1', scopeQuantity]);
  const buf = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
  const f = new File(['x'], 'wo.xlsx');
  Object.defineProperty(f, 'arrayBuffer', { value: async () => buf });
  return f;
}

async function open(scopeQuantity: string) {
  const hook = renderHook(() => useImportWizard(descriptor));
  await act(async () => { await hook.result.current.selectFile(await fileWith(scopeQuantity)); });
  await waitFor(() => expect(hook.result.current.existingStatus).toBe('ready'));
  return hook;
}

describe('work-order import: a dotted number only on the scope sheet (#3698)', () => {
  beforeEach(() => importBatch.mockClear());

  it('asks the one question from the second sheet, marks the work order, and the commit uses the choice', async () => {
    const hook = await open('1.250');
    const wiz = () => hook.result.current;
    expect(wiz().numberReading.pending).toBe(true);
    expect(wiz().numberReading.ambiguous.count).toBe(1);
    expect(wiz().numberReading.ambiguous.example).toBe('1.250');
    expect(wiz().validation[0].valid).toBe(false);
    expect(wiz().validation[0].errors.scope).toMatch(/1\.250 can be read two ways/);
    await act(async () => { await wiz().commit(); });
    expect(importBatch).not.toHaveBeenCalled();

    act(() => wiz().numberReading.setReading('thousands'));
    expect(wiz().numberReading.pending).toBe(false);
    expect(wiz().counts).toEqual({ valid: 1, invalid: 0, total: 1 });
    await act(async () => { await wiz().commit(); });
    expect(importBatch).toHaveBeenCalledTimes(1);
    expect(importBatch.mock.calls[0][1][0]).toMatchObject({ clientPoNumber: 'PO-1', lines: [{ boqItemId: 'b1', quantity: 1250 }] });
  });

  it('saves 1.25 when the file means a decimal point', async () => {
    const hook = await open('1.250');
    act(() => hook.result.current.numberReading.setReading('decimal'));
    await act(async () => { await hook.result.current.commit(); });
    expect(importBatch.mock.calls[0][1][0]).toMatchObject({ lines: [{ boqItemId: 'b1', quantity: 1.25 }] });
  });

  it('reads 1.250.000 on the scope sheet as 1250000 without asking', async () => {
    const hook = await open('1.250.000');
    expect(hook.result.current.numberReading.pending).toBe(false);
    expect(hook.result.current.counts).toEqual({ valid: 1, invalid: 0, total: 1 });
    await act(async () => { await hook.result.current.commit(); });
    expect(importBatch.mock.calls[0][1][0]).toMatchObject({ lines: [{ boqItemId: 'b1', quantity: 1250000 }] });
  });
});
