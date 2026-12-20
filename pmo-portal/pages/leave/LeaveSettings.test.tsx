import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import LeaveSettingsPage from './LeaveSettings';
const h = vi.hoisted(() => ({ allowed: true }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.allowed }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Admin', effectiveRole: 'Admin' }) }));
describe('leave settings deep link', () => {
 it('takes an authorised Admin to Administration', () => {
  h.allowed = true;
  render(<MemoryRouter initialEntries={['/leave?view=settings']}><Routes><Route path="/leave" element={<LeaveSettingsPage />} /><Route path="/administration/leave-phone" element={<p>Administration destination</p>} /></Routes></MemoryRouter>);
  expect(screen.getByText('Administration destination')).toBeInTheDocument();
 });
 it('keeps the existing denial for other roles', () => {
  h.allowed = false;
  render(<MemoryRouter><LeaveSettingsPage /></MemoryRouter>);
  expect(screen.getByText('Only an Admin can change leave settings')).toBeInTheDocument();
 });
});
