import React from 'react';
import { MemoryRouter } from 'react-router';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';

/** #2670 (AC-LCM-018): Admin and Finance switch labour cost on, keep classes and rates; others do not see the section. */
const h = vi.hoisted(() => ({
  role: 'Admin' as string,
  users: [{ id: 'u1', full_name: 'Sam', email: 's@example.com', role: 'Engineer' }, { id: 'u2', full_name: 'Pat', email: 'p@example.com', role: 'Finance' }] as Array<{ id: string; full_name: string | null; email: string | null; role: string }>,
  enabled: false,
  assignments: [{ id: 'a1', workerId: 'w1', workerName: 'Budi', vendor: false, classId: 'c1', effectiveFrom: '2026-10-01', effectiveTo: null as string | null }],
  classes: [{ id: 'c1', code: 'direct', name: 'Direct', archivedAt: null }, { id: 'c2', code: 'guard', name: 'Guard', archivedAt: null }],
  rates: [{ id: 'r1', subjectKind: 'role', personId: null, workerId: null, roleKey: 'Engineer' as string | null, classId: 'c1', basis: 'hourly', amount: '50000.00',
    overtimeMultiplier: '1.50', dayHours: '8.00', monthHours: '173.00', effectiveFrom: '2026-11-01', effectiveTo: null }],
  repo: { applyInterval: vi.fn(), applyIfCurrent: vi.fn(), setEnabled: vi.fn(), renameClass: vi.fn(), addClass: vi.fn(), archiveClass: vi.fn(), saveRate: vi.fn(), savePersonRate: vi.fn(), endRate: vi.fn(), archiveRate: vi.fn(),
    saveAssignment: vi.fn(), endAssignment: vi.fn(), archiveAssignment: vi.fn() },
}));
vi.mock('@/src/hooks/useLabourCost', () => ({
  useLabourCostEnabled: () => ({ data: h.enabled, isError: false, refetch: async () => ({ data: h.enabled }) }),
  useLabourClasses: () => ({ data: h.enabled ? h.classes : undefined, isError: false, refetch: async () => ({ data: h.enabled ? h.classes : undefined }) }),
  useLabourRates: () => ({ data: h.enabled ? h.rates : undefined, isError: false, refetch: async () => ({ data: h.enabled ? h.rates : undefined }) }),
  useLabourRatePeople: () => ({ data: h.enabled ? { asOf: '2026-12-01', unpricedPeople: 0, unpricedHours: '0.00', people: [] } : undefined, isError: false, refetch: vi.fn() }),
  useLabourPersonRates: (key: { workerId: string | null; profileId: string | null } | null) => ({ data: key ? { person: { ...key, name: 'Sam', code: null, hasLogin: true, active: true, classId: null, version: `v-${key.profileId}`, rate: null, unpricedHours: '0', unpricedFrom: null, unpricedTo: null, unpricedUntil: null, email: null }, rates: [], changes: [] } : undefined, isError: false, refetch: vi.fn() }),
  useLabourClassAssignments: () => ({ data: h.assignments, isError: false, refetch: async () => ({ data: h.assignments }) }),
  usePeopleWithoutLogin: () => ({ data: [], isError: false, isPending: false, refetch: vi.fn() }),
  useLabourCostMutations: () => {
    const wrap = (fn: (...a: never[]) => unknown) => ({ isPending: false, mutate: (v: never, o?: { onSuccess?: () => void; onError?: (e: unknown) => void }) => { Promise.resolve(fn(v)).then(() => o?.onSuccess?.(), (e) => o?.onError?.(e)); }, mutateAsync: async (v: never) => fn(v) });
    return {
      applyInterval: wrap(h.repo.applyInterval),
      applyIfCurrent: wrap(h.repo.applyIfCurrent),
      setEnabled: wrap(h.repo.setEnabled), addClass: wrap(h.repo.addClass), renameClass: wrap(h.repo.renameClass), archiveClass: wrap(h.repo.archiveClass),
      saveRate: wrap(h.repo.saveRate), savePersonRate: wrap(h.repo.savePersonRate), endRate: wrap(h.repo.endRate), archiveRate: wrap(h.repo.archiveRate),
      saveAssignment: wrap(h.repo.saveAssignment), endAssignment: wrap(h.repo.endAssignment), archiveAssignment: wrap(h.repo.archiveAssignment),
    };
  },
}));
vi.mock('@/src/hooks/useUsers', () => ({ useUsers: () => ({ data: h.users, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/auth/usePermission', async () => {
  const { can } = await vi.importActual<typeof import('@/src/auth/policy')>('@/src/auth/policy');
  const may = (action: never, entity: never) => can(action, entity, { realRole: h.role } as never);
  return { usePermission: () => may, CanWrite: ({ action, entity, children }: { action: never; entity: never; children: React.ReactNode }) => (may(action, entity) ? <>{children}</> : null) };
});
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrencyState: () => ({ currency: 'IDR', isResolved: true, isError: false }) }));
const count = vi.hoisted(() => ({ state: 'off' as 'off' | 'counted' }));
vi.mock('@/src/lib/repositories/labourInProjectCost', () => ({ labourInProjectCostRepository: {
  state: async () => ({ state: count.state, from: count.state === 'counted' ? '2026-10-01' : null, changedAt: null, changedBy: null }),
  effect: async () => ({ currency: 'IDR', fingerprint: 'f', projects: [] }), doubleCheck: async () => ({ count: 0, total: '0', rows: [] }), apply: vi.fn(),
} }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org1', role: h.role } }) }));
import LabourCost from './LabourCost';

const client = new QueryClient();
type User = ReturnType<typeof userEvent.setup>;
type TabName = 'rates' | 'classes' | 'settings';
const setup = (tab: TabName = 'settings') => {
  render(<MemoryRouter initialEntries={['/?tab=' + tab]}><QueryClientProvider client={new QueryClient()}><ToastProvider><LabourCost /></ToastProvider></QueryClientProvider></MemoryRouter>);
  return userEvent.setup();
};
const go = (user: User, name: 'Class and role rates' | 'Classes' | 'Settings') => user.click(screen.getByRole('tab', { name }));
/** Every row keeps its actions in its own menu. */
const choose = async (user: User, row: HTMLElement, item: string) => {
  await user.click(within(row).getByRole('button', { name: /^(Row actions|Actions for)/ }));
  await user.click(await screen.findByRole('menuitem', { name: item }));
};
const classRow = (name: string) => within(screen.getByTestId('labour-classes')).getByText(name).closest('li') as HTMLElement;
const tableRows = (list: 'labour-rates' | 'labour-class-assignments') => within(screen.getByTestId(list)).getAllByRole('row');
beforeEach(() => {
  h.role = 'Admin'; h.enabled = false; count.state = 'off'; client.clear();
  Object.values(h.repo).forEach((f) => f.mockReset().mockResolvedValue(undefined));
});

describe('AC-LCM-018 labour cost settings', () => {
  it('opens on the people and keeps the class and role rates, the classes and the switch on their own tabs', async () => {
    h.enabled = true;
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><ToastProvider><LabourCost /></ToastProvider></QueryClientProvider></MemoryRouter>);
    const user = userEvent.setup();
    expect(screen.getAllByRole('tab').map((x) => x.textContent)).toEqual(["People's rates", 'Class and role rates', 'Classes', 'Settings']);
    expect(screen.getByRole('tab', { name: "People's rates" })).toHaveAttribute('aria-selected', 'true');
    await go(user, 'Class and role rates');
    expect(screen.getByTestId('labour-rates')).toBeInTheDocument();
    await go(user, 'Classes');
    expect(within(screen.getByTestId('labour-classes')).getByText('Guard').closest('[data-settings-section]')).not.toBeNull();
    expect(screen.getByTestId('labour-class-assignments')).toBeInTheDocument();
    await go(user, 'Settings');
    expect(screen.getByRole('checkbox', { name: 'Cost approved hours in money' }).closest('[data-settings-section]')).not.toBeNull();
  });

  it('the switch is named and labelled on screen: its accessible name is the visible text beside the box', () => {
    h.enabled = true;
    setup();
    const box = screen.getByRole('checkbox', { name: 'Cost approved hours in money' });
    expect(box).toBeChecked();
    expect(box).toHaveTextContent('Cost approved hours in money');
    expect(screen.getByText('Cost approved hours in money')).toBeVisible();
  });

  it('is OFF by default: the switch is unchecked and the page opens on Settings, the other tabs are absent', () => {
    setup('rates');
    expect(screen.getAllByRole('tab').map((x) => x.textContent)).toEqual(['Settings']);
    expect(screen.queryByRole('button', { name: 'Add rate' })).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'Cost approved hours in money' })).not.toBeChecked();
    expect(screen.queryByTestId('labour-rates')).toBeNull();
  });

  it('an Admin switches it on', async () => {
    const user = setup();
    await user.click(screen.getByRole('checkbox', { name: 'Cost approved hours in money' }));
    await waitFor(() => expect(h.repo.setEnabled).toHaveBeenCalledWith(true));
  });

  it('turning cost in money off while labour counts in project cost shows the effect first, and saves nothing', async () => {
    h.enabled = true; count.state = 'counted';
    const user = setup();
    await screen.findByText(/^Counted since/);
    await user.click(screen.getByRole('checkbox', { name: 'Cost approved hours in money' }));
    expect(await screen.findByTestId('count-labour-effect')).toBeInTheDocument();
    expect(await screen.findByText('Cost in money is turned off too')).toBeInTheDocument();
    expect(h.repo.setEnabled).not.toHaveBeenCalled();
  });

  it('Finance sees the section and can use the switch', () => {
    h.role = 'Finance';
    setup();
    expect(screen.getByRole('checkbox', { name: 'Cost approved hours in money' })).toBeEnabled();
  });

  it('a Project Manager sees nothing', () => {
    h.role = 'Project Manager';
    setup();
    expect(screen.queryByTestId('labour-cost-settings')).toBeNull();
  });

  it('an Executive reads the section but cannot change it', async () => {
    h.role = 'Executive'; h.enabled = true;
    const user = setup();
    expect(screen.getByRole('checkbox', { name: 'Cost approved hours in money' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Add rate' })).toBeNull();
    expect(screen.getByText('Only Admin or Finance can change rates.')).toBeVisible();
    await go(user, 'Class and role rates');
    expect(screen.getByText('Engineer')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Row actions' })).toBeNull();
  });

  it('lists classes and rates when on, and renames a class', async () => {
    h.enabled = true;
    const user = setup('classes');
    expect(within(screen.getByTestId('labour-classes')).getByText('Guard')).toBeVisible();
    await go(user, 'Class and role rates');
    expect(within(screen.getByTestId('labour-rates')).getByText('Engineer')).toBeVisible();
    expect(within(screen.getByTestId('labour-rates')).getByRole('columnheader', { name: /^Rate/ })).toBeVisible();
    await go(user, 'Classes');
    await choose(user, classRow('Guard'), 'Rename');
    const dialog = screen.getByRole('dialog');
    const name = within(dialog).getByLabelText(/Name/);
    await user.clear(name); await user.type(name, 'Site guard');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.repo.renameClass).toHaveBeenCalledWith({ id: 'c2', name: 'Site guard' }));
  });

  it('#3560 a person rate names each person by name with email and role, never an id, and the write carries the chosen id', async () => {
    h.enabled = true;
    h.users = [{ id: 'u1', full_name: 'Sam', email: 's@example.com', role: 'Engineer' }, { id: 'u3', full_name: 'Sam', email: 's2@example.com', role: 'Finance' }, { id: 'u4', full_name: null, email: 'nobody@example.com', role: 'Engineer' }];
    const user = setup();
    await user.click(screen.getByRole('button', { name: 'Add rate' }));
    const dialog = screen.getByRole('dialog');
    await user.selectOptions(within(dialog).getByLabelText(/^Applies to/), 'person');
    await user.click(within(dialog).getByRole('combobox', { name: /^Person/ }));
    expect(await screen.findByRole('option', { name: /Sam.*s@example.com · Engineer/ })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /nobody@example.com/ })).not.toHaveTextContent('u4');
    await user.click(screen.getByRole('option', { name: /Sam.*s2@example.com · Finance/ }));
    await user.type(within(dialog).getByLabelText(/^Amount/), '60000');
    await user.type(within(dialog).getByLabelText(/^Applies from/), '2026-12-01');
    await user.click(within(dialog).getByRole('button', { name: 'Save rate' }));
    await waitFor(() => expect(h.repo.savePersonRate).toHaveBeenCalledWith(expect.objectContaining({ input: expect.objectContaining({ personId: 'u3', workerId: null, amount: '60000', effectiveFrom: '2026-12-01' }), version: 'v-u3' })));
    expect(h.repo.saveRate).not.toHaveBeenCalled();
  });

  it('#3560 the optional empty choice clears the person and the save stays blocked', async () => {
    h.enabled = true;
    const user = setup();
    await user.click(screen.getByRole('button', { name: 'Add rate' }));
    const dialog = screen.getByRole('dialog');
    await user.selectOptions(within(dialog).getByLabelText(/^Applies to/), 'person');
    await user.click(within(dialog).getByRole('combobox', { name: /^Person/ }));
    await user.click(await screen.findByRole('option', { name: /Sam.*s@example/ }));
    await user.click(within(dialog).getByRole('button', { name: /clear/i }));
    expect(within(dialog).getByRole('combobox', { name: /^Person/ })).toHaveTextContent('Choose a person');
    await user.type(within(dialog).getByLabelText(/^Amount/), '60000');
    await user.type(within(dialog).getByLabelText(/^Applies from/), '2026-12-01');
    expect(within(dialog).getByRole('button', { name: 'Save rate' })).toBeDisabled();
  });

  it('adds a role rate with the entered amount, overtime multiplier and start date', async () => {
    h.enabled = true;
    const user = setup();
    await user.click(screen.getByRole('button', { name: 'Add rate' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByLabelText(/^Amount/)).toBeNull();
    await user.selectOptions(within(dialog).getByLabelText(/^Applies to/), 'role');
    await user.selectOptions(within(dialog).getByLabelText(/^Role/), 'Finance');
    await user.click(within(dialog).getByRole('button', { name: 'Change' }));
    await user.type(within(dialog).getByLabelText(/^Amount/), '75000');
    await user.clear(within(dialog).getByLabelText(/Overtime multiplier/)); await user.type(within(dialog).getByLabelText(/Overtime multiplier/), '2');
    await user.type(within(dialog).getByLabelText(/^Applies from/), '2026-12-01');
    await user.click(within(dialog).getByRole('button', { name: 'Save rate' }));
    await waitFor(() => expect(h.repo.saveRate).toHaveBeenCalledWith(expect.objectContaining({
      subjectKind: 'role', roleKey: 'Finance', classId: 'c1', basis: 'hourly', amount: '75000', overtimeMultiplier: '2', effectiveFrom: '2026-12-01',
    })));
  });

  it('AC-NLL-014 adds a class rate: the class is the subject, no person or role is asked', async () => {
    h.enabled = true;
    const user = setup();
    await user.click(screen.getByRole('button', { name: 'Add rate' }));
    const dialog = screen.getByRole('dialog');
    await user.selectOptions(within(dialog).getByLabelText(/^Applies to/), 'class');
    expect(within(dialog).queryByLabelText(/^Role/)).toBeNull();
    expect(within(dialog).queryByLabelText(/^Person/)).toBeNull();
    await user.selectOptions(within(dialog).getByLabelText(/^Class/), 'c2');
    await user.type(within(dialog).getByLabelText(/^Amount/), '40000');
    await user.type(within(dialog).getByLabelText(/^Applies from/), '2026-12-01');
    await user.click(within(dialog).getByRole('button', { name: 'Save rate' }));
    await waitFor(() => expect(h.repo.saveRate).toHaveBeenCalledWith(expect.objectContaining({ subjectKind: 'class', classId: 'c2', amount: '40000', effectiveFrom: '2026-12-01' })));
  });

  it('AC-NLL-014 a class rate is listed as applying to people with no login in that class, and the crew member classes stand on the next tab', async () => {
    h.enabled = true;
    h.rates = [...h.rates, { id: 'r2', subjectKind: 'class', personId: null, workerId: null, roleKey: null, classId: 'c2', basis: 'daily', amount: '400000.00',
      overtimeMultiplier: '1.00', dayHours: '8.00', monthHours: '173.00', effectiveFrom: '2026-11-01', effectiveTo: null }];
    const user = setup('rates');
    const classRow = within(screen.getByTestId('labour-rates')).getByText('People with no login in this class').closest('tr') as HTMLElement;
    expect(within(classRow).getByText('Guard')).toBeVisible();
    await go(user, 'Classes');
    expect(screen.getByRole('heading', { name: 'Crew member classes' })).toBeVisible();
    h.rates = h.rates.slice(0, 1);
  });

  it('shows the refusal reason when a rate would change priced hours', async () => {
    h.enabled = true;
    h.repo.archiveRate.mockRejectedValue(Object.assign(new Error('LCM_RATE_LOCKED: hours are already priced by this rate'), { code: '23514' }));
    const user = setup('rates');
    const rateRow = within(screen.getByTestId('labour-rates')).getByText('Engineer').closest('tr') as HTMLElement;
    await choose(user, rateRow, 'Archive');
    await user.click(screen.getByRole('button', { name: 'Archive rate' }));
    await waitFor(() => expect(screen.getAllByText(/would change hours already priced/i).length).toBeGreaterThan(0));
  });
});

describe('Administration labour cost drafts', () => {
  const section = (tab: TabName = 'classes') => <MemoryRouter initialEntries={['/?tab=' + tab]}><ToastProvider><SettingsSaveProvider administration>
    <QueryClientProvider client={client}><LabourCost /></QueryClientProvider><SettingsSaveAction />
  </SettingsSaveProvider></ToastProvider></MemoryRouter>;

  async function addGuardRate(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('button', { name: 'Add rate' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.selectOptions(dialog.getByLabelText(/^Applies to/), 'class');
    await user.selectOptions(dialog.getByLabelText(/^Class/), 'c2');
    await user.type(dialog.getByLabelText(/^Amount/), '40000');
    await user.type(dialog.getByLabelText(/^Applies from/), '2026-12-01');
    await user.click(dialog.getByRole('button', { name: 'Apply change' }));
  }

  it.each([true, false])('blocks a class archive and dependent rate together (archive first %s)', async archiveFirst => {
    h.enabled = true;
    const user = userEvent.setup();
    render(section());
    const archive = () => choose(user, classRow('Guard'), 'Archive');
    if (archiveFirst) await archive();
    await addGuardRate(user);
    if (!archiveFirst) await archive();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(screen.getByText(/Undo the archive/)).toBeVisible();
    await user.click(screen.getAllByRole('button', { name: 'Undo' })[0]);
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });

  it('detects an intervening class rate with a different start date', async () => {
    h.enabled = true;
    const user = userEvent.setup();
    const view = render(section());
    await addGuardRate(user);
    const original = h.rates;
    try {
      h.rates = [...original, { ...original[0], id: 'r2', subjectKind: 'class', roleKey: null, classId: 'c2', effectiveFrom: '2026-11-30' }];
      view.rerender(section());
      expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    } finally { h.rates = original; }
  });

  it('checks the switch and code together when saving a new class', async () => {
    h.enabled = true;
    const user = userEvent.setup();
    render(section());
    await user.click(screen.getByRole('button', { name: 'Add class' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.type(dialog.getByLabelText(/^Code/), 'crew');
    await user.type(dialog.getByLabelText(/^Name/), 'Crew');
    await user.click(dialog.getByRole('button', { name: 'Apply change' }));
    expect(h.repo.applyIfCurrent).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(h.repo.applyIfCurrent).toHaveBeenCalledWith({ kind: 'create', code: 'crew', name: 'Crew' });
    expect(h.repo.addClass).not.toHaveBeenCalled();
  });

  it('a class code in the wrong format keeps the primary enabled, shows its message at the field and sends nothing', async () => {
    h.enabled = true;
    const user = userEvent.setup();
    render(section());
    await user.click(screen.getByRole('button', { name: 'Add class' }));
    const dialog = within(screen.getByRole('dialog'));
    const code = dialog.getByLabelText(/^Code/);
    await user.type(code, 'Crew Lead!');
    await user.type(dialog.getByLabelText(/^Name/), 'Crew');
    const apply = dialog.getByRole('button', { name: 'Apply change' });
    expect(apply).toBeEnabled();
    await user.click(apply);
    expect(code).toHaveAccessibleDescription(/Use lower case letters, digits and _/);
    await waitFor(() => expect(code).toHaveFocus());
    expect(h.repo.applyIfCurrent).not.toHaveBeenCalled();
    expect(h.repo.addClass).not.toHaveBeenCalled();
  });

  it.each([
    ['an amount with three decimals', /^Amount/, '12.345', /Check this field/],
    ['an overtime multiplier of 9', /^Overtime multiplier/, '9', /Check this field/],
  ])('a rate with %s keeps Save rate enabled, shows the message at the field, moves focus there and sends nothing', async (_name, label, typed, message) => {
    h.enabled = true;
    const user = setup();
    await user.click(screen.getByRole('button', { name: 'Add rate' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.selectOptions(dialog.getByLabelText(/^Applies to/), 'class');
    const amount = dialog.getByLabelText(/^Amount/);
    await user.type(amount, label.source.includes('Amount') ? typed : '60000');
    await user.click(dialog.getByRole('button', { name: 'Change' }));
    if (!label.source.includes('Amount')) { const f = dialog.getByLabelText(label); await user.clear(f); await user.type(f, typed); }
    await user.type(dialog.getByLabelText(/^Applies from/), '2026-12-01');
    const save = dialog.getByRole('button', { name: 'Save rate' });
    expect(save).toBeEnabled();
    expect(save.closest('form')).toHaveAttribute('novalidate');
    await user.click(save);
    const field = dialog.getByLabelText(label);
    expect(field).toHaveAccessibleDescription(message);
    await waitFor(() => expect(field).toHaveFocus());
    expect(h.repo.saveRate).not.toHaveBeenCalled();
    expect(h.repo.applyIfCurrent).not.toHaveBeenCalled();
  });

  it('a rate ending before it starts keeps Save rate enabled, says so at the end date and sends nothing', async () => {
    h.enabled = true;
    const user = setup();
    await user.click(screen.getByRole('button', { name: 'Add rate' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.selectOptions(dialog.getByLabelText(/^Applies to/), 'class');
    await user.type(dialog.getByLabelText(/^Amount/), '60000');
    await user.type(dialog.getByLabelText(/^Applies from/), '2026-12-10');
    await user.click(dialog.getByRole('button', { name: 'Change' }));
    await user.type(dialog.getByLabelText(/^To/), '2026-12-01');
    const save = dialog.getByRole('button', { name: 'Save rate' });
    expect(save).toBeEnabled();
    await user.click(save);
    expect(dialog.getByLabelText(/^To/)).toHaveAccessibleDescription(/Check this field/);
    expect(h.repo.saveRate).not.toHaveBeenCalled();
  });

  it('keeps a conflicting rename visible and requires undo after a concurrent save', async () => {
    h.enabled = true;
    h.repo.applyIfCurrent.mockRejectedValueOnce(Object.assign(new Error('labour class changed'), { code: '40001' }));
    const user = userEvent.setup();
    render(section());
    await choose(user, classRow('Guard'), 'Rename');
    const dialog = within(screen.getByRole('dialog'));
    await user.type(dialog.getByLabelText(/Name/), ' A');
    await user.click(dialog.getByRole('button', { name: 'Apply change' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(h.repo.applyIfCurrent).toHaveBeenCalledWith({ kind: 'rename', before: h.classes[1], name: 'Guard A' });
    expect(h.repo.renameClass).not.toHaveBeenCalled();
    await screen.findByText(/This row changed/);
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.queryByText(/This row changed/)).toBeNull();
  });

  it('stages the switch and lets Finance reset or save it', async () => {
    h.role = 'Finance';
    const user = userEvent.setup();
    render(section('settings'));
    const box = screen.getByRole('checkbox');
    await user.click(box);
    expect(h.repo.setEnabled).not.toHaveBeenCalled();
    expect(box).toBeChecked();
    expect(screen.getAllByText('Changed').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(box).not.toBeChecked();
    expect(screen.queryByText('Changed')).not.toBeInTheDocument();
    await user.click(box);
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(h.repo.applyIfCurrent).toHaveBeenCalledWith({ kind: 'switch', before: false, enabled: true }));
  });

  it('saves classes and rates together and retries only a refused rate', async () => {
    h.enabled = true;
    h.repo.applyInterval.mockRejectedValueOnce(Object.assign(new Error('locked'), { code: '23514' }));
    const user = userEvent.setup();
    render(section());
    await choose(user, classRow('Guard'), 'Archive');
    await go(user, 'Class and role rates');
    await choose(user, tableRows('labour-rates')[1], 'Archive');
    await user.click(screen.getByRole('button', { name: 'Archive rate' }));
    expect(h.repo.archiveClass).not.toHaveBeenCalled();
    expect(h.repo.archiveRate).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByText(/would change hours already priced/i);
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(h.repo.applyInterval).toHaveBeenCalledTimes(2));
    expect(h.repo.applyInterval).toHaveBeenCalledWith({ kind: 'rate', action: 'archive', row: h.rates[0], observed: h.rates });
    expect(h.repo.archiveRate).not.toHaveBeenCalled();
    expect(h.repo.applyIfCurrent).toHaveBeenCalledTimes(1);
    expect(h.repo.applyIfCurrent).toHaveBeenCalledWith({ kind: 'archive', before: h.classes[1], archived: true });
    expect(h.repo.archiveClass).not.toHaveBeenCalled();
  });

  it('blocks overlapping staged rate edits before either write', async () => {
    h.enabled = true;
    const original = h.rates;
    h.rates = [original[0], { ...original[0], id: 'r2', effectiveFrom: '2026-12-01' }];
    try {
      const user = userEvent.setup();
      render(section('rates'));
      const rows = within(screen.getByTestId('labour-rates')).getAllByRole('row');
      await choose(user, rows[1], 'Archive');
      await user.click(screen.getByRole('button', { name: 'Archive rate' }));
      await choose(user, rows[2], 'Archive');
      await user.click(screen.getByRole('button', { name: 'Archive rate' }));
      expect(screen.getByText(/These changes overlap/)).toBeVisible();
      expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
      expect(h.repo.applyInterval).not.toHaveBeenCalled();
      await user.click(screen.getAllByRole('button', { name: 'Undo' })[0]);
      expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
    } finally { h.rates = original; }
  });

  it('blocks assignment changes sharing an endpoint, then permits independent work after undo and reopen', async () => {
    h.enabled = true;
    const original = h.assignments;
    h.assignments = [
      { ...original[0], effectiveTo: '2026-11-30' },
      { ...original[0], id: 'a2', effectiveFrom: '2026-11-30', effectiveTo: '2026-12-31' },
      { ...original[0], id: 'a3', workerId: 'w2', workerName: 'Sari', effectiveTo: '2026-12-31' },
    ];
    try {
      const user = userEvent.setup();
      render(section());
      const rows = within(screen.getByTestId('labour-class-assignments')).getAllByRole('row');
      const archive = async (row: HTMLElement) => {
        await choose(user, row, 'Archive');
        await user.click(screen.getByRole('button', { name: 'Archive class' }));
      };
      await archive(rows[1]);
      await archive(rows[2]);
      expect(screen.getByText(/These changes overlap/)).toBeVisible();
      expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
      expect(h.repo.applyInterval).not.toHaveBeenCalled();
      await user.click(screen.getAllByRole('button', { name: 'Undo' })[0]);
      await archive(rows[3]);
      await go(user, 'Class and role rates');
      await choose(user, tableRows('labour-rates')[1], 'Archive');
      await user.click(screen.getByRole('button', { name: 'Archive rate' }));
      expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
      await user.click(screen.getByRole('button', { name: 'Save changes' }));
      await waitFor(() => expect(h.repo.applyInterval).toHaveBeenCalledTimes(3));
      expect(h.repo.applyInterval).toHaveBeenCalledWith(expect.objectContaining({ kind: 'rate', action: 'archive' }));
      expect(h.repo.applyInterval).toHaveBeenCalledWith(expect.objectContaining({ kind: 'assignment', action: 'archive', row: expect.objectContaining({ id: 'a2' }) }));
      expect(h.repo.applyInterval).toHaveBeenCalledWith(expect.objectContaining({ kind: 'assignment', action: 'archive', row: expect.objectContaining({ id: 'a3' }) }));
      await go(user, 'Classes');
      await archive(tableRows('labour-class-assignments')[1]);
      expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
      await user.click(screen.getByRole('button', { name: 'Save changes' }));
      await waitFor(() => expect(h.repo.applyInterval).toHaveBeenCalledTimes(4));
    } finally { h.assignments = original; }
  });

  it.each([
    ['a class assignment', 'classes', 'labour-class-assignments', /Last day in this class/, '2026-09-01'],
    ['a rate', 'rates', 'labour-rates', /Last day of this rate/, '2026-10-01'],
  ] as const)('ending %s before it started: the browser does not stop the press, the message is at the date, focus is there and nothing is sent', async (_what, tab, list, label, typed) => {
    h.enabled = true;
    const user = userEvent.setup();
    render(section(tab));
    await choose(user, tableRows(list)[1], 'End');
    const dialog = within(screen.getByRole('dialog'));
    const last = dialog.getByLabelText(label);
    await user.type(last, typed);
    const end = dialog.getByRole('button', { name: 'End' });
    expect(end.closest('form')).toHaveAttribute('novalidate');
    await user.click(end);
    expect(last).toHaveAccessibleDescription(/Choose a date on or after/);
    await waitFor(() => expect(last).toHaveFocus());
    expect(h.repo.endAssignment).not.toHaveBeenCalled();
    expect(h.repo.endRate).not.toHaveBeenCalled();
    expect(h.repo.applyInterval).not.toHaveBeenCalled();
  });

  it('stages crew assignment changes before saving the last day', async () => {
    h.enabled = true;
    const user = userEvent.setup();
    render(section());
    await choose(user, tableRows('labour-class-assignments')[1], 'End');
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Last day/), '2026-11-30');
    await user.click(within(dialog).getByRole('button', { name: 'End' }));
    expect(h.repo.endAssignment).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(h.repo.applyInterval).toHaveBeenCalledWith({
      kind: 'assignment', action: 'end', row: expect.objectContaining({ id: 'a1' }),
      observed: [expect.objectContaining({ id: 'a1' })], endDate: '2026-11-30',
    }));
  });

  it('retains staged class edits when access changes and blocks stale writes', async () => {
    h.enabled = true;
    const user = userEvent.setup();
    const view = render(section());
    await choose(user, classRow('Guard'), 'Archive');
    h.role = 'Engineer';
    view.rerender(section());
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(screen.queryByText('Guard')).not.toBeInTheDocument();
    h.role = 'Admin';
    const original = h.classes;
    try {
      h.classes = original.map(c => ({ ...c, name: c.name + ' updated' }));
      view.rerender(section());
      expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
      expect(h.repo.archiveClass).not.toHaveBeenCalled();
    } finally { h.classes = original; }
  });
});
