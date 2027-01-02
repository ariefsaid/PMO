import React from 'react';
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import i18next from 'i18next';
import dailyProfitEn from '@/public/locales/en/dailyProfit.json';
import RevenuePlanSettings from './RevenuePlanSettings';

const s = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => s.canManage }));
beforeAll(() => { i18next.addResourceBundle('en', 'dailyProfit', dailyProfitEn, true, true); });
beforeEach(() => { s.canManage = true; });
const card = () => render(<MemoryRouter><RevenuePlanSettings /></MemoryRouter>).container;

describe('RevenuePlanSettings (#2671)', () => {
  it('AC-WRP-001 offers no switch (the plan is on for everyone, #2746) and leads to the calendar that holds the working days', () => {
    const shown = card();
    expect(shown.querySelector('#revenue-plan-settings')).not.toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('link', { name: 'Open the working-day calendar' })).toHaveAttribute('href', '/administration/projects#non-working-dates');
  });
  it('renders nothing for a role that cannot manage it', () => {
    s.canManage = false;
    expect(card().firstChild).toBeNull();
  });
});
