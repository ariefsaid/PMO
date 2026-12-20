import { describe, expect, it } from 'vitest';
import { expenseKindLabel, expenseStatusLabel } from './expenseLabels';
import { nativeLineName } from '@/src/lib/revenue/nativeInvoice';
import expenseId from '../../public/locales/id/expenseClaims.json';
import expenseEn from '../../public/locales/en/expenseClaims.json';
import financeId from '../../public/locales/id/finance.json';
import financeEn from '../../public/locales/en/finance.json';
import projectId from '../../public/locales/id/project.json';
import projectEn from '../../public/locales/en/project.json';

describe('advance wording', () => {
  it('names employee advances in expenses and approvals while preserving statuses', () => {
    expect(expenseId.kind.advance).toBe('Uang muka karyawan');
    expect(expenseId.list.views.advances).toBe('Uang muka karyawan');
    expect(expenseEn.kind.advance).toBe('Cash advance');
    const t = (key: string, fallback: string) => key === 'expenseClaims:kind.advance' ? expenseId.kind.advance : fallback;
    expect(expenseKindLabel('advance', t)).toBe('Uang muka karyawan');
    expect(expenseKindLabel('claim', t)).toBe('Expense claim');
    expect(expenseStatusLabel('Draft', t)).toBe('Draft');
  });

  it('names client down payments in invoice lines and project billing in both locales', () => {
    expect(financeId.financeCopy.nativeLineDownPayment).toBe('Uang muka klien');
    expect(financeId.financeCopy.nativeLineDownPaymentRecovery).toBe('Pemulihan uang muka klien');
    expect(projectId.projectDetail.billing.claims.kind.downPayment).toBe('Uang muka klien');
    expect(projectId.projectDetail.billing.claimForm.kindDownPayment).toBe('Uang muka klien');
    expect(projectId.projectDetail.billing.claims.column.recoveryLong).toBe('Uang muka klien dipulihkan');
    expect(projectId.projectDetail.billing.summary.dpHeld).toBe('Uang muka klien tertahan');
    expect(financeEn.financeCopy.nativeLineDownPayment).toBeTruthy();
    expect(projectEn.projectDetail.billing.claims.kind.downPayment).toBeTruthy();
    const t = (key: string, fallback: string) => key === 'finance:financeCopy.nativeLineDownPayment' ? financeId.financeCopy.nativeLineDownPayment : fallback;
    expect(nativeLineName({ role: 'down_payment', description: '', item_code: null }, t)).toBe('Uang muka klien');
  });
});
