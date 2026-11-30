import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// Opening Crews must not read the people directory, the companies list or the users: only the import wizard needs them.
const h = vi.hoisted(() => ({ users: vi.fn(), vendors: vi.fn(), disciplines: vi.fn(), workerRefs: vi.fn(), allRoles: vi.fn() }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'o1' } }) }));
vi.mock('@/src/hooks/useUsers', () => ({ useUsers: () => { h.users(); return { data: [], isPending: false }; } }));
vi.mock('@/src/hooks/useFkOptions', () => ({ useVendorOptions: () => { h.vendors(); return { data: [], isPending: false }; } }));
vi.mock('@/src/hooks/useWorkOrderCosts', () => ({ useCostDisciplines: () => { h.disciplines(); return { data: [], isPending: false }; } }));
vi.mock('@/src/hooks/useCrews', () => ({ CREW_QUERY_ROOTS: ['crews'], useCrews: () => ({ data: [], isPending: false }) }));
vi.mock('@/src/components/import', () => ({ ImportWizard: () => <div data-testid="wizard" /> }));
vi.mock('@/src/lib/repositories/crews', () => ({
  crewRepository: { list: vi.fn(), workerRefs: h.workerRefs.mockResolvedValue([]), allRoles: h.allRoles.mockResolvedValue([]), allMembers: vi.fn() },
}));
import { CrewImports } from './CrewImports';

describe('AC-CIM-011 the crews import reads its reference lists only when picked', () => {
  const renderIt = () => render(<QueryClientProvider client={new QueryClient()}><CrewImports /></QueryClientProvider>);
  it('reads nothing when the page opens', () => {
    renderIt();
    expect(h.users).not.toHaveBeenCalled();
    expect(h.vendors).not.toHaveBeenCalled();
    expect(h.disciplines).not.toHaveBeenCalled();
    expect(h.workerRefs).not.toHaveBeenCalled();
    expect(h.allRoles).not.toHaveBeenCalled();
  });
  it('reads the people and roles, then opens the wizard, when "Import crew members" is picked', async () => {
    renderIt();
    await userEvent.click(screen.getByRole('button', { name: /^Import/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Import crew members/ }));
    expect(await screen.findByTestId('wizard')).toBeInTheDocument();
    expect(h.workerRefs).toHaveBeenCalledTimes(1);
    expect(h.allRoles).toHaveBeenCalledTimes(1);
    expect(h.vendors).not.toHaveBeenCalled();
  });
  it('reads users, vendors and disciplines when "Import crews" is picked', async () => {
    renderIt();
    await userEvent.click(screen.getByRole('button', { name: /^Import/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Import crews/ }));
    expect(await screen.findByTestId('wizard')).toBeInTheDocument();
    expect(h.vendors).toHaveBeenCalled();
    expect(h.disciplines).toHaveBeenCalled();
  });
});
