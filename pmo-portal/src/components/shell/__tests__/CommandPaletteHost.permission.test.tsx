import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const gate = vi.hoisted(() => ({ admit: false, reports: false }));
const menuSwitch = vi.hoisted(() => ({ on: false }));
vi.mock('@/src/hooks/useClearanceMenuOn', () => ({ useMenuSwitchOn: () => menuSwitch.on }));
vi.mock('@/src/auth/usePermission', () => ({
  usePermission: () => (action: string, entity: string) =>
    entity === 'scheduledReport' ? gate.reports : !(action === 'view' && entity === 'billingPlan') || gate.admit,
}));
vi.mock('@/src/hooks/useRecordSearch', () => ({ useRecordSearch: () => ({ records: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('../CommandPalette', () => ({
  CommandPalette: ({ items }: { items: { id: string }[] }) => <ul>{items.map((i) => <li key={i.id}>{i.id}</li>)}</ul>,
}));

import { CommandPaletteHost } from '../CommandPaletteHost';
import { UserRole } from '@/types';

const renderHost = (realRole = UserRole.ProjectManager) => render(
  <MemoryRouter>
    <CommandPaletteHost open onClose={() => {}} returnFocusTo={null} realRole={realRole} isOperator={false}
      needsOperatorRecovery={false} orgFeatures={{ revenue: true, procurement: true }} userViewsEntitled={false} userViewsList={[]} />
  </MemoryRouter>,
);

describe('command palette offers a gated page only to a reader its gate admits (2875)', () => {
  it('a Project Manager the billing plan gate refuses does not find it by search', () => {
    gate.admit = false;
    renderHost();
    expect(screen.queryByText('nav-finance-billing-plan')).toBeNull();
    expect(screen.getByText('nav-projects')).toBeTruthy();
  });
  it('a Project Manager the billing plan gate admits finds it by search', () => {
    gate.admit = true;
    renderHost();
    expect(screen.getByText('nav-finance-billing-plan')).toBeTruthy();
  });
  it('an Engineer-level person who manages scheduled reports finds that page by search; one who does not, does not', () => {
    const view = renderHost(UserRole.Engineer);
    expect(screen.queryByText('nav-administration-scheduled-reports')).toBeNull();
    view.unmount();
    gate.reports = true;
    renderHost(UserRole.Engineer);
    expect(screen.getByText('nav-administration-scheduled-reports')).toBeTruthy();
    gate.reports = false;
  });
});

describe('command palette and the payment request switch', () => {
  it.each([[true, true], [false, false]])('offers the request list and the payment lists only while the switch is on (%s)', (on, listed) => {
    menuSwitch.on = on;
    renderHost(UserRole.Finance);
    expect(screen.queryByText('nav-payment-requests') !== null).toBe(listed);
    expect(screen.queryByText('nav-finance-payment-lists') !== null).toBe(listed);
    menuSwitch.on = false;
  });
});
