import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { pickOption } from '@/src/test/pickCombobox';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { resetActiveLocale, setActiveLocale, setActiveOrgTimezone } from '@/src/lib/locale/activeLocale';

/** AC-MPN-008: the form sends the chosen position, head count and optional work order; the work order list follows the project; a refusal reads as its sentence. */
const idle = (data: unknown) => ({ data, isSuccess: true, isPending: false, isError: false, isFetching: false, refetch: vi.fn() });
const h = vi.hoisted(() => ({
  create: vi.fn(), workOrderRead: vi.fn(),
  positions: {} as Record<string, unknown>,
  projects: {} as Record<string, unknown>,
  crews: {} as Record<string, unknown>,
  workOrders: {} as Record<string, unknown>,
}));
vi.mock('@/src/hooks/useManpowerNeeds', () => ({ useManpowerMutations: () => ({ create: { mutateAsync: h.create } }) }));
vi.mock('@/src/hooks/useWorkOrderCosts', () => ({ useCostDisciplines: () => h.positions }));
vi.mock('@/src/hooks/useProjectSearch', () => ({ useProjectSearch: () => ({ rows: h.projects.data ?? [], status: 'ready', onQueryChange: () => undefined, onOpenChange: () => undefined, onRetry: () => undefined, hasMore: false, onLoadMore: () => undefined }) }));
vi.mock('@/src/hooks/useProjectIdentities', () => ({ useProjectIdentityById: () => ({ data: undefined, isError: false, isFetching: false, refetch: () => undefined }), useProjectIdentitiesByIds: () => ({ data: {}, isError: false, isFetching: false, refetch: () => undefined }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/hooks/useCrews', () => ({ useCrews: () => h.crews, useCrewWorkOrders: (enabled = true) => { h.workOrderRead(enabled); return h.workOrders; } }));
import { ManpowerNeedForm } from './ManpowerNeedForm';


const pickProject = async (user: ReturnType<typeof userEvent.setup>, id: string) => {
  await user.click(screen.getByRole('combobox', { name: /Project/ }));
  const row = (h.projects.data as Array<{id: string; name: string}>).find((p) => p.id === id)!;
  await user.click(await screen.findByRole('option', { name: new RegExp(row.name) }));
};

const page = () => <ToastProvider><ManpowerNeedForm onClose={vi.fn()} /></ToastProvider>;
const view = () => render(page());

describe('AC-MPN-008 manpower need form', () => {
  const reset = () => {
    h.create.mockReset(); h.workOrderRead.mockClear();
    h.positions = idle([{ id: 'd1', code: 'WLD', name: 'Welder' }]);
    h.projects = idle([{ id: 'pr1', name: 'Site One' }, { id: 'pr2', name: 'Site Two' }]);
    h.crews = idle([]);
    h.workOrders = idle([{ id: 'w1', wo_number: 'WO-1', title: 'Shutdown', project_id: 'pr1' }, { id: 'w2', wo_number: 'WO-2', title: 'Other', project_id: 'pr2' }]);
  };
  beforeEach(reset);

  it('offers only the chosen project\'s work orders and sends the need without org_id', async () => {
    const user = userEvent.setup();
    h.create.mockResolvedValue(undefined);
    view();
    await pickProject(user, 'pr1');
    expect(screen.queryByRole('option', { name: /WO-2/ })).not.toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', { name: /Position/ }), 'd1');
    await pickOption(screen.getByRole('combobox', { name: /Work order/ }), /WO-1 Shutdown/);
    await user.clear(screen.getByLabelText(/Headcount/));
    await user.type(screen.getByLabelText(/Headcount/), '4');
    await user.click(screen.getByRole('button', { name: 'Record need' }));
    await waitFor(() => expect(h.create).toHaveBeenCalledWith(expect.objectContaining({
      project_id: 'pr1', discipline_id: 'd1', headcount: 4, work_order_id: 'w1', crew_id: null,
    })));
    expect(h.create.mock.calls[0][0]).not.toHaveProperty('org_id');
  });

  it('#1126 "needed by" starts on the organisation\'s day, not the browser\'s', async () => {
    const user = userEvent.setup();
    h.create.mockResolvedValue(undefined);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-25T18:00:00Z'));
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    setActiveOrgTimezone('Asia/Jakarta');
    try {
      view();
      await pickProject(user, 'pr1');
      await user.selectOptions(screen.getByRole('combobox', { name: /Position/ }), 'd1');
      await user.click(screen.getByRole('button', { name: 'Record need' }));
      await waitFor(() => expect(h.create).toHaveBeenCalledWith(expect.objectContaining({ needed_by: '2026-11-26' })));
    } finally {
      resetActiveLocale();
      vi.useRealTimers();
    }
  });

  it('a duplicate link refusal never reads as a duplicate crew code', async () => {
    const user = userEvent.setup();
    h.create.mockRejectedValue({ code: '23505', message: 'MPN_DUPLICATE: this person is already linked to this need' });
    view();
    await pickProject(user, 'pr1');
    await user.selectOptions(screen.getByRole('combobox', { name: /Position/ }), 'd1');
    await user.click(screen.getByRole('button', { name: 'Record need' }));
    expect(await screen.findByText(/already linked to this need/)).toBeInTheDocument();
  });

  it('with no positions it says who adds them and cannot be submitted', () => {
    h.positions = idle([]);
    view();
    expect(screen.getByText(/An Admin adds them on the Cost disciplines screen/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record need' })).toBeDisabled();
  });

  const pending = { data: undefined, isSuccess: false, isPending: true, isError: false, isFetching: true, refetch: vi.fn() };
  const failed = () => ({ data: undefined, isSuccess: false, isPending: false, isError: true, isFetching: false, refetch: vi.fn() });

  it('requests work orders only while a project is selected', async () => {
    view();
    expect(h.workOrderRead).toHaveBeenLastCalledWith(false);
    await pickProject(userEvent.setup(), 'pr1');
    expect(h.workOrderRead).toHaveBeenLastCalledWith(true);

  });

  it('retains keyboard focus and the draft while a failed position read returns to pending', async () => {
    const pos = failed();
    h.positions = pos;
    const { rerender } = view();
    await userEvent.type(screen.getByLabelText(/Note/), 'Gate two');
    const retry = screen.getByRole('button', { name: /Retry.*positions/ });
    await userEvent.click(retry);
    h.positions = { ...pending, refetch: pos.refetch, isFetched: true };
    rerender(page());
    expect(retry).toHaveFocus();
    expect(retry).toHaveAttribute('aria-disabled', 'true');
    expect(retry).toHaveTextContent(/Updating/);
    await userEvent.keyboard('{Enter}');
    expect(pos.refetch).toHaveBeenCalledOnce();
    expect(screen.getByLabelText(/Note/)).toHaveValue('Gate two');
  });

  it('keeps the existing submit rule when a refresh fails with a valid position still selected', async () => {
    const { rerender } = view();
    await pickProject(userEvent.setup(), 'pr1');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /Position/ }), 'd1');
    h.positions = { ...h.positions, isError: true, isSuccess: false };
    rerender(page());
    expect(screen.getByRole('combobox', { name: /Position/ })).toHaveValue('d1');
    expect(screen.getByRole('button', { name: 'Record need' })).toBeEnabled();
  });

  it('a pending lookup says it is loading, not that nothing exists', () => {
    h.positions = pending;
    h.projects = pending;
    view();
    expect(screen.getAllByText('Loading…').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/No positions yet/)).not.toBeInTheDocument();
  });

  it('a failed positions read shows an error with one Retry, not the empty-positions instruction', async () => {
    const user = userEvent.setup();
    const pos = failed();
    h.positions = pos;
    view();
    expect(screen.getByText(/Couldn't load positions/)).toBeInTheDocument();
    expect(screen.queryByText(/No positions yet/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record need' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /Retry.*positions/ }));
    expect(pos.refetch).toHaveBeenCalledTimes(1);
  });

  it('a second Retry while the read is running sends nothing more', async () => {
    const user = userEvent.setup();
    const pos = { ...failed(), isFetching: true };
    h.positions = pos;
    view();
    await user.click(screen.getByRole('button', { name: /Retry.*positions/ }));
    expect(pos.refetch).not.toHaveBeenCalled();
  });



  it('a failed work order or crew read keeps the draft and retries just that read', async () => {
    const user = userEvent.setup();
    const wos = failed();
    const crews = failed();
    h.workOrders = wos;
    h.crews = crews;
    view();
    await pickProject(user, 'pr1');
    await user.clear(screen.getByLabelText(/Headcount/));
    await user.type(screen.getByLabelText(/Headcount/), '7');
    await user.type(screen.getByLabelText(/Note/), 'night shift');
    expect(screen.getByText(/Couldn't load work orders/)).toBeInTheDocument();
    expect(screen.getByText(/Couldn't load crews/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Retry.*work orders/ }));
    expect(wos.refetch).toHaveBeenCalledTimes(1);
    expect(crews.refetch).not.toHaveBeenCalled();
    expect(screen.getByRole('combobox', { name: /Project/ })).toHaveTextContent('Site One');
    expect(screen.getByLabelText(/Headcount/)).toHaveValue('7');
    expect(screen.getByLabelText(/Note/)).toHaveValue('night shift');
  });

  it('work orders wait for a project, then show loading while they load', async () => {
    const user = userEvent.setup();
    h.workOrders = pending;
    view();
    expect(screen.getByText('Choose a project first.')).toBeInTheDocument();
    await pickProject(user, 'pr1');
    expect(screen.getByText('Loading…')).toBeInTheDocument();
  });

  it('searches the chosen project’s full work-order list, keeps drafts and sends the stable work-order id', async () => {
    const user = userEvent.setup();
    h.create.mockResolvedValue(undefined);
    h.workOrders = idle([
      { id: 'w1', wo_number: 'WO-1', title: 'Shutdown', project_id: 'pr1' },
      { id: 'w2', wo_number: 'WO-2', title: 'Other', project_id: 'pr2' },
      { id: 'w3', wo_number: 'WO-3', title: 'Tank repair', project_id: 'pr1' },
    ]);
    view();
    await pickProject(user, 'pr1');
    await user.type(screen.getByLabelText(/Note/), 'keep this draft');
    await user.click(screen.getByRole('combobox', { name: /Work order/ }));
    const search = await screen.findByRole('combobox', { name: /Search work orders/ });
    expect(screen.getByRole('option', { name: 'Whole project' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'WO-3 Tank repair' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /WO-2/ })).not.toBeInTheDocument();
    await user.type(search, 'Tank');
    expect(screen.queryByRole('option', { name: 'WO-1 Shutdown' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('option', { name: 'WO-3 Tank repair' }));
    expect(screen.getByRole('combobox', { name: /Work order/ })).toHaveTextContent('WO-3 Tank repair');
    await user.selectOptions(screen.getByRole('combobox', { name: /Position/ }), 'd1');
    await user.click(screen.getByRole('button', { name: 'Record need' }));
    await waitFor(() => expect(h.create).toHaveBeenCalledWith(expect.objectContaining({
      project_id: 'pr1', discipline_id: 'd1', work_order_id: 'w3', note: 'keep this draft',
    })));
  });

  it('clears a chosen work order back to whole project and clears it when the project changes', async () => {
    const user = userEvent.setup();
    h.create.mockResolvedValue(undefined);
    view();
    await pickProject(user, 'pr1');
    await pickOption(screen.getByRole('combobox', { name: /Work order/ }), /WO-1 Shutdown/);
    await user.click(screen.getByRole('button', { name: 'Clear work order' }));
    expect(screen.getByRole('combobox', { name: /Work order/ })).toHaveTextContent('Whole project');
    await pickOption(screen.getByRole('combobox', { name: /Work order/ }), /WO-1 Shutdown/);
    await pickProject(user, 'pr2');
    expect(screen.getByRole('combobox', { name: /Work order/ })).toHaveTextContent('Whole project');
    await user.selectOptions(screen.getByRole('combobox', { name: /Position/ }), 'd1');
    await user.click(screen.getByRole('button', { name: 'Record need' }));
    await waitFor(() => expect(h.create).toHaveBeenCalledWith(expect.objectContaining({
      project_id: 'pr2', work_order_id: null,
    })));
  });
});
