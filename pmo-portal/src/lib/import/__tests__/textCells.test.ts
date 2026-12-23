import ExcelJS from 'exceljs';
import JSZip from 'jszip';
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

it('a real number with a link stays a number, and linked text stays text', async () => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('S');
  sheet.addRow(['Number', 'Text']);
  sheet.addRow([{ text: 'x', hyperlink: 'https://example.com' }, { text: '1.250', hyperlink: 'https://example.com' }]);
  // ExcelJS writes every linked cell as text. Excel keeps the number, so store the first cell the way Excel does.
  const zip = await JSZip.loadAsync(await book.xlsx.writeBuffer() as ArrayBuffer);
  const path = 'xl/worksheets/sheet1.xml';
  const xml = await zip.file(path)!.async('string');
  zip.file(path, xml.replace(/<c r="A2"[^>]*>.*?<\/c>/, '<c r="A2"><v>1.125</v></c>'));
  const read = await parseWorkbook(await zip.generateAsync({ type: 'arraybuffer' }));
  expect(read.rows).toEqual([['1.125', '1.250']]);
  expect(read.textCells).toEqual([[false, true]]);
});
