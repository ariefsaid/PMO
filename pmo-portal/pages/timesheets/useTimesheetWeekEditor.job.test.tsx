import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

vi.mock('@/src/components/blocks/Toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
import { useTimesheetWeekEditor } from './useTimesheetWeekEditor';
import { __resetJobsForTests, trackJobStarted } from '@/src/lib/analytics/jobs';

type Tap = { event: string; properties: Record<string, unknown> };
const win = window as unknown as { __pmoAnalyticsTap?: Tap[] };
// ENG-1 only: story 13.2 sends CF-FC-6 beside it at the same boundary (see the CF-FC-6 test below).
const jobEvents = (id = 'ENG-1') => (win.__pmoAnalyticsTap ?? []).filter((e) => e.event.startsWith('user_job_') && e.properties.job_id === id).map((e) => e.event);

const weekDates = Array.from({ length: 7 }, (_, i) => new Date(2026, 5, 1 + i));
const project = { id: 'p1', name: 'Alpha', code: 'PA', status: 'Ongoing Project' };

function setup(submitOutcome: 'ok' | 'fail', saveFails = false) {
  const submit = {
    isPending: false,
    mutate: vi.fn((_vars: unknown, opts: { onSuccess: () => void; onError: (e: unknown) => void }) =>
      submitOutcome === 'ok' ? opts.onSuccess() : opts.onError(new Error('refused'))),
  };
  const entryMutations = {
    saveWeek: { isPending: false, mutate: vi.fn(), mutateAsync: saveFails ? vi.fn().mockRejectedValue(new Error('save refused')) : vi.fn().mockResolvedValue('sheet-1') },
    deleteRow: { isPending: false, mutate: vi.fn() },
    isReconciling: false,
    reconciledDelete: null,
  };
  const wrapper = ({ children }: { children: React.ReactNode }) => <MemoryRouter>{children}</MemoryRouter>;
  const hook = renderHook(
    () => useTimesheetWeekEditor({
      currentTimesheet: null, currentWeekEntries: [], gridRows: [], weekDates, weekStartDate: weekDates[0],
      weekStartString: '2026-06-01', allProjects: [project] as never, signedInUserId: 'me', currentDate: weekDates[0],
      setCurrentDate: vi.fn(), lastWeekEntries: [], entryMutations: entryMutations as never, submit: submit as never,
    }),
    { wrapper },
  );
  return hook;
}

describe('E13 ENG-1 job events on the week editor', () => {
  beforeEach(() => {
    __resetJobsForTests();
    win.__pmoAnalyticsTap = [];
  });

  it('starts once at the first hour entered and finishes when the week submit succeeds', async () => {
    const { result } = setup('ok');
    act(() => result.current.actions.addProject('p1'));
    expect(jobEvents()).toEqual([]);
    act(() => result.current.actions.setCell('p1', 0, '8'));
    act(() => result.current.actions.setCell('p1', 1, '4'));
    expect(jobEvents()).toEqual(['user_job_started']);
    await act(async () => { await result.current.actions.commitSubmit(); });
    expect(jobEvents()).toEqual(['user_job_started', 'user_job_done']);
  });

  it('starts at the ask to submit too, and sends no done when the submit fails', async () => {
    const { result } = setup('fail');
    act(() => result.current.actions.addProject('p1'));
    act(() => result.current.actions.setCell('p1', 0, '8'));
    act(() => result.current.actions.requestSubmit());
    expect(jobEvents()).toEqual(['user_job_started']);
    await act(async () => { await result.current.actions.commitSubmit(); });
    expect(jobEvents()).toEqual(['user_job_started']);
  });

  it('sends no done when the auto-save before the submit fails', async () => {
    const { result } = setup('ok', true);
    act(() => result.current.actions.addProject('p1'));
    act(() => result.current.actions.setCell('p1', 0, '8'));
    await act(async () => { await result.current.actions.commitSubmit(); });
    expect(jobEvents()).toEqual(['user_job_started']);
  });

  it('sends CF-FC-6 beside ENG-1, and ENG-2 done only when a reopen started it', async () => {
    const { result } = setup('ok');
    act(() => result.current.actions.addProject('p1'));
    act(() => result.current.actions.setCell('p1', 0, '8'));
    expect(jobEvents('CF-FC-6')).toEqual(['user_job_started']);
    await act(async () => { await result.current.actions.commitSubmit(); });
    expect(jobEvents('CF-FC-6')).toEqual(['user_job_started', 'user_job_done']);
    expect(jobEvents('ENG-2')).toEqual([]);
  });

  it('finishes ENG-2 at the resubmit after a reopen start', async () => {
    const { result } = setup('ok');
    trackJobStarted('ENG-2');
    act(() => result.current.actions.addProject('p1'));
    act(() => result.current.actions.setCell('p1', 0, '8'));
    await act(async () => { await result.current.actions.commitSubmit(); });
    expect(jobEvents('ENG-2')).toEqual(['user_job_started', 'user_job_done']);
  });
});
