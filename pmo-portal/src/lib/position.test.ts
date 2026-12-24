import { describe, expect, it } from 'vitest';
import { distanceMeters, metresOutside } from './position';

describe('metresOutside: how far beyond the limit, in the person\'s words', () => {
  it.each([[240, 100, 140], [240.4, 100, 140], [100.2, 100, 1], [101, 100, 1], [100, 100, 1]])('%s m from the centre, limit %s m: %s', (d, r, want) => expect(metresOutside(d, r)).toBe(want));
  it.each([[240, null], [240, undefined], [null, 100], [undefined, 100]])('unknown radius or distance gives no number (%s, %s)', (d, r) => expect(metresOutside(d, r)).toBeNull());
});
describe('distanceMeters follows the database formula', () => {
  it('is about 111 km per degree of latitude and zero for the same point', () => {
    expect(Math.round(distanceMeters({ lat: 0, lng: 0 }, { lat: 1, lng: 0 }))).toBe(111195);
    expect(distanceMeters({ lat: -6.2, lng: 106.8 }, { lat: -6.2, lng: 106.8 })).toBe(0);
  });
});
