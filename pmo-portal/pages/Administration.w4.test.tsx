import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import Administration from './Administration';

const viewport = vi.hoisted(() => ({ desktop: true }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (action: string, subject: string) => action === 'view' && subject === 'user' }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Executive', effectiveRole: 'Executive' }) }));
vi.mock('@/src/auth/useIsOperator', () => ({ useOperatorMembership: () => ({ isOperator: false, isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => ({ data: false }) }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => viewport.desktop }));

describe('locked administration page', () => {
  it('keeps the current section, navigation and All settings link', () => {
    viewport.desktop = true;
    render(<MemoryRouter initialEntries={['/administration/exchange-rates']}><Administration /></MemoryRouter>);
    const navigation = screen.getByRole('navigation', { name: 'Administration sections' });
    expect(within(navigation).queryByRole('link', { name: 'Exchange rates' })).not.toBeInTheDocument();
    expect(within(navigation).getByRole('link', { name: 'All settings' })).toHaveAttribute('href', '/administration/all-settings');
    expect(screen.getByText('Exchange rates are available to Finance and Admin.')).toBeInTheDocument();
  });

  it('shows the current section and keeps All settings in the phone picker', () => {
    viewport.desktop = false;
    render(<MemoryRouter initialEntries={['/administration/exchange-rates']}><Administration /></MemoryRouter>);
    const picker = screen.getByRole('combobox', { name: 'Administration sections' });
    // The picker shows the page the person is on, even when the section is not in the offered list.
    expect(picker).toHaveValue('exchange-rates');
    expect(within(picker).getByRole('option', { name: 'Exchange rates' })).toBeInTheDocument();
    expect(within(picker).getByRole('option', { name: 'All settings' })).toHaveValue('all-settings');
    expect(screen.queryByRole('link', { name: 'All settings' })).not.toBeInTheDocument();
    viewport.desktop = true;
  });
});
