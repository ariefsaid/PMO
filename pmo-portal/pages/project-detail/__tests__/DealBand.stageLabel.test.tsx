import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { BahasaProvider } from '@/test/bahasa';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

vi.mock('@/src/hooks/useProjectStageEntries', () => ({
  useProjectStageEntries: () => ({ data: [], isLoading: false, error: null }),
  useStageEntryMutations: () => ({ redate: { mutateAsync: vi.fn() }, addSkipped: { mutateAsync: vi.fn() } }),
}));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('@/src/components/ui/useIsDesktop', () => ({ useIsDesktop: () => false }));
vi.mock('@/src/auth/useFeature', () => ({
  // AC-3023: the sales-pipeline entitlement feeding the move list; these tests cover the
  // feature-on shapes, so the default ON is the contract under test here.
  useFeature: vi.fn(() => true),
}));

vi.mock('@/src/hooks/useDashboard', () => ({ useSalesPipeline: () => ({ data: { stages: [], projects: [] } }) }));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-alice', org_id: 'org-1' }, role: 'Project Manager' }),
}));
vi.mock('@tanstack/react-query', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>);
  return { ...actual, useQueryClient: () => ({ invalidateQueries: vi.fn() }) };
});
vi.mock('@/src/hooks/useProjectTransitions', () => ({ useProjectWinEligibility: () => ({ data: 'allowed' }) }));

import DealBand from '../../sales/DealBand';

const deal = {
  id: 'd1', name: 'Acme Tender Bid', code: 'OPP-0042', status: 'Tender Submitted', client_id: 'c1',
  project_manager_id: 'u-alice', contract_value: 1200000, currency: 'USD', budget: 0, spent: 0,
  decided_at: null, client: { name: 'Acme' }, pm: { full_name: 'Alice Manager' },
} as unknown as ProjectWithRefs;

describe('DealBand current stage (#1339)', () => {
  it('names the current stage in the viewer\'s language on phones', () => {
    render(
      <BahasaProvider>
        <MemoryRouter>
          <ImpersonationProvider realRole="Project Manager">
            <ToastProvider>
              <span data-testid="header-stage"><StatusPill record="project" state="Tender Submitted" /></span>
              <DealBand project={deal} />
            </ToastProvider>
          </ImpersonationProvider>
        </MemoryRouter>
      </BahasaProvider>,
    );
    // On phones the header's status pill is the one place the stage is named (DealBand adds none):
    // the viewer's-language words appear exactly once, as readable text, never as a second heading.
    const named = screen.getAllByText('Tender diajukan');
    expect(named).toHaveLength(1);
    expect(named[0].closest('[data-testid="header-stage"]')).not.toBeNull();
    expect(screen.queryByRole('heading', { name: 'Tender diajukan' })).not.toBeInTheDocument();
  });
});
