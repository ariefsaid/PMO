import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import Clearance from './Clearance';

const h = vi.hoisted(() => ({ people: [] as Array<{ id: string; name: string; code: string }>, items: [] as Array<{ id: string; name: string; is_required: boolean; target_days: number | null }> }));
vi.mock('@/src/hooks/usePeople', () => ({ usePeoplePage: ({ page, pageSize }: { page: number; pageSize: number }) => ({ data: { rows: h.people.slice((page - 1) * pageSize, page * pageSize), total: h.people.length }, isPending: false, isError: false, isPlaceholderData: false }) }));
vi.mock('@/src/hooks/useClearance', () => ({
  useClearanceItems: () => ({ data: h.items, isPending: false, isError: false }),
  useClearanceSummary: () => ({ data: [], isPending: false, isError: false }),
  useClearanceDue: () => ({ data: [], isPending: false, isError: false }),
  useClearanceItemMutations: () => ({ update: { mutateAsync: vi.fn() } }),
}));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => ({ data: true, isPending: false, isError: false }) }));
vi.mock('@/src/components/shell/afterFirstDataContext', () => ({ useAfterFirstData: () => true }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true, CanWrite: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

const page = () => render(<ToastProvider><MemoryRouter initialEntries={['/clearance']}><Clearance /></MemoryRouter></ToastProvider>);

// The clearance list has no views, search or filters, so it has no All view and no no-match state.
describe('Clearance list picture', () => {
  beforeEach(() => {
    h.people = [{ id: 'p1', name: 'Sari Eng', code: 'P-1' }, { id: 'p2', name: 'Budi Foreman', code: 'P-2' }];
    h.items = [];
  });

  it('lists every person and counts them under the list', () => {
    page();
    expect(screen.getByRole('link', { name: /Sari Eng/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Budi Foreman/ })).toBeInTheDocument();
    expect(screen.getByText(/Showing 1 to 2 of 2/)).toBeInTheDocument();
  });

  it('says there are no people when the register is empty', () => {
    h.people = [];
    page();
    expect(screen.getByText('No people in the register')).toBeInTheDocument();
    expect(screen.getByText('No checklist items yet')).toBeInTheDocument();
  });
});
