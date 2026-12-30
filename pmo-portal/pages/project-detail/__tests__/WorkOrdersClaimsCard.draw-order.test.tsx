import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import type { ProgressClaimWithInvoice } from '@/src/lib/db/progressBilling';

const h = vi.hoisted(() => ({ buttonOnScreen: [] as boolean[] }));
// Notes, each time the table is drawn, whether the button was on the screen already.
vi.mock('@/src/components/templates/table', () => ({
  DataTable: ({ accessibleName }: { accessibleName: string }) => {
    h.buttonOnScreen.push([...document.querySelectorAll('button')].some((button) => button.textContent === 'New claim'));
    return <table aria-label={accessibleName} />;
  },
}));

import WorkOrdersClaimsCard from '../tabs/WorkOrdersClaimsCard';

const claim = { id: 'c1', kind: 'progress', created_at: '2026-10-01T00:00:00Z', withdrawn_at: null, gross_amount: 100, dp_recovery_amount: 0, invoice: null, evidence: [] } as unknown as ProgressClaimWithInvoice;

describe('the claims card draws its actions before its table (#3512)', () => {
  it('(P) New claim is on the screen before the claims table is drawn', async () => {
    const noop = vi.fn();
    render(<MemoryRouter><FinanceI18nTestProvider>
      <WorkOrdersClaimsCard visible currency="IDR" boqRows={[]} summary={null} canAssess={false} canRecordPercent={false} canBill
        claimsRead={{ isPending: false, isError: false, refetch: noop }} claimRows={[claim]} openClaimDrawer={noop} onOpenAssessment={noop}
        onOpenPercent={noop} onOpenNewClaim={noop} onAttachEvidence={noop} onRaiseClaim={noop} onWithdrawClaim={noop} />
    </FinanceI18nTestProvider></MemoryRouter>);
    expect(await screen.findByRole('table', { name: 'Claims & down payment' })).toBeInTheDocument();
    expect(h.buttonOnScreen[0]).toBe(true);
  });
});
