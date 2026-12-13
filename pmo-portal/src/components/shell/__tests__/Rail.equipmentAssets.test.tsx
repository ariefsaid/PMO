/** #3269: Assets and Equipment are separate rail destinations; only the one the person is on is current. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { Rail } from '../Rail';
import { RailDrawerContext } from '../railDrawerContext';
import { AuthContext, type AuthContextValue } from '@/src/auth/AuthContext';

vi.mock('@/src/hooks/useWaitingForYou', () => ({ useApprovalsEntryOffered: () => true }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ effectiveRole: 'Project Manager', realRole: 'Project Manager' }) }));
vi.mock('@/src/hooks/useOrgFeatures', () => ({ useOrgFeatures: () => ({ data: {} }) }));
vi.mock('@/src/hooks/useUserViews', () => ({ useUserViews: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useTimesheetApproval', () => ({ useHasTimesheetApprovalWork: () => ({ data: false }) }));
vi.mock('@/src/hooks/useSafetyDays', () => ({ useSafetyMenuOn: () => false }));
vi.mock('../ApprovalsNavCount', () => ({ ApprovalsNavCount: () => null }));
vi.mock('@/src/hooks/useOverdueInvoiceCount', () => ({ useOverdueInvoiceCount: () => ({ isPending: true }) }));
vi.mock('@/src/auth/useIsOperator', () => ({ useIsOperator: () => false }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true, useBuiltInRoleKey: () => 'project_manager' }));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => false }));

const current = (path: string): string[] => {
  localStorage.clear();
  const auth = { currentUser: { id: 'me', org_id: 'org-1', built_in_role: 'project_manager' } } as unknown as AuthContextValue;
  const { container, unmount } = render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={[path]}><RailDrawerContext.Provider value><Rail /></RailDrawerContext.Provider></MemoryRouter>
    </AuthContext.Provider>,
  );
  const hrefs = [...container.querySelectorAll('a[aria-current="page"]')].map((a) => a.getAttribute('href') as string);
  unmount();
  return hrefs;
};

beforeEach(() => localStorage.clear());

describe('#3269 equipment rail ownership', () => {
  it.each(['/equipment/assets', '/equipment/assets/a1'])('only Assets is current on %s', (path) => {
    expect(current(path)).toEqual(['/equipment/assets']);
  });
  it.each(['/equipment', '/equipment?view=hours', '/equipment/availability'])('only Equipment is current on %s', (path) => {
    expect(current(path)).toEqual(['/equipment']);
  });
  it('selects HR Expiring documents for the equipment expiring redirect', () => {
    expect(current('/equipment/expiring')).toEqual(['/expiring-documents']);
  });
});
