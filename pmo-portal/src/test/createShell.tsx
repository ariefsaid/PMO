import React from 'react';
import { expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { Breadcrumb } from '@/src/components/shell/Breadcrumb';
import { breadcrumbForPath } from '@/src/components/shell/routeMatch';

/** Mounts the top bar's breadcrumb for a route beside the page under test. */
export const renderTopBar = (path: string, navigate: (target: unknown) => void) =>
  render(<Breadcrumb parts={breadcrumbForPath(path, undefined, navigate)} />);

/** The parent link of the top bar: the way back on a desktop. */
export const parentCrumb = (): HTMLElement =>
  within(screen.getByRole('navigation', { name: /breadcrumb/i })).getByRole('link');

/** One title above the panels, one back link for the phone only, and the form bar outside every card (#2447). */
export function expectCreateShell(title: string | RegExp, back: string): void {
  const shell = screen.getByTestId('create-shell');
  expect(shell).toHaveClass('max-w-[880px]');
  const headings = screen.getAllByRole('heading', { level: 1 });
  expect(headings).toHaveLength(1);
  expect(headings[0]).toHaveTextContent(title);
  expect(within(shell).getByTestId('page-header')).toContainElement(headings[0]);
  expect(headings[0].closest('[data-slot="card"], .bg-surface-canvas')).toBeNull();

  const backLinks = screen.getAllByRole('button', { name: /^Back to / });
  expect(backLinks).toHaveLength(1);
  expect(backLinks[0]).toHaveAccessibleName(back);
  expect(backLinks[0].parentElement).toHaveClass('hidden', 'max-[1100px]:flex');

  const bar = screen.getByTestId('form-bar');
  expect(shell).toContainElement(bar);
  expect(bar).toHaveClass('fixed');
  expect(bar.closest('[data-slot="card"], .bg-surface-canvas')).toBeNull();
}
