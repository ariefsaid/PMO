import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const h = vi.hoisted(() => ({ setEvidence: vi.fn().mockResolvedValue(undefined), applyTemplate: vi.fn() }));
vi.mock('@/src/hooks/useOrgId', () => ({ useOrgId: () => 'org-1' }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { billingStages: { setWorkOrderStepClaimEvidence: h.setEvidence, applyStepTemplateToWorkOrder: h.applyTemplate } } }));

import { useWorkOrderStepMutations } from './useBillingSteps';

describe('work-order evidence designation', () => {
  it('saves the designation and refreshes the work-order and waiting lists', async () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useWorkOrderStepMutations(), { wrapper });

    await act(async () => { await result.current.markEvidence.mutateAsync({ stepId: 'step-1', enabled: true }); });

    expect(h.setEvidence).toHaveBeenCalledWith('step-1', true);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['work-order-billing-steps', 'org-1'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['waiting-work-order-steps', 'org-1'] });
  });
});

describe('#3514 a template applied to a work order', () => {
  it.each(['applied', 'refused'])('refreshes the step lists when it is %s', async (outcome) => {
    if (outcome === 'applied') h.applyTemplate.mockResolvedValueOnce(2); else h.applyTemplate.mockRejectedValueOnce(new Error('WBS_HAS_STEPS: x'));
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useWorkOrderStepMutations(), { wrapper });

    await act(async () => { await result.current.applyTemplate.mutateAsync({ workOrderId: 'w1', templateId: 't1' }).catch(() => undefined); });

    expect(h.applyTemplate).toHaveBeenCalledWith('w1', 't1');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['work-order-billing-steps', 'org-1'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['waiting-work-order-steps', 'org-1'] });
  });
});
