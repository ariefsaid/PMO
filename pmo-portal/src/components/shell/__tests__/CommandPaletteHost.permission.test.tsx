import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const gate = vi.hoisted(() => ({ admit: false }));
vi.mock('@/src/auth/usePermission', () => ({
  usePermission: () => (action: string, entity: string) => !(action === 'view' && entity === 'billingPlan') || gate.admit,
}));
vi.mock('@/src/hooks/useRecordSearch', () => ({ useRecordSearch: () => ({ records: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('../CommandPalette', () => ({
  CommandPalette: ({ items }: { items: { id: string }[] }) => <ul>{items.map((i) => <li key={i.id}>{i.id}</li>)}</ul>,
}));

import { CommandPaletteHost } from '../CommandPaletteHost';
import { UserRole } from '@/types';

const renderHost = () => render(
  <MemoryRouter>
    <CommandPaletteHost open onClose={() => {}} returnFocusTo={null} realRole={UserRole.ProjectManager} isOperator={false}
      needsOperatorRecovery={false} orgFeatures={{ revenue: true }} userViewsEntitled={false} userViewsList={[]} />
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
});
