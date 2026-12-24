/**
 * The 62 KB formatter file stays off the files every page loads at start. The tax code reads typed money through
 * `moneyInput.ts` and the survey code reads the wall clock through `zonedDatetime.ts`, both split from `format.ts`
 * with bodies unchanged. `format.ts` re-exports them, so existing importers are unaffected.
 */
import { describe, expect, it } from 'vitest';
import { closure } from './importGraph.testkit';
import * as format from '../format';
import * as money from '../moneyInput';
import * as zoned from '../zonedDatetime';

describe('format.ts is not in the start-up closure', () => {
  for (const entry of ['index.tsx', 'startupApp.tsx']) {
    it(`${entry} does not reach src/lib/format.ts`, () => {
      expect([...closure(entry)].filter((f) => f.endsWith('/src/lib/format.ts'))).toEqual([]);
    });
  }
  it('the split helpers are the same functions format.ts re-exports', () => {
    expect(format.parseMoneyInputAtScale).toBe(money.parseMoneyInputAtScale);
    expect(format.parseNeutralMoneyInputAtScale).toBe(money.parseNeutralMoneyInputAtScale);
    expect(format.numberSymbols).toBe(money.numberSymbols);
    expect(format.instantToZonedDatetimeLocal).toBe(zoned.instantToZonedDatetimeLocal);
  });
});
