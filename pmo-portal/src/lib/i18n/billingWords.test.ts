/**
 * #2431: one quantity, one name. The home's billing figures use the words of the management report they link to,
 * and "Sisa tagihan" stays the word for what a client still owes on an invoice (Outstanding).
 */
import { describe, expect, it } from 'vitest';
import enDashboard from '../../../public/locales/en/dashboard.json';
import idDashboard from '../../../public/locales/id/dashboard.json';
import enReport from '../../../public/locales/en/financeHub.json';
import idReport from '../../../public/locales/id/financeHub.json';
import enWorkInHand from '../../../public/locales/en/workInHand.json';
import idWorkInHand from '../../../public/locales/id/workInHand.json';

describe.each([
  ['en', enDashboard, enReport, enWorkInHand, 'Left to bill', 'Invoiced'],
  ['id', idDashboard, idReport, idWorkInHand, 'Sisa yang harus ditagih', 'Ditagih'],
] as const)('billing words, home and report (%s)', (_locale, dashboard, report, workInHand, left, invoiced) => {
  it('names the amount left to bill the same way', () => {
    expect(report.managementPack.figures.leftToBill).toBe(left);
    expect([dashboard.figures.leftToBill, dashboard.home.leftToBill, workInHand.tile.left, workInHand.sort.leftToBill, workInHand.hidden.incomplete]).toEqual(Array(5).fill(left));
    for (const text of [dashboard.home.leftToBillByProject, workInHand.help.leftToBill, workInHand.help.backlog]) expect(text).toContain(left);
  });

  // The full Indonesian name pushed the month buttons 57 px out of the table at 1440, so its heading is the short form.
  it('heads the work in hand column with the same word, short where the table needs it', () => {
    expect(workInHand.col.left).toBe(left === 'Left to bill' ? left : 'Sisa ditagih');
  });

  it('names the amount invoiced the same way', () => {
    const word = new RegExp(`^${invoiced}(?![a-z])`);
    expect(report.managementPack.figures.invoicedToDate).toMatch(word);
    for (const text of [dashboard.figures.invoiced, dashboard.home.invoiced, dashboard.home.invoicedVsCollected, dashboard.home.invoicedByMonth, dashboard.home.chartInvoiced]) expect(text).toMatch(word);
  });

  it('keeps the outstanding balance of an invoice under its own word', () => {
    expect(dashboard.home.colOutstanding).not.toBe(left);
  });
});
