import { describe, it, expect } from 'vitest';
import { listCountText } from './listCount';

const t = ((key: string, options: { defaultValue?: string } & Record<string, unknown>) => (options.defaultValue ?? key)
  .replace(/{{(\w+)}}/g, (_m, name) => String(options[name]))) as never;

describe('the toolbar count every list shows at the right end of its toolbar', () => {
  it('reads "16 work orders" when nothing is filtered', () => {
    expect(listCountText(t, { shown: 16, total: 16, noun: 'work orders' })).toBe('16 work orders');
  });
  it('reads "3 of 16 work orders" when a filter narrows the list', () => {
    expect(listCountText(t, { shown: 3, total: 16, noun: 'work orders' })).toBe('3 of 16 work orders');
  });
});
