import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';

/** AC-MPN-008: loading, empty, error and filled states; progress comes from the database read; controls follow the database's write answer. */
const h = vi.hoisted(() => ({
  canManage: true, linksEnabled: vi.fn(), peopleEnabled: vi.fn(),
  needs: { data: undefined as unknown[] | undefined, isPending: false, isError: false, refetch: vi.fn() },
  progressErr: false, linksErr: false, refetchProgress: vi.fn(), refetchLinks: vi.fn(),
  progressPending: false, linksPending: false, retryingProject: false,
  pos: { data: [{ id: 'd1', code: 'WLD', name: 'Welder' }] as unknown[] | undefined, isError: false, refetch: vi.fn() },
  proj: { data: [{ id: 'pr1', name: 'Site One' }] as unknown[] | undefined, isError: false, refetch: vi.fn() },
  ppl: { data: [{ id: 'p1', name: 'Worker One' }, { id: 'p2', name: 'Worker Two' }] as unknown[] | undefined, isError: false, refetch: vi.fn() },
  progress: [{ need_id: 'n1', asked: 3, linked: 2, filled: 1, in_progress: 1, open_count: 1 }] as unknown[],
  links: [{ id: 'l1', need_id: 'n1', person_id: 'p1' }] as unknown[],
  link: vi.fn().mockResolvedValue(undefined), unlink: vi.fn().mockResolvedValue(undefined), update: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/src/hooks/useManpowerNeeds', () => ({
  useManpowerNeeds: () => h.needs,
  useManpowerProgress: () => ({ data: h.progressErr || h.progressPending ? undefined : h.progress, isPending: h.progressPending, isError: h.progressErr, refetch: h.refetchProgress }),
  useManpowerLinks: (enabled = true) => {
    h.linksEnabled(enabled);
    return { isPending: h.linksPending, data: h.linksErr || h.linksPending ? undefined : h.links, isError: h.linksErr, refetch: h.refetchLinks };
  },
  useCanManageManpower: () => ({ data: h.canManage }),
  useManpowerMutations: () => ({ create: { mutateAsync: vi.fn() }, update: { mutateAsync: h.update }, link: { mutateAsync: h.link }, unlink: { mutateAsync: h.unlink } }),
}));
vi.mock('@/src/hooks/useWorkOrderCosts', () => ({ useCostDisciplines: () => h.pos }));
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: () => h.retryingProject ? { isPending: true, isFetching: true, isFetched: true } : h.proj }));
vi.mock('@/src/hooks/usePeople', () => ({ usePeople: (_status: string, enabled = true) => { h.peopleEnabled(enabled); return h.ppl; } }));
vi.mock('@/src/hooks/useCrews', () => ({ useCrews: () => ({ data: [] }), useCrewWorkOrders: () => ({ data: [] }) }));
import { ManpowerNeeds } from './ManpowerNeeds';

const need = (over: Record<string, unknown> = {}) => ({
  id: 'n1', project_id: 'pr1', discipline_id: 'd1', headcount: 3, needed_by: '2999-01-31', work_order_id: null, crew_id: null, note: null, status: 'open', ...over,
});
/** The need opens in the side drawer from its row; `opened` starts with it open, as a shared link or Back does. */
const view = (opened = true) => render(<MemoryRouter initialEntries={[opened ? '/crews?view=manpower&need=n1' : '/crews?view=manpower']}><ToastProvider><ManpowerNeeds /></ToastProvider></MemoryRouter>);

describe('AC-MPN-008 manpower needs', () => {
  beforeEach(() => {
    h.linksEnabled.mockClear(); h.peopleEnabled.mockClear();
    h.linksPending = false; h.retryingProject = false;
    h.canManage = true; h.progressErr = false; h.linksErr = false; h.refetchProgress.mockClear(); h.refetchLinks.mockClear();
    h.progress = [{ need_id: 'n1', asked: 3, linked: 2, filled: 1, in_progress: 1, open_count: 1 }];
    h.needs = { data: [need()], isPending: false, isError: false, refetch: vi.fn() };
    h.pos = { data: [{ id: 'd1', code: 'WLD', name: 'Welder' }], isError: false, refetch: vi.fn() };
    h.proj = { data: [{ id: 'pr1', name: 'Site One' }], isError: false, refetch: vi.fn() };
    h.ppl = { data: [{ id: 'p1', name: 'Worker One' }, { id: 'p2', name: 'Worker Two' }], isError: false, refetch: vi.fn() };
    h.link.mockClear(); h.unlink.mockClear(); h.update.mockClear();
  });

  it('shows a loading state', () => {
    h.needs = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
    view();
    expect(screen.queryByTestId('manpower-need-n1')).not.toBeInTheDocument();
  });

  it('shows an error with retry', async () => {
    h.needs = { data: undefined, isPending: false, isError: true, refetch: vi.fn() };
    view();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(h.needs.refetch).toHaveBeenCalled();
  });

  it('empty says what is missing, and who adds it for a reader', () => {
    h.needs = { data: [], isPending: false, isError: false, refetch: vi.fn() };
    h.canManage = false;
    view();
    expect(screen.getByText('No manpower needs yet')).toBeInTheDocument();
    expect(screen.getByText(/project manager or the people team records/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Record a need/ })).not.toBeInTheDocument();
  });

  it('#2956 an empty list offers Record a need once', () => {
    h.needs = { data: [], isPending: false, isError: false, refetch: vi.fn() };
    h.canManage = true;
    view();
    expect(screen.getAllByRole('button', { name: /Record a need/ })).toHaveLength(1);
  });

  it('requests people and their links only when a row opens, keeping progress independent', async () => {
    h.linksPending = true;
    view(false);
    expect(h.linksEnabled).not.toHaveBeenCalledWith(true);
    expect(h.peopleEnabled).not.toHaveBeenCalledWith(true);
    const row = screen.getByRole('row', { name: /Welder/ });
    expect(row).not.toHaveTextContent('—');
    await userEvent.click(screen.getByRole('button', { name: 'Open the need for Welder' }));
    expect(h.linksEnabled).toHaveBeenLastCalledWith(true);
    expect(h.peopleEnabled).toHaveBeenLastCalledWith(true);
    expect(screen.queryByText('Nobody linked yet')).toBeNull();
    expect(screen.getByRole('button', { name: 'Mark as met' })).toBeDisabled();
  });

  it('does not surface a stale drawer error in the list or offer an unrelated retry', () => {
    h.linksErr = true;
    h.ppl = { data: undefined, isError: true, refetch: vi.fn() };
    view(false);
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(screen.getByRole('row', { name: /Welder/ })).not.toHaveTextContent('—');
  });

  it('keeps a direct link useful before the linked people arrive without allowing premature closure', () => {
    h.progress = [{ need_id: 'n1', asked: 3, linked: 3, filled: 3, in_progress: 0, open_count: 0 }];
    h.linksPending = true;
    view();
    expect(h.linksEnabled).toHaveBeenCalledWith(true);
    expect(h.peopleEnabled).toHaveBeenCalledWith(true);
    const dialog = screen.getByRole('dialog');
    expect(dialog).not.toHaveTextContent('—');
    expect(screen.getByRole('button', { name: 'Mark as met' })).toBeDisabled();
  });

  it('a row scans the counts and opens the need in the side drawer', async () => {
    view(false);
    const row = screen.getByRole('row', { name: /Welder/ });
    expect(row).toHaveTextContent('Site One');
    expect(screen.queryByTestId('manpower-need-n1')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Open the need for Welder' }));
    expect(await screen.findByTestId('manpower-need-n1')).toBeInTheDocument();
  });

  it('shows asked, filled, in progress and open exactly as the database reports them', () => {
    view();
    const card = screen.getByTestId('manpower-need-n1');
    expect(screen.getByRole('dialog')).toHaveTextContent('Welder · Site One');
    const read = (label: string) => Array.from(card.querySelectorAll('dt')).find((d) => d.textContent === label)?.nextElementSibling?.textContent;
    expect([read('Asked'), read('Filled'), read('In progress'), read('To fill')]).toEqual(['3', '1', '1', '1']);
    expect(screen.getByText('Worker One')).toBeInTheDocument();
  });

  it('keeps staffing counts unknown while progress is pending', () => {
    h.progressPending = true;
    try {
      view();
      const card = screen.getByTestId('manpower-need-n1');
      const read = (label: string) => Array.from(card.querySelectorAll('dt')).find((d) => d.textContent === label)?.nextElementSibling?.textContent;
      expect([read('Filled'), read('In progress'), read('To fill')]).toEqual(['—', '—', '—']);
    } finally { h.progressPending = false; }
  });

  it('shows a dash and the reason where the database hides filled and in progress, and offers no Mark as met', () => {
    h.progress = [{ need_id: 'n1', asked: 3, linked: 3, filled: null, in_progress: null, open_count: 0 }];
    view();
    const card = screen.getByTestId('manpower-need-n1');
    const read = (label: string) => Array.from(card.querySelectorAll('dt')).find((d) => d.textContent === label)?.nextElementSibling?.textContent;
    expect([read('Asked'), read('Filled'), read('In progress'), read('To fill')]).toEqual(['3', '—', '—', '0']);
    expect(screen.getByText(/shown to the people team and to the roles that read the clearance checklist/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mark as met' })).toBeDisabled();
  });

  it('a failed progress read shows dashes and Retry, never 0 of N', async () => {
    h.progressErr = true;
    view();
    const card = screen.getByTestId('manpower-need-n1');
    const read = (label: string) => Array.from(card.querySelectorAll('dt')).find((d) => d.textContent === label)?.nextElementSibling?.textContent;
    expect([read('Filled'), read('In progress'), read('To fill')]).toEqual(['—', '—', '—']);
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(h.refetchProgress).toHaveBeenCalled();
  });

  it('a failed links read shows Retry and does not offer the add-person list', async () => {
    h.linksErr = true;
    view();
    expect(screen.queryByText('Nobody linked yet')).not.toBeInTheDocument();
    expect(screen.queryByText('Link a person')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(h.refetchLinks).toHaveBeenCalled();
  });

  it('a writer unlinks a person and cancels through a confirm; Mark as met is disabled with its reason while places are open', async () => {
    const user = userEvent.setup();
    view();
    await user.click(screen.getByRole('button', { name: 'Unlink Worker One' }));
    await waitFor(() => expect(h.unlink).toHaveBeenCalledWith('l1'));
    const met = screen.getByRole('button', { name: 'Mark as met' });
    expect(met).toBeDisabled();
    expect(met).toHaveAttribute('title', expect.stringContaining('cleared person'));
    await user.click(screen.getByRole('button', { name: 'Cancel need' }));
    await user.click(screen.getAllByRole('button', { name: 'Cancel need' }).at(-1)!);
    await waitFor(() => expect(h.update).toHaveBeenCalledWith({ id: 'n1', patch: { status: 'cancelled' } }));
  });

  it('Mark as met is offered once nothing is open or in progress', async () => {
    h.progress = [{ need_id: 'n1', asked: 3, linked: 3, filled: 3, in_progress: 0, open_count: 0 }];
    const user = userEvent.setup();
    view();
    await user.click(screen.getByRole('button', { name: 'Mark as met' }));
    await waitFor(() => expect(h.update).toHaveBeenCalledWith({ id: 'n1', patch: { status: 'met' } }));
  });

  it('a reader sees the need and the people but no controls', () => {
    h.canManage = false;
    view();
    expect(screen.getByText('Worker One')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Unlink|Mark as met|Cancel need|Record a need/ })).not.toBeInTheDocument();
  });

  describe('names still loading or failed', () => {
    const read = (label: string) => Array.from(screen.getByTestId('manpower-need-n1').querySelectorAll('dt')).find((d) => d.textContent === label)?.nextElementSibling?.textContent;

    it('while positions and projects load, rows and figures show and nothing claims the record is gone', () => {
      h.pos = { data: undefined, isError: false, refetch: vi.fn() };
      h.proj = { data: undefined, isError: false, refetch: vi.fn() };
      view();
      expect(screen.queryByText(/no longer listed/)).not.toBeInTheDocument();
      expect(screen.getByRole('dialog')).not.toHaveTextContent('no longer listed');
      expect(screen.getByRole('dialog')).toHaveTextContent('Loading…');
      expect([read('Asked'), read('Filled')]).toEqual(['3', '1']);
      expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    });

    it('a failed position lookup offers one Retry that rereads only that lookup', async () => {
      h.pos = { data: undefined, isError: true, refetch: vi.fn() };
      view();
      expect(screen.queryByText(/no longer listed/)).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(h.pos.refetch).toHaveBeenCalledTimes(1);
      expect(h.proj.refetch).not.toHaveBeenCalled();
      expect(h.ppl.refetch).not.toHaveBeenCalled();
      expect(h.refetchProgress).not.toHaveBeenCalled();
      expect(h.needs.refetch).not.toHaveBeenCalled();
    });

    it('keeps the people list usable during an unrelated project failure and retries only the project', async () => {
      h.proj = { data: undefined, isError: true, refetch: vi.fn() };
      view();
      expect(screen.getByText('Worker One')).toBeVisible();
      expect(screen.getByRole('combobox', { name: 'Link a person' })).toBeEnabled();
      expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent('Project names could not be loaded.');
      await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(h.proj.refetch).toHaveBeenCalledTimes(1);
      expect(h.ppl.refetch).not.toHaveBeenCalled();
      expect(h.refetchLinks).not.toHaveBeenCalled();
    });

    it('keeps the project retry visible while the read runs', () => {
      h.retryingProject = true;
      view();
      expect(screen.getByRole('button', { name: /Trying again/ })).toHaveAttribute('aria-disabled', 'true');
    });

    it('waits for linked people before declaring the list empty or offering someone new', () => {
      h.linksPending = true;
      view();
      expect(screen.queryByText('Nobody linked yet')).not.toBeInTheDocument();
      expect(screen.queryByText('Link a person')).not.toBeInTheDocument();
    });

    it('a failed people lookup shows no dash for a linked person, offers no add-person list, and retries once', async () => {
      h.ppl = { data: undefined, isError: true, refetch: vi.fn() };
      view();
      expect(screen.queryByText('Link a person')).not.toBeInTheDocument();
      expect(screen.queryByText('Nobody linked yet')).not.toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(1);
      await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(h.ppl.refetch).toHaveBeenCalledTimes(1);
    });

    it('a position missing from a successful read still says it is no longer listed', () => {
      h.pos = { data: [], isError: false, refetch: vi.fn() };
      view(false);
      expect(screen.getByRole('row', { name: /Position no longer listed/ })).toBeInTheDocument();
    });
  });
});
