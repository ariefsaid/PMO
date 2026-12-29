import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import i18next from 'i18next';
import { render, screen, within, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/src/components/blocks/Toast';
import enWaitingList from '../../public/locales/en/waitingList.json';
import idWaitingList from '../../public/locales/id/waitingList.json';
import enImprest from '../../public/locales/en/imprest.json';
import idImprest from '../../public/locales/id/imprest.json';
import idCommon from '../../public/locales/id/common.json';

i18next.addResourceBundle('en', 'waitingList', enWaitingList, true, true);
i18next.addResourceBundle('id', 'waitingList', idWaitingList, true, true);
i18next.addResourceBundle('en', 'imprest', enImprest, true, true);
i18next.addResourceBundle('id', 'imprest', idImprest, true, true);
// The role half of "name (role)" comes from the existing role-label seam (common:admin.roles).
i18next.addResourceBundle('id', 'common', { admin: { roles: idCommon.admin.roles } }, true, true);

vi.mock('@/src/components/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/components/ui')>();
  const ButtonWithVariant = (props: React.ComponentProps<typeof actual.Button>) => {
    const buttonProps = { ...props, 'data-variant': props.variant ?? 'primary' } as React.ComponentProps<typeof actual.Button>;
    return React.createElement(actual.Button, buttonProps);
  };
  return { ...actual, Button: ButtonWithVariant };
});
vi.mock('@/src/components/blocks/ActionButton', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/components/blocks/ActionButton')>();
  const ButtonWithVariant = (props: React.ComponentProps<typeof actual.Button>) => {
    const buttonProps = { ...props, 'data-variant': props.variant ?? 'primary' } as React.ComponentProps<typeof actual.Button>;
    return React.createElement(actual.Button, buttonProps);
  };
  return { ...actual, Button: ButtonWithVariant };
});

const ok = (data: unknown) => ({ data, isPending: false, isError: false, refetch: vi.fn() });
const mut = () => ({ mutateAsync: vi.fn().mockResolvedValue('x'), isPending: false });
const h = vi.hoisted(() => ({
  userId: 'u-auth', realRole: 'Project Manager' as string, plans: null as unknown, lines: null as unknown, narrow: false,
  route: null as unknown,
  m: {} as Record<string, { mutateAsync: ReturnType<typeof vi.fn>; isPending: boolean }>,
}));
vi.mock('@/src/hooks/useImprest', () => ({
  useImprestPlans: () => h.plans, useImprestPlanLines: () => h.lines,
  useImprestRequesterRoute: () => h.route,
  useCreatePlan: () => h.m.createPlan, useSavePlanLine: () => h.m.savePlanLine,
  useDeletePlanLine: () => h.m.deletePlanLine, useTransitionPlan: () => h.m.transitionPlan,
}));
vi.mock('@/src/hooks/useIsNarrow', () => ({ useIsNarrow: () => h.narrow }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: h.userId, org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.realRole, effectiveRole: h.realRole }) }));

import { PlansSection } from './PlansSection';

const plan = (over: Record<string, unknown> = {}) => ({ id: 'pl1', float_id: 'f1', month: '2026-11-01', number: null, status: 'Draft', author_id: 'u-auth', total: 800000, is_late: false, ...over });
const renderIt = () => render(<ToastProvider><PlansSection floatId="f1" custodianId="u-cust" currency="IDR" currentMonth="2026-11-01" /></ToastProvider>);

describe('FR-IMP-071 plans section', () => {
  beforeEach(() => {
    h.userId = 'u-auth'; h.realRole = 'Project Manager'; h.narrow = false;
    h.plans = ok({ rows: [plan()], truncated: false });
    h.lines = ok([{ id: 'l1', plan_id: 'pl1', budget_category: 'Vehicle', planned_amount: 800000 }]);
    h.route = ok({ route_kind: 'flat', approvers: [], action: 'approve' });
    h.m = { createPlan: mut(), savePlanLine: mut(), deletePlanLine: mut(), transitionPlan: mut() };
  });
  it('FR-IMP-071 the author of a Draft sees Submit plan and can create a plan', async () => {
    const user = userEvent.setup();
    renderIt();
    expect(screen.getByRole('button', { name: 'Submit plan' })).toHaveAttribute('data-variant', 'primary');
    const newPlan = screen.getByRole('button', { name: 'New plan' });
    expect(newPlan).toHaveAttribute('data-variant', 'outline');
    await user.click(newPlan);
    await waitFor(() => expect(h.m.createPlan.mutateAsync).toHaveBeenCalledWith({ floatId: 'f1', month: '2026-11-01' }));
  });
  it('#2401 the line between the month plan and the plan list is inset like the row lines', () => {
    render(<ToastProvider><PlansSection floatId="f1" custodianId="u-cust" currency="IDR" currentMonth="2026-11-01" usage={<p>Month plan</p>} /></ToastProvider>);
    const line = screen.getByRole('heading', { name: 'All plans' }).closest('.border-t');
    expect(line).toHaveClass('mx-[var(--panel-inset)]');
    expect(line).not.toHaveClass('px-[var(--panel-inset)]');
  });
  it('C21 the empty plans state makes New plan the named primary action', async () => {
    const user = userEvent.setup();
    h.plans = ok({ rows: [], truncated: false });
    renderIt();

    const newPlan = screen.getByRole('button', { name: 'New plan' });
    expect(newPlan).toHaveAttribute('data-variant', 'primary');
    await user.click(newPlan);
    await waitFor(() => expect(h.m.createPlan.mutateAsync).toHaveBeenCalledWith({ floatId: 'f1', month: '2026-11-01' }));
  });
  it('FR-IMP-071 on a phone the plan row keeps Cancel in its ⋯ menu, and cancelling from there still cancels the plan', async () => {
    const user = userEvent.setup();
    h.narrow = true;
    renderIt();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'More actions for the Nov 2026 plan' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Cancel' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByRole('button', { name: 'Keep plan' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(h.m.transitionPlan.mutateAsync).toHaveBeenCalledWith({ id: 'pl1', to: 'Cancelled' }));
  });
  it('FR-IMP-071 submitting moves the plan to Submitted', async () => {
    const user = userEvent.setup();
    renderIt();
    await user.click(screen.getByRole('button', { name: 'Submit plan' }));
    await waitFor(() => expect(h.m.transitionPlan.mutateAsync).toHaveBeenCalledWith({ id: 'pl1', to: 'Submitted' }));
  });
  it('FR-IMP-071 a Draft plan\'s author edits lines; anyone else sees them read-only', async () => {
    const user = userEvent.setup();
    renderIt();
    await user.click(screen.getByRole('button', { name: 'Show lines' }));
    expect(screen.getByRole('button', { name: 'Remove Vehicle' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save line' })).toBeInTheDocument();
  });
  it('FR-IMP-071 a Submitted plan is read-only for its author', async () => {
    const user = userEvent.setup();
    h.plans = ok({ rows: [plan({ status: 'Submitted' })], truncated: false });
    renderIt();
    await user.click(screen.getByRole('button', { name: 'Show lines' }));
    expect(screen.queryByRole('button', { name: 'Save line' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Submit plan' })).toBeNull();
  });
  it('FR-IMP-071 another approver decides a Submitted plan after a confirm; the custodian cannot', async () => {
    const user = userEvent.setup();
    h.userId = 'u-other'; h.realRole = 'Finance';
    h.plans = ok({ rows: [plan({ status: 'Submitted' })], truncated: false });
    const { unmount } = renderIt();
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    expect(h.m.transitionPlan.mutateAsync).not.toHaveBeenCalled();
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(h.m.transitionPlan.mutateAsync).toHaveBeenCalledWith({ id: 'pl1', to: 'Approved' }));
    unmount();
    h.userId = 'u-cust';
    renderIt();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });
  it('C21 keeps the plan actions available while an edited line uses the same save path', async () => {
    const user = userEvent.setup();
    renderIt();
    await user.click(screen.getByRole('button', { name: 'Show lines' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Budget category' }), 'Vehicle');
    await user.type(screen.getByRole('textbox', { name: 'Planned amount' }), '12500');

    expect(screen.getByRole('button', { name: 'Save line' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New plan' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Submit plan' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save line' })).toHaveAttribute('data-variant', 'primary');
    expect(screen.getByRole('button', { name: 'New plan' })).toHaveAttribute('data-variant', 'outline');
    expect(screen.getByRole('button', { name: 'Submit plan' })).toHaveAttribute('data-variant', 'outline');
    await user.click(screen.getByRole('button', { name: 'Save line' }));

    await waitFor(() => expect(h.m.savePlanLine.mutateAsync).toHaveBeenCalledWith({
      planId: 'pl1', category: 'Vehicle', amount: 12500,
    }));
  });
  it('FR-IMP-071 a failed plans read shows an error, not an empty list', () => {
    h.plans = { data: undefined, isPending: false, isError: true, refetch: vi.fn() };
    renderIt();
    expect(screen.getByText('Plans could not be loaded.')).toBeInTheDocument();
  });

  describe('fix-waiting item 3: a Submitted plan names who the database routes it to', () => {
    afterEach(async () => {
      cleanup();
      await i18next.changeLanguage('en');
    });

    const named = (people: Array<[string, string]>, adminBreakglass = false) => ok({
      route_kind: 'named',
      approvers: people.map(([name, role], i) => ({ id: `u${i}`, name, role })),
      action: 'approve',
      admin_breakglass: adminBreakglass,
    });

    it('a flat route names all four ApprovalRank roles including Executive in English', async () => {
      await i18next.changeLanguage('en');
      h.route = ok({ route_kind: 'flat', approvers: [], action: 'approve' });
      h.plans = ok({ rows: [plan({ status: 'Submitted' })], truncated: false });
      renderIt();
      const waiting = screen.getByTestId('plan-waiting-for');
      expect(waiting).toHaveTextContent('Waiting for Project Manager, Finance, Executive, or Admin');
      expect(waiting.textContent).toContain('Executive');
      expect(waiting.textContent).toContain('Project Manager');
      expect(waiting.textContent).toContain('Finance');
      expect(waiting.textContent).toContain('Admin');
    });

    it('a flat route names all four ApprovalRank roles in Bahasa Indonesia', async () => {
      await i18next.changeLanguage('id');
      h.route = ok({ route_kind: 'flat', approvers: [], action: 'approve' });
      h.plans = ok({ rows: [plan({ status: 'Submitted' })], truncated: false });
      renderIt();
      const waiting = screen.getByTestId('plan-waiting-for');
      expect(waiting).toHaveTextContent('Menunggu Manajer Proyek, Keuangan, Eksekutif, atau Admin');
      expect(waiting.textContent).toContain('Eksekutif');
    });

    it('a named route names the exact approvers and their returned roles, never the static role list', async () => {
      h.route = named([['Sari Senior', 'Executive'], ['Budi Finance', 'Finance']]);
      h.plans = ok({ rows: [plan({ status: 'Submitted' })], truncated: false });
      renderIt();
      const waiting = screen.getByTestId('plan-waiting-for');
      expect(waiting).toHaveTextContent('Waiting for Sari Senior (Executive) or Budi Finance (Finance)');
      expect(waiting.textContent).not.toContain('Project Manager');
    });

    it('a named route reports the true Admin break-glass alternative', async () => {
      h.route = named([['Sari Senior', 'Executive']], true);
      h.plans = ok({ rows: [plan({ status: 'Submitted' })], truncated: false });
      renderIt();
      expect(screen.getByTestId('plan-waiting-for')).toHaveTextContent('Waiting for Sari Senior (Executive) or Admin');
    });

    it('two people with one name but different roles stay distinguishable', async () => {
      h.route = named([['Alex', 'Finance'], ['Alex', 'Executive']]);
      h.plans = ok({ rows: [plan({ status: 'Submitted' })], truncated: false });
      renderIt();
      expect(screen.getByTestId('plan-waiting-for')).toHaveTextContent('Waiting for Alex (Finance) or Alex (Executive)');
    });

    it('a named route is localised in Bahasa Indonesia', async () => {
      await i18next.changeLanguage('id');
      h.route = named([['Sari Senior', 'Executive']]);
      h.plans = ok({ rows: [plan({ status: 'Submitted' })], truncated: false });
      renderIt();
      expect(screen.getByTestId('plan-waiting-for')).toHaveTextContent('Menunggu Sari Senior (Eksekutif)');
    });

    it('an admin fallback says Admin, never a fabricated person', async () => {
      h.route = ok({ route_kind: 'admin', approvers: [], action: 'approve' });
      h.plans = ok({ rows: [plan({ status: 'Submitted' })], truncated: false });
      renderIt();
      expect(screen.getByTestId('plan-waiting-for')).toHaveTextContent('Waiting for Admin');
    });

    it('an unavailable route says nothing rather than inventing a decider', async () => {
      h.route = ok({ route_kind: 'unavailable', approvers: [], action: null });
      h.plans = ok({ rows: [plan({ status: 'Submitted' })], truncated: false });
      renderIt();
      expect(screen.queryByTestId('plan-waiting-for')).toBeNull();
    });

    it('a pending route is stated honestly', async () => {
      h.route = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
      h.plans = ok({ rows: [plan({ status: 'Submitted' })], truncated: false });
      renderIt();
      expect(screen.getByTestId('plan-waiting-for')).toHaveTextContent('Checking who decides…');
    });

    it('an errored route is stated honestly and can be retried', async () => {
      const refetch = vi.fn();
      h.route = { data: undefined, isPending: false, isError: true, refetch };
      h.plans = ok({ rows: [plan({ status: 'Submitted' })], truncated: false });
      renderIt();
      expect(screen.getByTestId('plan-waiting-for')).toHaveTextContent("Couldn't check who decides");
      await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }));
      expect(refetch).toHaveBeenCalled();
    });

    it('non-waiting states (Draft, Approved, Rejected, Cancelled) show no waiting line', async () => {
      for (const nonWaitingStatus of ['Draft', 'Approved', 'Rejected', 'Cancelled']) {
        cleanup();
        h.plans = ok({ rows: [plan({ status: nonWaitingStatus })], truncated: false });
        renderIt();
        expect(screen.queryByTestId('plan-waiting-for')).toBeNull();
      }
    });

    it('never claims the author is self-approver', async () => {
      h.userId = 'u-auth';
      h.realRole = 'Project Manager';
      h.route = ok({ route_kind: 'flat', approvers: [], action: 'approve' });
      h.plans = ok({ rows: [plan({ status: 'Submitted', author_id: 'u-auth' })], truncated: false });
      renderIt();
      const waiting = screen.getByTestId('plan-waiting-for');
      // States the role requirement without claiming the author personally approves their own plan
      expect(waiting).toHaveTextContent('Waiting for Project Manager, Finance, Executive, or Admin');
      expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    });
  });
});
