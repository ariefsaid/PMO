import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import type { TaskTemplateDetail, TaskTemplateSummary, TemplateRecord } from '@/src/lib/db/taskTemplates';

const h = vi.hoisted(() => ({
  templates: [] as TaskTemplateSummary[],
  details: {} as Record<string, TaskTemplateDetail>,
  records: {} as Record<string, TemplateRecord[]>,
  apply: vi.fn(),
  toast: vi.fn(),
}));
vi.mock('@/src/hooks/useTaskTemplates', () => ({
  useTaskTemplates: () => ({ data: h.templates, isPending: false, isError: false }),
  useTaskTemplate: (id: string | null) => ({ data: id ? h.details[id] : undefined }),
  useTemplateRecords: (_p: string, type: string | null) => ({ data: type ? h.records[type] : undefined, isPending: false, isError: false }),
  useApplyTaskTemplate: () => ({ mutateAsync: h.apply, isPending: false }),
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

describe('Create from template (#3194)', () => {
  it('AC-TTPL-018 a work-order template asks for a work order and previews owners and dates, or what is missing', async () => {
    render(<CreateFromTemplateDialog projectId="proj" onClose={vi.fn()} />);
    const pick = screen.getByRole('combobox', { name: /template/i });
    expect(within(pick).queryByRole('option', { name: /old one/i })).toBeNull();
    await userEvent.selectOptions(pick, 'wo-t');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /work order/i }), 'wo1');
    const rows = within(screen.getByRole('region', { name: 'Will create' })).getAllByRole('listitem');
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
    render(<CreateFromTemplateDialog projectId="proj" onClose={onClose} />);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /template/i }), 'pr-t');
    expect(screen.queryByRole('combobox', { name: /project/i })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Create tasks' }));
    expect(h.apply).toHaveBeenCalledWith({ templateId: 'pr-t', recordId: 'proj' });
    expect(h.toast).toHaveBeenCalledWith(expect.stringContaining('Refinery: Kick-off'), expect.stringContaining('need'), 'success');
    expect(onClose).toHaveBeenCalled();
  });

  it('AC-TTPL-018 a refused apply stays in the dialog with the reason', async () => {
    h.apply.mockRejectedValue(Object.assign(new Error('TTPL_APPLIED: Refinery: Kick-off'), { code: '23505' }));
    const onClose = vi.fn();
    render(<CreateFromTemplateDialog projectId="proj" onClose={onClose} />);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /template/i }), 'pr-t');
    await userEvent.click(screen.getByRole('button', { name: 'Create tasks' }));
    expect(await screen.findByText(/Refinery: Kick-off/)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});
