/** #2794: "View as" offers the built-in job roles. It only narrows what is shown, refuses writes, and never changes the real person. */
import { afterEach, describe, expect, it } from 'vitest';
import { act, renderHook, render, screen } from '@testing-library/react';
import React from 'react';
import { QueryClientProvider, useMutation } from '@tanstack/react-query';
import { ImpersonationProvider, useEffectiveRole, type DemoEligibility } from './impersonation';
import { ImpersonationBanner } from './ImpersonationBanner';
import { usePermission } from './usePermission';
import { useMenuPermission, VIEW_AS_JOB_ROLES } from './viewAsJobRoles';
import { BUILT_IN_ROLES, baseLevelOf } from './builtInRoles';
import { setOrgRoleNames } from '@/src/hooks/useOrgRoleNames';
import { queryClient } from '@/src/lib/queryClient';
import type { Role } from './AuthContext';

const wrap = (realRole: Role | null, demoEligibility: DemoEligibility = 'eligible') =>
  function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <ImpersonationProvider realRole={realRole} demoEligibility={demoEligibility}>{children}</ImpersonationProvider>
      </QueryClientProvider>
    );
  };

const mount = (realRole: Role | null, demoEligibility?: DemoEligibility) => {
  let calls = 0;
  const view = renderHook(() => ({
    roles: useEffectiveRole(),
    may: usePermission(),
    mayMenu: useMenuPermission(),
    save: useMutation({ mutationFn: async () => { calls += 1; return 'saved'; } }),
  }), { wrapper: wrap(realRole, demoEligibility) });
  return { ...view, calls: () => calls };
};

afterEach(() => { setOrgRoleNames({}); queryClient.clear(); });

describe('View as a job role (#2794)', () => {
  it('offers every built-in job role except the ones the full app cannot show', () => {
    const offered = VIEW_AS_JOB_ROLES.map((r) => r.key);
    const left = BUILT_IN_ROLES.map((r) => r.key).filter((key) => !offered.includes(key));
    // The administrator is the viewer's own level. The two field accounts use a different shell, read for the signed-in person.
    expect(left.sort()).toEqual(['administrator', 'field_user', 'foreman']);
  });

  it.each(VIEW_AS_JOB_ROLES.map((r) => [r.key, r.base] as const))('%s shows its base level %s and leaves the real role alone', (key, base) => {
    const { result } = mount('Admin');
    act(() => result.current.roles.viewAs(baseLevelOf(key), key));
    expect(result.current.roles).toMatchObject({ realRole: 'Admin', effectiveRole: base, effectiveJobRole: key });
  });

  it.each(['administrator', 'foreman', 'field_user', 'no_such_role'])('refuses to view as %s', (key) => {
    const { result } = mount('Admin');
    act(() => result.current.roles.viewAs(baseLevelOf(key), key));
    expect(result.current.roles).toMatchObject({ effectiveRole: 'Admin', effectiveJobRole: null });
  });

  it('refuses a job role paired with another access level', () => {
    const { result } = mount('Admin');
    act(() => result.current.roles.viewAs('Finance', 'storekeeper'));
    expect(result.current.roles).toMatchObject({ effectiveRole: 'Admin', effectiveJobRole: null });
  });

  it.each([['Finance', 'eligible'], ['Admin', 'ineligible'], ['Admin', 'pending'], [null, 'eligible']] as const)(
    'real role %s in an org that is %s cannot view as a job role', (realRole, eligibility) => {
      const { result } = mount(realRole, eligibility);
      act(() => result.current.roles.viewAs(baseLevelOf('storekeeper'), 'storekeeper'));
      expect(result.current.roles).toMatchObject({ effectiveRole: realRole, effectiveJobRole: null });
    });

  it('choosing an access level, or returning, ends the job role', () => {
    const { result } = mount('Admin');
    act(() => result.current.roles.viewAs(baseLevelOf('storekeeper'), 'storekeeper'));
    act(() => result.current.roles.viewAs('Finance'));
    expect(result.current.roles).toMatchObject({ effectiveRole: 'Finance', effectiveJobRole: null });
    act(() => result.current.roles.viewAs(baseLevelOf('storekeeper'), 'storekeeper'));
    act(() => result.current.roles.viewAs(null));
    expect(result.current.roles).toMatchObject({ effectiveRole: 'Admin', effectiveJobRole: null });
  });

  it('offers no write while a job role is viewed, and keeps the real reads', () => {
    const { result } = mount('Admin');
    expect(result.current.may('create', 'project')).toBe(true);
    act(() => result.current.roles.viewAs(baseLevelOf('project_manager'), 'project_manager'));
    expect(result.current.may('create', 'project')).toBe(false);
    expect(result.current.may('delete', 'project')).toBe(false);
    expect(result.current.may('view', 'financialStatements')).toBe(true);
    act(() => result.current.roles.viewAs(null));
    expect(result.current.may('create', 'project')).toBe(true);
  });

  it('refuses a save that a screen still offers, before it is sent, and allows it again afterwards', async () => {
    const { result, calls } = mount('Admin');
    act(() => result.current.roles.viewAs(baseLevelOf('finance_manager'), 'finance_manager'));
    await act(async () => { await expect(result.current.save.mutateAsync()).rejects.toMatchObject({ code: '42501' }); });
    expect(calls()).toBe(0);
    act(() => result.current.roles.viewAs(null));
    await act(async () => { await expect(result.current.save.mutateAsync()).resolves.toBe('saved'); });
    expect(calls()).toBe(1);
  });

  it('leaving the signed-in shell lifts the refusal', async () => {
    const first = mount('Admin');
    act(() => first.result.current.roles.viewAs(baseLevelOf('finance_manager'), 'finance_manager'));
    first.unmount();
    const { result } = mount('Finance');
    await act(async () => { await expect(result.current.save.mutateAsync()).resolves.toBe('saved'); });
  });

  it('the menu asks the job role too, and never offers more than the real person has', () => {
    const { result } = mount('Admin');
    expect(result.current.mayMenu('view', 'finance')).toBe(true);
    act(() => result.current.roles.viewAs(baseLevelOf('billing_officer'), 'billing_officer'));
    expect(result.current.mayMenu('view', 'finance')).toBe(false);
    act(() => result.current.roles.viewAs(baseLevelOf('finance_manager'), 'finance_manager'));
    expect(result.current.mayMenu('view', 'finance')).toBe(true);
  });

  it('the banner names the job role with the organisation\'s own name', () => {
    setOrgRoleNames({ en: { storekeeper: 'Yard Lead' } });
    function Harness() {
      const { viewAs } = useEffectiveRole();
      return <><button onClick={() => viewAs('Engineer', 'storekeeper')}>go</button><ImpersonationBanner /></>;
    }
    render(<Harness />, { wrapper: wrap('Admin') });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    act(() => screen.getByText('go').click());
    expect(screen.getByRole('status')).toHaveTextContent('Viewing as Yard Lead.');
    expect(screen.getByRole('status')).toHaveTextContent('Admin');
  });
});
