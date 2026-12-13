import { screen, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';

/**
 * Drives the Projects filter builder (#1983) the way a person does: Add filter, pick the field, pick the
 * condition, pick the value(s), Apply when the value editor asks for it. `value` omitted = the condition
 * step only (a range field that then needs its own inputs).
 */
// A page's native Group-by <select> also exposes role=option; the builder's own options are not inside a <select>.
async function builderOption(name: string | RegExp, timeout?: number) {
  const all = await screen.findAllByRole('option', { name }, timeout ? { timeout } : undefined);
  return all.find((el) => !el.closest('select')) ?? all[0];
}

export async function addBuilderFilter(
  user: UserEvent, field: string | RegExp, opts: { operator?: string | RegExp; value?: string | RegExp | (string | RegExp)[] } = {},
) {
  // The builder is a lazy chunk: wait for it, and open Options first where a phone keeps it folded.
  const options = screen.queryByRole('button', { name: /^Options/i });
  if (options && options.getAttribute('aria-expanded') !== 'true') await user.click(options);
  await user.click(await screen.findByRole('button', { name: /^add filter$/i }, { timeout: 5000 }));
  await user.click(await builderOption(field));
  // A field with one condition (the shared list chips) skips the condition step.
  const operator = opts.operator ?? 'is';
  const operatorOption = await builderOption(operator, 400).catch(() => null);
  if (operatorOption) await user.click(operatorOption);
  else if ([opts.value ?? []].flat().length) await user.click(await screen.findByRole('button', { name: /^select…$/i }));
  for (const v of [opts.value ?? []].flat()) {
    await user.click(await builderOption(v));
  }
  const apply = screen.queryByRole('button', { name: /^apply$/i });
  if (apply) await user.click(apply);
}

/** The active chip for a field (the builder's toolbar group). */
export const builderChips = () => within(screen.getByRole('toolbar', { name: /active filters/i }));

export async function removeBuilderFilter(user: UserEvent, field: string) {
  const toolbar = screen.getByRole('toolbar', { name: /active filters/i });
  await user.click(within(toolbar).getByRole('button', { name: `${field} filter options` }));
  await user.click(await screen.findByRole('menuitem', { name: /^remove filter$/i }));
}
