import React from 'react';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ role: 'Project Manager', companyLoads: 0, engineerLoads: 0 }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ effectiveRole: state.role }) }));
vi.mock('@/src/components/my/MyDeliveries', () => ({ MyDeliveries: () => null }));
vi.mock('@/src/components/dashboard/PMDashboard', () => ({ PMDashboard: () => <div>PM home</div> }));
vi.mock('@/src/components/dashboard/EngineerDashboard', () => {
  state.engineerLoads++;
  return { EngineerDashboard: () => <div>Engineer home</div> };
});
vi.mock('@/src/components/dashboard/hub/company/CompanyDashboard', () => {
  state.companyLoads++;
  return { CompanyDashboard: () => <div>Company home</div> };
});

import ExecutiveDashboard from './ExecutiveDashboard';

it('loads each other role home only when that role is active', async () => {
  const { rerender } = render(<ExecutiveDashboard />);
  expect(screen.getByText('PM home')).toBeInTheDocument();
  expect([state.engineerLoads, state.companyLoads]).toEqual([0, 0]);
  state.role = 'Engineer';
  rerender(<ExecutiveDashboard />);
  expect(await screen.findByText('Engineer home')).toBeInTheDocument();
  expect([state.engineerLoads, state.companyLoads]).toEqual([1, 0]);
  state.role = 'Admin';
  rerender(<ExecutiveDashboard />);
  expect(await screen.findByText('Company home')).toBeInTheDocument();
  expect(state.companyLoads).toBe(1);
});
