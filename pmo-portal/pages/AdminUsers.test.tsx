import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { findToastAnnouncement } from '@/src/components/ui/__tests__/toastTestQueries';
import { AppError } from '@/src/lib/appError';
import i18next from 'i18next';
import { inviteUser } from '@/src/lib/db/adminUsers';
import { supabase } from '@/src/lib/supabase/client';
const userFormsModule = vi.hoisted(() => ({ loaded: false }));
vi.mock('./admin-users/UserForms', async (importOriginal) => {
  userFormsModule.loaded = true;
  return importOriginal<typeof import('./admin-users/UserForms')>();
});

// ── Repository-seam-backed hooks are mocked; the page is the unit under test. ──
const { listState, mutations, isOperatorState } = vi.hoisted(() => ({
  listState: {
    data: [] as unknown[],
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  mutations: {
    updateRole: { mutateAsync: vi.fn(), isPending: false },
    assignManager: { mutateAsync: vi.fn(), isPending: false },
    invite: { mutateAsync: vi.fn(), isPending: false },
    setStatus: { mutateAsync: vi.fn(), isPending: false },
  },
  isOperatorState: { value: false },
}));

vi.mock('@/src/hooks/useUsers', () => {
  type MockUser = { full_name: string; email: string; org_id: string; role: string; status: string };
  type MockState = { data?: readonly unknown[] | null; isPending?: boolean; isError?: boolean; refetch?: () => unknown };
  const directoryPage = (state: MockState, input: { pageSize?: number; page?: number; search?: string } = {}) => {
    const size = input.pageSize || 50;
    const pageNo = input.page || 1;
    const term = String(input.search || '').trim().toLowerCase();
    const all = (state.data || []) as MockUser[];
    const matched = term ? all.filter((u) => u.full_name.toLowerCase().includes(term) || u.email.toLowerCase().includes(term)) : all;
    return {
      data: { rows: matched.slice((pageNo - 1) * size, pageNo * size), total: matched.length },
      isPending: state.isPending, isError: state.isError, isFetching: false, refetch: state.refetch,
    };
  };
  const adminCounts = (state: MockState) => {
    const out: Record<string, number> = {};
    for (const u of (state.data || []) as MockUser[]) {
      if (out[u.org_id] === undefined) out[u.org_id] = 0;
      if (u.role === 'Admin' && u.status === 'active') out[u.org_id] += 1;
    }
    return { data: out, isPending: false, isError: false };
  };
  return {
    useUsers: () => listState,
    useUsersPage: (input: { page?: number; pageSize?: number; search?: string }) => directoryPage(listState, input),
    useActiveAdminCounts: () => adminCounts(listState),
    useUserFocusPage: () => ({ data: null, isPending: false, isError: false }),
    useManagerChoices: () => listState,
    useUserMutations: () => mutations,
  };
});
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' }, role: 'Admin' }),
}));
vi.mock('@/src/auth/useIsOperator', () => ({ useIsOperator: () => isOperatorState.value }));
vi.mock('@/src/hooks/useUsage', () => ({
  useUsage: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useAgentRunStats: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));

// S6: the Credits + Features sections reach react-query + the repository seam directly.
vi.mock('@/src/hooks/useOrgFeatures', () => ({
  useOrgFeatures: () => ({ data: {} }),
}));
vi.mock('@/src/lib/repositories', () => ({
  repositories: {
    credits: { getOrgBalance: vi.fn().mockResolvedValue(0), grant: vi.fn().mockResolvedValue(undefined) },
    orgFeature: { listOwn: vi.fn().mockResolvedValue({}), toggle: vi.fn().mockResolvedValue(undefined) },
  },
}));

// usePermission reads the REAL JWT role from the impersonation context.
let realRole: Role = 'Admin';
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole, effectiveRole: realRole }),
}));

import AdminUsers from './AdminUsers';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const seed = [
  { id: 'u1', full_name: 'Renata Halloway', email: 'renata@meridian.example', role: 'Admin', manager_id: null, org_id: 'org-1', status: 'active' },
  { id: 'u2', full_name: 'Desmond Achebe', email: 'desmond@meridian.example', role: 'Project Manager', manager_id: 'u1', org_id: 'org-1', status: 'active' },
  { id: 'u3', full_name: 'Priya Venkatesh', email: 'priya@meridian.example', role: 'Executive', manager_id: 'u1', org_id: 'org-1', status: 'active' },
  { id: 'u4', full_name: 'Tobias Lindqvist', email: 'tobias@meridian.example', role: 'Finance', manager_id: 'u1', org_id: 'org-1', status: 'active' },
];

const renderPage = (role: Role = 'Admin') => {
  realRole = role;
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <MemoryRouter>
          <AdminUsers />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  listState.data = seed;
  listState.isPending = false;
  listState.isError = false;
  listState.refetch.mockClear();
  Object.values(mutations).forEach((m) => {
    m.mutateAsync.mockReset();
    m.mutateAsync.mockResolvedValue(undefined);
    m.isPending = false;
  });
  realRole = 'Admin';
  isOperatorState.value = false;
});

describe('Admin Users — directory (AC-AU-001)', () => {
  it('opens the directory without loading the edit and invite forms', () => {
    renderPage();
    expect(screen.getAllByText('Renata Halloway').length).toBeGreaterThan(0);
    expect(userFormsModule.loaded).toBe(false);
  });
  it('AC-AU-001: renders each user with name, email and role', () => {
    renderPage();
    // Renata is both a user row and (as u1) the manager of three others, so her name
    // appears multiple times by design — assert on the email (unique to the user row).
    expect(screen.getByText('renata@meridian.example')).toBeInTheDocument();
    expect(screen.getByText('desmond@meridian.example')).toBeInTheDocument();
    // role pills rendered
    expect(screen.getAllByText('Admin').length).toBeGreaterThan(0);
    expect(screen.getByText('Project Manager')).toBeInTheDocument();
  });

  it('AC-AU-001: each access level and the Active status wear their own colour', () => {
    renderPage();
    expect(screen.getByText('Project Manager')).toHaveClass('text-hl-badge-positive-ink');
    expect(screen.getByText('Executive')).toHaveClass('text-hl-badge-info-ink');
    expect(screen.getAllByText('Admin')[0]).toHaveClass('text-hl-badge-danger-ink');
    expect(screen.getAllByText('Active').some((el) => el.classList.contains('text-hl-badge-positive-ink'))).toBe(true);
  });

  it('AC-AU-001: resolves manager_id to the manager full name', () => {
    renderPage();
    // Desmond's manager (u1) resolves to Renata's name
    const row = screen.getByText('Desmond Achebe').closest('tr')!;
    expect(within(row).getByText('Renata Halloway')).toBeInTheDocument();
  });

  it('AC-AU-001: search filters by name or email', async () => {
    renderPage();
    await userEvent.type(screen.getByLabelText(/Search users/i), 'tobias');
    // The search is issued to the server after a short pause (one request per term, not per
    // keystroke), so the narrowed directory arrives asynchronously.
    await waitFor(() => expect(screen.queryByText('renata@meridian.example')).not.toBeInTheDocument());
    expect(screen.queryByText('desmond@meridian.example')).not.toBeInTheDocument();
    expect(screen.getByText('tobias@meridian.example')).toBeInTheDocument();
    // exactly one data row after filtering
    expect(screen.getAllByRole('row').filter((r) => within(r).queryByText(/@meridian/))).toHaveLength(1);
  });

  it('AC-AU-001: loading skeleton while pending', () => {
    listState.isPending = true;
    renderPage();
    // The directory list renders a loading skeleton. (S6 also mounts Credits/Features
    // sections which render their own loading skeletons while their queries pend — so
    // at least one liststate-loading region is present.)
    expect(screen.getAllByTestId('liststate-loading').length).toBeGreaterThanOrEqual(1);
  });

  it('AC-AU-001: error state with retry', async () => {
    listState.isError = true;
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: /Retry/i }));
    expect(listState.refetch).toHaveBeenCalled();
  });

  it('AC-AU-001: empty state when no users', () => {
    listState.data = [];
    renderPage('Admin');
    expect(screen.getByText(/No users/i)).toBeInTheDocument();
  });
});

describe('Admin Users — RBAC affordance gating (AC-AU-002)', () => {
  it('AC-AU-002: Admin sees row Edit role + Change manager + Disable (FR-INV-006)', async () => {
    renderPage('Admin');
    await userEvent.click(
      within(screen.getByText('Desmond Achebe').closest('tr')!).getByRole('button', { name: /Row actions/i }),
    );
    expect(screen.getByRole('menuitem', { name: /Edit access level/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Change manager/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Disable/i })).toBeInTheDocument();
  });

  // FR-INV-006: the interim "Copy invite instructions" clipboard workaround (T26) is replaced
  // by a real "Invite user" affordance wired to the admin-invite-user edge fn (ops-admin-surface S4).
  it('FR-INV-006: the old permanently-disabled "New user" dead-end is GONE — replaced by a live "Invite user" affordance', () => {
    renderPage('Admin');
    expect(screen.queryByRole('button', { name: /New user \(user invites arrive soon\)/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Copy invite/i })).not.toBeInTheDocument();
    const affordance = screen.getByRole('button', { name: /invite user/i });
    expect(affordance).not.toBeDisabled();
  });

  it('FR-INV-006: "Invite user" is only shown to Admin (not Exec read-only)', () => {
    renderPage('Executive');
    expect(screen.queryByRole('button', { name: /invite user/i })).not.toBeInTheDocument();
  });

  it('AC-AU-002: Executive gets a read-only directory — no Invite user, no row actions, a read-only notice', () => {
    renderPage('Executive');
    expect(screen.queryByRole('button', { name: /invite user/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Row actions/i })).not.toBeInTheDocument();
    // Exec can still SEE the directory
    expect(screen.getByText('renata@meridian.example')).toBeInTheDocument();
    // a read-only explanation, not a wall of disabled controls
    expect(screen.getByText(/an Admin adds, edits or disables users/i)).toBeInTheDocument();
  });

  it('AC-AU-002: a non-admin, non-exec role (Engineer) reaching the route sees an Admin-only gate, not the directory', () => {
    renderPage('Engineer');
    // the directory rows are NOT rendered (no user emails)
    expect(screen.queryByText('renata@meridian.example')).not.toBeInTheDocument();
    // an Admin-only gate is shown
    expect(screen.getByText(/Admin-only area/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /New user/i })).not.toBeInTheDocument();
  });

  it('AC-OPR-003: a platform Operator with an Engineer organization role can use the Users directory', () => {
    isOperatorState.value = true;
    renderPage('Engineer');

    expect(screen.getByText('renata@meridian.example')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /invite user/i })).toBeEnabled();
    expect(screen.queryByText(/Admin-only area/i)).not.toBeInTheDocument();
  });
});

describe('Admin Users — edit role (AC-AU-003)', () => {
  it('AC-AU-003: Edit role opens a focused modal; a high-impact role change routes through a confirm before the mutation', async () => {
    renderPage('Admin');
    await userEvent.click(
      within(screen.getByText('Desmond Achebe').closest('tr')!).getByRole('button', { name: /Row actions/i }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: /Edit access level/i }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toBeInTheDocument();
    // change role PM -> Executive and submit
    await userEvent.selectOptions(within(dialog).getByLabelText(/Access level/i), 'Executive');
    await userEvent.click(within(dialog).getByRole('button', { name: /Save access level/i }));
    // High-impact: a confirm appears FIRST; the mutation has NOT fired yet.
    expect(mutations.updateRole.mutateAsync).not.toHaveBeenCalled();
    expect(screen.getByText(/Change Desmond Achebe's role to Executive\?/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Change role/i }));
    await waitFor(() =>
      expect(mutations.updateRole.mutateAsync).toHaveBeenCalledWith({ id: 'u2', role: 'Executive' }),
    );
  });

  it('AC-AU-003: a role change rejected by RLS (42501) surfaces a classified warning toast', async () => {
    mutations.updateRole.mutateAsync.mockRejectedValue(new AppError('row violates RLS', '42501'));
    renderPage('Admin');
    await userEvent.click(
      within(screen.getByText('Desmond Achebe').closest('tr')!).getByRole('button', { name: /Row actions/i }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: /Edit access level/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.selectOptions(within(dialog).getByLabelText(/Access level/i), 'Admin');
    await userEvent.click(within(dialog).getByRole('button', { name: /Save access level/i }));
    await userEvent.click(screen.getByRole('button', { name: /Change role/i }));
    const toast = await findToastAnnouncement('alert', /don't have permission/i);
    expect(toast).toHaveTextContent(/don't have permission/i);
  });
});

describe('Admin Users — assign manager (AC-AU-004)', () => {
  it('AC-AU-004: Change manager opens a modal whose manager picker excludes the user themselves', async () => {
    renderPage('Admin');
    await userEvent.click(
      within(screen.getByText('Desmond Achebe').closest('tr')!).getByRole('button', { name: /Row actions/i }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: /Change manager/i }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toBeInTheDocument();
    // open the manager combobox
    await userEvent.click(within(dialog).getByRole('combobox', { name: /Manager/i }));
    const listbox = await screen.findByRole('listbox');
    // the user being edited (Desmond) must not be selectable as their own manager
    expect(within(listbox).queryByText('Desmond Achebe')).not.toBeInTheDocument();
    expect(within(listbox).getByText('Renata Halloway')).toBeInTheDocument();
  });

  it('AC-AU-004: selecting a manager and saving submits the assignment', async () => {
    renderPage('Admin');
    await userEvent.click(
      within(screen.getByText('Tobias Lindqvist').closest('tr')!).getByRole('button', { name: /Row actions/i }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: /Change manager/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('combobox', { name: /Manager/i }));
    const listbox = await screen.findByRole('listbox');
    await userEvent.click(within(listbox).getByText('Desmond Achebe'));
    await userEvent.click(within(dialog).getByRole('button', { name: /Save manager/i }));
    await waitFor(() =>
      expect(mutations.assignManager.mutateAsync).toHaveBeenCalledWith({ id: 'u4', managerId: 'u2' }),
    );
  });
});

describe('Admin Users — invite affordance (FR-INV-004/005/006)', () => {
  it('AC-AU-005 (superseded by FR-INV-004): "Invite user" opens the invite modal and submits via useUserMutations().invite', async () => {
    renderPage('Admin');
    await userEvent.click(screen.getByRole('button', { name: /invite user/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/full name/i), 'Nia Baru');
    await userEvent.type(within(dialog).getByLabelText(/email/i), 'new.person@example.com');
    await userEvent.selectOptions(within(dialog).getByLabelText(/access level/i), 'Finance');
    await userEvent.click(within(dialog).getByRole('button', { name: /invite user/i }));
    await waitFor(() =>
      expect(mutations.invite.mutateAsync).toHaveBeenCalledWith({
        fullName: 'Nia Baru',
        email: 'new.person@example.com',
        role: 'Finance',
        pOrgId: null,
        builtInRole: null,
      }),
    );
    // It does not call an unrelated mutation.
    expect(mutations.updateRole.mutateAsync).not.toHaveBeenCalled();
    expect(mutations.assignManager.mutateAsync).not.toHaveBeenCalled();
  });

  it('a duplicate-email rejection (DUPLICATE_EMAIL) surfaces a classified toast, not a generic one', async () => {
    mutations.invite.mutateAsync.mockRejectedValue(new AppError('conflict', 'DUPLICATE_EMAIL'));
    renderPage('Admin');
    await userEvent.click(screen.getByRole('button', { name: /invite user/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/full name/i), 'Nia Baru');
    await userEvent.type(within(dialog).getByLabelText(/email/i), 'existing@example.com');
    await userEvent.click(within(dialog).getByRole('button', { name: /invite user/i }));
    const toast = await findToastAnnouncement('alert', /already in your workspace/i);
    expect(toast).toHaveTextContent(/already in your workspace/i);
  });

  it('fix1122 defect 2: an invitation whose outcome the transport lost says it cannot be confirmed, never the transport text, and keeps what was typed', async () => {
    mutations.invite.mutateAsync.mockRejectedValue(new AppError('Edge Function returned a non-2xx status code'));
    renderPage('Admin');
    await userEvent.click(screen.getByRole('button', { name: /invite user/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/full name/i), 'Nia Baru');
    await userEvent.type(within(dialog).getByLabelText(/email/i), 'someone@example.com');
    await userEvent.click(within(dialog).getByRole('button', { name: /invite user/i }));
    const toast = await findToastAnnouncement('alert', /could not confirm the invitation/i);
    expect(toast).toHaveTextContent(/could not confirm whether the invitation email went out/i);
    // The safe next action is offered: a retry is idempotent — a repeat whose invite already
    // landed answers already_invited instead of sending a second email.
    expect(toast).toHaveTextContent(/invite the same person again/i);
    expect(toast).toHaveTextContent(/already invited/i);
    // No false certainty: an unconfirmed outcome may not claim the invite was not sent.
    expect(toast).not.toHaveTextContent(/invitation was not sent/i);
    expect(toast).not.toHaveTextContent(/nothing was saved/i);
    expect(screen.queryByText(/non-2xx/i)).toBeNull();
    expect(within(screen.getByRole('dialog')).getByLabelText(/email/i)).toHaveValue('someone@example.com');
  });

  it('fix1122 defect 2: PROFILE_CREATE_FAILED — emitted after the auth invite went out — says the email was sent and the setup is incomplete, never "not sent"', async () => {
    // admin-invite-user issues the auth invite BEFORE inserting the profile; on a profile failure
    // it returns { error: 'PROFILE_CREATE_FAILED' } (its own test: "A failed profile write retains
    // the pending account"). inviteUser's adapter decodes that body into an AppError carrying the
    // emitted code, which is exactly the rejection this test binds through that boundary.
    mutations.invite.mutateAsync.mockRejectedValue(new AppError('PROFILE_CREATE_FAILED', 'PROFILE_CREATE_FAILED'));
    renderPage('Admin');
    await userEvent.click(screen.getByRole('button', { name: /invite user/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/full name/i), 'Nia Baru');
    await userEvent.type(within(dialog).getByLabelText(/email/i), 'pending@example.com');
    await userEvent.click(within(dialog).getByRole('button', { name: /invite user/i }));
    const toast = await findToastAnnouncement('alert', /invitation email sent, account setup incomplete/i);
    expect(toast).toHaveTextContent(/pending@example\.com/);
    expect(toast).toHaveTextContent(/member record was not created/i);
    // The repair per source: an unconfirmed invitee is re-invited, not refused, so inviting the
    // same address again is the safe operator action; escalation is named for a repeat failure.
    expect(toast).toHaveTextContent(/invite the same address again/i);
    expect(toast).toHaveTextContent(/tell your operator/i);
    expect(toast).not.toHaveTextContent(/PROFILE_CREATE_FAILED/);
    expect(toast).not.toHaveTextContent(/invitation was not sent/i);
    // The invitation is out; the dialog closes like the role-not-set case.
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('fix1122 defect 2: a server-named refusal the screen does not know still means the invite was not sent, so that copy stays', async () => {
    // INVITE_FAILED is emitted by admin-invite-user when authorization crashes — before any
    // invite email is issued — so "not sent" remains accurate for a typed unknown code.
    mutations.invite.mutateAsync.mockRejectedValue(new AppError('INVITE_FAILED', 'INVITE_FAILED'));
    renderPage('Admin');
    await userEvent.click(screen.getByRole('button', { name: /invite user/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/full name/i), 'Nia Baru');
    await userEvent.type(within(dialog).getByLabelText(/email/i), 'someone@example.com');
    await userEvent.click(within(dialog).getByRole('button', { name: /invite user/i }));
    const toast = await findToastAnnouncement('alert', /the invitation was not sent/i);
    expect(toast).toHaveTextContent(/nothing was saved/i);
    expect(toast).not.toHaveTextContent(/INVITE_FAILED/);
    expect(within(screen.getByRole('dialog')).getByLabelText(/email/i)).toHaveValue('someone@example.com');
  });

  it('an address that cannot be added (INVITE_NOT_ADDABLE) gets the one neutral message, not a generic failure', async () => {
    mutations.invite.mutateAsync.mockRejectedValue(new AppError('INVITE_NOT_ADDABLE', 'INVITE_NOT_ADDABLE'));
    renderPage('Admin');
    await userEvent.click(screen.getByRole('button', { name: /invite user/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/full name/i), 'Nia Baru');
    await userEvent.type(within(dialog).getByLabelText(/email/i), 'someone@example.com');
    await userEvent.click(within(dialog).getByRole('button', { name: /invite user/i }));
    const toast = await findToastAnnouncement('alert', /this address can't be invited/i);
    expect(toast).toHaveTextContent(/a different address/i);
    expect(toast).not.toHaveTextContent(/INVITE_NOT_ADDABLE/);
  });

  it.each([
    ['already_invited', /already invited/i, /no new email/i],
    ['resent', /invite sent again/i, /new link/i],
  ])('an identical repeat invite answered %s tells the admin what happened', async (outcome, headline, detail) => {
    mutations.invite.mutateAsync.mockResolvedValue(outcome);
    renderPage('Admin');
    await userEvent.click(screen.getByRole('button', { name: /invite user/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/full name/i), 'Nia Baru');
    await userEvent.type(within(dialog).getByLabelText(/email/i), 'someone@example.com');
    await userEvent.click(within(dialog).getByRole('button', { name: /invite user/i }));
    const toast = await findToastAnnouncement('status', headline);
    expect(toast).toHaveTextContent(detail);
  });

  it('a concurrent invite for the same address (INVITE_RETRY) says to try again, not a generic failure', async () => {
    mutations.invite.mutateAsync.mockRejectedValue(new AppError('INVITE_RETRY', 'INVITE_RETRY'));
    renderPage('Admin');
    await userEvent.click(screen.getByRole('button', { name: /invite user/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/full name/i), 'Nia Baru');
    await userEvent.type(within(dialog).getByLabelText(/email/i), 'someone@example.com');
    await userEvent.click(within(dialog).getByRole('button', { name: /invite user/i }));
    const toast = await findToastAnnouncement('alert', /already being invited/i);
    expect(toast).toHaveTextContent(/try again/i);
    expect(toast).not.toHaveTextContent(/INVITE_RETRY/);
  });

  it('AC-PLN-009: a seat-limit refusal (SEAT_LIMIT_REACHED) names the seats, not a generic failure', async () => {
    mutations.invite.mutateAsync.mockRejectedValue(
      new AppError('seat_limit_reached: the starter plan allows 10 seats', 'SEAT_LIMIT_REACHED'),
    );
    renderPage('Admin');
    await userEvent.click(screen.getByRole('button', { name: /invite user/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/full name/i), 'Nia Baru');
    await userEvent.type(within(dialog).getByLabelText(/email/i), 'one.more@example.com');
    await userEvent.click(within(dialog).getByRole('button', { name: /invite user/i }));
    const toast = await findToastAnnouncement('alert', /no seats left/i);
    expect(toast).toHaveTextContent(/no seats left/i);
    // The remedy is in the copy, and the raw backend sentence never reaches the toast.
    expect(toast).toHaveTextContent(/ask your operator to upgrade the plan/i);
    expect(toast).not.toHaveTextContent(/seat_limit_reached/);
  });

  it('AC-PLN-009: re-enabling a disabled user at the seat limit shows the localized seat remedy', async () => {
    listState.data = [
      ...seed,
      { id: 'u5', full_name: 'Disabled User', email: 'disabled@example.invalid', role: 'Finance', manager_id: 'u1', org_id: 'org-1', status: 'disabled' },
    ];
    mutations.setStatus.mutateAsync.mockRejectedValue(
      new AppError('seat_limit_reached: the starter plan allows 10 seats', 'PL001'),
    );
    renderPage();

    const row = screen.getByText('disabled@example.invalid').closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: /Row actions/i }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Re-enable/i }));

    const toast = await findToastAnnouncement('alert', /Your plan has no seats left/i);
    expect(mutations.setStatus.mutateAsync).toHaveBeenCalledWith({ id: 'u5', status: 'active', orgId: 'org-1' });
    expect(toast).toHaveTextContent(/ask your Operator to upgrade the plan/i);
    expect(toast).not.toHaveTextContent(/seat_limit_reached/);
  });
});

describe('Admin Users — invitation outcome copy exists in both real catalogs (fix1122 defect 2)', () => {
  const readInviteError = (lang: 'en' | 'id') =>
    (JSON.parse(readFileSync(join(process.cwd(), 'public/locales', lang, 'administration.json'), 'utf8')) as {
      admin: { users: { inviteError: Record<string, string> } };
    }).admin.users.inviteError;
  const catalogs = { en: readInviteError('en'), id: readInviteError('id') };

  it.each([
    ['en', catalogs.en, catalogs.id],
    ['id', catalogs.id, catalogs.en],
  ] as const)('the %s catalog carries the post-send and unconfirmed-outcome invite copy', (lang, node, other) => {
    // The post-send typed code the edge fn emits (PROFILE_CREATE_FAILED) has truthful copy: the
    // email went out, the member record did not, and the same address can be invited again.
    expect(node.profileCreateFailed).toBeTruthy();
    expect(node.profileCreateFailedDetail).toContain('{{email}}');
    expect(node.profileCreateFailedDetail).toMatch(/invite the same address|Undang kembali alamat/i);
    expect(node.profileCreateFailedDetail).not.toMatch(/PROFILE_CREATE_FAILED/);
    // The ambiguous transport failure says the outcome cannot be confirmed, in both languages.
    expect(node.unconfirmed).toBeTruthy();
    expect(node.unconfirmedDetail).toMatch(/not confirm|tidak dapat memastikan/i);
    // A real translation per language, not an English copy-paste.
    expect(node.profileCreateFailed).not.toBe(other.profileCreateFailed);
    expect(node.profileCreateFailedDetail).not.toBe(other.profileCreateFailedDetail);
    expect(node.unconfirmed).not.toBe(other.unconfirmed);
    // The known pre-send copies the screen already owns remain present.
    expect(node.notSent).toBeTruthy();
    expect(node.notSentDetail).toBeTruthy();
    expect(node.rateLimited).toBeTruthy();
    expect(node.roleNotSet).toBeTruthy();
    expect(node.roleNotSetDetail).toBeTruthy();
  });
});

describe('Admin Users — dialog error scoping (role confirm retry, no stale submit errors)', () => {
  it('a failed role confirm stays open so the staged change can be retried or cancelled', async () => {
    mutations.updateRole.mutateAsync.mockRejectedValue(new AppError('row violates RLS', '42501'));
    renderPage('Admin');
    await userEvent.click(
      within(screen.getByText('Desmond Achebe').closest('tr')!).getByRole('button', { name: /Row actions/i }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: /Edit access level/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.selectOptions(within(dialog).getByLabelText(/Access level/i), 'Executive');
    await userEvent.click(within(dialog).getByRole('button', { name: /Save access level/i }));
    await userEvent.click(screen.getByRole('button', { name: /Change role/i }));
    await findToastAnnouncement('alert', /don't have permission/i);
    // The confirmation itself survives the failure — the staged change is still on screen.
    expect(screen.getByText(/Change Desmond Achebe's role to Executive\?/i)).toBeInTheDocument();
  });

  it('a failed role confirm never leaks its error into a later role dialog for another user', async () => {
    mutations.updateRole.mutateAsync.mockRejectedValueOnce(new AppError('row violates RLS', '42501'));
    renderPage('Admin');
    await userEvent.click(
      within(screen.getByText('Desmond Achebe').closest('tr')!).getByRole('button', { name: /Row actions/i }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: /Edit access level/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.selectOptions(within(dialog).getByLabelText(/Access level/i), 'Executive');
    await userEvent.click(within(dialog).getByRole('button', { name: /Save access level/i }));
    await userEvent.click(screen.getByRole('button', { name: /Change role/i }));
    await findToastAnnouncement('alert', /don't have permission/i);
    await userEvent.click(screen.getByRole('button', { name: /Cancel/i }));
    // A NEW edit for a different user opens clean — no stale failure from Desmond's change.
    await userEvent.click(
      within(screen.getByText('Priya Venkatesh').closest('tr')!).getByRole('button', { name: /Row actions/i }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: /Edit access level/i }));
    const nextDialog = screen.getByRole('dialog');
    expect(within(nextDialog).queryByText(/don't have permission/i)).not.toBeInTheDocument();
  });

  it('a failed invite never leaks its error into a fresh invite dialog', async () => {
    mutations.invite.mutateAsync.mockRejectedValueOnce(new AppError('duplicate', 'DUPLICATE_EMAIL'));
    renderPage('Admin');
    await userEvent.click(screen.getByRole('button', { name: /Invite user/i }));
    await userEvent.type(screen.getByLabelText(/Full name/i), 'Renata Halloway');
    await userEvent.type(screen.getByLabelText(/Email/i), 'renata@meridian.example');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Invite user/i }));
    await findToastAnnouncement('alert', /already in your workspace/i);
    // The dirty form's Cancel routes through the discard confirm.
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Cancel/i }));
    await userEvent.click(screen.getByRole('button', { name: /Discard/i }));
    await userEvent.click(screen.getByRole('button', { name: /Invite user/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByText(/already in your workspace/i)).not.toBeInTheDocument();
  });
});

// #2984: the sentences of a failed invitation, read through the real `inviteUser`, in both languages.
describe('Admin Users — a failed invitation reads the same in English and Indonesian', () => {
  const NAMESPACES = ['administration', 'common'] as const;
  beforeEach(() => {
    for (const lang of ['en', 'id']) for (const ns of NAMESPACES) {
      i18next.addResourceBundle(lang, ns, JSON.parse(readFileSync(join(process.cwd(), 'public/locales', lang, `${ns}.json`), 'utf8')), true, true);
    }
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await act(async () => { await i18next.changeLanguage('en'); });
    for (const lang of ['en', 'id']) for (const ns of NAMESPACES) i18next.removeResourceBundle(lang, ns);
  });

  const refusedWith = (error: string) => ({
    data: null, error: { message: 'Edge Function returned a non-2xx status code', context: new Response(JSON.stringify({ error })) },
  });
  const timedOut = { data: null, error: { message: 'The request timed out', code: 'external-unreachable', context: undefined } };
  const sent = { data: { ok: true }, error: null };

  it.each([
    ['en', 'no answer', timedOut, 'Could not confirm the invitation'],
    ['id', 'no answer', timedOut, 'Tidak dapat memastikan undangan'],
    ['en', 'a duplicate address', refusedWith('DUPLICATE_EMAIL'), 'That person is already in your workspace.'],
    ['id', 'a duplicate address', refusedWith('DUPLICATE_EMAIL'), 'Orang tersebut sudah ada di organisasi Anda.'],
    ['en', 'a refusal the screen does not name', refusedWith('INVITE_ISSUE_FAILED'), 'The invitation was not sent'],
    ['id', 'a refusal the screen does not name', refusedWith('INVITE_ISSUE_FAILED'), 'Undangan belum terkirim'],
    ['en', 'a job role that was not saved', sent, 'Invitation sent, job role not saved'],
    ['id', 'a job role that was not saved', sent, 'Undangan terkirim, jabatan belum tersimpan'],
  ])('%s: %s', async (lang, _case, reply, sentence) => {
    vi.spyOn(supabase, 'functions', 'get').mockReturnValue({ invoke: async () => reply } as unknown as typeof supabase.functions);
    const refusal = { data: null, error: { message: 'refused', code: '42501', details: 'kept-detail' } };
    vi.spyOn(supabase, 'from').mockReturnValue({ select: () => ({ ilike: () => ({ limit: async () => refusal }) }) } as unknown as ReturnType<typeof supabase.from>);
    mutations.invite.mutateAsync.mockImplementation((input: Parameters<typeof inviteUser>[0]) =>
      inviteUser(reply === sent ? { ...input, builtInRole: 'storekeeper' } : input));
    renderPage('Admin');
    await userEvent.click(screen.getByRole('button', { name: /invite user/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/full name/i), 'Nia Baru');
    await userEvent.type(within(dialog).getByLabelText(/email/i), 'nia@example.com');
    const submit = within(dialog).getByRole('button', { name: /invite user/i });
    await act(async () => { await i18next.changeLanguage(lang); });
    await userEvent.click(submit);
    expect(await findToastAnnouncement('alert', new RegExp(sentence))).toHaveTextContent(sentence);
  });
});
