import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import OrgModules from './OrgModules';

vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => false }));
vi.mock('@/src/hooks/useOrgSwitch', () => ({
  useOrgSwitch: () => ({ data: false }),
  useSetOrgSwitch: () => ({ reset: vi.fn(), isPending: false, isError: false }),
}));

describe('read-only module settings', () => {
  it('shows the permission notice once and keeps the switches visible', () => {
    render(<OrgModules />);
    expect(screen.getAllByText('Only an Admin can change this.')).toHaveLength(1);
    expect(screen.getByRole('switch', { name: 'Stock' })).toBeDisabled();
    expect(screen.getByRole('switch', { name: 'Site day' })).toBeDisabled();
  });
});
