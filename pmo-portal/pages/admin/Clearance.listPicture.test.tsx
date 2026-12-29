import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import ClearancePage from '../people/Clearance';

const h = vi.hoisted(() => ({ people: [] as Array<{ id: string; name: string; code: string }>, items: [] as Array<{ id: string; name: string; is_required: boolean; target_days: number | null }>, admin: true, on: true }));
vi.mock('@/src/hooks/usePeople', () => ({ usePeoplePage: ({ page, pageSize }: { page: number; pageSize: number }) => ({ data: { rows: h.people.slice((page - 1) * pageSize, page * pageSize), total: h.people.length }, isPending: false, isError: false, isPlaceholderData: false }) }));
vi.mock('@/src/hooks/useClearance', () => ({
  useClearanceItems: () => ({ data: h.items, isPending: false, isError: false }),
  useClearanceSummary: () => ({ data: [], isPending: false, isError: false }),
  useClearanceDue: () => ({ data: [], isPending: false, isError: false }),
  useClearanceItemMutations: () => ({ update: { mutateAsync: vi.fn() } }),
}));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => ({ data: h.on, isPending: false, isError: false }) }));
vi.mock('@/src/components/shell/afterFirstDataContext', () => ({ useAfterFirstData: () => true }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (action: string) => action !== 'manage' || h.admin, CanWrite: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

const page = () => render(<ToastProvider><MemoryRouter initialEntries={['/clearance']}><Routes>
  <Route path="/clearance" element={<ClearancePage />} /><Route path="/people" element={<p>People register</p>} />
</Routes></MemoryRouter></ToastProvider>);

// The clearance list has no views, search or filters, so it has no All view and no no-match state.
describe('Clearance list picture', () => {
  beforeEach(() => {
    h.people = [{ id: 'p1', name: 'Sari Eng', code: 'P-1' }, { id: 'p2', name: 'Budi Foreman', code: 'P-2' }];
    h.items = []; h.admin = true; h.on = true;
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
  });

  it('#3856 the empty register opens People', async () => {
    h.people = [];
    page();
    expect(screen.getByText('Add people under People first. Then their checklist appears here.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Open People' }));
    expect(screen.getByText('People register')).toBeInTheDocument();
  });

  const items = [
    { id: 'i1', name: 'Site induction', is_required: true, target_days: 14 },
    { id: 'i2', name: 'Fit-to-work letter', is_required: false, target_days: null },
  ];
  it('#3856 opens on people; the checklist items sit in a panel with the setup link for an Admin', async () => {
    h.items = items;
    page();
    expect(screen.getByText('Who is cleared')).toBeInTheDocument();
    expect(screen.queryByText('Site induction')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Checklist items (2)' }));
    const panel = await screen.findByRole('dialog', { name: 'Checklist items' });
    expect(within(panel).getByText('Site induction')).toBeInTheDocument();
    expect(within(panel).getByText('14 days')).toBeInTheDocument();
    expect(within(panel).getByText('Required')).toBeInTheDocument();
    expect(within(panel).getByText('Optional')).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'Set the checklist items' })).toHaveAttribute('href', '/administration/site-clearance');
    expect(within(panel).queryByText('Only an Admin can change this.')).toBeNull();
  });

  it('#3856 every other role sees the same items read only', async () => {
    h.items = items; h.admin = false;
    page();
    await userEvent.click(screen.getByRole('button', { name: 'Checklist items (2)' }));
    const panel = await screen.findByRole('dialog', { name: 'Checklist items' });
    expect(within(panel).getByText('Site induction')).toBeInTheDocument();
    expect(within(panel).getByText('Only an Admin can change this.')).toBeInTheDocument();
    expect(within(panel).queryByRole('link')).toBeNull();
  });

  it('#3856 offers no checklist items while the checklist is switched off', () => {
    h.on = false;
    page();
    expect(screen.getByText('The clearance checklist is not turned on')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Checklist items/ })).toBeNull();
  });
});
