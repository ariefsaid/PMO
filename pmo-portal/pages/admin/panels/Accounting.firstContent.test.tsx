import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

/** AC-PCH-001: the panel marks its first content by the tax default read, so the shell gate does not wait for the ERP chart read. */
const taxDefault = vi.hoisted(() => ({ isPending: true }));
vi.mock('@/src/hooks/useOrgTaxDefault', () => ({ useOrgTaxDefaultQuery: () => taxDefault }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/components/shell/afterFirstDataContext', () => ({ useAfterFirstData: () => false }));
vi.mock('../OrgTaxDefault', () => ({ default: () => null }));
vi.mock('../OrgFiscalYearStart', () => ({ default: () => null }));
vi.mock('../OrgWithholdingAccount', () => ({ default: () => null }));
vi.mock('../OrgVendorTaxAccounts', () => ({ default: () => null }));
vi.mock('../OrgDownPaymentItem', () => ({ default: () => null }));
vi.mock('../AccountingStatus', () => ({ default: () => null }));

import AccountingPanel from './Accounting';

const panel = () => {
  render(<MemoryRouter><AccountingPanel label={(name) => name} isOperator={false} orgId="org" /></MemoryRouter>);
  return screen.getByTestId('administration-panel-accounting');
};

describe('Accounting setup first content', () => {
  it('is pending while the tax default read runs', () => {
    taxDefault.isPending = true;
    expect(panel()).toHaveAttribute('data-first-content', 'pending');
  });
  it('is ready once the tax default read settles, whatever the ERP chart read does', () => {
    taxDefault.isPending = false;
    expect(panel()).toHaveAttribute('data-first-content', 'ready');
  });
});
