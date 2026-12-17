import { describe, expect, it } from 'vitest';
import { likeAny, likeContains } from './postgrestLike';

describe('PostgREST LIKE patterns', () => {
  const value = 'Valve bank, revision 2.0 "50%_complete"\\north';
  const direct = '%Valve bank, revision 2.0 "50\\%\\_complete"\\\\north%';

  it('sends a LIKE pattern without PostgREST grammar quoting to a direct filter', () => {
    expect(likeContains(value)).toBe(direct);
  });

  it('keeps commas, periods, quotes and LIKE escapes inside one OR value', () => {
    const quoted = likeAny(value);
    expect(quoted).toBe('"%Valve bank, revision 2.0 \\"50\\\\%\\\\_complete\\"\\\\\\\\north%"');
    expect(quoted.slice(1, -1).replace(/\\(.)/gs, '$1')).toBe(direct);
  });
});
