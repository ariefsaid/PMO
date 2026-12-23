import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { IssueClosingReportSettings, IssueDepartmentGroup } from '@/src/lib/db/issueClosingReport';

const { settingsState, updateSettingsMutation, groupsState, saveGroupMutation, removeGroupMutation } = vi.hoisted(() => ({
  settingsState: {
    data: { org_id: 'org1', enabled: false, grouping_mode: 'type', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', updated_by: null } as IssueClosingReportSettings | null,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  updateSettingsMutation: {
    mutateAsync: vi.fn().mockResolvedValue({}),
    isPending: false,
  },
  groupsState: {
    data: [
      {
        id: 'g1',
        org_id: 'org1',
        name: 'HSE & Safety',
        issue_types: ['Near Miss', 'Injury'],
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
    ] as IssueDepartmentGroup[],
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  saveGroupMutation: {
    mutateAsync: vi.fn().mockResolvedValue({}),
    isPending: false,
  },
  removeGroupMutation: {
    mutateAsync: vi.fn().mockResolvedValue({}),
    isPending: false,
  },
}));

vi.mock('@/src/hooks/useIssueClosingReport', () => ({
  useIssueClosingReportSettings: () => settingsState,
  useUpdateIssueClosingReportSettings: () => updateSettingsMutation,
  useIssueDepartmentGroups: () => groupsState,
  useIssueDepartmentGroupMutations: () => ({
    save: saveGroupMutation,
    remove: removeGroupMutation,
  }),
}));

let mockCanManage = true;
vi.mock('@/src/auth/usePermission', () => ({
  usePermission: () => () => mockCanManage,
}));

import { IssueClosingReportSettings as IssueClosingReportSettingsComp } from './IssueClosingReportSettings';

const renderSettings = () =>
  render(
    <ToastProvider>
      <IssueClosingReportSettingsComp />
    </ToastProvider>,
  );

describe('IssueClosingReportSettings (AC-CTR-006, AC-CTR-007)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCanManage = true;
    settingsState.isError = false; groupsState.isError = false;
    settingsState.data = { org_id: 'org1', enabled: false, grouping_mode: 'type', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', updated_by: null };
    groupsState.data = [
      {
        id: 'g1',
        org_id: 'org1',
        name: 'HSE & Safety',
        issue_types: ['Near Miss', 'Injury'],
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
    ];
  });

  async function shared() {
    const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
    render(<ToastProvider><SettingsSaveProvider><IssueClosingReportSettingsComp /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider>);
    return userEvent.setup();
  }

  it('resets the grouping, an addition and a deletion without writes', async () => {
    const user = await shared();
    await user.selectOptions(screen.getByLabelText('Default grouping'), 'department_groups');
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.type(screen.getByLabelText('Department name'), 'Site{Enter}');
    expect(updateSettingsMutation.mutateAsync).not.toHaveBeenCalled();
    expect(removeGroupMutation.mutateAsync).not.toHaveBeenCalled();
    expect(saveGroupMutation.mutateAsync).not.toHaveBeenCalled();
    expect(screen.getByText('Site')).toBeInTheDocument();
    expect(screen.queryByText('HSE & Safety')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByLabelText('Default grouping')).toHaveValue('type');
    expect(screen.getByText('HSE & Safety')).toBeInTheDocument();
    expect(screen.queryByText('Site')).toBeNull();
  });

  it('marks a staged grouping and new group fields until Reset without writing', async () => {
    const user = await shared();
    await user.selectOptions(screen.getByLabelText('Default grouping'), 'department_groups');
    await user.type(screen.getByLabelText('Department name'), 'Site');
    expect(screen.getAllByText('Changed')).toHaveLength(2);
    expect(updateSettingsMutation.mutateAsync).not.toHaveBeenCalled();
    expect(saveGroupMutation.mutateAsync).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.queryByText('Changed')).not.toBeInTheDocument();
    expect(updateSettingsMutation.mutateAsync).not.toHaveBeenCalled();
  });

  it('keeps a failed department draft and never deletes before its replacement succeeds', async () => {
    const user = await shared();
    saveGroupMutation.mutateAsync.mockRejectedValueOnce(new Error('Group failed'));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.type(screen.getByLabelText('Department name'), 'Operations');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Group failed')).toBeInTheDocument();
    expect(removeGroupMutation.mutateAsync).not.toHaveBeenCalled();
    expect(screen.getByText('Operations')).toBeInTheDocument();
    removeGroupMutation.mutateAsync.mockRejectedValueOnce(new Error('Delete failed'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Delete failed')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(saveGroupMutation.mutateAsync).toHaveBeenCalledTimes(2);
    expect(removeGroupMutation.mutateAsync).toHaveBeenCalledTimes(2);
  });

  it('saves an unfinished edit and preserves the group identity and type list', async () => {
    const user = await shared();
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(screen.getAllByLabelText(/Issue types/)[0], ', Weather');
    await user.selectOptions(screen.getByLabelText('Default grouping'), 'department_groups');
    expect(saveGroupMutation.mutateAsync).not.toHaveBeenCalled();
    await user.click(screen.getAllByRole('button', { name: 'Save' }).at(-1)!);
    expect(saveGroupMutation.mutateAsync).toHaveBeenCalledWith({
      id: 'g1', name: 'HSE & Safety', issue_types: ['Near Miss', 'Injury', 'Weather'],
    });
    expect(updateSettingsMutation.mutateAsync).toHaveBeenCalledWith({ grouping_mode: 'department_groups' });
  });

  it('renders nothing when user has no permission', () => {
    mockCanManage = false;
    renderSettings();
    expect(screen.queryByRole('heading', { name: /Issue closing-time report/i })).not.toBeInTheDocument();
  });

  it('renders settings card with the grouping choice and department groups, and no on/off switch (on for everyone, #2746)', () => {
    renderSettings();
    expect(screen.getByRole('heading', { level: 2, name: /Issue closing-time report/i })).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.getByText('HSE & Safety')).toBeInTheDocument();
    expect(screen.getByText('Near Miss, Injury')).toBeInTheDocument();
  });

  it('changes the default grouping', async () => {
    renderSettings();
    await userEvent.selectOptions(screen.getByLabelText('Default grouping'), 'department_groups');

    expect(updateSettingsMutation.mutateAsync).toHaveBeenCalledWith({ grouping_mode: 'department_groups' });
  });

  it('submits a new department group', async () => {
    renderSettings();
    const nameInput = screen.getByLabelText(/Department name/i);
    const typesInput = screen.getByLabelText(/Issue types/i);

    await userEvent.type(nameInput, 'Operations');
    await userEvent.type(typesInput, 'Machinery, Logistics');

    const addBtn = screen.getByRole('button', { name: /Add department group/i });
    await userEvent.click(addBtn);

    expect(saveGroupMutation.mutateAsync).toHaveBeenCalledWith({
      name: 'Operations',
      issue_types: ['Machinery', 'Logistics'],
    });
  });

  it('deletes an existing department group', async () => {
    renderSettings();
    const deleteBtn = screen.getByRole('button', { name: /Delete/i });
    await userEvent.click(deleteBtn);

    expect(removeGroupMutation.mutateAsync).toHaveBeenCalledWith('g1');
  });
});

it('keeps the comma while an administrator adds another type to an existing group', async () => {
  renderSettings();
  await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
  await userEvent.type(screen.getAllByLabelText(/Issue types/)[0], ', Second');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(saveGroupMutation.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ issue_types: ['Near Miss', 'Injury', 'Second'] }));
});
it('shows retry instead of a saved grouping after the settings read fails', () => {
  settingsState.isError = true;
  renderSettings();
  expect(screen.queryByLabelText('Default grouping')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Retry/i })).toBeInTheDocument();
});
it('shows retry instead of an empty group list after the groups read fails', () => {
  settingsState.isError = false; groupsState.isError = true; groupsState.data = [];
  renderSettings();
  expect(screen.queryByText(/No department groups configured/)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Retry/i })).toBeInTheDocument();
});
