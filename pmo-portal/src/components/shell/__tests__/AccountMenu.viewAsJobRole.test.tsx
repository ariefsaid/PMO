/** #2794: the "View as role" picker lists the built-in job roles after the four access levels, and the menu follows the chosen one. */
import { afterEach, describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import i18n from 'i18next';
import { ImpersonationProvider, useEffectiveRole } from '@/src/auth/impersonation';
import { AuthContext, type AuthContextValue } from '@/src/auth/AuthContext';
import { VIEW_AS_JOB_ROLES } from '@/src/auth/viewAsJobRoles';
import { setOrgRoleNames } from '@/src/hooks/useOrgRoleNames';

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-1', full_name: 'Pat Doe', org_id: 'org-1' }, signOut: vi.fn() }),
}));
vi.mock('@/src/hooks/useTheme', () => ({ useTheme: () => ({ theme: 'light', setTheme: vi.fn() }) }));
vi.mock('@/src/hooks/useOrgFeatures', () => ({ useOrgFeatures: () => ({ data: { crm: true, procurement: true, stock: true, sales_pipeline: true, incidents: true, timesheets: true, revenue: true } }) }));
vi.mock('@/src/hooks/useWaitingForYou', () => ({ useApprovalsEntryOffered: () => true }));
vi.mock('@/src/hooks/useUserViews', () => ({ useUserViews: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useSafetyMenuOn', () => ({ useSafetyMenuOn: () => false }));
vi.mock('@/src/hooks/useOverdueInvoiceCount', () => ({ useOverdueInvoiceCount: () => ({ isPending: true }) }));
vi.mock('@/src/auth/useIsOperator', () => ({ useIsOperator: () => false }));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => false }));
vi.mock('../ApprovalsNavCount', () => ({ ApprovalsNavCount: () => null }));

import { DeferredAccountMenu } from '../DeferredAccountMenu';
import { Rail } from '../Rail';

const Shown = () => { const r = useEffectiveRole(); return <p data-testid="shown">{`${r.effectiveRole}/${r.effectiveJobRole ?? '-'}/${r.realRole}`}</p>; };
const auth = { currentUser: { id: 'u-1', org_id: 'org-1', built_in_role: 'administrator' }, role: 'Admin' } as unknown as AuthContextValue;

async function open(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: /account menu/i }));
  return screen.findByRole('menu');
}
function mount(rail = false) {
  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter>
        <ImpersonationProvider realRole="Admin" demoEligibility="eligible">
          <Shown />
          {rail ? <Rail /> : <DeferredAccountMenu />}
        </ImpersonationProvider>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
  return userEvent.setup();
}
const links = () => within(screen.getByRole('navigation', { name: 'Primary navigation' })).getAllByRole('link').map((a) => a.getAttribute('href'));

afterEach(async () => { setOrgRoleNames({}); await i18n.changeLanguage('en'); });

describe('View as role: job roles (#2794)', () => {
  it('lists the job roles in their own group and keeps the four access levels', async () => {
    const user = mount();
    const menu = await open(user);
    const group = within(menu).getByRole('group', { name: 'Job role' });
    expect(within(group).getAllByRole('menuitemradio')).toHaveLength(VIEW_AS_JOB_ROLES.length);
    const levels = within(within(menu).getByRole('group', { name: 'View as role' })).getAllByRole('menuitemradio');
    expect(levels.map((i) => i.textContent)).toEqual(['Executive', 'Project Manager', 'Finance', 'Engineer']);
  });

  it('views as the chosen job role, marks only it, and returns to Admin', async () => {
    setOrgRoleNames({ en: { storekeeper: 'Yard Lead' } });
    const user = mount();
    await user.click(within(await open(user)).getByRole('menuitemradio', { name: 'Yard Lead' }));
    expect(screen.getByTestId('shown')).toHaveTextContent('Engineer/storekeeper/Admin');
    const menu = await open(user);
    const checked = within(menu).getAllByRole('menuitemradio', { checked: true }).map((i) => i.textContent);
    expect(checked).toContain('Yard Lead');
    expect(checked).not.toContain('Engineer');
    await user.click(within(menu).getByRole('menuitem', { name: 'Return to Admin' }));
    expect(screen.getByTestId('shown')).toHaveTextContent('Admin/-/Admin');
  });

  it('names the job roles in Bahasa Indonesia', async () => {
    await i18n.changeLanguage('id');
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole('button', { name: /account menu|menu akun/i }));
    expect(within(await screen.findByRole('menu')).getByRole('menuitemradio', { name: 'Penjaga Gudang' })).toBeInTheDocument();
  });

  it('the menu puts a storekeeper\'s own places first and drops sales and finance', async () => {
    const user = mount(true);
    expect(links()).toContain('/sales');
    await user.click(within(await open(user)).getByRole('menuitemradio', { name: 'Storekeeper' }));
    const shown = links();
    expect(shown).not.toContain('/sales');
    expect(shown).not.toContain('/finance');
    expect(shown.indexOf('/stock')).toBeGreaterThan(-1);
    expect(shown.indexOf('/stock')).toBeLessThan(shown.indexOf('/work-orders'));
  });

  it('the menu gives an HR officer the people register that the job role holds', async () => {
    const user = mount(true);
    await user.click(within(await open(user)).getByRole('menuitemradio', { name: 'HR Officer' }));
    const administration = () => screen.getByRole('link', { name: 'Administration' }).getAttribute('href');
    expect(administration()).toBe('/administration/people');
    await user.click(within(await open(user)).getByRole('menuitemradio', { name: 'Storekeeper' }));
    expect(screen.queryByRole('link', { name: 'Administration' })).not.toBeInTheDocument();
  });
});
