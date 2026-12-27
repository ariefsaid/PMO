import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ToastProvider } from '@/src/components/blocks/Toast';

/** #3797: a section's plan form sends only the figures its person changed, so a figure a colleague saved meanwhile is not put back. */
const h = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock('@/src/hooks/useWorkOrderSections', () => ({ useSaveSectionPlan: () => ({ mutateAsync: h.save, isPending: false }) }));
vi.mock('@/src/lib/analytics', () => ({ safeTrack: (f: () => void) => f(), trackJobDone: vi.fn() }));
vi.mock('@/src/lib/analytics/JobStartOnMount', () => ({ JobStartOnMount: () => null }));
import { SectionPlanModal } from './SectionPlanModal';

const section = { sectionId: 's1', code: 'A', name: 'North', directBudget: '100.00', indirectBudget: '50.00', equipmentHours: null, crewHours: null } as never;

describe('SectionPlanModal', () => {
  it('sends only the changed figure, named with its section', async () => {
    const onClose = vi.fn();
    h.save.mockResolvedValue(undefined);
    render(<ToastProvider><SectionPlanModal projectId="p1" workOrderId="w1" currency="IDR" section={section} onClose={onClose} /></ToastProvider>);
    fireEvent.change(screen.getByLabelText('Crew hours'), { target: { value: '8' } });
    fireEvent.submit(screen.getByLabelText('Crew hours').closest('form') as HTMLFormElement);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(h.save).toHaveBeenCalledWith([{ kind: 'crew_hours', value: '8', note: null, sectionId: 's1' }]);
  });
});
