import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext, type AuthContextValue } from '@/src/auth/AuthContext';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { WorkOrderProjectPanels } from './WorkOrderProjectPanels';

const reads = vi.hoisted(() => vi.fn());
vi.mock('../project-detail/WorkOrderPlanVsActual', () => ({ default: () => { reads('plan'); return <div>Plan</div>; } }));
vi.mock('../project-detail/DisciplineProfit', () => ({ default: () => null }));
vi.mock('../project-detail/RevenuePlanRollup', () => ({ default: () => null }));
vi.mock('../project-detail/EarnedBilledProfit', () => ({ default: () => null }));
vi.mock('../project-detail/DailyTargetRollup', () => ({ default: () => null }));
vi.mock('./CandidateRecords', () => ({ CandidateRecords: () => null }));

afterEach(() => { vi.unstubAllGlobals(); reads.mockClear(); });

function renderPanels() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={{} as AuthContextValue}>
        <ImpersonationProvider realRole="Engineer"><WorkOrderProjectPanels projectId="p1" /></ImpersonationProvider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}

it('starts the project panel reads when the section approaches the viewport', () => {
  let onIntersection: IntersectionObserverCallback | undefined;
  class Observer {
    constructor(callback: IntersectionObserverCallback) { onIntersection = callback; }
    observe() {} disconnect() {} unobserve() {} takeRecords() { return []; }
  }
  vi.stubGlobal('IntersectionObserver', Observer);
  renderPanels();
  expect(reads).not.toHaveBeenCalled();
  act(() => onIntersection?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
  expect(screen.getByText('Plan')).toBeVisible();
  expect(reads).toHaveBeenCalledWith('plan');
});
