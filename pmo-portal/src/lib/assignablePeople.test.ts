import { describe, expect, it } from 'vitest';
import { offerablePeople } from './assignablePeople';

/** #3404: a picker that assigns responsibility never offers a person who has left. */
describe('offerablePeople', () => {
  const people = [
    { id: 'a', status: 'active' },
    { id: 'b', status: 'disabled' },
    { id: 'c', status: 'active' },
  ];

  it('leaves out a disabled person when nobody is named yet', () => {
    expect(offerablePeople(people).map((p) => p.id)).toEqual(['a', 'c']);
  });

  it('keeps the person already named, so an existing assignment never disappears', () => {
    expect(offerablePeople(people, 'b').map((p) => p.id)).toEqual(['a', 'b', 'c']);
  });

  it('treats a row with no status as active (older rows and people register)', () => {
    expect(offerablePeople([{ id: 'x' }]).map((p) => p.id)).toEqual(['x']);
  });
});
