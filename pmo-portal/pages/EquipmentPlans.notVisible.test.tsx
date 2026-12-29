/** #3845: a role that does not read every plan is never told that no plan exists. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { BahasaProvider } from '@/test/bahasa';

const h = vi.hoisted(() => ({ role: 'Engineer' as string, key: 'project_administrator' as string | null }));
const ok = { isPending: false, isError: false, refetch: vi.fn() };
const mutation = { mutateAsync: vi.fn(), isPending: false };
vi.mock('./equipment/EquipmentNavigation', () => ({ EquipmentNavigation: () => null }));
vi.mock('@/src/hooks/useEquipmentPlans', () => ({
  useEquipmentPlanSettings: () => ({ ...ok, data: { enabled: true, approvalStep: 'spend_approvers', allowSelfApproval: false } }),
  usePlanCategories: () => ({ ...ok, data: [] }),
  usePlansForMonth: () => ({ ...ok, data: [] }),
  useCanApprovePlan: () => ({ ...ok, data: false }),
  useEquipmentPlanApprovalRoute: () => ({ ...ok, data: undefined }),
  usePlanMutations: () => ({ save: mutation, submit: mutation, approve: mutation, reject: mutation, reopen: mutation }),
}));
vi.mock('@/src/hooks/useFkOptions', () => ({ useVendorOptions: () => ({ ...ok, data: [] }) }));
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: () => ({ ...ok, data: [{ id: 'p1', name: 'Plant upgrade', short_name: null, code: null }] }) }));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => ({ ...ok, data: [] }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrencyState: () => ({ currency: 'IDR', isResolved: true, isError: false }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1', role: h.role, built_in_role: h.key } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.role }) }));
vi.mock('@/src/components/shell', () => ({ BackBar: () => null }));
import EquipmentPlansPage from './EquipmentPlans';

const pick = async (locale: 'en' | 'id') => {
  render(<BahasaProvider locale={locale} namespaces={['equipmentPlans']}><MemoryRouter><ToastProvider><EquipmentPlansPage /></ToastProvider></MemoryRouter></BahasaProvider>);
  await userEvent.click(screen.getByLabelText(locale === 'en' ? 'Project' : 'Proyek'));
  await userEvent.click(await screen.findByText('Plant upgrade'));
};
beforeEach(() => { h.role = 'Engineer'; h.key = 'project_administrator'; });

describe('Monthly equipment plan with nothing to show (#3845)', () => {
  it.each([
    ['en', 'No plan is visible to you for this project and month. You see plans you made and plans of projects where you raised a purchase.', 'No plan for this project and month yet.'],
    ['id', 'Tidak ada rencana yang terlihat untuk Anda pada proyek dan bulan ini. Anda melihat rencana buatan Anda dan rencana proyek yang pengadaannya Anda ajukan.', 'Belum ada rencana untuk proyek dan bulan ini.'],
  ] as const)('a Project Administrator reads what the role sees, not that there is none (%s)', async (locale, text, none) => {
    await pick(locale);
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByText(none)).toBeNull();
  });

  it.each(['Admin', 'Executive', 'Finance', 'Project Manager'])('%s reads every plan, so the text stays as it was', async (role) => {
    h.role = role; h.key = null;
    await pick('en');
    expect(screen.getByText('No plan for this project and month yet.')).toBeInTheDocument();
    expect(screen.queryByText(/No plan is visible to you/)).toBeNull();
  });
});
