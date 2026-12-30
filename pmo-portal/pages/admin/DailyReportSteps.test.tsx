import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { BahasaProvider } from '@/test/bahasa';
import { AuthContext } from '@/src/auth/AuthContext';

const h = vi.hoisted(() => ({
  steps: vi.fn(),
  setSteps: vi.fn(),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }) }));
vi.mock('@/src/hooks/useOrgRoleNames', () => ({ useBuiltInRoleName: () => (key: string) => (key === 'quantity_surveyor' ? 'Quantity Surveyor' : key) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { dailySiteReport: { steps: h.steps, setSteps: h.setSteps } } }));

import { DailyReportSteps } from './DailyReportSteps';

const OFF = { checkStep: false, enterRoles: [], checkRoles: [], validateRoles: [], checkerSeesRevenue: false, builtInRolesEnabled: true };
const mount = (editable = true, bahasa = false) => {
  const tree = (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={{ currentUser: { id: 'u1', org_id: 'org-1', built_in_role: null }, role: 'Admin' } as never}>
        <ToastProvider><DailyReportSteps editable={editable} /></ToastProvider>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
  return render(bahasa ? <BahasaProvider>{tree}</BahasaProvider> : tree);
};

describe('settings: the check step (REQ-14, REQ-23, REQ-27)', () => {
  beforeEach(() => {
    h.steps.mockReset().mockResolvedValue(OFF);
    h.setSteps.mockReset().mockImplementation(async (input: object) => ({ ...OFF, ...input }));
  });

  it('is off until an Admin turns it on, and saves the four values with one write', async () => {
    const user = userEvent.setup();
    mount();
    const step = await screen.findByRole('switch', { name: /A second person checks every report/ });
    expect(step).not.toBeChecked();
    expect(screen.getByRole('switch', { name: /Checkers see the rates and revenue/ })).not.toBeChecked();
    await user.click(step);
    await user.click(screen.getByRole('switch', { name: /Checkers see the rates and revenue/ }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.setSteps).toHaveBeenCalledTimes(1));
    expect(h.setSteps.mock.calls[0]).toEqual([{ checkStep: true, enterRoles: [], checkRoles: [], checkerSeesRevenue: true }, true]);
  });

  it('names the job roles that check', async () => {
    const user = userEvent.setup();
    mount();
    await screen.findByRole('switch', { name: /A second person checks every report/ });
    const [, checkChoose] = screen.getAllByRole('button', { name: 'Choose roles' });
    await user.click(checkChoose);
    await user.click(await screen.findByRole('checkbox', { name: 'Quantity Surveyor' }));
    await user.click(screen.getByRole('switch', { name: /A second person checks every report/ }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.setSteps).toHaveBeenCalled());
    expect(h.setSteps.mock.calls[0][0]).toMatchObject({ checkStep: true, checkRoles: ['quantity_surveyor'], enterRoles: [] });
  });

  it('while built-in roles are off it offers no role list and says why', async () => {
    h.steps.mockResolvedValue({ ...OFF, builtInRolesEnabled: false });
    const user = userEvent.setup();
    mount();
    const step = await screen.findByRole('switch', { name: /A second person checks every report/ });
    expect(screen.queryByRole('button', { name: 'Choose roles' })).toBeNull();
    expect(screen.getByText(/Turn on built-in roles/)).toBeInTheDocument();
    await user.click(step);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.setSteps.mock.calls[0][1]).toBe(false));
  });

  it('while built-in roles are off the save sends empty role lists, even when the server still holds named roles', async () => {
    h.steps.mockResolvedValue({ ...OFF, builtInRolesEnabled: false, enterRoles: ['quantity_surveyor'], checkRoles: ['engineer'] });
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole('switch', { name: /A second person checks every report/ }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.setSteps).toHaveBeenCalledTimes(1));
    expect(h.setSteps.mock.calls[0]).toEqual([{ checkStep: true, enterRoles: [], checkRoles: [], checkerSeesRevenue: false }, false]);
  });

  it('says the refusal in words when nobody could check', async () => {
    h.setSteps.mockRejectedValue(Object.assign(new Error('DSR_CHECK_NOBODY: nobody could check a report that somebody else entered with these settings'), { code: 'P0001' }));
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole('switch', { name: /A second person checks every report/ }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Nobody could check a report that somebody else entered/)).toBeInTheDocument();
  });

  it('is read-only for a person who is not an Admin', async () => {
    mount(false);
    const step = await screen.findByRole('switch', { name: /A second person checks every report/ });
    expect(step).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.getByText('Only an Admin can change this.')).toBeInTheDocument();
  });

  it('speaks Bahasa Indonesia', async () => {
    mount(true, true);
    expect(await screen.findByRole('switch', { name: /Orang kedua mengecek setiap laporan/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Pengecekan sebelum validasi' })).toBeInTheDocument();
  });
});
