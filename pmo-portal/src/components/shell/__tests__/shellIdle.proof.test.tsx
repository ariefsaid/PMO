import React from 'react';
import { act, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';

const builders = vi.hoisted(() => ({ settings: vi.fn(() => []) }));
vi.mock('@/src/lib/orgSettingsPalette', () => ({ buildSettingsPaletteItems: builders.settings }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/hooks/useRecordSearch', () => ({ useRecordSearch: () => ({ records: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('../CommandPalette', () => ({ CommandPalette: () => null }));

import { Breadcrumb } from '../Breadcrumb';
import { CommandPaletteHost } from '../CommandPaletteHost';
import { UserRole } from '@/types';

it('observes the page content rather than the document, on a narrow screen', () => {
  stubNarrow(true);
  const observe = vi.spyOn(MutationObserver.prototype, 'observe');
  const view = render(<><Breadcrumb parts={[{ label: 'Projects' }]} /><main /></>);
  expect(observe.mock.calls.map(([target]) => target)).toEqual([view.container.querySelector('main')]);
  observe.mockRestore();
  vi.unstubAllGlobals();
});

it('does not build palette items until the palette opens', () => {
  const host = (open: boolean) => <MemoryRouter><CommandPaletteHost open={open} onClose={() => {}} returnFocusTo={null} realRole={UserRole.Admin} isOperator={false} needsOperatorRecovery={false} orgFeatures={{}} userViewsEntitled={false} userViewsList={[]} /></MemoryRouter>;
  const view = render(host(false));
  expect(builders.settings).not.toHaveBeenCalled();
  view.rerender(host(true));
  expect(builders.settings).toHaveBeenCalledTimes(1);
});

function stubNarrow(initial: boolean) {
  let matches = initial;
  const listeners = new Set<() => void>();
  vi.stubGlobal('matchMedia', () => ({
    get matches() { return matches; },
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  }));
  return (next: boolean) => { matches = next; listeners.forEach((fn) => fn()); };
}

it('does not watch the page on a wide screen, and starts when the width turns narrow', () => {
  const setNarrow = stubNarrow(false);
  const observe = vi.spyOn(MutationObserver.prototype, 'observe');
  render(<><Breadcrumb parts={[{ label: 'Projects' }]} /><main /></>);
  const onMain = () => observe.mock.calls.filter(([t]) => (t as Element).tagName === 'MAIN').length;
  expect(onMain()).toBe(0);
  act(() => setNarrow(true));
  expect(onMain()).toBe(1);
  observe.mockRestore();
  vi.unstubAllGlobals();
});

it('stops watching the page when the width turns wide', () => {
  const setNarrow = stubNarrow(true);
  const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
  render(<><Breadcrumb parts={[{ label: 'Projects' }]} /><main /></>);
  disconnect.mockClear();
  act(() => setNarrow(false));
  expect(disconnect).toHaveBeenCalled();
  disconnect.mockRestore();
  vi.unstubAllGlobals();
});
