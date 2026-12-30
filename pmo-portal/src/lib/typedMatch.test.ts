import { describe, expect, it } from 'vitest';
import { typedMatch } from './typedMatch';

const rows = [{ n: 'North Budi' }, { n: 'Budi Hartono' }, { n: 'Citra' }];
describe('typedMatch (#3845)', () => {
  it('finds the row the person typed, a name that starts with the text first', () => {
    expect(typedMatch(rows, ' budi ', (r) => [r.n])?.n).toBe('Budi Hartono');
    expect(typedMatch(rows, 'NORTH', (r) => [null, r.n])?.n).toBe('North Budi');
  });
  it('finds nothing for no text or another text', () => {
    expect(typedMatch(rows, '  ', (r) => [r.n])).toBeUndefined();
    expect(typedMatch(rows, 'zzz', (r) => [r.n])).toBeUndefined();
  });
});
