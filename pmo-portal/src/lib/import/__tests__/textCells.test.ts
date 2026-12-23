import { expect, it } from 'vitest';
import { toWorkbookBuffer } from '@/src/lib/export';
import { parseWorkbook } from '../parseWorkbook';
import { parsePastedRows } from '../parsePaste';

it('an .xlsx text cell is marked as text and a number cell is not', async () => {
  const buffer = await toWorkbookBuffer({ sheetName: 'S', header: ['Name', 'Qty'], body: [['A', '1.250'], ['B', 1250]] });
  const sheet = await parseWorkbook(buffer);
  expect(sheet.textCells).toEqual([[true, true], [true, false]]);
});

it('every pasted cell is text', () => {
  expect(parsePastedRows('Name\tQty\nA\t1.250').textCells).toEqual([[true, true]]);
});
