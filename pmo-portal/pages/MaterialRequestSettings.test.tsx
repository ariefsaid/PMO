import { describe, it, expect, vi } from 'vitest';
import { optionNames } from '@/src/test/pickCombobox';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({
  revoke: vi.fn(),
  cutoff: vi.fn(),
  setDeliveryNoteSettings: vi.fn().mockResolvedValue(undefined),
  role: 'Engineer',
  dnSettings: { data: { enabled: false, signatureBlocks: ['Dispatched by', 'Delivered by', 'Received by'] }, isPending: false, isError: false, refetch: vi.fn() },
  users: [
    { id: 'u1', full_name: 'Una', status: 'active' },
    { id: 'u2', full_name: 'Dua', status: 'active' },
  ] as Array<{ id: string; full_name: string; status: string }>,
  standIns: [{ id: 's1', delegatorId: 'u1', standInId: 'u2', startsOn: '2026-11-20', endsOn: '2026-11-22', revokedAt: null }] as Array<{ id: string; delegatorId: string; standInId: string; startsOn: string; endsOn: string; revokedAt: string | null }>,
}));
const ok = { isPending: false, isError: false, refetch: vi.fn() };
vi.mock('@/src/hooks/useMaterialRequests', () => ({
  useApprovalChain: () => ({ ...ok, data: [] }),
  useMaterialRequestCutoff: () => ({ ...ok, data: null }),
  useMaterialRequestMinLead: () => ({ ...ok, data: 0 }),
  useDeliveryNoteSettings: () => h.dnSettings,
  useStandIns: () => ({ ...ok, data: h.standIns }),
  useUsageInstalledSource: () => ({ data: 'site_reports', refetch: vi.fn() }),
  useMaterialRequestMutations: () => ({
    setChain: { mutateAsync: vi.fn(), isPending: false }, setCutoff: { mutateAsync: h.cutoff, isPending: false }, setMinLead: { mutateAsync: vi.fn(), isPending: false },
    setDeliveryNoteSettings: { mutateAsync: h.setDeliveryNoteSettings, isPending: false },
    setStandIn: { mutateAsync: vi.fn(), isPending: false }, revokeStandIn: { mutateAsync: h.revoke },
  }),
}));
vi.mock('@/src/hooks/useUsageThresholds', () => ({ useUsageThresholds: () => ({ thresholds: { pct1: null, pct2: null }, isPending: false, isError: false, reload: vi.fn() }) }));
vi.mock('@/src/hooks/useProfileNames', () => ({ useProfileNames: () => ({ data: h.users }) }));
vi.mock('@/src/hooks/useUsers', () => ({
  useUsers: () => ({ data: h.users }),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1', role: h.role } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.role }) }));
vi.mock('@/src/components/shell', () => ({ BackBar: () => null }));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => ({ data: false }), useModuleOn: () => true }));

import MaterialRequestSettingsPage, { MaterialRequestSettingsContent } from './MaterialRequestSettings';

describe('material request approval settings', () => {
  it('a refused stand-in revoke is shown, not swallowed', async () => {
    h.revoke.mockRejectedValueOnce(new Error('MRQ_STAND_IN: no'));
    render(<MemoryRouter initialEntries={['/?section=stand-ins']}><ToastProvider><MaterialRequestSettingsPage /></ToastProvider></MemoryRouter>);
    await userEvent.click(screen.getByRole('button', { name: 'End' }));
    expect(h.revoke).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/stand-in is not allowed/)).toBeInTheDocument();
  });

  it('AC-MRQ-021 a non-Admin does not see the cut-off control', () => {
    h.role = 'Engineer';
    render(<MemoryRouter><ToastProvider><MaterialRequestSettingsPage /></ToastProvider></MemoryRouter>);
    expect(screen.queryByRole('heading', { name: 'Daily cut-off' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Time$/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  it('AC-MRQ-021 an Admin sees the cut-off control and can save it', () => {
    h.role = 'Admin';
    render(<MemoryRouter initialEntries={['/?section=cutoff']}><ToastProvider><MaterialRequestSettingsPage /></ToastProvider></MemoryRouter>);
    expect(screen.getByRole('heading', { name: 'Daily cut-off' })).toBeInTheDocument();
    expect(screen.getByLabelText(/^Time$/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
  });

  it('retains a failed cut-off and saves it on retry', async () => {
    h.role = 'Admin';
    h.cutoff.mockReset().mockRejectedValueOnce(new Error('failure')).mockResolvedValueOnce(undefined);
    render(<MemoryRouter initialEntries={['/?section=cutoff']}><ToastProvider><MaterialRequestSettingsPage /></ToastProvider></MemoryRouter>);
    await userEvent.type(screen.getByLabelText('Time'), '15:30');
    expect(h.cutoff).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Some changes were not saved. Try again.')).toBeInTheDocument();
    expect(screen.getByLabelText('Time')).toHaveValue('15:30');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(h.cutoff).toHaveBeenCalledTimes(2);
    expect(h.cutoff).toHaveBeenLastCalledWith('15:30');
  });

  it('saves the Administration cut-off through the shared bar', async () => {
    h.role = 'Admin';
    h.cutoff.mockReset().mockResolvedValue(undefined);
    render(<MemoryRouter><ToastProvider><SettingsSaveProvider administration><MaterialRequestSettingsContent /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></MemoryRouter>);
    await userEvent.type(screen.getByLabelText('Time'), '16:30');
    expect(h.cutoff).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(h.cutoff).toHaveBeenCalledWith('16:30');
    expect((await screen.findAllByText('Changes saved')).length).toBeGreaterThan(0);
  });

  it('#3098 an Admin sees the earliest request day; a non-Admin does not', () => {
    h.role = 'Admin';
    const { unmount } = render(<MemoryRouter initialEntries={['/?section=earliest-day']}><ToastProvider><MaterialRequestSettingsPage /></ToastProvider></MemoryRouter>);
    expect(screen.getByRole('heading', { name: 'Earliest request day' })).toBeInTheDocument();
    expect(screen.getByLabelText('Days ahead')).toHaveValue(0);
    unmount();
    h.role = 'Engineer';
    render(<MemoryRouter><ToastProvider><MaterialRequestSettingsPage /></ToastProvider></MemoryRouter>);
    expect(screen.queryByText('Earliest request day')).not.toBeInTheDocument();
  });

  describe('#2687 printable delivery note settings', () => {
    it('a non-Admin does not see delivery note settings', () => {
      h.role = 'Engineer';
      render(<MemoryRouter><ToastProvider><MaterialRequestSettingsPage /></ToastProvider></MemoryRouter>);
      expect(screen.queryByTestId('delivery-note-settings-editor')).not.toBeInTheDocument();
    });

    it('AC-DNP-006 an Admin sees delivery note settings, with no on/off switch (on for everyone, #2746), and can save signature blocks', async () => {
      h.role = 'Admin';
      h.dnSettings = {
        data: { enabled: true, signatureBlocks: ['Dispatched by', 'Delivered by', 'Received by'] },
        isPending: false,
        isError: false,
        refetch: vi.fn(),
      };
      render(<MemoryRouter initialEntries={['/?section=delivery-note']}><ToastProvider><MaterialRequestSettingsPage /></ToastProvider></MemoryRouter>);

      expect(screen.getByTestId('delivery-note-settings-editor')).toBeInTheDocument();
      expect(screen.queryByRole('checkbox', { name: /Enable printable delivery note/i })).toBeNull();

      // Signature block inputs exist
      expect(screen.getByTestId('signature-block-input-0')).toBeInTheDocument();
      expect(screen.getByTestId('signature-block-input-1')).toBeInTheDocument();
      expect(screen.getByTestId('signature-block-input-2')).toBeInTheDocument();

      // Change a block, then save
      await userEvent.type(screen.getAllByRole('textbox', { name: /Signature block 3/i })[0], ' (site)');
      expect(screen.getByText('Changed')).toBeVisible();
      expect(h.setDeliveryNoteSettings).not.toHaveBeenCalled();
      const saveBtn = screen.getByRole('button', { name: 'Save' });
      await userEvent.click(saveBtn);

      expect(h.setDeliveryNoteSettings).toHaveBeenCalledWith({
        enabled: true,
        signatureBlocks: ['Dispatched by', 'Delivered by', 'Received by (site)'],
      });
    });
  });

  it('#3404 a stand-in who has left stays visible, marked inactive, and is never offered again', async () => {
    h.role = 'Admin';
    h.users = [
      { id: 'u1', full_name: 'Una', status: 'active' },
      { id: 'u2', full_name: 'Dua', status: 'active' },
      { id: 'u3', full_name: 'Tres Gone', status: 'disabled' },
    ];
    h.standIns = [{ id: 's1', delegatorId: 'u1', standInId: 'u3', startsOn: '2026-11-20', endsOn: '2026-11-22', revokedAt: null }];
    render(<MemoryRouter initialEntries={['/?section=stand-ins']}><ToastProvider><MaterialRequestSettingsPage /></ToastProvider></MemoryRouter>);
    const row = screen.getByTestId('stand-in-row');
    expect(row).toHaveTextContent('Tres Gone');
    expect(row).toHaveTextContent('Inactive');
    // Both people pickers offer only active colleagues.
    const standInField = screen.getByRole('combobox', { name: /^Stand-in/ });
    const offered = (await optionNames(standInField)).join(' | ');
    expect(offered).toContain('Dua');
    expect(offered).not.toContain('Tres Gone');
    const delegatorField = screen.getByRole('combobox', { name: /Person who is away/ });
    expect((await optionNames(delegatorField)).join(' | ')).not.toContain('Tres Gone');
    h.users = [
      { id: 'u1', full_name: 'Una', status: 'active' },
      { id: 'u2', full_name: 'Dua', status: 'active' },
    ];
    h.standIns = [{ id: 's1', delegatorId: 'u1', standInId: 'u2', startsOn: '2026-11-20', endsOn: '2026-11-22', revokedAt: null }];
  });

  it('marks staged request settings and clears the mark on Reset without writing', async () => {
    h.role = 'Admin';
    h.cutoff.mockReset().mockResolvedValue(undefined);
    render(<MemoryRouter initialEntries={['/?section=cutoff']}><ToastProvider><MaterialRequestSettingsPage /></ToastProvider></MemoryRouter>);
    await userEvent.type(screen.getByLabelText('Time'), '16:30');
    expect(screen.getByText('Changed')).toBeVisible();
    expect(h.cutoff).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.queryByText('Changed')).not.toBeInTheDocument();
    expect(h.cutoff).not.toHaveBeenCalled();
  });
});
