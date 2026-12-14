import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClientContext, type QueryClient } from '@tanstack/react-query';
import React from 'react';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';

const h = vi.hoisted(() => ({
  enabled: true,
  live: true,
  mutating: 0,
  createdAt: '2026-09-01T00:00:00Z',
  ids: { firstFlow: 'sid-flow', nps: 'sid-nps' } as Record<string, string | null>,
  canShow: true,
  show: vi.fn(),
  flowCb: null as null | (() => void),
  wanted: {} as Record<string, boolean>,
}));
vi.mock('@/src/hooks/useFeedbackSurveys', () => ({ useFeedbackSurveysEnabled: () => h.enabled }));
vi.mock('@/src/hooks/useSurveyId', () => ({ useSurveyId: (k: string, wanted: boolean) => { h.wanted[k] = wanted; return wanted ? h.ids[k] ?? null : null; } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { created_at: h.createdAt } }) }));
vi.mock('@/src/lib/analytics', () => ({
  surveysLive: () => h.live,
  setSurveyViewer: () => {},
  canShowSurvey: () => Promise.resolve(h.canShow),
  showSurvey: (...a: unknown[]) => h.show(...a),
  buildSurveyContext: (p: string) => ({ module: 'projects', route: p }),
  onCoreFlowCompleted: (cb: () => void) => {
    h.flowCb = cb;
    return () => {};
  },
}));

import { SurveyHost } from './SurveyHost';

const NOW = new Date('2026-11-10T10:00:00Z');
const seedActive = () => localStorage.setItem('pmo.activeDays', JSON.stringify(['2026-11-02', '2026-11-05', '2026-11-08']));
const client = { isMutating: () => h.mutating } as unknown as QueryClient;
const tree = (path: string) => (
  <QueryClientContext.Provider value={client}>
    <MemoryRouter initialEntries={[path]}>
      <SurveyHost />
    </MemoryRouter>
  </QueryClientContext.Provider>
);
const mount = (path = '/projects') => render(tree(path));
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  localStorage.clear();
  document.body.innerHTML = '';
  Object.assign(h, { enabled: true, live: true, mutating: 0, createdAt: '2026-09-01T00:00:00Z', canShow: true, flowCb: null });
  h.ids = { firstFlow: 'sid-flow', nps: 'sid-nps' };
  h.show = vi.fn();
  seedActive();
});
afterEach(() => vi.useRealTimers());

describe('AC-PHO-106 NPS for active users', () => {
  it('defers prompted survey lookups until first content', () => {
    const intervals = vi.spyOn(globalThis, 'setInterval');
    const wrap = (ready: boolean) => <AfterFirstDataContext.Provider value={ready}>{tree('/projects')}</AfterFirstDataContext.Provider>;
    const view = render(wrap(false));
    expect(h.wanted).toEqual({ firstFlow: false, nps: false });
    expect(intervals.mock.calls.filter(([, delay]) => delay === 2000)).toHaveLength(0);
    view.rerender(wrap(true));
    expect(h.wanted).toEqual({ firstFlow: true, nps: true });
    expect(intervals.mock.calls.filter(([, delay]) => delay === 2000)).toHaveLength(1);
    intervals.mockRestore();
  });
  it('appears once, after a minute, for an active user past their first week at a calm moment', async () => {
    mount();
    await wait(30_000);
    expect(h.show).not.toHaveBeenCalled();
    await wait(40_000);
    expect(h.show).toHaveBeenCalledTimes(1);
    expect(h.show).toHaveBeenCalledWith('sid-nps', { module: 'projects', route: '/projects' });
    await wait(300_000);
    expect(h.show).toHaveBeenCalledTimes(1); // one survey per session, whatever else is eligible
  });

  it.each([
    ['in the user\'s first week', () => (h.createdAt = '2026-11-05T00:00:00Z')],
    ['account age unknown', () => (h.createdAt = '')],
    ['the org Admin switched surveys off', () => (h.enabled = false)],
    ['analytics is not live (opted out / DNT)', () => (h.live = false)],
    ['PostHog says not eligible (wait period / already seen)', () => (h.canShow = false)],
    ['the survey is not published', () => (h.ids.nps = null)],
    ['the user is not active', () => localStorage.setItem('pmo.activeDays', '[]')],
  ])('never when %s', async (_n, arrange) => {
    arrange();
    mount();
    await wait(600_000);
    expect(h.show).not.toHaveBeenCalled();
  });
});

describe('AC-PHO-106 never interrupts a write or a form', () => {
  const blocked: Array<[string, () => void, string?]> = [
    ['a dialog is open', () => document.body.insertAdjacentHTML('beforeend', '<div role="dialog"></div>')],
    ['a field has focus', () => {
      document.body.insertAdjacentHTML('beforeend', '<input id="f" />');
      (document.getElementById('f') as HTMLInputElement).focus();
    }],
    ['a save is in flight', () => (h.mutating = 1)],
  ];
  it.each(blocked)('waits while %s, then shows once it clears', async (_n, arrange) => {
    arrange();
    const { rerender } = mount();
    await wait(120_000);
    expect(h.show).not.toHaveBeenCalled();
    document.body.querySelectorAll('[role="dialog"],#f').forEach((n) => n.remove());
    h.mutating = 0;
    rerender(tree('/projects'));
    await wait(6_000);
    expect(h.show).toHaveBeenCalledTimes(1);
  });

  it('never on a create or edit route', async () => {
    mount('/procurement/new');
    await wait(600_000);
    expect(h.show).not.toHaveBeenCalled();
  });

  it('waits for three quiet seconds after the last key or click', async () => {
    mount();
    await wait(59_000);
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' })));
    await wait(2_000);
    expect(h.show).not.toHaveBeenCalled();
    await wait(4_000);
    expect(h.show).toHaveBeenCalledTimes(1);
  });
});

describe('AC-PHO-106 first core flow', () => {
  it('asks the 1-5 question after a business event, ahead of NPS, at the next calm moment', async () => {
    mount();
    await wait(5_000);
    act(() => h.flowCb?.());
    await wait(6_000);
    expect(h.show).toHaveBeenCalledTimes(1);
    expect(h.show).toHaveBeenCalledWith('sid-flow', { module: 'projects', route: '/projects' });
    await wait(300_000);
    expect(h.show).toHaveBeenCalledTimes(1);
  });

  it('holds the question while the form that just saved is still open', async () => {
    mount();
    document.body.insertAdjacentHTML('beforeend', '<div role="dialog"></div>');
    act(() => h.flowCb?.());
    await wait(30_000);
    expect(h.show).not.toHaveBeenCalled();
    document.body.innerHTML = '';
    await wait(6_000);
    expect(h.show).toHaveBeenCalledWith('sid-flow', expect.any(Object));
  });

  it('is not asked in the user\'s first week, even right after a business event', async () => {
    h.createdAt = '2026-11-08T00:00:00Z';
    mount();
    act(() => h.flowCb?.());
    await wait(60_000);
    expect(h.show).not.toHaveBeenCalled();
  });
});

describe('#2105 the poll runs only while a survey could still appear', () => {
  // Timers other than the poll exist (React, the router), so compare against a mounted host that does poll.
  const timersWhilePolling = () => {
    const view = mount();
    const count = vi.getTimerCount();
    view.unmount();
    return count;
  };

  it('starts no poll when the org Admin switched surveys off', () => {
    const polling = timersWhilePolling();
    h.enabled = false;
    mount();
    expect(vi.getTimerCount()).toBe(polling - 1);
  });

  it('starts no poll in the user\'s first week', () => {
    const polling = timersWhilePolling();
    h.createdAt = '2026-11-05T00:00:00Z';
    mount();
    expect(vi.getTimerCount()).toBe(polling - 1);
    expect(h.wanted).toEqual({ firstFlow: false, nps: false });
  });

  it('stops polling once the survey is shown', async () => {
    const set = vi.spyOn(globalThis, 'setInterval');
    const clear = vi.spyOn(globalThis, 'clearInterval');
    mount();
    const pollId = set.mock.results[set.mock.calls.findIndex(([, delay]) => delay === 2000)].value;
    await wait(70_000);
    expect(h.show).toHaveBeenCalledTimes(1);
    expect(clear).toHaveBeenCalledWith(pollId);
  });
});
