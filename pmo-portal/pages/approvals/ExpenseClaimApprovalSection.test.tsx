import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { MemoryRouter } from 'react-router';

const h = vi.hoisted(() => ({ receipts: [] as unknown[], download: vi.fn() }));
vi.mock('@/src/hooks/useExpenseReceipts', () => ({
  useExpenseReceipts: () => ({
    list: { data: h.receipts, isPending: false, isError: false },
    download: h.download,
  }),
}));

import { ExpenseClaimEvidencePreview } from './ExpenseClaimApprovalSection';
import { DocumentViewerProvider } from '@/src/components/documents';
import { formatCurrency } from '@/src/lib/format';

const claim = (over: Record<string, unknown> = {}) =>
  ({ id: 'c1', claim_number: 'EXP-1', title: 'Taxi', amount: 100, currency: 'IDR', float: null, ...over }) as never;
const summary = () => (screen.getByTestId('decision-context-summary').textContent ?? '').replace(/\s/g, ' ');

beforeEach(() => { h.receipts = [{ id: 'f1', file_path: 'x/r.png' }]; });

describe('ExpenseClaimEvidencePreview', () => {
  it('AC-UXS-005 wires approved claim evidence through the shared receipt preview', async () => {
    h.receipts = [{ id: 'file-1', file_path: 'claim/evidence/taxi-receipt.png' }];
    h.download.mockResolvedValue('https://signed.test/receipt.png');
    render(<MemoryRouter><DocumentViewerProvider><ExpenseClaimEvidencePreview claim={claim()} /></DocumentViewerProvider></MemoryRouter>);
    expect(summary()).toContain('EXP-1');
    await userEvent.click(screen.getByRole('button', { name: /preview receipt/i }));
    // The viewer code loads on the first preview (#3534): a loading dialog is swapped for the loaded one, so read the dialog again once the file was asked for.
    await waitFor(() => expect(h.download).toHaveBeenCalledWith('claim/evidence/taxi-receipt.png'));
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'taxi-receipt.png' })).toBeInTheDocument());
  });

  it('#3568 shows a fractional claim amount exactly, as the record does', () => {
    render(<ExpenseClaimEvidencePreview claim={claim({ amount: 100.49, currency: 'USD' })} />);
    expect(summary()).toContain('$100.49');
  });

  it('#3568 a missing claim amount reads as a dash, never as zero', () => {
    render(<ExpenseClaimEvidencePreview claim={claim({ amount: null, currency: 'USD' })} />);
    expect(summary()).toContain('—');
    expect(summary()).not.toContain('$0');
  });

  it('#1635 a claim charged to a float shows its amount in the float currency, an ordinary claim in the claim currency', () => {
    const money = (currency: string) => formatCurrency(100, currency, { precision: 'minor' }).replace(/\s/g, ' ');
    const view = render(<ExpenseClaimEvidencePreview claim={claim({ imprest_float_id: 'f1', float: { currency: 'USD' } })} />);
    expect(summary()).toContain(money('USD'));
    expect(summary()).not.toContain(money('IDR'));
    view.rerender(<ExpenseClaimEvidencePreview claim={claim()} />);
    expect(summary()).toContain(money('IDR'));
  });
});
