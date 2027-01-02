import { describe, expect, it } from 'vitest';
import { draftsOfLines, readMatchDrafts } from './matchLineDraft';

const ITEMS = [{ id: 'i1', rate: '1000' }, { id: 'i2', rate: 5 }];

describe('the draft of match lines', () => {
  it('starts from the recorded line, and an item without one has the order rate and the given quantity', () => {
    expect(draftsOfLines(ITEMS, [{ itemId: 'i1', quantity: '1250.5', rate: '990' }])).toEqual({ i1: { qty: '1,250.5', rate: '990' }, i2: { qty: '', rate: '5' } });
    expect(draftsOfLines(ITEMS, [], () => '7').i1).toEqual({ qty: '7', rate: '1,000' });
  });
  it('leaves off an empty quantity, and names the part of a line that cannot be read', () => {
    const read = (qty: string, rate: string, rated?: boolean) => readMatchDrafts([{ id: 'i1' }], { i1: { qty, rate } }, rated);
    expect(read(' ', 'x')).toEqual({ lines: [], problems: {} });
    expect(read('1,250.5', '990')).toEqual({ lines: [{ itemId: 'i1', quantity: 1250.5, rate: 990 }], problems: {} });
    for (const qty of ['0', '-1', '1.2345', 'x']) expect(read(qty, '1').problems).toEqual({ i1: 'quantity' });
    for (const rate of ['-3', '1.234', '']) expect(read('1', rate).problems).toEqual({ i1: 'rate' });
    expect(read('1', '', false)).toEqual({ lines: [{ itemId: 'i1', quantity: 1, rate: 0 }], problems: {} });
  });
});
