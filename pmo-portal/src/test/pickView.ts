import { screen, within } from '@testing-library/react';
import { expect } from 'vitest';
import userEvent from '@testing-library/user-event';

/** The status views menu of a list: one select, every view an option that carries its count ("Open 3"). */
export const viewMenu = (name: RegExp | string): HTMLElement => screen.getByRole('combobox', { name });

const viewOption = (menu: HTMLElement, view: string | RegExp): HTMLOptionElement => {
  const match = typeof view === 'string' ? new RegExp(`^${view.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s+\\d+)?(\\s·.*)?$`) : view;
  return within(menu).getByRole('option', { name: match }) as HTMLOptionElement;
};

/** Choose a status view from the menu by its name, whatever count follows it. */
export async function pickView(name: RegExp | string, view: string | RegExp): Promise<void> {
  const menu = viewMenu(name);
  await userEvent.selectOptions(menu, viewOption(menu, view));
}

/** Assert the named view is the one in force. */
export function expectView(name: RegExp | string, view: string | RegExp): void {
  const menu = viewMenu(name);
  expect(viewOption(menu, view).selected).toBe(true);
}

/** Assert the menu offers the view. */
export function expectViewOffered(name: RegExp | string, view: string | RegExp): void {
  expect(viewOption(viewMenu(name), view)).toBeInTheDocument();
}
