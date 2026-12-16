import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ISO_CURRENCIES } from './isoCurrencies';

describe('the currency list the screens use is the one the database checks', () => {
  it('matches is_iso_currency in migration 2993 exactly', () => {
    const sql = readFileSync(new URL('../../../supabase/migrations/2993_currency_write_boundary.sql', import.meta.url), 'utf8');
    const block = sql.slice(sql.indexOf('array['), sql.indexOf(']), false)'));
    const inDb = [...block.matchAll(/'([A-Z]{3})'/g)].map((m) => m[1]);
    expect(inDb.length).toBeGreaterThan(150);
    expect([...ISO_CURRENCIES].sort()).toEqual([...inDb].sort());
  });
  it('has no duplicates and leaves out the non-currency codes', () => {
    expect(new Set(ISO_CURRENCIES).size).toBe(ISO_CURRENCIES.length);
    for (const c of ['XXX', 'XTS', 'HRK']) expect(ISO_CURRENCIES).not.toContain(c);
    for (const c of ['IDR', 'USD', 'EUR', 'KWD', 'JPY']) expect(ISO_CURRENCIES).toContain(c);
  });
});
