/** E12-REQ-13 and E12-REQ-14: an employee cash advance and a client down payment never share one Indonesian name. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const load = (file: string) => JSON.parse(readFileSync(`public/locales/id/${file}.json`, 'utf8'));

describe('Indonesian advance names', () => {
  it('calls an employee cash advance Uang muka karyawan in notifications and the advance aging card', () => {
    const n = load('notifications');
    expect(n.nouns.cashAdvance).toBe('Uang muka karyawan');
    expect(n.nounsLower.cashAdvance).toBe('uang muka karyawan');
    expect(load('common').expenses.aging.columns.advance).toBe('Uang muka karyawan');
  });
  it('calls a client down payment Uang muka klien on invoice lines, claims and the settings heading', () => {
    const c = load('common');
    expect(c.projectDetail.billing.claims.kind.downPayment).toBe('Uang muka klien');
    expect(c.projectDetail.billing.claimForm.kindDownPayment).toBe('Uang muka klien');
    expect(load('commonPages').uxs11.downPaymentHeading).toBe('Uang muka klien');
  });
});
