import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { SectionRollupRow } from '@/src/lib/repositories/workOrderSections';

const h = vi.hoisted(() => ({
  profiles: [
    { id: 'p1', full_name: 'Eli Engineer', status: 'active' },
    { id: 'p2', full_name: 'Gone Gus', status: 'disabled' },
    { id: 'p3', full_name: 'Gone Gina', status: 'disabled' },
  ] as Array<{ id: string; full_name: string; status: string }>,
}));
vi.mock('@/src/hooks/useOrgProfilesLoader', () => ({ useOrgProfilesLoader: () => async () => h.profiles }));
vi.mock('@/src/hooks/useWorkOrderSections', () => ({ useSaveSection: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock('./useSectionRefusal', () => ({ useSectionRefusal: () => (e: unknown) => String(e) }));

import { SectionFormModal } from './SectionFormModal';

const section = { sectionId: 's1', code: 'A', name: 'Shell', foremanId: 'p3', locationNote: '', sortOrder: 1 } as unknown as SectionRollupRow;

/** #3404: the work-order section foreman picker follows the assignment rule. */
describe('SectionFormModal foreman picker', () => {
  it('does not offer someone who has left, but keeps a named foreman visible, marked inactive', async () => {
    const user = userEvent.setup();
    render(<ToastProvider><SectionFormModal workOrderId="w1" section={section} nextOrder={1} foremanNames={new Map([['p3', 'Gone Gina']])} inactiveForemanIds={new Set(['p3'])} onClose={vi.fn()} /></ToastProvider>);
    await user.click(screen.getByRole('combobox', { name: 'Foreman' }));
    const listbox = await screen.findByRole('listbox');
    const options = within(listbox).getAllByRole('option').map((o) => o.textContent ?? '');
    expect(options.join(' | ')).toContain('Eli Engineer');
    expect(options.join(' | ')).not.toContain('Gone Gus');
    expect(options.join(' | ')).toContain('Gone Gina');
    expect(options.join(' | ')).toContain('Inactive');
  });
});
