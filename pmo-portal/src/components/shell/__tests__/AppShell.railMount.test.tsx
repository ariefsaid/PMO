import React, { useEffect } from 'react';
import { act, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { AppShell } from '../AppShell';

afterEach(() => vi.unstubAllGlobals());

it('mounts the rail only where visible, including when the viewport changes and the drawer opens', () => {
  let width = 1100;
  const listeners = new Map<(event: { matches: boolean }) => void, string>();
  const matches = (query: string) => query.includes('max-width')
    ? width <= Number(query.match(/\d+/)?.[0])
    : width >= Number(query.match(/\d+/)?.[0]);
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
    get matches() { return matches(query); },
    addEventListener: (_: string, listener: (event: { matches: boolean }) => void) => listeners.set(listener, query),
    removeEventListener: (_: string, listener: (event: { matches: boolean }) => void) => listeners.delete(listener),
  })));
  const mounted = vi.fn();
  function RailProbe() {
    useEffect(() => { mounted(); }, []);
    return <a href="/projects">Projects</a>;
  }
  const tree = (open: boolean) => <MemoryRouter><AppShell rail={<RailProbe />} header={null} railOpen={open} onCloseRail={() => {}}>Content</AppShell></MemoryRouter>;
  const view = render(tree(false));
  expect(mounted).not.toHaveBeenCalled();
  expect(screen.queryByText('Projects')).not.toBeInTheDocument();
  view.rerender(tree(true));
  expect(within(screen.getByRole('dialog')).getByText('Projects')).toBeInTheDocument();
  expect(mounted).toHaveBeenCalledTimes(1);
  view.rerender(tree(false));
  expect(screen.queryByText('Projects')).not.toBeInTheDocument();
  width = 1101;
  act(() => listeners.forEach((query, listener) => listener({ matches: matches(query) })));
  expect(screen.getByText('Projects')).toBeInTheDocument();
  expect(mounted).toHaveBeenCalledTimes(2);
  width = 1100.5;
  act(() => listeners.forEach((query, listener) => listener({ matches: matches(query) })));
  expect(screen.getByText('Projects')).toBeInTheDocument();
  width = 1100;
  act(() => listeners.forEach((query, listener) => listener({ matches: matches(query) })));
  expect(screen.queryByText('Projects')).not.toBeInTheDocument();
});
