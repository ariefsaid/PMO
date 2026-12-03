import React from 'react';
import { cleanup, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQueryClient } from '@/test/renderWithQueryClient';

const h = vi.hoisted(() => ({
  links: { data: undefined as undefined | { hasPlanCandidates: boolean; hasBoardClaims: boolean; hasPlanSettings: boolean } },
  calls: [] as string[],
}));
vi.mock('@/src/hooks/useBillingEntryLinks', () => ({ useBillingEntryLinks: () => { h.calls.push('entry-links'); return h.links; } }));
vi.mock('@/src/hooks/useBillingPlan', () => ({
  useBillingPlanSettings: () => { h.calls.push('settings'); return { data: undefined }; },
  useBillingPlanCandidates: () => { h.calls.push('FULL plan read'); return { data: { rows: [{}] } }; },
}));
vi.mock('@/src/hooks/useBillingBoard', () => ({ useBillingBoard: () => { h.calls.push('FULL board read'); return { data: { rows: [{}] } }; } }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (_k: string, d: string) => d }) }));

import { BillingBoardLink } from './BillingBoardLink';
import { BillingPlanLink } from './BillingPlanLink';

const draw = () => renderWithQueryClient(<MemoryRouter><BillingBoardLink /><BillingPlanLink /></MemoryRouter>);

beforeEach(() => { h.calls.length = 0; h.links.data = undefined; });
afterEach(cleanup);

describe('billing entry links read the cheap answer, never the whole board or plan', () => {
  it('shows each link exactly when its answer is yes', () => {
    h.links.data = { hasPlanCandidates: true, hasBoardClaims: true, hasPlanSettings: false };
    draw();
    expect(screen.getByTestId('receivables-billing-board-link')).toBeTruthy();
    expect(screen.getByTestId('receivables-billing-plan-link')).toBeTruthy();
    expect(h.calls).not.toContain('FULL plan read');
    expect(h.calls).not.toContain('FULL board read');
    expect(h.calls).not.toContain('settings');
  });

  it('shows nothing while the answer is loading or when both are no and no plan is set', () => {
    draw();
    expect(screen.queryByTestId('receivables-billing-board-link')).toBeNull();
    expect(screen.queryByTestId('receivables-billing-plan-link')).toBeNull();
    cleanup();
    h.links.data = { hasPlanCandidates: false, hasBoardClaims: false, hasPlanSettings: false };
    draw();
    expect(screen.queryByTestId('receivables-billing-board-link')).toBeNull();
    expect(screen.queryByTestId('receivables-billing-plan-link')).toBeNull();
  });

  it('keeps the plan link for an organisation that set a plan, even with no candidates', () => {
    h.links.data = { hasPlanCandidates: false, hasBoardClaims: false, hasPlanSettings: true };
    draw();
    expect(screen.getByTestId('receivables-billing-plan-link')).toBeTruthy();
    expect(screen.queryByTestId('receivables-billing-board-link')).toBeNull();
  });

  it('board and plan answers are independent', () => {
    h.links.data = { hasPlanCandidates: false, hasBoardClaims: true, hasPlanSettings: false };
    draw();
    expect(screen.getByTestId('receivables-billing-board-link')).toBeTruthy();
    expect(screen.queryByTestId('receivables-billing-plan-link')).toBeNull();
  });
});
