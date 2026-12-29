import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import i18next from 'i18next';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { setActiveLocale, setActiveOrgTimezone, resetActiveLocale } from '@/src/lib/locale/activeLocale';

const { milestoneState, tasksState } = vi.hoisted(() => ({
  milestoneState: { data: [] as unknown[] | undefined, isPending: false, isError: false, isFetching: false, refetch: vi.fn() },
  tasksState: { data: [] as unknown[] | undefined, isPending: false, isError: false, isFetching: false, refetch: vi.fn() },
}));

vi.mock('@/src/hooks/useMilestones', () => ({ useMilestones: () => milestoneState }));
vi.mock('@/src/hooks/useTasks', () => ({ useTasks: () => tasksState }));

import { DeliveryBlock } from '../ProjectBlocks';

const milestone = {
  id: 'ms-1', project_id: 'p1', name: 'Foundations', sort_order: 0, weight: 1,
  input_pct: null, task_count: 2, calculated_pct: 0, effective_pct: 0,
  target_date: '2026-06-01',
};

/**
 * #2088 (WIG, Locale & i18n) — the phase timeline decides "this phase is past its target" against
 * the ORGANIZATION's day. The old UTC day left a phase due "today" (org time) unflagged for the
 * first hours of the day in UTC+7 — the exact hours a site engineer reviews the plan.
 */
describe('#2088 DeliveryBlock — phase lateness follows the organization day', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    milestoneState.data = [milestone];
    milestoneState.isPending = false;
    milestoneState.isError = false;
    tasksState.data = [];
    tasksState.isPending = false;
    tasksState.isError = false;
  });

  afterEach(() => {
    vi.useRealTimers();
    resetActiveLocale();
  });

  it('#2088: a phase whose target was yesterday (org time) reads overdue at 03:00 org-local', () => {
    // 2026-06-01 20:00 UTC == 2026-06-02 03:00 in Asia/Jakarta: the target (Jun 1) is past.
    vi.setSystemTime(new Date('2026-06-01T20:00:00Z'));
    setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'Asia/Jakarta' });
    setActiveOrgTimezone('Asia/Jakarta');
    render(
      <MemoryRouter>
        <ImpersonationProvider realRole="Project Manager">
          <DeliveryBlock projectId="p1" />
        </ImpersonationProvider>
      </MemoryRouter>,
    );

    // A phase past its target reads "late" (overdue is for tasks and invoices, screen rules).
    expect(screen.getByText(/^1 days? late/)).toBeInTheDocument();
  });
});

/**
 * #3546 / #3551 — a failed or pending task read must not discard ready phases, and must not show
 * task-derived figures (counts, blocked links) as if they were known.
 */
describe('#3546 DeliveryBlock — only the task read is not usable', () => {
  const phaseA = { ...milestone, id: 'ph-a', name: 'Engineering design', task_count: 3, calculated_pct: 40, effective_pct: 40, target_date: null };
  const phaseB = { ...phaseA, id: 'ph-b', name: 'Site works', task_count: 0, calculated_pct: 0, effective_pct: 0 };
  const task = (id: string, status: string, milestone_id: string) =>
    ({ id, name: `Task ${id}`, status, milestone_id, task_group: null, parent_task_id: null, archived_at: null });
  const read = (lng: string, ns: string) => JSON.parse(readFileSync(join(process.cwd(), `public/locales/${lng}/${ns}.json`), 'utf8'));

  async function renderBlock(lng: 'en' | 'id' = 'en') {
    const i18n = i18next.createInstance();
    await i18n.init({
      lng, fallbackLng: 'en', defaultNS: 'common', fallbackNS: 'common', ns: ['common', 'project'], initImmediate: false,
      resources: {
        en: { common: read('en', 'common'), project: read('en', 'project') },
        id: { common: read('id', 'common'), project: read('id', 'project') },
      },
    });
    return render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>
          <ImpersonationProvider realRole="Project Manager"><DeliveryBlock projectId="p1" /></ImpersonationProvider>
        </MemoryRouter>
      </I18nextProvider>,
    );
  }

  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(milestoneState, { data: [phaseA, phaseB], isPending: false, isError: false, isFetching: false });
    Object.assign(tasksState, { data: [task('t1', 'Blocked', 'ph-a'), task('t2', 'Done', 'ph-a')], isPending: false, isError: false, isFetching: false });
  });

  it('keeps ready phases, progress and links while tasks fail, with no false counts', async () => {
    Object.assign(tasksState, { data: undefined, isError: true });
    await renderBlock();
    expect(screen.getByText('Engineering design')).toBeInTheDocument();
    expect(screen.getByText('Site works')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: /Engineering design 40% complete/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open timeline' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Update phases' })).toBeInTheDocument();
    expect(screen.queryByText(/\d of \d tasks/)).toBeNull();
    expect(screen.queryByText('0 of 0')).toBeNull();
    expect(screen.queryByRole('link', { name: /Task t1/ })).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent(/task/i);
  });

  it('#2044 the phase rows share one progress help, so only the first row takes a tab stop', async () => {
    tasksState.data = [];
    await renderBlock();
    const table = screen.getByRole('table');
    const stops = table.querySelectorAll<HTMLElement>('[tabindex="0"]');
    expect(stops).toHaveLength(1);
    expect(within(table).getAllByRole('row')[1]).toContainElement(stops[0]);
    act(() => stops[0].focus());
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Manual phase progress when set');
  });

  it('retries only the failed idle source, once', async () => {
    const user = userEvent.setup();
    Object.assign(tasksState, { data: undefined, isError: true });
    await renderBlock();
    await user.click(within(screen.getByRole('alert')).getByRole('button'));
    expect(tasksState.refetch).toHaveBeenCalledTimes(1);
    expect(milestoneState.refetch).not.toHaveBeenCalled();
  });

  it('sends no extra request when Retry is pressed while that read runs', async () => {
    const user = userEvent.setup();
    Object.assign(tasksState, { data: undefined, isError: true, isFetching: true });
    await renderBlock();
    await user.click(within(screen.getByRole('alert')).getByRole('button'));
    expect(tasksState.refetch).not.toHaveBeenCalled();
  });

  it('shows a pending note, not zeros, while tasks load', async () => {
    Object.assign(tasksState, { data: undefined, isPending: true, isFetching: true });
    await renderBlock();
    expect(screen.getByText('Engineering design')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/task/i);
    expect(screen.queryByText(/\d of \d tasks/)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows counted figures and blocked links once tasks are known', async () => {
    await renderBlock();
    expect(screen.getByRole('link', { name: 'Task t1' })).toBeInTheDocument();
    expect(screen.getAllByText('1 of 2').length).toBeGreaterThan(0);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('a confirmed empty task list still reports the phase task_count', async () => {
    Object.assign(tasksState, { data: [] });
    await renderBlock();
    expect(screen.getAllByText('0 of 3').length).toBeGreaterThan(0);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('retries only the phase read when phases fail and tasks are fine', async () => {
    const user = userEvent.setup();
    Object.assign(milestoneState, { data: undefined, isError: true });
    await renderBlock();
    await user.click(within(screen.getByRole('alert')).getByRole('button'));
    expect(milestoneState.refetch).toHaveBeenCalledTimes(1);
    expect(tasksState.refetch).not.toHaveBeenCalled();
  });

  it('speaks Indonesian for the task failure note', async () => {
    Object.assign(tasksState, { data: undefined, isError: true });
    await renderBlock('id');
    expect(screen.getByRole('alert')).toHaveTextContent(/tugas/i);
  });
});
