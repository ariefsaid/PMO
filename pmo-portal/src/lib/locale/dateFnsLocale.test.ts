import { afterEach, expect, it } from 'vitest';
import { resetActiveLocale, setActiveLocale } from './activeLocale';
import { getDateFnsLocale } from './dateFnsLocale';

afterEach(resetActiveLocale);

it('selects the same calendar locale as the active interface language', () => {
  setActiveLocale({ locale: 'en', numberLocale: 'en', timezone: 'UTC' });
  expect(getDateFnsLocale().code).toBe('en-US');
  expect(getDateFnsLocale().options?.weekStartsOn).toBe(0);
  setActiveLocale({ locale: 'id', numberLocale: 'id', timezone: 'UTC' });
  expect(getDateFnsLocale().code).toBe('id');
  expect(getDateFnsLocale().options?.weekStartsOn).toBe(1);
});
