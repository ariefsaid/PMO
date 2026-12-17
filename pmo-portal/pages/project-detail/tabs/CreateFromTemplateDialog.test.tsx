import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { pickOption } from '@/src/test/pickCombobox';
import { renderWithQueryClient } from '../../../test/renderWithQueryClient';
import type { TaskTemplateDetail, TaskTemplateSummary, TemplatePickerPage, TemplateRecord } from '@/src/lib/db/taskTemplates';

const h = vi.hoisted(() => ({
  templates: [] as TaskTemplateSummary[],
  details: {} as Record<string, TaskTemplateDetail>,
  records: {} as Record<string, TemplateRecord[]>,
  apply: vi.fn(),
  searchOptions: vi.fn(),
  searchRecords: vi.fn(),
  toast: vi.fn(),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'org' } }) }));
vi.mock('@/src/lib/repositories', () => ({
  repositories: { taskTemplate: {
    get: (id: string) => Promise.resolve(h.details[id]),
    searchOptions: h.searchOptions,
    searchRecords: h.searchRecords,
    apply: h.apply,
  } },
}));
vi.mock('@/src/hooks/useTasks', () => ({
  useAssignableProfiles: () => ({ data: [
    { id: 'rp', full_name: 'Rina Responsible', built_in_role: 'engineer', status: 'active' },
    { id: 'pl', full_name: 'Pak Planner', built_in_role: 'planner', status: 'active' },
  ] }),
}));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-11-30' }));
vi.mock('@/src/components/blocks/Toast', async (orig) => ({ ...(await orig<object>()), useToast: () => ({ toast: h.toast }) }));

import CreateFromTemplateDialog from './CreateFromTemplateDialog';

const task = (key: string, p: Partial<TaskTemplateDetail['tasks'][number]> = {}) => ({ key, parentKey: null, name: key, description: null, owner: { kind: 'none' as const }, timing: null, dependsOn: [], ...p });

beforeEach(() => {
  h.apply.mockReset(); h.toast.mockReset();
  h.searchOptions.mockReset().mockImplementation(async ({ query }: { query: string }) => ({
    rows: h.templates.filter((row) => !row.archivedAt && row.name.toLowerCase().includes(query.toLowerCase())), hasMore: false,
  }));
  h.searchRecords.mockReset().mockImplementation(async ({ recordType, query }: { recordType: string; query: string }) => pageFor(recordType, query));
  h.templates = [
    { id: 'wo-t', name: 'Mobilisation', recordType: 'work_order', autoEvent: null, archivedAt: null, taskCount: 3 },
    { id: 'pr-t', name: 'Kick-off', recordType: 'project', autoEvent: null, archivedAt: null, taskCount: 1 },
    { id: 'old', name: 'Old one', recordType: 'project', autoEvent: null, archivedAt: '2026-01-01', taskCount: 1 },
  ];
  h.details = {
    'wo-t': { id: 'wo-t', name: 'Mobilisation', recordType: 'work_order', autoEvent: null, archivedAt: null, tasks: [
      task('Mobilise', { owner: { kind: 'field', field: 'responsible_person' }, timing: { anchor: 'start', startOffsetDays: 0, durationDays: 2 } }),
      task('Permit', { parentKey: 'Mobilise', owner: { kind: 'job_role', jobRole: 'planner' }, timing: { anchor: 'applied', startOffsetDays: 1, durationDays: 0 } }),
      task('Coat', { owner: { kind: 'job_role', jobRole: 'quality_inspector' }, timing: { anchor: 'end', startOffsetDays: 0, durationDays: 1 }, dependsOn: ['Mobilise'] }),
    ] },
    'pr-t': { id: 'pr-t', name: 'Kick-off', recordType: 'project', autoEvent: null, archivedAt: null, tasks: [task('Meet')] },
  };
  h.records = {
    work_order: [{ id: 'wo1', label: 'WO-1 · Pipe rack', people: { responsible_person: 'rp', project_manager: null }, dates: { order_date: null, start: '2026-12-01', end: null } }],
    project: [{ id: 'proj', label: 'Refinery', people: {}, dates: {} }],
  };
});

function pageFor(recordType: string, query: string): TemplatePickerPage<TemplateRecord> {
  return { rows: (h.records[recordType] ?? []).filter((row) => row.label.toLowerCase().includes(query.toLowerCase())), hasMore: false };
}

describe('Create from template (#3194)', () => {
  it('AC-TTPL-018 a work-order template asks for a work order and previews owners and dates, or what is missing', async () => {
    renderWithQueryClient(<CreateFromTemplateDialog projectId="proj" onClose={vi.fn()} />);
    expect(h.searchOptions).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('combobox', { name: 'Template' }));
    const template = await screen.findByRole('option', { name: /Mobilisation/i });
    expect(screen.queryByRole('option', { name: /old one/i })).toBeNull();
    await userEvent.click(template);
    expect(h.searchRecords).not.toHaveBeenCalled();
    await pickOption(screen.getByRole('combobox', { name: 'Work order' }), /WO-1 · Pipe rack/);
    const rows = within(await screen.findByRole('region', { name: 'Will create' })).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Rina Responsible');
    expect(rows[0]).toHaveTextContent('1 Dec');
    expect(rows[1]).toHaveTextContent('Pak Planner');
    expect(rows[2]).toHaveTextContent('Needs an owner');
    expect(rows[2]).toHaveTextContent('No date');
    expect(rows[2]).toHaveTextContent('after 1');
  });

  it('AC-TTPL-018 a project template needs no record and creates on this project, reporting what was created', async () => {
    const onClose = vi.fn();
    h.apply.mockResolvedValue({ groupId: 'g', groupName: 'Refinery: Kick-off', tasks: 1, needsOwner: 1, noDates: 1 });
    renderWithQueryClient(<CreateFromTemplateDialog projectId="proj" onClose={onClose} />);
    await pickOption(screen.getByRole('combobox', { name: 'Template' }), /Kick-off/);
    expect(screen.queryByRole('combobox', { name: /project/i })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Create tasks' }));
    expect(h.apply).toHaveBeenCalledWith('pr-t', 'proj');
    await waitFor(() => expect(h.toast).toHaveBeenCalled());
    expect(h.toast).toHaveBeenCalledWith(expect.stringContaining('Refinery: Kick-off'), expect.stringContaining('need'), 'success');
    expect(onClose).toHaveBeenCalled();
  });

  it('AC-TTPL-018 a refused apply stays in the dialog with the reason', async () => {
    h.apply.mockRejectedValue(Object.assign(new Error('TTPL_APPLIED: Refinery: Kick-off'), { code: '23505' }));
    const onClose = vi.fn();
    renderWithQueryClient(<CreateFromTemplateDialog projectId="proj" onClose={onClose} />);
    await pickOption(screen.getByRole('combobox', { name: 'Template' }), /Kick-off/);
    await userEvent.click(screen.getByRole('button', { name: 'Create tasks' }));
    expect(await screen.findByText(/Refinery: Kick-off/)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps a search-only record named, clears it on parent change, and ignores a late result', async () => {
    const user = userEvent.setup();
    h.templates.push({ id: 'wo-other', name: 'Handover', recordType: 'work_order', autoEvent: null, archivedAt: null, taskCount: 1 });
    const late = { id: 'late', label: 'WO-601 · Late rack', people: {}, dates: {} };
    let resolveOld: (page: TemplatePickerPage<TemplateRecord>) => void = () => {};
    h.searchRecords.mockImplementation(async ({ recordType, query }: { recordType: string; query: string }) => {
      if (query === 'first') return new Promise<TemplatePickerPage<TemplateRecord>>((resolve) => { resolveOld = resolve; });
      return query === 'WO-601' ? { rows: [late], hasMore: false } : pageFor(recordType, query);
    });

    renderWithQueryClient(<CreateFromTemplateDialog projectId="proj" onClose={vi.fn()} />);
    await pickOption(screen.getByRole('combobox', { name: 'Template' }), /Mobilisation/);
    const recordTrigger = screen.getByRole('combobox', { name: 'Work order' });
    await user.click(recordTrigger);
    const search = await screen.findByRole('combobox', { name: 'Search records' });
    await user.type(search, 'first');
    await waitFor(() => expect(h.searchRecords).toHaveBeenCalledWith({ projectId: 'proj', recordType: 'work_order', query: 'first', offset: 0 }));
    await user.clear(search);
    await user.type(search, 'WO-601');
    const option = await screen.findByRole('option', { name: late.label });
    await act(async () => resolveOld({ rows: [{ ...late, label: 'An older search result' }], hasMore: false }));
    expect(screen.queryByRole('option', { name: 'An older search result' })).not.toBeInTheDocument();
    await user.click(option);
    expect(recordTrigger).toHaveTextContent(late.label);
    expect(screen.getByRole('button', { name: 'Create tasks' })).toBeEnabled();

    await pickOption(screen.getByRole('combobox', { name: 'Template' }), /Handover/);
    expect(screen.getByRole('combobox', { name: 'Work order' })).toHaveTextContent('Choose one');
    expect(screen.getByRole('button', { name: 'Create tasks' })).toBeDisabled();
    expect(h.searchRecords.mock.calls.map(([request]) => request.query)).toEqual(['', 'first', 'WO-601']);
  });
});
