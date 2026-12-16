import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { resetActiveLocale, setActiveLocale, setActiveOrgTimezone } from '@/src/lib/locale/activeLocale';

/** AC-MPN-008: the form sends the chosen position, head count and optional work order; the work order list follows the project; a refusal reads as its sentence. */
const h = vi.hoisted(() => ({ create: vi.fn(), positions: [{ id: 'd1', code: 'WLD', name: 'Welder' }] as unknown[] }));
vi.mock('@/src/hooks/useManpowerNeeds', () => ({ useManpowerMutations: () => ({ create: { mutateAsync: h.create } }) }));
vi.mock('@/src/hooks/useWorkOrderCosts', () => ({ useCostDisciplines: () => ({ data: h.positions, isSuccess: true }) }));
vi.mock('@/src/hooks/useProjectSearch', () => ({ useProjectSearch: () => ({ rows: [{ id: 'pr1', name: 'Site One', short_name: null, code: 'S-1' }, { id: 'pr2', name: 'Site Two', short_name: null, code: 'S-2' }], status: 'ready', onQueryChange: () => undefined, onOpenChange: () => undefined, onRetry: () => undefined, hasMore: false, onLoadMore: () => undefined }) }));
vi.mock('@/src/hooks/useCrews', () => ({
  useCrews: () => ({ data: [] }),
  useCrewWorkOrders: () => ({ data: [{ id: 'w1', wo_number: 'WO-1', title: 'Shutdown', project_id: 'pr1' }, { id: 'w2', wo_number: 'WO-2', title: 'Other', project_id: 'pr2' }] }),
}));
import { ManpowerNeedForm } from './ManpowerNeedForm';

const pickProject = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
  await user.click(screen.getByRole('combobox', { name: /Project/ }));
  await user.click(await screen.findByRole('option', { name: new RegExp(name) }));
};
const view = () => render(<ToastProvider><ManpowerNeedForm onClose={vi.fn()} /></ToastProvider>);

describe('AC-MPN-008 manpower need form', () => {
  beforeEach(() => { h.create.mockReset(); h.positions = [{ id: 'd1', code: 'WLD', name: 'Welder' }]; });

  it('offers only the chosen project\'s work orders and sends the need without org_id', async () => {
    const user = userEvent.setup();
    h.create.mockResolvedValue(undefined);
    view();
    await pickProject(user, 'Site One');
    expect(screen.queryByRole('option', { name: /WO-2/ })).not.toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', { name: /Position/ }), 'd1');
    await user.selectOptions(screen.getByRole('combobox', { name: /Work order/ }), 'w1');
    await user.clear(screen.getByLabelText(/Headcount/));
    await user.type(screen.getByLabelText(/Headcount/), '4');
    await user.click(screen.getByRole('button', { name: 'Record need' }));
    await waitFor(() => expect(h.create).toHaveBeenCalledWith(expect.objectContaining({
      project_id: 'pr1', discipline_id: 'd1', headcount: 4, work_order_id: 'w1', crew_id: null,
    })));
    expect(h.create.mock.calls[0][0]).not.toHaveProperty('org_id');
  });

  it('#3555 changing the project drops a work order that belongs to the first one', async () => {
    const user = userEvent.setup();
    view();
    await pickProject(user, 'Site One');
    await user.selectOptions(screen.getByRole('combobox', { name: /Work order/ }), 'w1');
    await pickProject(user, 'Site Two');
    expect(screen.getByRole('combobox', { name: /Work order/ })).toHaveValue('');
    expect(screen.getByRole('option', { name: /WO-2/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /WO-1/ })).not.toBeInTheDocument();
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
      await pickProject(user, 'Site One');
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
    await pickProject(user, 'Site One');
    await user.selectOptions(screen.getByRole('combobox', { name: /Position/ }), 'd1');
    await user.click(screen.getByRole('button', { name: 'Record need' }));
    expect(await screen.findByText(/already linked to this need/)).toBeInTheDocument();
  });

  it('with no positions it says who adds them and cannot be submitted', () => {
    h.positions = [];
    view();
    expect(screen.getByText(/An Admin adds them on the Cost disciplines screen/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record need' })).toBeDisabled();
  });
});
