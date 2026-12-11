import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { BahasaProvider } from '@/test/bahasa';
import { MemoryRouter } from 'react-router';
import { toast as sonnerToast } from 'sonner';
import { act } from '@testing-library/react';

/** #2708 `/leave?view=settings`: only an Admin gets in; the fixed route is visible, the leave-type
 * list (add/archive), and each refused write surfaced through the LV_ error mapper. */
const h = vi.hoisted(() => ({
  isAdmin: true,
  typesError: false, retryTypes: vi.fn(),
  settings: { enabled: true, approver_role: 'Finance' } as { enabled: boolean; approver_role: string | null } | undefined,
  types: [{ id: 'lt1', name: 'Annual leave', archived_at: null }, { id: 'lt2', name: 'Sick leave', archived_at: null }] as { id: string; name: string; archived_at: string | null }[],
  save: { mutateAsync: vi.fn(), isPending: false },
  createType: { mutateAsync: vi.fn(), isPending: false },
  archiveType: { mutateAsync: vi.fn(), isPending: false },
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.isAdmin }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Admin', effectiveRole: 'Admin' }) }));
vi.mock('@/src/hooks/useLeave', () => ({
  useLeaveSettings: () => ({ data: h.settings }),
  useLeaveTypes: () => ({ data: h.typesError ? undefined : h.types, isError: h.typesError, refetch: h.retryTypes }),
  useLeaveSettingsMutations: () => ({ save: h.save, createType: h.createType, archiveType: h.archiveType }),
}));

import LeaveSettingsPage from './LeaveSettings';

const view = () => render(<MemoryRouter><ToastProvider><LeaveSettingsPage /></ToastProvider></MemoryRouter>);

it('retries a failed leave type list before displaying empty guidance', async () => {
  h.typesError = true;
  try {
    const mounted = view();
    expect(screen.queryByText(/No leave types yet/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(h.retryTypes).toHaveBeenCalled();
    h.typesError = false;
    mounted.rerender(<MemoryRouter><ToastProvider><LeaveSettingsPage /></ToastProvider></MemoryRouter>);
    expect(screen.getByText('Annual leave')).toBeInTheDocument();
  } finally { h.typesError = false; }
});

beforeEach(() => {
  act(() => { sonnerToast.dismiss(); }); // Sonner's store replays still-active toasts into the next Toaster — clear them.
  h.isAdmin = true;
  h.settings = { enabled: true, approver_role: 'Finance' };
  h.types = [{ id: 'lt1', name: 'Annual leave', archived_at: null }, { id: 'lt2', name: 'Sick leave', archived_at: null }];
  h.save = { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false };
  h.createType = { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false };
  h.archiveType = { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false };
});

describe('LeaveSettings', () => {
  it('a non-admin is told the page is admin-only', () => {
    h.isAdmin = false;
    view();
    expect(screen.getByText('Only an Admin can change leave settings')).toBeInTheDocument();
    expect(screen.queryByText('Leave types')).not.toBeInTheDocument();
  });

  it('an admin sees the fixed approval route and no on/off switch (leave is on for everyone, #2746)', () => {
    view();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Who approves')).not.toBeInTheDocument();
    expect(screen.getByText(/active manager on the person record/)).toBeInTheDocument();
  });

  it('AC-PEO-001 the fixed route is explained in Bahasa', () => {
    render(<MemoryRouter><ToastProvider><BahasaProvider><LeaveSettingsPage /></BahasaProvider></ToastProvider></MemoryRouter>);
    expect(screen.getAllByText(/manajer aktif pada data orang/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/HR Manager memutuskan, lalu Admin/).length).toBeGreaterThan(0);
  });

  it('fixed routing has no save action because it has no editable settings', () => {
    view();
    expect(screen.queryByRole('button', { name: 'Save settings' })).not.toBeInTheDocument();
    expect(h.save.mutateAsync).not.toHaveBeenCalled();
  });

  it('lists the live leave types with archive actions, and archives one', async () => {
    const user = userEvent.setup();
    view();
    expect(screen.getByText('Annual leave')).toBeInTheDocument();
    expect(screen.queryByText('No leave types yet. Add the types your organisation uses.')).not.toBeInTheDocument();
    const row = screen.getByText('Sick leave').closest('li') as HTMLElement;
    await user.click(row.querySelector('button') as HTMLElement);
    await waitFor(() => expect(h.archiveType.mutateAsync).toHaveBeenCalledWith('lt2'));
  });

  it('adds a new leave type and clears the field', async () => {
    const user = userEvent.setup();
    view();
    await user.type(screen.getByLabelText('New type'), 'Pilgrimage');
    await user.click(screen.getByRole('button', { name: 'Add type' }));
    await waitFor(() => expect(h.createType.mutateAsync).toHaveBeenCalledWith('Pilgrimage'));
    await waitFor(() => expect(screen.getByLabelText('New type')).toHaveValue(''));
  });

  it('an empty type name cannot be added', () => {
    view();
    expect(screen.getByRole('button', { name: 'Add type' })).toBeDisabled();
  });

  it('no leave types yet says so', () => {
    h.types = [];
    view();
    expect(screen.getByText('No leave types yet. Add the types your organisation uses.')).toBeInTheDocument();
  });

  it('a refused type create surfaces the duplicate-type sentence', async () => {
    h.createType.mutateAsync.mockRejectedValue({ code: '23505', message: 'duplicate key' });
    const user = userEvent.setup();
    view();
    await user.type(screen.getByLabelText('New type'), 'Annual leave');
    await user.click(screen.getByRole('button', { name: 'Add type' }));
    expect(await screen.findByText('That leave type already exists.')).toBeInTheDocument();
  });
});
