const jobs = vi.hoisted(() => ({ trackJobStarted: vi.fn(), trackJobDone: vi.fn() }));
vi.mock('@/src/lib/analytics', async (original) => ({ ...await original<typeof import('@/src/lib/analytics')>(), ...jobs }));
/**
 * AC-APR-034 — Administration › Spend approvers (#803). Admin-only writes, mirrored by
 * can('manage','orgAccounting'); UX only — the spend_approvers RLS is the authority (ADR-0016).
 * Idiom copied from OrgTaxDefault.test.tsx (react-query + repository seam mocked directly).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { toast as sonnerToast } from 'sonner';
import { optionNames, pickOption } from '@/src/test/pickCombobox';

const { listSpendApprovers, addSpendApprover, removeSpendApprover, listOrgProfiles, searchPeople } = vi.hoisted(() => ({
  listSpendApprovers: vi.fn(),
  addSpendApprover: vi.fn(),
  removeSpendApprover: vi.fn(),
  listOrgProfiles: vi.fn(),
  searchPeople: vi.fn(),
}));

vi.mock('@/src/lib/db/spendApproverPeople', () => ({ searchSpendApproverPeople: searchPeople }));
vi.mock('@/src/lib/repositories', () => ({
  repositories: {
    orgSettings: { listSpendApprovers, addSpendApprover, removeSpendApprover },
    profile: { listOrgProfiles },
  },
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-admin', org_id: 'org-1' } }),
}));
let realRole: Role = 'Admin';
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole, effectiveRole: realRole }),
}));
const fk = vi.hoisted(() => ({
  projectOptions: {
    data: [{ value: 'p-1', label: 'HQ Fit-Out' }],
    isError: false,
    refetch: async () => undefined,
  } as {
    data: { value: string; label: string }[] | undefined;
    isError: boolean;
    isPending?: boolean;
    refetch: () => Promise<void>;
  },
}));
vi.mock('@/src/hooks/useFkOptions', () => ({
  useProjectOptions: () => fk.projectOptions,
}));
vi.mock('@/src/hooks/useOrgFxContext', () => ({
  useOrgFxContext: () => ({ data: { currency: 'IDR', timezone: 'UTC' }, isPlaceholderData: false, isError: false, refetch: vi.fn() }),
}));

import { SettingsSaveProvider, SettingsSaveAction } from '@/src/components/admin/SettingsSave';
import SpendApprovers from './SpendApprovers';

const renderPanel = (role: Role, shared = false) => {
  realRole = role;
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        {shared ? <SettingsSaveProvider><SpendApprovers /><SettingsSaveAction /></SettingsSaveProvider> : <SpendApprovers />}
      </ToastProvider>
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  fk.projectOptions = {
    data: [{ value: 'p-1', label: 'HQ Fit-Out' }],
    isError: false,
    refetch: async () => undefined,
  };
  listSpendApprovers.mockReset().mockResolvedValue([
    { id: 'sa-1', projectId: null, projectName: null, profileId: 'u-fin', fullName: 'Fiona Finance' },
    { id: 'sa-2', projectId: 'p-1', projectName: 'HQ Fit-Out', profileId: 'u-pm', fullName: 'Pat PM' },
  ]);
  addSpendApprover.mockReset().mockResolvedValue(undefined);
  removeSpendApprover.mockReset().mockResolvedValue(undefined);
  listOrgProfiles.mockReset().mockResolvedValue([
    { id: 'u-exec', full_name: 'Eve Exec', role: 'Executive', status: 'active' },
    { id: 'u-eng', full_name: 'Eli Eng', role: 'Engineer', status: 'active' },
    { id: 'u-gone', full_name: 'Gus Gone', role: 'Finance', status: 'disabled' },
  ]);
  searchPeople.mockImplementation(async ({ query, offset, roles }) => {
    const profiles = await listOrgProfiles.getMockImplementation()?.();
    const eligible = profiles.filter((row: { full_name: string; email?: string; role: Role; status: string }) =>
      roles.includes(row.role) && row.status === 'active' &&
      [row.full_name, row.email].some((value) => value?.toLowerCase().includes(query.toLowerCase())));
    return { rows: eligible.slice(offset, offset + 25), hasMore: eligible.length > offset + 25 };
  });
});

// The toast store outlives a render: sonner replays a still-active toast into the next provider, so
// the remove/approve cases would leak a person's name (their toast description) into every later
// case. Dismiss between cases, exactly as BudgetAccountMap.test.tsx does.
afterEach(() => {
  act(() => { sonnerToast.dismiss(); });
});

describe('AC-APR-034 Spend approvers admin card', () => {
  it('AC-APR-034: lists the senior set and the project approvers', async () => {
    renderPanel('Admin');
    expect(await screen.findByText('Fiona Finance')).toBeInTheDocument();
    expect(screen.getByText('Pat PM')).toBeInTheDocument();
    expect(screen.getByText('HQ Fit-Out')).toBeInTheDocument();
  });

  it('#3404 a left person already listed as approver stays visible, marked inactive, and is never offered again', async () => {
    listSpendApprovers.mockResolvedValue([
      { id: 'sa-1', projectId: null, projectName: null, profileId: 'u-fin', fullName: 'Fiona Finance' },
      { id: 'sa-2', projectId: null, projectName: null, profileId: 'u-gone', fullName: 'Gus Gone', status: 'disabled' },
    ]);
    renderPanel('Admin');
    const row = await screen.findByTestId('spend-approver-row-sa-2');
    expect(row).toHaveTextContent('Gus Gone');
    expect(row).toHaveTextContent('Inactive');
    const keepRow = screen.getByTestId('spend-approver-row-sa-1');
    expect(keepRow).toHaveTextContent('Fiona Finance');
    expect(keepRow).not.toHaveTextContent('Inactive');
    // The add picker offers only active approval-rank people, never the one who has left.
    await userEvent.click(screen.getByRole('button', { name: /add overhead approver/i }));
    const person = await screen.findByLabelText('Person');
    expect(person).toBeEnabled();
    const offered = await optionNames(person);
    expect(offered).toContain('Eve Exec');
    expect(offered).not.toContain('Gus Gone');
  });

  it('AC-APR-034: a non-Admin sees names but no add/remove controls', async () => {
    renderPanel('Finance');
    await screen.findByText('Fiona Finance');
    expect(screen.queryByRole('button', { name: /add overhead approver/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^remove/i })).not.toBeInTheDocument();
    expect(screen.getByText('Only an Admin can change this.')).toBeInTheDocument();
  });

  it('AC-APR-034: an Admin removes an approver through a confirm', async () => {
    renderPanel('Admin');
    await userEvent.click(await screen.findByRole('button', { name: 'Remove Fiona Finance' }));
    expect(screen.getByText('They will no longer approve procurement cases. Cases already decided are unchanged.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(removeSpendApprover).toHaveBeenCalledWith('sa-1'));
  });

  it('AC-APR-034: an Admin adds an overhead approver; only active approval-rank people are offered', async () => {
    renderPanel('Admin');
    await userEvent.click(await screen.findByRole('button', { name: /add overhead approver/i }));
    const person = await screen.findByLabelText('Person');
    expect(await optionNames(person)).toEqual(['Eve Exec']);
    await pickOption(person, 'Eve Exec');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(addSpendApprover).toHaveBeenCalledWith('u-exec', null));
  });
});

describe('OE-20 eligible spend approvers (OE04-005)', () => {
  it('the add modal searches with the same eligibility as the parent', async () => {
    renderPanel('Admin');
    await screen.findByText('Fiona Finance');
    await waitFor(() => expect(listOrgProfiles).toHaveBeenCalledTimes(1));

    await userEvent.click(await screen.findByRole('button', { name: /add overhead approver/i }));
    const person = await screen.findByLabelText('Person');
    // The picker offers the same eligibility the parent's notes explain — one list, one predicate.
    expect(await optionNames(person)).toEqual(['Eve Exec']);
    // Picker search leaves the parent’s route query alone.
    expect(listOrgProfiles).toHaveBeenCalledTimes(1);
    expect(searchPeople).toHaveBeenCalledWith(expect.objectContaining({ query: '', offset: 0 }));
  });

  it('searches by email beyond the first page and adds the picked profile id', async () => {
    listOrgProfiles.mockResolvedValue(Array.from({ length: 30 }, (_, index) => ({
      id: `u-${index}`, full_name: `Approver ${index}`, email: `email-${index}@example.test`,
      role: 'Executive', status: 'active',
    })));
    renderPanel('Admin');
    await userEvent.click(await screen.findByRole('button', { name: /add overhead approver/i }));
    const person = screen.getByRole('combobox', { name: 'Person' });
    await userEvent.click(person);
    expect(await screen.findByRole('button', { name: 'Show more people' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Approver 29' })).toBeNull();
    await userEvent.type(screen.getByRole('combobox', { name: /^search/i }), 'email-29');
    await userEvent.click(await screen.findByRole('option', { name: 'Approver 29' }));
    expect(person).toHaveTextContent('Approver 29');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(addSpendApprover).toHaveBeenCalledWith('u-29', null));
  });

  it('eligibility and selection follow the profiles as they change', async () => {
    const first = renderPanel('Admin');
    await userEvent.click(await screen.findByRole('button', { name: /add overhead approver/i }));
    const person = await screen.findByLabelText('Person');
    expect(await optionNames(person)).toEqual(['Eve Exec']);
    first.unmount();

    // Eve leaves (disabled); Gus becomes an active Finance — the picker must follow.
    listOrgProfiles.mockResolvedValue([
      { id: 'u-exec', full_name: 'Eve Exec', role: 'Executive', status: 'disabled' },
      { id: 'u-gone', full_name: 'Gus Gone', role: 'Finance', status: 'active' },
    ]);
    renderPanel('Admin');
    await userEvent.click(await screen.findByRole('button', { name: /add overhead approver/i }));
    const changed = await screen.findByLabelText('Person');
    expect(await optionNames(changed)).toEqual(['Gus Gone']);
    await pickOption(changed, 'Gus Gone');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(addSpendApprover).toHaveBeenCalledWith('u-gone', null));
  });
});

describe('UX-081 resolved approval route (S-32)', () => {
  it('UX-081: no explicit list names the fallback roles and the people who hold them now', async () => {
    listSpendApprovers.mockResolvedValue([]);
    listOrgProfiles.mockResolvedValue([
      { id: 'u-exec', full_name: 'Eve Exec', role: 'Executive', status: 'active' },
      { id: 'u-fin', full_name: 'Fay Fin', role: 'Finance', status: 'active' },
      { id: 'u-eng', full_name: 'Eli Eng', role: 'Engineer', status: 'active' },
      { id: 'u-gone', full_name: 'Gus Gone', role: 'Finance', status: 'disabled' },
    ]);
    renderPanel('Admin');
    const route = await screen.findByTestId('spend-route-org');
    expect(route).toHaveTextContent('Who can approve now');
    await waitFor(() => expect(route).toHaveTextContent('Eve Exec'));
    expect(route).toHaveTextContent('Fay Fin');
    expect(route).not.toHaveTextContent('Eli Eng');
    expect(route).not.toHaveTextContent('Gus Gone');
    // the project section follows the same rules when no overhead set exists; it does not repeat the note
    expect(screen.queryByTestId('spend-route-project')).toBeNull();
  });

  it('UX-081: a configured list nobody on it can act on says only an Admin can decide', async () => {
    listSpendApprovers.mockResolvedValue([
      { id: 'sa-9', projectId: null, projectName: null, profileId: 'u-gone', fullName: 'Gus Gone' },
    ]);
    renderPanel('Admin');
    const route = await screen.findByTestId('spend-route-org');
    await waitFor(() => expect(route).toHaveTextContent('Only an Admin can decide'));
  });

  it('UX-081: a configured list whose eligibility cannot be checked says the route is unavailable', async () => {
    listOrgProfiles.mockRejectedValue(new Error('boom'));
    renderPanel('Admin');
    expect(await screen.findByTestId('spend-route-org')).toHaveTextContent("Couldn't verify who can approve right now.");
  });

  it('UX-081: a configured list with an eligible person shows no route note', async () => {
    // Fiona herself must be in the people list and eligible — otherwise the steady state is
    // the Admin note (DD-APR-4), and the absence below would only be a load race.
    listOrgProfiles.mockResolvedValue([
      { id: 'u-fin', full_name: 'Fiona Finance', role: 'Finance', status: 'active' },
      { id: 'u-eng', full_name: 'Eli Eng', role: 'Engineer', status: 'active' },
    ]);
    renderPanel('Admin');
    await screen.findByText('Fiona Finance');
    await waitFor(() => expect(listOrgProfiles).toHaveBeenCalled());
    expect(screen.queryByTestId('spend-route-org')).not.toBeInTheDocument();
  });

  it('UX-081: an empty list with the people list unavailable states the roles and does not name anyone', async () => {
    listSpendApprovers.mockResolvedValue([]);
    listOrgProfiles.mockRejectedValue(new Error('boom'));
    renderPanel('Admin');
    const route = await screen.findByTestId('spend-route-org');
    await waitFor(() => expect(route).toHaveTextContent("Couldn't check who holds these roles right now."));
  });

  it('UX-081: an empty project list over a configured senior set resolves both destinations', async () => {
    // FR-APR-013: within budget → the flat role rules, NOT the overhead set;
    // FR-APR-012: otherwise → the senior set.
    listSpendApprovers.mockResolvedValue([
      { id: 'sa-1', projectId: null, projectName: null, profileId: 'u-exec', fullName: 'Eve Exec' },
    ]);
    listOrgProfiles.mockResolvedValue([{ id: 'u-exec', full_name: 'Eve Exec', role: 'Executive', status: 'active' }]);
    renderPanel('Admin');
    const note = await screen.findByTestId('spend-route-project');
    expect(note).toHaveTextContent('Who can approve now');
    await waitFor(() => expect(note).toHaveTextContent('Eve Exec'));
  });

  it('UX-081: an empty project list with no eligible senior approver leaves decisions to an Admin (DD-APR-4)', async () => {
    listSpendApprovers.mockResolvedValue([
      { id: 'sa-1', projectId: null, projectName: null, profileId: 'u-gone', fullName: 'Gus Gone' },
    ]);
    listOrgProfiles.mockResolvedValue([{ id: 'u-gone', full_name: 'Gus Gone', role: 'Finance', status: 'disabled' }]);
    renderPanel('Admin');
    const note = await screen.findByTestId('spend-route-project');
    expect(note).toHaveTextContent('Only an Admin can decide');
    expect(note).not.toHaveTextContent('overhead approvers decide');
  });

  it('UX-081: a project list nobody on it can act on escalates to a working senior set (FR-APR-014)', async () => {
    listSpendApprovers.mockResolvedValue([
      { id: 'sa-1', projectId: null, projectName: null, profileId: 'u-exec', fullName: 'Eve Exec' },
      { id: 'sa-2', projectId: 'p-1', projectName: 'HQ Fit-Out', profileId: 'u-gone', fullName: 'Gus Gone' },
    ]);
    listOrgProfiles.mockResolvedValue([
      { id: 'u-exec', full_name: 'Eve Exec', role: 'Executive', status: 'active' },
      { id: 'u-gone', full_name: 'Gus Gone', role: 'Finance', status: 'disabled' },
    ]);
    renderPanel('Admin');
    const note = await screen.findByTestId('spend-route-project');
    await waitFor(() => expect(note).toHaveTextContent('Nobody listed can approve right now'));
    expect(note).toHaveTextContent('The overhead approvers decide');
  });

  it('shows escalation for each project whose own approvers are ineligible', async () => {
    listSpendApprovers.mockResolvedValue([
      { id: 'org', projectId: null, projectName: null, profileId: 'u-exec', fullName: 'Eve Exec' },
      { id: 'a', projectId: 'p-a', projectName: 'Project A', profileId: 'u-pm', fullName: 'Pat PM' },
      { id: 'b', projectId: 'p-b', projectName: 'Project B', profileId: 'u-gone', fullName: 'Gus Gone' },
    ]);
    listOrgProfiles.mockResolvedValue([
      { id: 'u-exec', full_name: 'Eve Exec', role: 'Executive', status: 'active' },
      { id: 'u-pm', full_name: 'Pat PM', role: 'Project Manager', status: 'active' },
      { id: 'u-gone', full_name: 'Gus Gone', role: 'Finance', status: 'disabled' },
    ]);
    renderPanel('Admin');
    const projectB = await screen.findByRole('group', { name: 'Project B' });
    expect(await within(projectB).findByText(/overhead approvers decide/i)).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Project A' })).queryByText(/overhead approvers decide/i)).not.toBeInTheDocument();
  });

  it('UX-081: dead project rows with no senior rows fall back to the flat role rules', async () => {
    listSpendApprovers.mockResolvedValue([
      { id: 'sa-2', projectId: 'p-1', projectName: 'HQ Fit-Out', profileId: 'u-gone', fullName: 'Gus Gone' },
    ]);
    listOrgProfiles.mockResolvedValue([{ id: 'u-gone', full_name: 'Gus Gone', role: 'Finance', status: 'disabled' }]);
    renderPanel('Admin');
    const note = await screen.findByTestId('spend-route-project');
    expect(note).toHaveTextContent('Who can approve now');
    expect(note).not.toHaveTextContent('Only an Admin can decide');
  });

  it('UX-081: dead project and senior sets leave only an Admin (DD-APR-4 cascade)', async () => {
    listSpendApprovers.mockResolvedValue([
      { id: 'sa-1', projectId: null, projectName: null, profileId: 'u-gone', fullName: 'Gus Gone' },
      { id: 'sa-2', projectId: 'p-1', projectName: 'HQ Fit-Out', profileId: 'u-gone', fullName: 'Gus Gone' },
    ]);
    listOrgProfiles.mockResolvedValue([{ id: 'u-gone', full_name: 'Gus Gone', role: 'Finance', status: 'disabled' }]);
    renderPanel('Admin');
    await waitFor(() => expect(screen.getByTestId('spend-route-org')).toHaveTextContent('Only an Admin can decide'));
    expect(screen.getByTestId('spend-route-project')).toHaveTextContent('Only an Admin can decide');
  });

  it('C1: a failed project read is said in the add dialog with a Retry, never an empty picker', async () => {
    const refetch = vi.fn(async () => undefined);
    fk.projectOptions = { data: undefined, isError: true, refetch };
    const user = userEvent.setup();
    renderPanel('Admin');
    await user.click(await screen.findByRole('button', { name: 'Add project approver' }));
    const dialog = await screen.findByRole('dialog');

    expect(within(dialog).getByText("Couldn't load the projects")).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('C1: a failed people read has its own Retry that refetches THAT read, and the approver lists stay readable', async () => {
    // The people list is a SECOND read: when it fails the approver lists themselves are still
    // readable, so the failure is stated once, beside them, with a retry of its own — never a
    // sentence that sends the reader to reload the page.
    listOrgProfiles.mockReset();
    listOrgProfiles.mockRejectedValueOnce(new Error('network down'));
    listOrgProfiles.mockResolvedValue([{ id: 'u-fin', full_name: 'Fiona Finance', role: 'Finance', status: 'active' }]);
    const user = userEvent.setup();
    renderPanel('Admin');

    expect(await screen.findByText("Couldn't read the people this screen checks")).toBeInTheDocument();
    // The approver lists stay readable. Scoped to a row and a project group rather than a page-wide
    // text query: a toast from an earlier case is still in the store and carries the same person's
    // name as its description, which a page-wide query would match too.
    expect(screen.getByRole('button', { name: 'Remove Fiona Finance' })).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'HQ Fit-Out' })).getByText('Pat PM')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(listOrgProfiles).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText("Couldn't read the people this screen checks")).not.toBeInTheDocument());
  });

  describe('the project picker states inside the add dialog', () => {
    const openProjectPicker = async () => {
      const user = userEvent.setup();
      renderPanel('Admin');
      await user.click(await screen.findByRole('button', { name: 'Add project approver' }));
      await user.click(await screen.findByRole('combobox', { name: 'Project' }));
      return user;
    };
    const EMPTY = /Nothing is available to select yet/;

    it('while the projects load, the picker says loading and never reads as empty', async () => {
      fk.projectOptions = { data: undefined, isError: false, isPending: true, refetch: async () => undefined };
      await openProjectPicker();
      expect(await screen.findByTestId('combo-loading')).toBeInTheDocument();
      expect(screen.queryByText(EMPTY)).toBeNull();
    });

    it('after a failed read, the open picker offers Retry that refetches the projects, not an empty list', async () => {
      const refetch = vi.fn(async () => undefined);
      fk.projectOptions = { data: undefined, isError: true, isPending: false, refetch };
      const user = await openProjectPicker();
      expect(screen.queryByText(EMPTY)).toBeNull();
      const retries = await screen.findAllByRole('button', { name: 'Retry' });
      await user.click(retries[retries.length - 1]);
      expect(refetch).toHaveBeenCalledTimes(1);
    });

    it('a loaded empty list is still said as empty', async () => {
      fk.projectOptions = { data: [], isError: false, isPending: false, refetch: async () => undefined };
      await openProjectPicker();
      expect(await screen.findByText(EMPTY)).toBeInTheDocument();
    });
  });
});

it('stages approver changes and retries only the failed row', async () => {
  removeSpendApprover.mockRejectedValueOnce(new Error('failed'));
  renderPanel('Admin', true);
  await userEvent.click(await screen.findByRole('button', { name: /add overhead approver/i }));
  await pickOption(await screen.findByLabelText('Person'), 'Eve Exec');
  await userEvent.click(screen.getByRole('button', { name: 'Add' }));
  await userEvent.click(screen.getByRole('button', { name: 'Remove Fiona Finance' }));
  await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
  expect(addSpendApprover).not.toHaveBeenCalled();
  expect(removeSpendApprover).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByText(/Some changes were not saved/);
  expect(addSpendApprover).toHaveBeenCalledExactlyOnceWith('u-exec', null);
  expect(removeSpendApprover).toHaveBeenCalledExactlyOnceWith('sa-1');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(removeSpendApprover).toHaveBeenCalledTimes(2));
  expect(addSpendApprover).toHaveBeenCalledTimes(1);
});

it('resets a confirmed removal without changing the live route', async () => {
  renderPanel('Admin', true);
  await userEvent.click(await screen.findByRole('button', { name: 'Remove Fiona Finance' }));
  await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
  expect(screen.getByRole('button', { name: 'Remove Fiona Finance' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.getByRole('button', { name: 'Remove Fiona Finance' })).toBeEnabled();
  expect(removeSpendApprover).not.toHaveBeenCalled();
});

it.each([true, false])('preserves the live approver when a replacement fails (remove first %s)', async (removeFirst) => {
  jobs.trackJobStarted.mockClear(); jobs.trackJobDone.mockClear();
  const live = new Set(['u-fin']);
  addSpendApprover.mockRejectedValueOnce(new Error('unavailable')).mockImplementation(async (id) => { live.add(id); });
  removeSpendApprover.mockImplementation(async () => { live.delete('u-fin'); });
  renderPanel('Admin', true);
  const remove = async () => {
    await userEvent.click(await screen.findByRole('button', { name: 'Remove Fiona Finance' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
  };
  if (removeFirst) await remove();
  await userEvent.click(await screen.findByRole('button', { name: /add overhead approver/i }));
  await pickOption(await screen.findByLabelText('Person'), 'Eve Exec');
  await userEvent.click(screen.getByRole('button', { name: 'Add' }));
  if (!removeFirst) await remove();
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByText(/Some changes were not saved/);
  expect(jobs.trackJobStarted.mock.calls).toEqual([['ADM-2']]);
  expect(jobs.trackJobDone).not.toHaveBeenCalled();
  expect([...live]).toEqual(['u-fin']);
  expect(removeSpendApprover).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect([...live]).toEqual(['u-exec']));
  await waitFor(() => expect(jobs.trackJobDone.mock.calls).toEqual([['ADM-2']]));
});

it('refuses a second tier for the same person and scope before writing', async () => {
  listOrgProfiles.mockResolvedValue([{ id: 'u-fin', full_name: 'Fiona Finance', role: 'Finance', status: 'active' }]);
  renderPanel('Admin', true);
  await userEvent.click(await screen.findByRole('button', { name: /add overhead approver/i }));
  await pickOption(await screen.findByLabelText('Person'), 'Fiona Finance');
  await userEvent.type(screen.getByLabelText(/From amount/), '500');
  await userEvent.click(screen.getByRole('button', { name: 'Add' }));
  expect(await screen.findByText('This person is already listed for this scope.')).toBeVisible();
  expect(addSpendApprover).not.toHaveBeenCalled();
});
