import { screen, waitFor, within } from '@testing-library/react';
import { expect } from 'vitest';
import userEvent, { type UserEvent } from '@testing-library/user-event';

/** Open a searchable picker (a combobox trigger) and click the option whose name matches `option`. */
export async function pickOption(field: HTMLElement | Promise<HTMLElement>, option: RegExp | string): Promise<void> {
  await userEvent.click(await field);
  await userEvent.click(await screen.findByRole('option', { name: option }));
}

/** The option names a searchable picker offers right now: opens it, reads its own list, closes it. */
export async function optionNames(field: HTMLElement | Promise<HTMLElement>): Promise<string[]> {
  const trigger = await field;
  await userEvent.click(trigger);
  const popup = await waitFor(() => {
    const el = document.getElementById(trigger.getAttribute('aria-controls') ?? '');
    expect(el).not.toBeNull();
    return el as HTMLElement;
  });
  await within(popup).findAllByRole('option').catch(() => []);
  const names = within(popup).queryAllByRole('option').map((o) => o.textContent ?? '');
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'));
  return names;
}

/** Open a shared Combobox and choose one option: the named one, or the first listed when no name is given. */
export async function pickCombobox(user: Pick<UserEvent, 'click'>, trigger: HTMLElement, optionName?: string | RegExp) {
  await user.click(trigger);
  const option = optionName === undefined ? (await screen.findAllByRole('option'))[0] : await screen.findByRole('option', { name: optionName });
  await user.click(option);
}
