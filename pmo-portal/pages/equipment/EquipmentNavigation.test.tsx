import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { EquipmentNavigation } from './EquipmentNavigation';

vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Admin', effectiveRole: 'Admin' }) }));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => true }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/hooks/useEquipmentPlans', () => ({ useEquipmentPlanSettings: () => ({ data: { enabled: true } }) }));

describe('Equipment navigation', () => {
  it('keeps the same destinations and identifies the selected hub section', () => {
    const { rerender } = render(<MemoryRouter initialEntries={['/equipment']}><EquipmentNavigation hours={false} /></MemoryRouter>);
    const names = screen.getAllByRole('link').map((link) => link.textContent);
    expect(screen.getByRole('link', { name: /machines and today's status/i })).toHaveAttribute('aria-current', 'page');
    rerender(<MemoryRouter initialEntries={['/equipment']}><EquipmentNavigation hours /></MemoryRouter>);
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(names);
    expect(screen.getByRole('link', { name: /hours log/i })).toHaveAttribute('aria-current', 'page');
  });

  it('marks the page that is open, not the machines tab, on another equipment page (14 Dec 2026 hotfix)', () => {
    render(<MemoryRouter initialEntries={['/equipment/availability']}><EquipmentNavigation /></MemoryRouter>);
    const current = screen.getAllByRole('link').filter((link) => link.getAttribute('aria-current') === 'page').map((link) => link.textContent);
    expect(current).toEqual(['Availability']);
  });
});
