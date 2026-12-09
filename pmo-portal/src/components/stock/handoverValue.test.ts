import { describe, expect, it } from 'vitest';
import { emptyHandover, isHandoverComplete } from './handoverValue';

const photo = new File(['x'], 'p.jpg');

describe('isHandoverComplete (#3103 receipt photo rule)', () => {
  it('needs both photos while the rule is on (today)', () => {
    expect(isHandoverComplete(emptyHandover())).toBe(false);
    expect(isHandoverComplete({ ...emptyHandover(), goods: photo })).toBe(false);
    expect(isHandoverComplete({ ...emptyHandover(), goods: photo, person: photo })).toBe(true);
  });
  it('needs no photo when the organisation waived them, but never one alone', () => {
    expect(isHandoverComplete(emptyHandover(), false)).toBe(true);
    expect(isHandoverComplete({ ...emptyHandover(), person: photo }, false)).toBe(false);
    expect(isHandoverComplete({ ...emptyHandover(), goods: photo, person: photo }, false)).toBe(true);
  });
  it('still names a guest and still needs the paper for a paper proof', () => {
    expect(isHandoverComplete({ ...emptyHandover(), guest: true, guestName: 'A' }, false)).toBe(false);
    expect(isHandoverComplete({ ...emptyHandover('paper') }, false)).toBe(false);
    expect(isHandoverComplete({ ...emptyHandover('paper'), paper: photo }, false)).toBe(true);
  });
});
