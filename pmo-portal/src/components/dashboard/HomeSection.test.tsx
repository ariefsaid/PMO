import React from 'react';
import { cleanup, render, screen, act } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { HomeSection } from './HomeSection';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('holds a section read until the section enters the viewport and keeps it enabled afterward', () => {
  let notify: (entries: Array<{ isIntersecting: boolean }>) => void = () => {};
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: typeof notify) { notify = callback; }
    observe() {}
    disconnect() {}
  });
  render(<HomeSection>{(enabled) => <span>{enabled ? 'read enabled' : 'read held'}</span>}</HomeSection>);
  expect(screen.getByText('read held')).toBeInTheDocument();
  act(() => notify([{ isIntersecting: true }]));
  expect(screen.getByText('read enabled')).toBeInTheDocument();
  act(() => notify([{ isIntersecting: false }]));
  expect(screen.getByText('read enabled')).toBeInTheDocument();
});

it('allows the read when the browser cannot observe sections', () => {
  vi.stubGlobal('IntersectionObserver', undefined);
  render(<HomeSection>{(enabled) => <span>{String(enabled)}</span>}</HomeSection>);
  expect(screen.getByText('true')).toBeInTheDocument();
});
