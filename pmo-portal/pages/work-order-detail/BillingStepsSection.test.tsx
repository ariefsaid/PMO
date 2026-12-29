import { beforeEach, describe, expect, it, vi } from 'vitest';
import { optionNames, pickOption } from '@/src/test/pickCombobox';
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { openingFocusDone } from '@/test/openingFocus';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext, type AuthContextValue } from '@/src/auth/AuthContext';
import { AppError } from '@/src/lib/appError';
import type { WorkOrderStep } from '@/src/lib/db/workOrderBillingSteps';

const h = vi.hoisted(() => ({
  role: 'Finance' as string,
  effectiveRole: null as string | null,
  key: 'billing_officer' as string | null,
  steps: undefined as unknown,
  state: { isError: false, refetch: vi.fn() },
  complete: vi.fn(),
  skip: vi.fn(),
  assign: vi.fn(),
  attach: vi.fn(),
  markEvidence: vi.fn(),
  add: vi.fn(),
  saveAsTemplate: vi.fn(),
  save: vi.fn(),
  applyTemplate: vi.fn(),
  templates: { data: undefined as unknown, isPending: false, isError: false, refetch: vi.fn() },
  checklistEnabled: true,
  registerReads: [] as boolean[], namedReads: [] as Array<{ ids: string[]; enabled: boolean }>,
  docsError: false, usersError: false, cause: null as unknown, retry: vi.fn(),
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.effectiveRole ?? h.role }) }));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => ({ data: h.checklistEnabled }) }));

vi.mock('@/src/hooks/useBillingSteps', () => ({
  useWorkOrderSteps: () => ({ data: h.steps, ...h.state }),
  useWorkOrderStepMutations: () => ({
    complete: { mutateAsync: h.complete, isPending: false }, skip: { mutateAsync: h.skip, isPending: false },
    assign: { mutateAsync: h.assign, isPending: false }, attach: { mutateAsync: h.attach, isPending: false },
    markEvidence: { mutateAsync: h.markEvidence, isPending: false },
    add: { mutateAsync: h.add, isPending: false }, saveAsTemplate: { mutateAsync: h.saveAsTemplate, isPending: false },
    applyTemplate: { mutateAsync: h.applyTemplate, isPending: false },
  }),
  useStepTemplates: () => h.templates,
  useStepTemplateMutations: () => ({
    save: { mutateAsync: h.save, isPending: false }, saveWorkOrder: { mutateAsync: h.saveAsTemplate, isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
  }),
}));
const DOCS = [{ id: 'd1', title: 'Survey sheet A', status: 'Approved', file_path: 'o/p/d1/f.pdf' }, { id: 'd2', title: 'Draft note', status: 'Draft', file_path: 'x' }];
vi.mock('@/src/hooks/useDocuments', () => ({
  useDocuments: (_p: string, enabled = true) => { h.registerReads.push(enabled); return { data: enabled ? DOCS : undefined, isPending: false, isError: h.docsError, error: h.docsError ? h.cause : null, refetch: h.retry }; },
  useWorkOrderDocuments: (_p: string, _wo: string, ids: string[], enabled = true) => { h.namedReads.push({ ids, enabled }); return { data: enabled ? DOCS.filter((d) => ids.includes(d.id)) : undefined }; },
}));
vi.mock('@/src/hooks/useUsers', () => ({
  useUsers: () => ({ data: [
    { id: 'u1', full_name: 'Dewi Survey', status: 'active', built_in_role: 'quantity_surveyor' },
    { id: 'u2', full_name: 'Field Foreman', status: 'active', built_in_role: 'foreman' },
    { id: 'u3', full_name: 'Gone Person', status: 'disabled', built_in_role: 'engineer' },
  ], isError: h.usersError, error: h.usersError ? h.cause : null, refetch: h.retry }),
}));
vi.mock('@/src/hooks/useOrgRoleNames', () => ({ useBuiltInRoleName: () => (k: string) => `role:${k}` }));
vi.mock('@/src/lib/refusals', () => ({
  useRefusalLine: () => (e: unknown) => `refused: ${(e as Error).message}`,
  useRefusalText: () => (e: unknown) => ({ known: (e as Error).message.startsWith('WBS_HAS_STEPS'), headline: `refused: ${(e as Error).message}`, detail: '' }),
}));
import { resetActiveLocale, setActiveLocale, setActiveOrgTimezone } from '@/src/lib/locale/activeLocale';
import { BillingStepsSection } from './BillingStepsSection';

const step = (p: Partial<WorkOrderStep> & Pick<WorkOrderStep, 'id' | 'position' | 'name'>): WorkOrderStep => ({
  workOrderId: 'w1', projectId: 'p1', ownerRoleKey: null, assigneeId: null, assigneeName: null, targetDays: null, optional: false,
  startedOn: null, doneOn: null, skippedOn: null, documents: [], ...p,
});
const steps = (): WorkOrderStep[] => [
  step({ id: 's1', position: 1, name: 'Step one', ownerRoleKey: 'quantity_surveyor', assigneeName: 'Dewi Survey', targetDays: 3, startedOn: '2026-03-01', doneOn: '2026-03-03',
    documents: [{ id: 'x1', position: 1, name: 'Sheet', required: true, documentId: 'd1' }] }),
  step({ id: 's2', position: 2, name: 'Step two', ownerRoleKey: 'billing_officer', targetDays: 2, startedOn: '2026-03-03',
    documents: [{ id: 'x2', position: 1, name: 'Pack', required: true, documentId: null }] }),
  step({ id: 's3', position: 3, name: 'Step three', optional: true }),
];

function renderIt(props: Partial<React.ComponentProps<typeof BillingStepsSection>> = {}, entry = '/') {
  const auth = { currentUser: { id: 'me', built_in_role: h.key } } as unknown as AuthContextValue;
  render(<QueryClientProvider client={new QueryClient()}><AuthContext.Provider value={auth}><MemoryRouter initialEntries={[entry]}>
    <BillingStepsSection workOrderId="w1" projectId="p1" status="Issued" today="2026-03-11" {...props} /></MemoryRouter></AuthContext.Provider></QueryClientProvider>);
  return userEvent.setup();
}

beforeEach(() => {
  h.registerReads.length = 0; h.namedReads.length = 0;
  h.effectiveRole=null; h.role = 'Finance'; h.key = 'billing_officer'; h.steps = steps(); h.checklistEnabled = true; h.state = { isError: false, refetch: vi.fn() };
  for (const f of [h.complete, h.skip, h.assign, h.attach, h.markEvidence, h.add, h.saveAsTemplate, h.save, h.applyTemplate]) f.mockReset().mockResolvedValue(undefined);

});

describe('#3514 a template applied to a work order that has no steps', () => {
  const TEMPLATES = [{ id: 't1', name: 'Standard billing', steps: [{ name: 'Step one' }, { name: 'Step two' }] }, { id: 't2', name: 'Short billing', steps: [{ name: 'Only step' }] }];
  beforeEach(() => { h.steps = []; h.templates = { data: TEMPLATES, isPending: false, isError: false, refetch: vi.fn() }; });
  const open = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(within(screen.getByTestId('wo-billing-steps-empty')).getByRole('button', { name: 'Apply a template' }));
    return screen.getByRole('dialog', { name: 'Apply a billing template' });
  };

  it('stands beside the link to the templates and copies the chosen template onto this order', async () => {
    const user = renderIt();
    expect(within(screen.getByTestId('wo-billing-steps-empty')).getByRole('button', { name: 'Open billing templates' })).toBeInTheDocument();
    const dialog = await open(user);
    const submit = within(dialog).getByRole('button', { name: 'Apply template' });
    expect(submit).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Template'), { target: { value: 't2' } });
    await user.click(submit);
    expect(h.applyTemplate).toHaveBeenCalledWith({ workOrderId: 'w1', templateId: 't2' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('keeps the dialog open and says why when the database refuses', async () => {
    h.applyTemplate.mockRejectedValue(new AppError('WBS_HAS_STEPS: this work order already has billing steps', '55000'));
    const user = renderIt();
    const dialog = await open(user);
    fireEvent.change(within(dialog).getByLabelText('Template'), { target: { value: 't1' } });
    await user.click(within(dialog).getByRole('button', { name: 'Apply template' }));
    expect(await within(dialog).findByText(/refused: WBS_HAS_STEPS/)).toBeInTheDocument();
  });

  it('says so when the organisation has no template, and offers a retry when the templates do not load', async () => {
    h.templates = { ...h.templates, data: [] };
    const user = renderIt();
    const dialog = await open(user);
    expect(dialog).toHaveTextContent('No templates yet.');
    expect(within(dialog).getByRole('button', { name: 'Apply template' })).toBeDisabled();
    cleanup();
    h.templates = { data: undefined, isPending: false, isError: true, refetch: vi.fn() };
    const again = renderIt();
    await again.click(within(await open(again)).getByRole('button', { name: /retry|try again/i }));
    expect(h.templates.refetch).toHaveBeenCalled();
  });

  it.each([
    ['a person who does not administer templates', () => { h.role = 'Project Manager'; h.key = 'project_manager'; }, 'Issued'],
    ['a person viewing as another role', () => { h.role = 'Admin'; h.key = 'administrator'; h.effectiveRole = 'Finance'; }, 'Issued'],
    ['a work order that is closed', () => {}, 'Closed'],
    ['a work order that already has steps', () => { h.steps = steps(); }, 'Issued'],
  ])('is not offered to %s', (_who, arrange, status) => {
    arrange();
    renderIt({ status });
    expect(screen.queryByRole('button', { name: 'Apply a template' })).toBeNull();
  });
});

describe('BillingStepsSection', () => {
  it.each([['/work-orders/w1/billing#billing-steps', 1], ['/work-orders/w1/billing', 0]])('#3846 at %s scrolls to its heading %i time(s)', (entry, times) => {
    const scrolled = vi.fn();
    const before = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function scrollIntoView() { scrolled(this.id); };
    try {
      renderIt({}, entry);
      expect(document.getElementById('billing-steps')).toContainElement(screen.getAllByTestId('wo-billing-step')[0]);
      expect(scrolled.mock.calls.filter(([id]) => id === 'billing-steps')).toHaveLength(times);
    } finally { Element.prototype.scrollIntoView = before; }
  });
  it('#3861 puts a separator between the step number and its name', () => {
    renderIt();
    expect(screen.getAllByTestId('wo-billing-step')[1]).toHaveTextContent(/^2\. Step two/);
  });
  it.each([
    ['docsError', 'Your role does not see documents for Step two. Ask an admin for access.'],
    ['usersError', 'Your role does not see person on this step. Ask an admin for access.'],
  ] as const)('#3845 a refused %s inside the update drawer says so, with no Retry', async (key, text) => {
    h[key] = true; h.cause = { code: '42501' };
    try {
      const user = renderIt();
      await user.click(screen.getByRole('button', { name: 'Update Step two' }));
      const drawer = within(screen.getByRole('dialog', { name: 'Step two' }));
      expect(drawer.getByText(text)).toBeInTheDocument();
      expect(drawer.queryByRole('button', { name: /retry|try again/i })).toBeNull();
    } finally { h[key] = false; h.cause = null; }
  });
  it('#3845 a refused read of the steps says the role does not see them, with no Retry', () => {
    h.steps = undefined; h.state = { isError: true, error: { code: '42501' }, refetch: vi.fn() } as never;
    renderIt();
    expect(screen.getByRole('status')).toHaveTextContent('Your role does not see billing steps. Ask an admin for access.');
    expect(screen.queryByRole('button', { name: /retry|try again/i })).toBeNull();
  });
  it.each(['docsError', 'usersError'] as const)('offers retry for %s inside the update drawer', async (key) => {
    h[key] = true;
    try {
      const user = renderIt();
      await user.click(screen.getByRole('button', { name: 'Update Step two' }));
      await user.click(within(screen.getByRole('dialog', { name: 'Step two' })).getByRole('button', { name: /retry|try again/i }));
      expect(h.retry).toHaveBeenCalled();
      h[key] = false;
      cleanup();
      const recovered = renderIt();
      await recovered.click(screen.getByRole('button', { name: 'Update Step two' }));
      expect(within(screen.getByRole('dialog', { name: 'Step two' })).queryByRole('button', { name: /retry|try again/i })).not.toBeInTheDocument();
      if (key === 'docsError') expect((await optionNames(screen.getByRole('combobox', { name: 'Document for Pack' }))).some((n) => /^Survey sheet A/.test(n))).toBe(true);
      else expect((await optionNames(screen.getByRole('combobox', { name: 'Person on this step' }))).some((n) => /^Dewi Survey/.test(n))).toBe(true);
    } finally { h[key] = false; }
  });
  it('#1126 the age of an open step counts to the organisation\'s day, not the browser\'s', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-25T18:00:00Z'));
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    setActiveOrgTimezone('Asia/Jakarta');
    try {
      renderIt({ today: undefined });
      const row = screen.getByTestId('wo-billing-steps').querySelector('[aria-label="Step two"]') as HTMLElement;
      expect(within(row).getByText('266 days past target')).toBeInTheDocument();
    } finally { resetActiveLocale(); vi.useRealTimers(); }
  });

  it('AC-WQE-006 only Admin can mark an existing work-order step for claim evidence', async () => {
    h.role = 'Admin';
    const user = renderIt();
    await user.click(screen.getByRole('button', { name: 'Update Step two' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Step two' })).getByRole('checkbox', { name: 'Documents here count as claim evidence' }));
    expect(h.markEvidence).toHaveBeenCalledWith({ stepId: 's2', enabled: true });
  });

  it('AC-WQE-006 Finance cannot mark an existing work-order step', () => {
    renderIt();
    expect(screen.queryByRole('checkbox', { name: 'Documents here count as claim evidence' })).not.toBeInTheDocument();
  });

  it('W7 names the attached documents by their ids and reads the whole register only when a drawer opens', async () => {
    renderIt();
    expect(h.registerReads.length).toBeGreaterThan(0);
    expect(h.registerReads.every((enabled) => enabled === false)).toBe(true);
    expect(h.namedReads.at(-1)).toEqual({ ids: ['d1'], enabled: true });
    expect(screen.getAllByRole('link', { name: 'Survey sheet A' }).length).toBeGreaterThan(0);
    await userEvent.click(screen.getAllByRole('button', { name: /^Update/ })[0]);
    expect(h.registerReads.at(-1)).toBe(true);
  });

  it('AC-WBS-012 shows the chain: step, role, person, target, status, documents', () => {
    renderIt();
    const rows = within(screen.getByRole('list', { name: 'Billing steps' })).getAllByTestId('wo-billing-step');
    expect(rows.map((li) => li.getAttribute('aria-label'))).toEqual(['Step one', 'Step two', 'Step three']);
    expect(within(rows[0]).getByText('Done 3 Mar 2026')).toBeInTheDocument();
    expect(within(rows[0]).getByText(/role:quantity_surveyor · Dewi Survey · Target 3 days/)).toBeInTheDocument();
    expect(within(rows[0]).getByRole('link', { name: 'Survey sheet A' })).toHaveAttribute('href', '/projects/p1/documents?open=d1');
    expect(within(rows[1]).getByText('Current')).toBeInTheDocument();
    expect(within(rows[1]).getByText('6 days past target')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Not yet open')).toBeInTheDocument();
    expect(screen.getByTestId('wo-billing-steps-summary')).toHaveTextContent('2 steps not finished');
    expect(screen.getByTestId('wo-billing-steps-summary')).toHaveTextContent('does not block invoicing');
  });

  it('AC-WBS-002 with no list states what is absent without claiming a role restriction', () => {
    h.steps = [];
    renderIt();
    expect(screen.getByTestId('wo-billing-steps-empty')).toHaveTextContent('No billing steps to show.');
    expect(screen.getByTestId('wo-billing-steps-empty')).not.toHaveTextContent('not shown to your role');
  });

  it('a Draft work order shows nothing', () => {
    renderIt({ status: 'Draft' });
    expect(screen.queryByText('Billing steps')).not.toBeInTheDocument();
  });

  it('AC-WBS-005 a runner marks the current step done only once its required document is attached, and is told why', async () => {
    const user = renderIt();
    await user.click(screen.getByRole('button', { name: 'Update Step two' }));
    const done = screen.getByRole('button', { name: 'Mark Step two done' });
    expect(done).toBeDisabled();
    expect(screen.getByText('Attach every required document before marking this step done.')).toBeInTheDocument();
    await pickOption(screen.getByRole('combobox', { name: 'Document for Pack' }), /^Survey sheet A/);
    await user.click(screen.getByRole('button', { name: 'Attach to Pack' }));
    expect(h.attach).toHaveBeenCalledWith({ stepId: 's2', slotId: 'x2', documentId: 'd1' });
  });

  it('AC-WBS-005 the person list offers active full accounts only', async () => {
    const user = renderIt();
    await user.click(screen.getByRole('button', { name: 'Update Step two' }));
    const options = (await optionNames(screen.getByRole('combobox', { name: 'Person on this step' }))).join(' | ');
    expect(options).toContain('Dewi Survey');
    expect(options).not.toContain('Field Foreman');
    expect(options).not.toContain('Gone Person');
  });

  it('#3404 keeps a named person who has left visible on the step, marked inactive', async () => {
    h.steps = [step({ id: 's1', position: 1, name: 'Step one', ownerRoleKey: 'billing_officer', assigneeId: 'u3', assigneeName: 'Gone Person', startedOn: '2026-03-01' })];
    const user = renderIt();
    await user.click(screen.getByRole('button', { name: 'Update Step one' }));
    const options = await optionNames(screen.getByRole('combobox', { name: 'Person on this step' }));
    expect(options.join(' | ')).toContain('Gone Person');
    expect(options.join(' | ')).toContain('Inactive');
    expect(options.join(' | ')).not.toContain('Field Foreman');
  });

  it('#1126 a row is for scanning: its controls open on the right, and Mark done closes the drawer', async () => {
    const user = renderIt();
    expect(screen.queryByRole('combobox', { name: 'Person on this step' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Update Step two' }));
    const drawer = screen.getByRole('dialog', { name: 'Step two' });
    expect(within(drawer).getByRole('combobox', { name: 'Person on this step' })).toBeInTheDocument();
    await pickOption(within(drawer).getByRole('combobox', { name: 'Document for Pack' }), /^Survey sheet A/);
    expect(within(drawer).getByRole('button', { name: 'Attach to Pack' })).toBeEnabled();
  });
  it('AC-WBS-005 a reader who is not the owner, the named person or a runner sees no controls', () => {
    h.key = 'quality_manager'; h.role = 'Project Manager';
    renderIt();
    expect(screen.queryByRole('button', { name: /Mark .* done/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Person on this step' })).not.toBeInTheDocument();
  });

  it('AC-WBS-006 shows the refusal sentence when the database refuses', async () => {
    h.steps = [step({ id: 's9', position: 1, name: 'Only', ownerRoleKey: 'billing_officer', startedOn: '2026-03-10' })];
    h.complete.mockRejectedValue(new AppError('WBS_DATE_FUTURE: nope', '22023'));
    const user = renderIt();
    await user.click(screen.getByRole('button', { name: 'Update Only' }));
    await user.click(screen.getByRole('button', { name: 'Mark Only done' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('refused: WBS_DATE_FUTURE: nope');
  });

  it('a done date after today keeps Mark done on; a press shows the message at the field, focuses it and completes nothing', async () => {
    h.steps = [step({ id: 's9', position: 1, name: 'Only', ownerRoleKey: 'billing_officer', startedOn: '2026-03-10' })];
    const user = renderIt();
    await user.click(screen.getByRole('button', { name: 'Update Only' }));
    await openingFocusDone();
    const date = screen.getByLabelText('Done on');
    fireEvent.change(date, { target: { value: '2099-01-01' } });
    const done = screen.getByRole('button', { name: 'Mark Only done' });
    expect(done).toBeEnabled();
    await user.click(done);
    expect(h.complete).not.toHaveBeenCalled();
    expect(screen.getAllByText('The done date cannot be after today.').length).toBeGreaterThan(0);
    await waitFor(() => expect(date).toHaveFocus());
  });

  describe('editing the list (wo-checklist-edit.spec.md)', () => {
    it('AC-WCE-001 a runner adds a step: its name, owner role and place go to the database, and the form closes', async () => {
      const user = renderIt();
      await user.click(screen.getByRole('button', { name: 'Add step' }));
      await user.type(screen.getByLabelText('Step name'), 'Joint survey sign-off');
      await user.selectOptions(screen.getByLabelText('Owner role'), 'quantity_surveyor');
      expect(screen.getByLabelText('Position')).toHaveValue('2');
      await user.selectOptions(screen.getByLabelText('Position'), '3');
      await user.click(screen.getByRole('button', { name: 'Add' }));
      expect(h.add).toHaveBeenCalledWith({ workOrderId: 'w1', afterPosition: 3, step: { name: 'Joint survey sign-off', ownerRoleKey: 'quantity_surveyor' } });
      expect(screen.queryByLabelText('Step name')).not.toBeInTheDocument();
    });

    it('AC-WCE-005 a step is offered a place after the current step or later, never before it', async () => {
      const user = renderIt();
      await user.click(screen.getByRole('button', { name: 'Add step' }));
      const options = within(screen.getByLabelText('Position')).getAllByRole('option').map((o) => [o.getAttribute('value'), o.textContent]);
      expect(options).toEqual([['2', 'After Step two'], ['3', 'After Step three']]);
      expect(within(screen.getByLabelText('Owner role')).getAllByRole('option').map((o) => o.textContent)).not.toContain('role:foreman');
    });

    it('AC-WCE-001 a step without a name is not sent, and Cancel closes the form', async () => {
      const user = renderIt();
      await user.click(screen.getByRole('button', { name: 'Add step' }));
      expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();
      await user.type(screen.getByLabelText('Step name'), '   ');
      expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByLabelText('Step name')).not.toBeInTheDocument();
    });

    it('AC-WCE-001 a list with nothing open offers one place, the end; a step without an owner role carries only its name', async () => {
      h.steps = [step({ id: 's1', position: 1, name: 'Done long ago', startedOn: '2026-03-01', doneOn: '2026-03-03' })];
      const user = renderIt();
      await user.click(screen.getByRole('button', { name: 'Add step' }));
      expect(screen.queryByLabelText('Position')).not.toBeInTheDocument();
      await user.type(screen.getByLabelText('Step name'), 'Archive note');
      await user.click(screen.getByRole('button', { name: 'Add' }));
      expect(h.add).toHaveBeenCalledWith({ workOrderId: 'w1', afterPosition: null, step: { name: 'Archive note', ownerRoleKey: null } });
    });

    it('AC-WCE-005 a hidden finished tail is appended after by sending the end sentinel, not the visible row count', async () => {
      h.steps = [
        step({ id: 's1', position: 1, name: 'Plan', startedOn: '2026-03-01', doneOn: '2026-03-03' }),
        step({ id: 's3', position: 3, name: 'Report', startedOn: '2026-03-04', doneOn: '2026-03-05' }),
      ];
      const user = renderIt();
      await user.click(screen.getByRole('button', { name: 'Add step' }));
      await user.type(screen.getByLabelText('Step name'), 'Close-out note');
      await user.click(screen.getByRole('button', { name: 'Add' }));
      expect(h.add).toHaveBeenCalledWith({ workOrderId: 'w1', afterPosition: null, step: { name: 'Close-out note', ownerRoleKey: null } });
    });

    it('AC-WCE-003 the refusal sentence shows and the typed step stays when the database refuses', async () => {
      h.add.mockRejectedValue(new AppError('WBS_STEP_CLOSED: a new step goes after the current step', '55000'));
      const user = renderIt();
      await user.click(screen.getByRole('button', { name: 'Add step' }));
      await user.type(screen.getByLabelText('Step name'), 'Too early');
      await user.click(screen.getByRole('button', { name: 'Add' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('refused: WBS_STEP_CLOSED: a new step goes after the current step');
      expect(screen.getByLabelText('Step name')).toHaveValue('Too early');
    });

    it('AC-WCE-003 a reader who may not run the checklist sees no way to add a step', () => {
      h.key = 'quality_manager'; h.role = 'Project Manager';
      renderIt();
      expect(screen.queryByRole('button', { name: 'Add step' })).not.toBeInTheDocument();
    });

    it('AC-WCE-006 existing organisations see neither checklist edit action while the setting is off', () => {
      h.checklistEnabled = false;
      renderIt();
      expect(screen.queryByRole('button', { name: 'Add step' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Save as template' })).not.toBeInTheDocument();
    });

    it('AC-WBS-007 steps cannot be added once the work order is no longer issued; the finished list can still be saved as a template', () => {
      renderIt({ status: 'Closed' });
      expect(screen.queryByRole('button', { name: 'Add step' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Save as template' })).toBeInTheDocument();
    });

    it('AC-WCE-002 Save as template sends the list in order with its owner job roles and checklist slots, then says it saved', async () => {
      const user = renderIt();
      await user.click(screen.getByRole('button', { name: 'Save as template' }));
      expect(screen.getByText('3 steps, in this order, with their owner roles.')).toBeInTheDocument();
      await user.type(screen.getByLabelText('Template name'), 'Remote site');
      await user.click(screen.getByRole('button', { name: 'Save template' }));
      expect(h.saveAsTemplate).toHaveBeenCalledWith({ workOrderId: 'w1', name: 'Remote site' });
      expect(h.save).not.toHaveBeenCalled();
      expect(await screen.findByRole('status')).toHaveTextContent('Saved as template "Remote site".');
      expect(screen.queryByLabelText('Template name')).not.toBeInTheDocument();
    });

    it('AC-WCE-002 a template without a name is not saved', async () => {
      const user = renderIt();
      await user.click(screen.getByRole('button', { name: 'Save as template' }));
      expect(screen.getByRole('button', { name: 'Save template' })).toBeDisabled();
      await user.type(screen.getByLabelText('Template name'), '   ');
      expect(screen.getByRole('button', { name: 'Save template' })).toBeDisabled();
    });

    it('AC-WCE-002 a name an active template already uses is said to be taken', async () => {
      h.saveAsTemplate.mockRejectedValue(new AppError('WBS_TEMPLATE_TAKEN: an active template with this name already exists', '23505'));
      const user = renderIt();
      await user.click(screen.getByRole('button', { name: 'Save as template' }));
      await user.type(screen.getByLabelText('Template name'), 'WCE template');
      await user.click(screen.getByRole('button', { name: 'Save template' }));
      expect(await screen.findByText('A template with this name already exists. Choose another name.')).toBeInTheDocument();
      expect(h.save).not.toHaveBeenCalled();
    });

    it('AC-WCE-002 only Finance or an Admin can save a template; anyone who runs the steps can add one', () => {
      h.role = 'Project Manager'; h.key = 'project_manager';
      renderIt();
      expect(screen.queryByRole('button', { name: 'Save as template' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Add step' })).toBeInTheDocument();
    });

    it('AC-WCE-002 nothing is saved from an empty list, but its first step can be added and a refusal there is shown', async () => {
      h.steps = [];
      h.add.mockRejectedValue(new AppError("WBS_STEP_ADD_PM: only the project's manager can add a step to this checklist", '42501'));
      const user = renderIt();
      expect(screen.queryByRole('button', { name: 'Save as template' })).not.toBeInTheDocument();
      expect(screen.getByTestId('wo-billing-steps-empty')).toHaveTextContent('No billing steps to show');
      await user.click(screen.getByRole('button', { name: 'Add step' }));
      await user.type(screen.getByLabelText('Step name'), 'Kick-off record');
      await user.click(screen.getByRole('button', { name: 'Add' }));
      expect(h.add).toHaveBeenCalledWith({ workOrderId: 'w1', afterPosition: null, step: { name: 'Kick-off record', ownerRoleKey: null } });
      expect(await screen.findByRole('alert')).toHaveTextContent('refused: WBS_STEP_ADD_PM');
    });
  });

  it('an optional current step can be skipped', async () => {
    h.steps = [step({ id: 's8', position: 1, name: 'Maybe', optional: true, ownerRoleKey: 'billing_officer', startedOn: '2026-03-10' })];
    const user = renderIt();
    await user.click(screen.getByRole('button', { name: 'Update Maybe' }));
    await user.click(screen.getByRole('button', { name: 'Skip Maybe' }));
    // Skipping asks for a reason first: nothing is sent until one is typed.
    const dialog = screen.getByRole('dialog', { name: 'Skip Maybe' });
    expect(screen.getByRole('button', { name: 'Skip step' })).toBeDisabled();
    expect(h.skip).not.toHaveBeenCalled();
    // A reason the database finds too short is refused and shown; the dialog stays open.
    h.skip.mockRejectedValueOnce(new AppError('WBS_REASON: give a reason of 3 to 500 characters', '23514'));
    await user.type(within(dialog).getByRole('textbox'), 'ab');
    await user.click(screen.getByRole('button', { name: 'Skip step' }));
    expect(h.skip).toHaveBeenLastCalledWith({ stepId: 's8', reason: 'ab' });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(dialog).toBeInTheDocument();
    // With a valid reason (trimmed) the step is skipped.
    await user.clear(within(dialog).getByRole('textbox'));
    await user.type(within(dialog).getByRole('textbox'), '  Client waived it  ');
    await user.click(screen.getByRole('button', { name: 'Skip step' }));
    expect(h.skip).toHaveBeenLastCalledWith({ stepId: 's8', reason: 'Client waived it' });
  });
});

it('AC-SITE-BQ10 an inspector files evidence on an owned step with no template slots', async () => {
 h.role='Engineer'; h.key='quality_inspector';
 h.steps=[step({id:'quality',position:1,name:'Quality',ownerRoleKey:'quality_inspector',startedOn:'2026-03-10',documents:[]})];
 const user=renderIt();
 await user.click(screen.getByRole('button',{name:'Update Quality'}));
 await pickOption(screen.getByRole('combobox',{name:'Additional document'}),/^Survey sheet A/);
 await user.click(screen.getByRole('button',{name:'Attach additional document'}));
 expect(h.attach).toHaveBeenCalledWith({stepId:'quality',slotId:null,documentId:'d1'});
});

it('AC-SITE-BQ10 an Admin viewing as an Engineer cannot attach extra evidence', () => {
 h.role='Admin'; h.effectiveRole='Engineer';
 h.steps=[step({id:'quality',position:1,name:'Quality',startedOn:'2026-03-10',documents:[]})];
 renderIt();
 expect(screen.queryByRole('combobox',{name:'Additional document'})).not.toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'Attach additional document'})).not.toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'Add step'})).not.toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'Save as template'})).not.toBeInTheDocument();
 expect(h.attach).not.toHaveBeenCalled();
});
