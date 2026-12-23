import ExcelJS from 'exceljs';
import { expect, it } from 'vitest';
import { toWorkbookBuffer } from '@/src/lib/export';
import { parseSecondSheet, parseWorkbook } from '../parseWorkbook';
import { parsePastedRows } from '../parsePaste';

it('an .xlsx text cell is marked as text and a number cell is not', async () => {
  const buffer = await toWorkbookBuffer({ sheetName: 'S', header: ['Name', 'Qty'], body: [['A', '1.250'], ['B', 1250]] });
  const sheet = await parseWorkbook(buffer);
  expect(sheet.textCells).toEqual([[true, true], [true, false]]);
});

it('every pasted cell is text', () => {
  expect(parsePastedRows('Name\tQty\nA\t1.250').textCells).toEqual([[true, true]]);
});

it('a formula or formatted cell that holds text is text, and a formula that holds a number is not', async () => {
  const book = new ExcelJS.Workbook();
  for (const name of ['First', 'Second']) {
    const sheet = book.addWorksheet(name);
    sheet.addRow(['Text formula', 'Formatted text', 'Number formula']);
    sheet.addRow([{ formula: '"1"&".250"', result: '1.250' }, { richText: [{ text: '1.' }, { font: { bold: true }, text: '250' }] }, { formula: '1+0.25', result: 1.25 }]);
  }
  const buffer = await book.xlsx.writeBuffer() as ArrayBuffer;
  expect((await parseWorkbook(buffer)).textCells).toEqual([[true, true, false]]);
  expect((await parseSecondSheet(buffer))?.textCells).toEqual([[true, true, false]]);
});
