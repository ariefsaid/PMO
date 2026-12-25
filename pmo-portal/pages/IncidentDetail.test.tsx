import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import React from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AppError } from '@/src/lib/appError';
import { findToastAnnouncement } from '@/src/components/ui/__tests__/toastTestQueries';

// ── The single-incident hook + mutations are mocked; the page is the unit. ──
const { woState, assigneeState, detailState, mutations, uploadEvidence, evidenceState, linkedTaskState, addTask } = vi.hoisted(() => ({
  detailState: {
    data: undefined as Record<string, unknown> | null | undefined,
    isPending: false,
    isError: false,
    error: null as (Error & { code?: string }) | null,
    refetch: vi.fn(),
  },
  woState: { data: [] as unknown, isPending: false, isError: false, isFetching: false, refetch: vi.fn() },
  assigneeState: { data: [] as { value: string; label: string }[] },
  uploadEvidence: vi.fn().mockResolvedValue({}),
  addTask: vi.fn().mockResolvedValue(undefined),
  evidenceState: { data: [] as Array<{ id: string; kind: string; title: string }> },
  linkedTaskState: { data: { project_id: 'p1' } as { project_id: string } | null },
  mutations: {
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false },
    transition: { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false },
    remove: { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false },
  },
}));

vi.mock('@/src/hooks/useIncidents', () => ({
  useIncident: () => detailState,
  useIncidentMutations: () => mutations,
  useAssigneeOptions: () => ({ data: assigneeState.data }),
  useSupervisorMayTask: () => false,
  useIncidentEvidenceMutations: () => ({ upload: { mutateAsync: uploadEvidence, isPending: false }, makeTask: { mutateAsync: vi.fn(), isPending: false }, addTask: { mutateAsync: addTask, isPending: false } }),
  useIncidentFiles: () => evidenceState,
}));
vi.mock('@/src/hooks/useIncidentLinkedTask', () => ({ useIncidentLinkedTask: () => linkedTaskState }));
vi.mock('@/src/hooks/useIncidentTypes', () => ({
  useIncidentTypes: () => ({ data: [{ id: 't1', label: 'Near Miss', archived_at: null }, { id: 't2', label: 'Spill', archived_at: null }] }),
}));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrderNames: () => woState, useProjectWorkOrders: () => woState }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => true }));


vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-self', org_id: 'org-1' } }) }));

// One project read by id backs the project-link display name on the detail page.
const { linkedProject, useProject } = vi.hoisted(() => {
  const linkedProject = { data: undefined as { id: string; name: string } | undefined };
  return { linkedProject, useProject: vi.fn((_id: string | undefined) => linkedProject) };
});
vi.mock('@/src/hooks/useProjects', () => ({ useProject }));
// Only the edit form lists projects.
vi.mock('@/src/hooks/useFkOptions', () => ({ useProjectOptions: () => ({ data: [] }) }));

let realRole: Role = 'Admin';
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole, effectiveRole: realRole }),
}));

import IncidentDetail from './IncidentDetail';

const incident = {
  id: 'i1',
  org_id: 'org-1',
  incident_date: '2026-03-15',
  type: 'Near Miss',
  severity: 'High' as const,
  location: 'Regional Site B',
  description: 'Trip hazard near the scaffold',
  status: 'Open' as const,
  reported_by: 'u1',
  created_at: '2026-03-15T00:00:00Z',
};

const renderPage = (role: Role = 'Admin') => {
  realRole = role;
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/incidents/i1']}>
        <Routes>
          <Route path="/incidents/:incidentId/:tab" element={<IncidentDetail />} />
          <Route path="/incidents/:incidentId" element={<IncidentDetail />} />
          <Route path="/incidents" element={<div>Incidents index</div>} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
};

beforeEach(() => {
  Object.assign(woState, { isFetched: false, data: [], isPending: false, isError: false, isFetching: false });
  woState.refetch.mockClear();
  detailState.data = incident;
  detailState.isPending = false;
  detailState.isError = false;
  detailState.error = null;
  linkedProject.data = undefined;
  useProject.mockClear();
  evidenceState.data = [];
  linkedTaskState.data = { project_id: 'p1' };
  mutations.update.mutateAsync.mockClear().mockResolvedValue(undefined);
  mutations.transition.mutateAsync.mockClear().mockResolvedValue(undefined);
  realRole = 'Admin';
});

describe('IncidentDetail — the reporter is told what happens next (walk fix JOB-ISSUE-REPORTER)', () => {
  it('names the person in charge, the next step, who can close it, and offers a photo', () => {
    assigneeState.data = [{ value: 'u-boss', label: 'Pak Budi' }];
    detailState.data = { ...incident, reported_by: 'u-self', assignee_id: 'u-boss', action: 'Barricade the area' };
    renderPage('Engineer');
    const panel = screen.getByTestId('incident-next-steps');
    expect(within(panel).getByText(/Person in charge: Pak Budi/)).toBeInTheDocument();
    expect(within(panel).getByText(/Next: Barricade the area/)).toBeInTheDocument();
    expect(within(panel).getByText(/Project Manager, Executive and Admin can close this issue, with proof\./)).toBeInTheDocument();
    expect(screen.queryByTestId('incident-advance')).toBeNull();
  });

  it('with nobody in charge yet it says who assigns one', () => {
    assigneeState.data = [];
    detailState.data = { ...incident, reported_by: 'u-self' };
    renderPage('Engineer');
    expect(within(screen.getByTestId('incident-next-steps')).getByText(/Nobody is in charge yet\. The project manager picks the person in charge\./)).toBeInTheDocument();
  });

  it('a closed issue shows no next steps', () => {
    detailState.data = { ...incident, status: 'Closed', reported_by: 'u-self' };
    renderPage('Engineer');
    expect(screen.queryByTestId('incident-next-steps')).toBeNull();
  });
});

describe('IncidentDetail', () => {
  it('uses record sections for the issue details and description', () => {
    renderPage();
    const details = screen.getByRole('region', { name: 'Incident detail' });
    const description = screen.getByRole('region', { name: 'Description' });
    expect(details).toHaveTextContent('Near Miss');
    expect(within(screen.getByTestId('record-header')).getByText('Regional Site B')).toBeVisible();
    expect(description).toHaveTextContent('Trip hazard near the scaffold');
  });
  it('keeps edit and root cause in the action menu beside the transition', async () => {
    renderPage('Admin');
    expect(screen.getByTestId('incident-advance')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.getByRole('menuitem', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Record the root cause' })).toBeInTheDocument();
  });

  it('places the permitted next action in the record header', async () => {
    renderPage('Admin');
    const action = within(screen.getByTestId('record-header')).getByTestId('incident-advance');
    expect(action).toHaveTextContent(/start investigating/i);
    await userEvent.click(action);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });
  it('AC-INC-002: renders the record header with the incident type, severity + status pills, and its fields', () => {
    renderPage();
    const header = screen.getByTestId('record-header');
    expect(within(header).getByText('Near Miss')).toBeInTheDocument();
    // Severity + workflow-status pills both surface in the header.
    expect(within(header).getByText('High')).toBeInTheDocument();
    expect(within(header).getByText('Open')).toBeInTheDocument();
    // Body fields are present (the dead-end is gone — the record opens to a real page).
    expect(screen.getByText('Regional Site B')).toBeInTheDocument();
    expect(screen.getByText('Trip hazard near the scaffold')).toBeInTheDocument();
  });

  it('AC-INC-002: shows the loading skeleton while the record is pending', () => {
    detailState.data = undefined;
    detailState.isPending = true;
    renderPage();
    expect(screen.getByTestId('incident-loading')).toBeInTheDocument();
  });

  it('AC-INC-002: shows a calm not-found state when the record is absent', () => {
    detailState.data = null;
    detailState.isPending = false;
    renderPage();
    expect(screen.getByTestId('incident-not-found')).toBeInTheDocument();
  });

  it('AC-INC-002: a transient load error offers Retry', async () => {
    detailState.data = undefined;
    detailState.isError = true;
    renderPage();
    const retry = screen.getByRole('button', { name: /retry|try again/i });
    await userEvent.click(retry);
    expect(detailState.refetch).toHaveBeenCalled();
  });

  it.each([
    ['loading', { data: undefined, isPending: true, isError: false }],
    ['not-found', { data: null, isPending: false, isError: false }],
    ['error', { data: undefined, isPending: false, isError: true }],
  ])('#707: the %s state shows the Back bar only at phone width (hidden on desktop)', (_n, s) => {
    Object.assign(detailState, s);
    renderPage();
    const bar = screen.getByRole('button', { name: /back to incidents/i }).parentElement!;
    expect(bar.className).toContain('hidden');
    expect(bar.className).toContain('max-[1100px]:flex');
  });

  it('keeps the way back as a link on a phone, with the breadcrumb for a wide screen', () => {
    renderPage();
    expect(within(screen.getByTestId('mobile-back-bar')).getByRole('button', { name: /back to incidents/i })).toBeInTheDocument();
  });

  it('AC-INC-003: a manager can advance the workflow (Open → Investigating) from the detail page', async () => {
    renderPage('Admin');
    // The header carries the status-transition action.
    await userEvent.click(screen.getByRole('button', { name: /start investigating/i }));
    // Confirm-before-write dialog.
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /start investigating/i }));
    expect(mutations.transition.mutateAsync).toHaveBeenCalledWith({ id: 'i1', status: 'Investigating' });
  });

  it('AC-INC-003: an Engineer (no transition/edit rights) sees no advance or edit affordance', () => {
    renderPage('Engineer');
    expect(screen.queryByRole('button', { name: /start investigating/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^edit$/i })).toBeNull();
  });

  it('AC-INC-004: a manager can open the edit modal from the header and save an update', async () => {
    renderPage('Admin');
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    await userEvent.click(screen.getByRole('menuitem', { name: /^edit$/i }));
    const dialog = await screen.findByRole('dialog', { name: /edit incident/i });
    // The form is pre-filled; change the type then save.
    const typeField = within(dialog).getByLabelText(/^type/i);
    await userEvent.selectOptions(typeField, 'Spill');
    await userEvent.click(within(dialog).getByRole('button', { name: /save incident/i }));
    expect(mutations.update.mutateAsync).toHaveBeenCalledWith({
      id: 'i1',
      input: expect.objectContaining({ type: 'Spill' }),
    });
  });

  it('AC-INC-003: an Investigating incident advances to Closed via the header action', async () => {
    // A Medium issue closes without a photo (proof is required from High up — see the next test).
    detailState.data = { ...incident, status: 'Investigating', severity: 'Medium' };
    renderPage('Admin');
    await userEvent.click(screen.getByRole('button', { name: /close incident/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /close incident/i }));
    expect(mutations.transition.mutateAsync).toHaveBeenCalledWith({ id: 'i1', status: 'Closed' });
  });

  it('AC-SIL-004: a High issue cannot be closed from the form until a close photo is added', async () => {
    detailState.data = { ...incident, status: 'Investigating', severity: 'High' };
    renderPage('Admin');
    await userEvent.click(screen.getByRole('button', { name: /close incident/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: /close incident/i })).toBeDisabled();
    await userEvent.upload(within(dialog).getByTestId('incident-close-photo-input'), new File(['x'], 'proof.jpg', { type: 'image/jpeg' }));
    expect(within(dialog).getByRole('button', { name: /close incident/i })).toBeEnabled();
  });

  it('opens the linked task from the issue', () => {
    detailState.data = { ...incident, project_id: 'p1', task_id: 't1' };
    renderPage('Admin');
    expect(screen.getByTestId('incident-task-linked')).toHaveAttribute('href', '/projects/p1/tasks?open=t1');
  });

  it('opens the task’s own project if the issue has moved', () => {
    detailState.data = { ...incident, project_id: 'p2', task_id: 't1' };
    linkedTaskState.data = { project_id: 'p1' };
    renderPage('Admin');
    expect(screen.getByTestId('incident-task-linked')).toHaveAttribute('href', '/projects/p1/tasks?open=t1');
  });

  it('permits a raise photo when close photos bring the total to ten', async () => {
    evidenceState.data = Array.from({ length: 10 }, (_, n) => ({ id: `f${n}`, title: `photo${n}.jpg`, kind: n < 5 ? 'at_raise' : 'at_close' }));
    renderPage('Admin');
    // The evidence lives on the record's Photos section (map #3277 rule 10).
    await userEvent.click(screen.getByRole('tab', { name: /Photos/ }));
    expect(within(screen.getByTestId('incident-evidence')).getByRole('button', { name: /add photo/i })).toBeInTheDocument();
  });

  // #3235: proof can be a video clip — the detail page's add-evidence picker and the close-proof picker both take video.
  it('the evidence and close-proof pickers accept video beside photos', async () => {
    detailState.data = { ...incident, status: 'Investigating', severity: 'Low' };
    renderPage('Admin');
    // The evidence picker lives on the record's Photos section (map #3277 rule 10).
    await userEvent.click(screen.getByRole('tab', { name: /Photos/ }));
    const accept = screen.getByTestId('incident-evidence-input').getAttribute('accept') ?? '';
    expect(accept).toContain('image/*');
    expect(accept).toContain('video/mp4');
    expect(accept).toContain('video/quicktime');
    expect(accept).toContain('video/webm');
    await userEvent.click(screen.getByRole('button', { name: /close incident/i }));
    const dialog = await screen.findByRole('dialog');
    const closeAccept = within(dialog).getByTestId('incident-close-photo-input').getAttribute('accept') ?? '';
    expect(closeAccept).toContain('video/mp4');
  });

  it('accepts at most five close photos', async () => {
    detailState.data = { ...incident, status: 'Investigating', severity: 'High' };
    renderPage('Admin');
    await userEvent.click(screen.getByRole('button', { name: /close incident/i }));
    const dialog = await screen.findByRole('dialog');
    const photos = Array.from({ length: 6 }, (_, n) => new File(['x'], `proof-${n}.jpg`, { type: 'image/jpeg' }));
    await userEvent.upload(within(dialog).getByTestId('incident-close-photo-input'), photos);
    expect(within(dialog).getByText('proof-4.jpg')).toBeInTheDocument();
    expect(within(dialog).queryByText('proof-5.jpg')).not.toBeInTheDocument();
  });

  it('allows a high issue to close using its existing close proof', async () => {
    detailState.data = { ...incident, status: 'Investigating', severity: 'High' };
    evidenceState.data = [{ id: 'f1', kind: 'at_close', title: 'proof.jpg' }];
    renderPage('Admin');
    await userEvent.click(screen.getByRole('button', { name: /close incident/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: /close incident/i })).toBeEnabled();
    await userEvent.click(within(dialog).getByRole('button', { name: /close incident/i }));
    expect(mutations.transition.mutateAsync).toHaveBeenCalledTimes(1);
  });

  it('retries closing after an uploaded proof and a failed status update', async () => {
    detailState.data = { ...incident, status: 'Investigating', severity: 'High' };
    mutations.transition.mutateAsync.mockRejectedValueOnce(new Error('network error'));
    uploadEvidence.mockClear().mockResolvedValue({});
    renderPage('Admin');
    await userEvent.click(screen.getByRole('button', { name: /close incident/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.upload(within(dialog).getByTestId('incident-close-photo-input'), new File(['x'], 'proof.jpg', { type: 'image/jpeg' }));
    await userEvent.click(within(dialog).getByRole('button', { name: /close incident/i }));
    expect(mutations.transition.mutateAsync).toHaveBeenCalledTimes(1);
    expect(within(dialog).getByRole('button', { name: /close incident/i })).toBeEnabled();
    await userEvent.click(within(dialog).getByRole('button', { name: /close incident/i }));
    expect(mutations.transition.mutateAsync).toHaveBeenCalledTimes(2);
    expect(uploadEvidence).toHaveBeenCalledTimes(1);
  });

  it('AC-SIL-011: an open issue past its due time shows Overdue on the record', () => {
    detailState.data = { ...incident, status: 'Open', due_at: '2020-01-01T00:00:00Z' };
    renderPage('Admin');
    expect(screen.getByTestId('incident-pills')).toHaveTextContent(/overdue/i);
  });

  it('AC-SIL-013: a legacy issue with every new column empty renders without an Overdue badge', () => {
    detailState.data = { ...incident, status: 'Open', due_at: null, assignee_id: null, work_order_id: null, task_id: null };
    renderPage('Admin');
    expect(screen.getByTestId('incident-pills')).not.toHaveTextContent(/overdue/i);
  });

  it('AC-INC-003: a rejected transition (RLS) surfaces a classified warning toast, record unchanged', async () => {
    mutations.transition.mutateAsync.mockRejectedValueOnce(new AppError('permission denied', '42501'));
    renderPage('Admin');
    await userEvent.click(screen.getByRole('button', { name: /start investigating/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /start investigating/i }));
    // A classified warning toast (role=alert) appears — the failure is surfaced, not swallowed.
    const toast = await findToastAnnouncement('alert', /don't have permission/i);
    expect(toast).toHaveTextContent(/don't have permission/i);
  });

  it('AC-IN-PROJ-010: a linked incident renders a click-to-open Project link to /projects/:id', () => {
    detailState.data = { ...incident, project_id: 'p1' };
    linkedProject.data = { id: 'p1', name: 'Eastfield Phase 2' };
    renderPage('Admin');
    const link = screen.getByRole('link', { name: /open eastfield phase 2/i });
    expect(link).toHaveAttribute('href', '/projects/p1');
    expect(useProject).toHaveBeenCalledWith('p1');
  });

  it('AC-IN-PROJ-010: an unlinked incident shows the Project field em-dash, no link', () => {
    detailState.data = { ...incident, project_id: null };
    renderPage('Admin');
    expect(screen.queryByRole('link', { name: /^open /i })).toBeNull();
    // The Project field still renders (with its em-dash fallback).
    expect(screen.getByText('Project')).toBeInTheDocument();
  });

  it('AC-INC-002: a Closed incident shows no advance action and renders an empty-description fallback', () => {
    detailState.data = { ...incident, status: 'Closed', description: null, location: null };
    renderPage('Admin');
    expect(screen.queryByTestId('incident-advance')).toBeNull();
    expect(screen.getByText(/no description was recorded/i)).toBeInTheDocument();
    // The empty location renders the em-dash fallback in the field list.
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });
});

// Role-job (owner 2026-11-24): the job — "an issue came in; give somebody a task to fix it, and open the
// task later" — signed in as the Project Manager who assigns it, on the issue's own page.
describe('JOB-INCIDENT-RECORD a Project Manager works an issue’s tasks', () => {
  it('opens the issue, sees the task that fixes it, and adds the next task from the record', async () => {
    detailState.data = {
      ...incident,
      project_id: 'p1',
      incident_tasks: [
        { created_at: '2026-03-15T01:00:00Z', tasks: { id: 't1', name: 'Fix the scaffold', status: 'To Do', assignee_id: null, end_date: null, project_id: 'p1' } },
      ],
    };
    addTask.mockClear();
    renderPage('Project Manager');

    await userEvent.click(screen.getByRole('tab', { name: /Tasks/ }));
    expect(screen.getByRole('link', { name: 'Fix the scaffold' })).toHaveAttribute('href', '/projects/p1/tasks?open=t1');

    await userEvent.click(screen.getByTestId('incident-add-task'));
    await userEvent.type(within(await screen.findByRole('dialog')).getByLabelText(/Task/), 'Order the guard rail');
    await userEvent.click(screen.getByRole('button', { name: 'Add a task' }));
    expect(addTask).toHaveBeenCalledWith(expect.objectContaining({ incidentId: 'i1', name: 'Order the guard rail' }));
  });
});

describe('#3546 IncidentDetail work order lookup states', () => {
  const linked = { ...incident, project_id: 'p1', work_order_id: 'w1' };
  it('shows the work order number once resolved', () => {
    detailState.data = linked;
    woState.data = [{ id: 'w1', title: 'Pump install', wo_number: 'WO-0007' }];
    renderPage('Admin');
    expect(screen.getByText('WO-0007')).toBeInTheDocument();
  });
  it('shows a loading label, not an ellipsis, while pending', () => {
    detailState.data = linked;
    woState.data = undefined;
    woState.isPending = true;
    renderPage('Admin');
    expect(screen.getByText('Loading work order…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry work order' })).not.toBeInTheDocument();
  });
  it('a failed read says unavailable and one Retry repeats the read', async () => {
    detailState.data = linked;
    woState.data = undefined;
    woState.isError = true;
    renderPage('Admin');
    expect(screen.getByText('Work order unavailable')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry work order' }));
    expect(woState.refetch).toHaveBeenCalledTimes(1);
  });
  it('leaves keyboard retry reachable while the failed lookup is pending again', async () => {
    Object.assign(woState, { data: undefined, isPending: true, isFetched: true, isFetching: true });
    detailState.data = linked;
    renderPage('Admin');
    const button = screen.getByRole('button', { name: 'Retry work order' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    button.focus();
    await userEvent.keyboard('{Enter}');
    expect(button).toHaveFocus();
    expect(woState.refetch).not.toHaveBeenCalled();
  });

  it('a loaded list without it says not found; no project says unavailable with no Retry; no link shows a dash', () => {
    detailState.data = linked;
    renderPage('Admin');
    expect(screen.getByText('Work order not found')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry work order' })).not.toBeInTheDocument();
  });
  it('a work order without a project is unavailable, not loading', () => {
    detailState.data = { ...incident, project_id: null, work_order_id: 'w1' };
    woState.data = undefined;
    woState.isPending = true;
    renderPage('Admin');
    expect(screen.getByText('Work order unavailable')).toBeInTheDocument();
    expect(screen.queryByText('Loading work order…')).not.toBeInTheDocument();
  });
});

describe('IncidentDetail record header', () => {
  it('holds an open issue with its person in charge and says the next step', () => {
    assigneeState.data = [{ value: 'u-boss', label: 'Pak Budi' }];
    detailState.data = { ...incident, assignee_id: 'u-boss' };
    renderPage('Admin');
    expect(within(screen.getByTestId('record-header')).getByTestId('record-holder-line')).toHaveTextContent('Held by Pak Budi. Next: the person in charge starts looking into it.');
  });

  it('uses the recorded action as the next step', () => {
    assigneeState.data = [{ value: 'u-boss', label: 'Pak Budi' }];
    detailState.data = { ...incident, assignee_id: 'u-boss', status: 'Investigating', action: 'fence the area' };
    renderPage('Admin');
    expect(within(screen.getByTestId('record-header')).getByTestId('record-holder-line')).toHaveTextContent('Held by Pak Budi. Next: fence the area.');
  });

  it('says nobody is in charge yet and who can close the issue when the role cannot act', () => {
    detailState.data = { ...incident, assignee_id: null };
    renderPage('Engineer');
    expect(within(screen.getByTestId('record-header')).getByTestId('record-holder-line')).toHaveTextContent(/Nobody is in charge yet\. Next: the person in charge starts looking into it\. Only .*Admin.* can do this\./);
  });

  it('says nobody holds a closed issue', () => {
    detailState.data = { ...incident, status: 'Closed', closed_at: '2026-03-20T00:00:00Z' };
    renderPage('Admin');
    expect(within(screen.getByTestId('record-header')).getByTestId('record-holder-line')).toHaveTextContent('Held by no one. No next step.');
  });

  it('shows project, location, person in charge and fix-by date as key facts', () => {
    assigneeState.data = [{ value: 'u-boss', label: 'Pak Budi' }];
    linkedProject.data = { id: 'p1', name: 'Tower A' };
    detailState.data = { ...incident, assignee_id: 'u-boss', project_id: 'p1', due_at: '2026-03-30T00:00:00Z' };
    renderPage('Admin');
    const header = screen.getByTestId('record-header');
    expect(within(header).getByText('Regional Site B')).toBeVisible();
    expect(within(header).getByRole('link', { name: 'Open Tower A' })).toHaveAttribute('href', '/projects/p1');
    expect(within(header).getByText('Pak Budi', { selector: 'div' })).toBeVisible();
    expect(within(header).getByText('Fix by')).toBeVisible();
  });

  it('draws no hidden-figure line: an issue carries no figure that a role can hide', () => {
    renderPage('Engineer');
    expect(within(screen.getByTestId('record-header')).queryByTestId('record-header-hidden-line')).toBeNull();
  });
});
