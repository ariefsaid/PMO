import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({ role: 'Engineer' }));
const ok = { isPending: false, isError: false, refetch: vi.fn() };
vi.mock('@/src/hooks/useMaterialRequests', () => ({
  useApprovalChain: () => ({ ...ok, data: [] }),
  useMaterialRequestCutoff: () => ({ ...ok, data: null }),
  useMaterialRequestMinLead: () => ({ data: 0, isError: false, refetch: () => {} }),
  useStandIns: () => ({ ...ok, data: [] }),
  useUsageInstalledSource: () => ({ data: 'site_reports', refetch: vi.fn() }),
  useDeliveryNoteSettings: () => ({ data: { enabled: false, signatureBlocks: ['Dispatched by', 'Delivered by', 'Received by'] } }),
  useMaterialRequestMutations: () => ({ setChain: { mutateAsync: vi.fn() }, setMinLead: { mutateAsync: () => Promise.resolve(), isPending: false }, setCutoff: { mutateAsync: vi.fn() }, setStandIn: { mutateAsync: vi.fn() }, revokeStandIn: { mutateAsync: vi.fn() }, setDeliveryNoteSettings: { mutateAsync: vi.fn() } }),
}));
vi.mock('@/src/hooks/useUsageThresholds', () => ({ useUsageThresholds: () => ({ thresholds: { pct1: null, pct2: null }, reload: vi.fn() }) }));
vi.mock('@/src/hooks/useProfileNames', () => ({ useProfileNames: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useUsers', () => ({ useUsers: () => ({ data: [] }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1', role: h.role } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.role }) }));
vi.mock('@/src/components/shell', () => ({ BackBar: () => null }));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => ({ data: false }), useModuleOn: () => true }));

import MaterialRequestSettingsPage from './MaterialRequestSettings';

describe('AC-MUT-010 usage warning settings are Admin-only', () => {
  it('a non-Admin does not see the threshold fields', () => {
    h.role = 'Engineer';
    render(<MemoryRouter><ToastProvider><MaterialRequestSettingsPage /></ToastProvider></MemoryRouter>);
    expect(screen.queryByRole('heading', { name: 'Usage warnings' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('First warning (% of plan)')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Installed material comes from')).not.toBeInTheDocument();
  });
  it('keeps edited thresholds when settings reload', async () => {
    h.role = 'Admin';
    const { rerender } = render(<MemoryRouter initialEntries={['/?section=usage-warnings']}><ToastProvider><MaterialRequestSettingsPage /></ToastProvider></MemoryRouter>);
    await userEvent.type(screen.getByLabelText('First warning (% of plan)'), '80');
    expect(screen.getByText('Changed')).toBeVisible();
    rerender(<MemoryRouter initialEntries={['/?section=usage-warnings']}><ToastProvider><MaterialRequestSettingsPage /></ToastProvider></MemoryRouter>);
    expect(screen.getByLabelText('First warning (% of plan)')).toHaveValue('80');
  });
  it('an Admin sees both fields and the save button', () => {
    h.role = 'Admin';
    render(<MemoryRouter initialEntries={['/?section=usage-warnings']}><ToastProvider><MaterialRequestSettingsPage /></ToastProvider></MemoryRouter>);
    expect(screen.getByRole('heading', { name: 'Usage warnings' })).toBeInTheDocument();
    expect(screen.getByLabelText('First warning (% of plan)')).toBeInTheDocument();
    expect(screen.getByLabelText('Second warning (% of plan)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
    expect(screen.getByLabelText('Installed material comes from')).toBeInTheDocument();
  });

  it('marks staged usage warning and installed source choices until Reset', async () => {
    h.role = 'Admin';
    render(<MemoryRouter><ToastProvider><MaterialRequestSettingsPage /></ToastProvider></MemoryRouter>);
    await userEvent.type(screen.getByLabelText('First warning (% of plan)'), '80');
    await userEvent.selectOptions(screen.getByLabelText('Installed material comes from'), 'stock_issues');
    expect(screen.getAllByText('Changed')).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.queryByText('Changed')).not.toBeInTheDocument();
    expect(screen.getByLabelText('First warning (% of plan)')).toHaveValue('');
    expect(screen.getByLabelText('Installed material comes from')).toHaveValue('site_reports');
  });
});
