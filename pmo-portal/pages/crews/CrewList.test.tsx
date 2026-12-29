import { beforeEach, describe, expect, it, vi } from 'vitest';
import { optionNames } from '@/src/test/pickCombobox';
import { fireEvent, render as rtlRender, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { resetActiveLocale, setActiveLocale, setActiveOrgTimezone } from '@/src/lib/locale/activeLocale';

const h = vi.hoisted(() => ({ create: vi.fn().mockResolvedValue({ id: 'crew' }), placeNew: vi.fn().mockResolvedValue(undefined), crews: [] as unknown[], role: 'Admin', jobRole: null as string | null, users: [{ id: 'u1', full_name: 'Field user', email: null, status: 'active' }], members: [] as unknown[], roles: [] as unknown[], workers: [] as unknown[], workersFailed: false, retryWorkers: vi.fn(), setRole: vi.fn().mockResolvedValue(undefined), availability: {} as Record<string, unknown>, availabilityArgs: [] as unknown[][] }));
vi.mock('@/src/auth/usePermission', async () => {
  const { can } = await vi.importActual<typeof import('@/src/auth/policy')>('@/src/auth/policy');
  return { usePermission: () => (action: never, entity: never, ctx = {}) => can(action, entity, { realRole: h.role as never, builtInRoleKey: h.jobRole, ...ctx }) };
});
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.role }) }));
vi.mock('@/src/hooks/useProfileNames', () => ({ useProfileNames: () => ({ data: h.users }) }));
vi.mock('@/src/hooks/useUsers', () => ({ useUsers: () => ({ data: h.users }) }));
vi.mock('@/src/hooks/useFkOptions', () => ({ useVendorOptions: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useWorkOrderCosts', () => ({ useCostDisciplines: () => ({ data: [{ id: 'd1', code: 'ME', name: 'Mechanical' }] }) }));
vi.mock('@/src/hooks/useCrews', () => ({
  useCrews: () => ({ data: h.crews, isPending: false, isError: false }),
  useCrewAvailability: (...a: unknown[]) => { h.availabilityArgs.push(a); return h.availability; },
  useCrewMutations: () => ({ createCrew: { mutateAsync: h.create }, archiveCrew: { mutateAsync: vi.fn() }, placeNewWorker: { mutateAsync: h.placeNew }, place: { mutateAsync: vi.fn() }, setPlacementRole: { mutateAsync: h.setRole, isPending: false } }),
  useCrewMembers: () => ({ data: h.members, isPending: false, isError: false }),
  useCrewRoles: () => ({ data: h.roles }), useCrewWorkers: () => ({ data: h.workers, isError: h.workersFailed, refetch: h.retryWorkers }), useCrewWorkersByIds: () => ({ data: h.workers }),
}));
import { CrewList } from './CrewList';
const render = (ui: React.ReactElement) => rtlRender(<MemoryRouter>{ui}</MemoryRouter>);

describe('crew master', () => {
  it('#3404 does not offer a field controller who has left, keeping the people who still work here', async () => {
    const saved = h.users;
    h.users = [
      { id: 'u1', full_name: 'Field user', email: null, status: 'active' },
      { id: 'u-gone', full_name: 'Gone Gus', email: null, status: 'disabled' },
    ] as typeof h.users;
    try {
      render(<ToastProvider><CrewList creating onCloseCreate={vi.fn()} onCreate={vi.fn()} /></ToastProvider>);
      const names = (await optionNames(within(screen.getByRole('dialog')).getByRole('combobox', { name: 'Field controller' }))).join(' | ');
      expect(names).toContain('Field user');
      expect(names).not.toContain('Gone Gus');
    } finally { h.users = saved; }
  });
  it('keeps a named role with invalid headcount until corrected before creating the crew', async () => {
    render(<ToastProvider><CrewList creating onCloseCreate={vi.fn()} onCreate={vi.fn()} /></ToastProvider>);
    await userEvent.type(screen.getByRole('textbox', { name: 'Code' }), 'CREW');
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'Crew name');
    await userEvent.type(screen.getByLabelText('Crew role'), 'Welder');
    await userEvent.clear(screen.getByLabelText('Headcount'));
    await userEvent.type(screen.getByLabelText('Headcount'), '0');
    await userEvent.click(screen.getByRole('button', { name: 'Create crew' }));
    expect(h.create).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Crew role')).toHaveValue('Welder');
    expect(screen.getByText('Enter a whole headcount above zero.')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Headcount'));
    await userEvent.type(screen.getByLabelText('Headcount'), '2');
    await userEvent.click(screen.getByRole('button', { name: 'Create crew' }));
    expect(h.create).toHaveBeenCalledWith(expect.objectContaining({ roles: [{ name: 'Welder', headcount: 2 }] }));
  });
  beforeEach(() => { window.localStorage.clear(); h.members = []; h.roles = []; h.workers = []; h.setRole.mockClear(); h.crews = []; h.role = 'Admin'; h.jobRole = null; h.create.mockClear(); h.placeNew.mockClear(); });
  it('#2812 retries a failed people lookup from the picker', async () => {
    h.crews = [{ id: 'crew', code: 'C1', name: 'Crew one', kind: 'own', field_controller_id: null, vendor_company_id: null }];
    h.workersFailed = true;
    try {
      render(<ToastProvider><CrewList creating={false} onCloseCreate={vi.fn()} onCreate={vi.fn()} /></ToastProvider>);
      await userEvent.click(screen.getByRole('row', { name: /Crew one\s*C1/ }));
      await userEvent.click(screen.getAllByRole('button', { name: 'Add person' })[0]);
      await userEvent.click(screen.getByRole('combobox', { name: 'Person' }));
      await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
      expect(h.retryWorkers).toHaveBeenCalledOnce();
    } finally {
      h.workersFailed = false;
    }
  });
  it('the HR Officer names a colleague as field controller or none, never themselves; a crew manager may name themselves', async () => {
    const users = h.users;
    h.users = [...users, { id: 'me', full_name: 'Signed-in user', email: null, status: 'active' }];
    try {
      h.role = 'Engineer'; h.jobRole = 'hr_officer';
      const { unmount } = render(<ToastProvider><CrewList creating onCloseCreate={vi.fn()} onCreate={vi.fn()} /></ToastProvider>);
      const names = (await optionNames(screen.getByRole('combobox', { name: 'Field controller' }))).join(' | ');
      expect(names).toContain('Field user');
      expect(names).not.toContain('Signed-in user');
      unmount();
      h.role = 'Project Manager'; h.jobRole = null;
      render(<ToastProvider><CrewList creating onCloseCreate={vi.fn()} onCreate={vi.fn()} /></ToastProvider>);
      expect((await optionNames(screen.getByRole('combobox', { name: 'Field controller' }))).join(' | ')).toContain('Signed-in user');
    } finally {
      h.users = users;
    }
  });
  it('creates a crew with the selected discipline', async () => {
    const user = userEvent.setup();
    render(<ToastProvider><CrewList creating onCloseCreate={vi.fn()} onCreate={vi.fn()} /></ToastProvider>);
    await user.type(screen.getByRole('textbox', { name: 'Code' }), 'CREW');
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Crew name');
    await user.selectOptions(screen.getByLabelText('Discipline'), 'd1');
    expect(screen.getByRole('textbox', { name: 'Code' })).toHaveValue('CREW');
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Crew name');
    expect(screen.getByRole('button', { name: 'Create crew' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Create crew' }));
    await waitFor(() => expect(h.create).toHaveBeenCalledWith(expect.objectContaining({ input: expect.objectContaining({ discipline_id: 'd1' }) })));
  });
  it('keeps the code as an optional column that shows from the chooser and sorts the rows', async () => {
    const user = userEvent.setup();
    h.crews = [
      { id: 'c2', code: 'C2', name: 'Alpha crew', kind: 'own', field_controller_id: null, vendor_company_id: null },
      { id: 'c1', code: 'C1', name: 'Beta crew', kind: 'own', field_controller_id: null, vendor_company_id: null },
    ];
    render(<ToastProvider><CrewList creating={false} onCloseCreate={vi.fn()} onCreate={vi.fn()} /></ToastProvider>);
    expect(screen.queryByRole('columnheader', { name: /Code/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: /columns/i }));
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Code' }));
    await user.keyboard('{Escape}');
    await user.click(within(screen.getByRole('columnheader', { name: /Code/ })).getByRole('button'));
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('Beta crew');
    expect(rows[1]).toHaveTextContent('Alpha crew');
  });
  describe('#3857 head count and free or busy', () => {
    const crew = (id: string, code: string, name: string) => ({ id, code, name, kind: 'own', field_controller_id: null, vendor_company_id: null });
    const show = () => {
      h.crews = [crew('c4', 'C-04', 'Bahari Crew'), crew('c7', 'C-07', 'Cakra Crew'), crew('c2', 'C-02', 'Delta Crew')];
      render(<ToastProvider><CrewList creating={false} onCloseCreate={vi.fn()} onCreate={vi.fn()} /></ToastProvider>);
      return (name: string) => within(screen.getByRole('row', { name: new RegExp(name) })).getAllByRole('cell').map((c) => c.textContent);
    };
    it('says how many people each crew has today and whether it is free, from one read for all crews', () => {
      h.availabilityArgs = [];
      h.availability = { isPending: false, isError: false, data: { c4: { people: 6, busy: null }, c7: { people: 8, busy: { name: 'WO-1042', until: '2999-01-20' } } } };
      const cells = show();
      expect(screen.getByRole('columnheader', { name: /People today/ })).toBeInTheDocument();
      expect(screen.getByRole('columnheader', { name: /Work order today/ })).toBeInTheDocument();
      expect(cells('Bahari')).toEqual(expect.arrayContaining(['6', 'Free']));
      expect(cells('Cakra')).toEqual(expect.arrayContaining(['8', 'Busy on WO-1042 to 20 Jan 2999']));
      expect(cells('Delta')).toEqual(expect.arrayContaining(['0', 'FreeNo people placed']));
      const [from, to] = h.availabilityArgs[0];
      expect(from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(new Set(h.availabilityArgs.map((a) => JSON.stringify(a)))).toEqual(new Set([JSON.stringify([from, from])]));
      expect(to).toBe(from);
    });
    it('shows the crews while the availability is still being read', () => {
      h.availability = { isPending: true, isError: false, isFetching: true, isFetched: false };
      const cells = show();
      expect(cells('Bahari').join(' ')).not.toMatch(/Free|unknown|\b0\b/);
    });
    it('a failed read keeps the crews, claims nothing and offers Retry', async () => {
      const refetch = vi.fn();
      h.availability = { isPending: false, isError: true, isFetching: false, isFetched: true, refetch };
      const cells = show();
      expect(cells('Bahari')).toEqual(expect.arrayContaining(['—', 'Availability unknown']));
      expect(screen.getByText('Availability could not be loaded. Crews are listed without it.')).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(refetch).toHaveBeenCalledOnce();
    });
  });
  it('searches the crews by name or code from the same toolbar row as the column chooser', async () => {
    const user = userEvent.setup();
    h.crews = [
      { id: 'c2', code: 'C2', name: 'Alpha crew', kind: 'own', field_controller_id: null, vendor_company_id: null },
      { id: 'c1', code: 'C1', name: 'Beta crew', kind: 'own', field_controller_id: null, vendor_company_id: null },
    ];
    render(<ToastProvider><CrewList creating={false} onCloseCreate={vi.fn()} onCreate={vi.fn()} /></ToastProvider>);
    const search = screen.getByRole('searchbox', { name: /search crews/i });
    expect(search.closest('div[class*="justify-between"]')).toContainElement(screen.getByRole('button', { name: /columns/i }));
    await user.type(search, 'beta');
    expect(screen.getAllByRole('row').slice(1)).toHaveLength(1);
    expect(screen.getByText('Beta crew')).toBeInTheDocument();
    await user.clear(search);
    await user.type(search, 'zzz');
    expect(screen.getByText('No crew matches this search.')).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: /search crews/i })).toBeInTheDocument();
  });
  it('fix/walk-people item 7: one field picks someone or types a new name, and places them with one atomic action; no login field here', async () => {
    const user = userEvent.setup();
    h.crews = [{ id: 'crew', code: 'C1', name: 'Crew one', kind: 'own', field_controller_id: null, vendor_company_id: null }];
    render(<ToastProvider><CrewList creating={false} onCloseCreate={vi.fn()} onCreate={vi.fn()} /></ToastProvider>);
    await user.click(screen.getByRole('row', { name: /Crew one\s*C1/ }));
    await user.click(screen.getAllByRole('button', { name: 'Add person' })[0]);
    expect(screen.queryByRole('textbox', { name: 'Or a new person' })).toBeNull();
    expect(screen.queryByLabelText('Linked user')).toBeNull();
    await user.click(screen.getByRole('combobox', { name: 'Person' }));
    await user.type(await screen.findByRole('combobox', { name: /^Search people/ }), 'New person');
    await user.click(await screen.findByRole('option', { name: /Add "New person" as a new person/ }));
    await user.click(screen.getByRole('button', { name: 'Add person' }));
    await waitFor(() => expect(h.placeNew).toHaveBeenCalledWith(expect.objectContaining({
      person: expect.objectContaining({ display_name: 'New person', profile_id: null }), placement: expect.objectContaining({ crew_id: 'crew' }),
    })));
  });
  it('an end date before the start keeps Add person on; a press shows the message at the field, focuses it and places nobody', async () => {
    const user = userEvent.setup();
    h.crews = [{ id: 'crew', code: 'C1', name: 'Crew one', kind: 'own', field_controller_id: null, vendor_company_id: null }];
    render(<ToastProvider><CrewList creating={false} onCloseCreate={vi.fn()} onCreate={vi.fn()} /></ToastProvider>);
    await user.click(screen.getByRole('row', { name: /Crew one\s*C1/ }));
    await user.click(screen.getAllByRole('button', { name: 'Add person' })[0]);
    await user.click(screen.getByRole('combobox', { name: 'Person' }));
    await user.type(await screen.findByRole('combobox', { name: /^Search people/ }), 'New person');
    await user.click(await screen.findByRole('option', { name: /Add "New person" as a new person/ }));
    fireEvent.change(screen.getByLabelText(/^From/), { target: { value: '2026-11-20' } });
    const to = screen.getByLabelText(/^To/);
    fireEvent.change(to, { target: { value: '2026-11-10' } });
    const add = screen.getByRole('button', { name: 'Add person' });
    expect(add).toBeEnabled();
    await user.click(add);
    expect(h.placeNew).not.toHaveBeenCalled();
    expect(screen.getAllByText('The end date cannot be before the start date.').length).toBeGreaterThan(0);
    await waitFor(() => expect(to).toHaveFocus());
  });
  it('#1126 a new placement starts on the organisation\'s day, not the browser\'s', async () => {
    const user = userEvent.setup();
    h.crews = [{ id: 'crew', code: 'C1', name: 'Crew one', kind: 'own', field_controller_id: null, vendor_company_id: null }];
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-25T18:00:00Z'));
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    setActiveOrgTimezone('Asia/Jakarta');
    try {
      render(<ToastProvider><CrewList creating={false} onCloseCreate={vi.fn()} onCreate={vi.fn()} /></ToastProvider>);
      await user.click(screen.getByRole('row', { name: /Crew one\s*C1/ }));
      await user.click(screen.getAllByRole('button', { name: 'Add person' })[0]);
      await user.click(screen.getByRole('combobox', { name: 'Person' }));
      await user.type(await screen.findByRole('combobox', { name: /^Search people/ }), 'New person');
      await user.click(await screen.findByRole('option', { name: /Add "New person" as a new person/ }));
      await user.click(screen.getByRole('button', { name: 'Add person' }));
      await waitFor(() => expect(h.placeNew).toHaveBeenCalledWith(expect.objectContaining({ placement: expect.objectContaining({ valid_from: '2026-11-26' }) })));
    } finally {
      resetActiveLocale();
      vi.useRealTimers();
    }
  });
  it('lets an Executive select existing people without offering person creation', async () => {
    const user = userEvent.setup();
    h.role = 'Executive';
    h.crews = [{ id: 'crew', code: 'C1', name: 'Crew one', kind: 'own', field_controller_id: null, vendor_company_id: null }];
    render(<ToastProvider><CrewList creating={false} onCloseCreate={vi.fn()} onCreate={vi.fn()} /></ToastProvider>);
    await user.click(screen.getByRole('row', { name: /Crew one\s*C1/ }));
    await user.click(screen.getAllByRole('button', { name: 'Add person' })[0]);
    expect(screen.getByRole('combobox', { name: 'Person' })).toBeInTheDocument();
    expect(screen.queryByText(/as a new person/)).not.toBeInTheDocument();
  });
  it('fix/walk-people item 6: a person with no crew role says so and one action sets it, keeping their dates', async () => {
    const user = userEvent.setup();
    h.crews = [{ id: 'crew', code: 'C1', name: 'Crew one', kind: 'own', field_controller_id: null, vendor_company_id: null }];
    h.workers = [{ id: 'w1', display_name: 'Ana' }];
    h.roles = [{ id: 'r1', name: 'Welder' }];
    h.members = [{ id: 'm1', crew_id: 'crew', worker_id: 'w1', standard_role_id: null, valid_from: '2026-01-01', valid_to: null, version: 3 }];
    render(<ToastProvider><CrewList creating={false} onCloseCreate={vi.fn()} onCreate={vi.fn()} /></ToastProvider>);
    await user.click(screen.getByRole('row', { name: /Crew one\s*C1/ }));
    expect(screen.getByText('Crew role not set')).toBeInTheDocument();
    const memberRow = screen.getByText('Crew role not set').closest('tr')!;
    await user.click(within(memberRow).getByRole('button', { name: /actions/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Set crew role' }));
    await user.selectOptions(within(screen.getByRole('dialog')).getByLabelText(/^Crew role/), 'r1');
    await user.click(screen.getByRole('button', { name: 'Save crew role' }));
    await waitFor(() => expect(h.setRole).toHaveBeenCalledWith({ id: 'm1', version: 3, valid_from: '2026-01-01', valid_to: null, standard_role_id: 'r1' }));
  });
  it('#3155 the HR Officer job role adds and ends placements, and may add a new person, but archives no crew', async () => {
    const user = userEvent.setup();
    h.role = 'Engineer';
    h.jobRole = 'hr_officer';
    h.crews = [{ id: 'crew', code: 'C1', name: 'Crew one', kind: 'own', field_controller_id: null, vendor_company_id: null }];
    h.workers = [{ id: 'w1', display_name: 'Ana' }];
    h.members = [{ id: 'm1', crew_id: 'crew', worker_id: 'w1', standard_role_id: null, valid_from: '2026-01-01', valid_to: null, version: 1 }];
    render(<ToastProvider><CrewList creating={false} onCloseCreate={vi.fn()} onCreate={vi.fn()} /></ToastProvider>);
    expect(within(screen.getByRole('row', { name: /Crew one\s*C1/ })).queryByRole('button', { name: /actions/i })).toBeNull();
    await user.click(screen.getByRole('row', { name: /Crew one\s*C1/ }));
    const memberRow = screen.getByText('Crew role not set').closest('tr')!;
    await user.click(within(memberRow).getByRole('button', { name: /actions/i }));
    expect(await screen.findByRole('menuitem', { name: 'End placement' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await user.click(screen.getAllByRole('button', { name: 'Add person' })[0]);
    await user.click(screen.getByRole('combobox', { name: 'Person' }));
    await user.type(await screen.findByRole('combobox', { name: /^Search people/ }), 'New hire');
    expect(await screen.findByRole('option', { name: /Add "New hire" as a new person/ })).toBeInTheDocument();
  });
  it('#3155 an Engineer with no job role sees no Add person', async () => {
    const user = userEvent.setup();
    h.role = 'Engineer';
    h.crews = [{ id: 'crew', code: 'C1', name: 'Crew one', kind: 'own', field_controller_id: null, vendor_company_id: null }];
    render(<ToastProvider><CrewList creating={false} onCloseCreate={vi.fn()} onCreate={vi.fn()} /></ToastProvider>);
    await user.click(screen.getByRole('row', { name: /Crew one\s*C1/ }));
    expect(screen.queryByRole('button', { name: 'Add person' })).toBeNull();
  });
});
