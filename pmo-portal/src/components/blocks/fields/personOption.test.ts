import { describe, expect, it } from 'vitest';
import { personOption, personSub, personText } from './personOption';

describe('personOption (#3560)', () => {
  it('shows staff code then each context part, searchable by every part', () => {
    const o = personOption({ id: 'a', name: 'Budi', code: 'S-1', context: ['Welders', null, ' CR-1 '] }, 'Unnamed');
    expect(o).toMatchObject({ value: 'a', label: 'Budi', sub: 'S-1 · Welders · CR-1', wrapLabel: true, searchTerms: ['S-1', 'Welders', 'CR-1'] });
  });
  it('a missing or blank name falls back to the given word, never the id', () => {
    expect(personOption({ id: 'uuid-1', name: '  ' }, 'Unnamed').label).toBe('Unnamed');
    expect(personOption({ id: 'uuid-1', name: null, code: 'S-9' }, 'Unnamed')).toMatchObject({ label: 'Unnamed', sub: 'S-9' });
  });
  it('no detail means no sub line, and the saved text is just the name', () => {
    expect(personSub({ id: 'a', name: 'Budi' })).toBeUndefined();
    expect(personText({ id: 'a', name: 'Budi' }, 'Unnamed')).toBe('Budi');
    expect(personText({ id: 'a', name: 'Budi', context: ['Welders'] }, 'Unnamed')).toBe('Budi · Welders');
  });
  it('#3486 a historical profile with no saved name is named by its email and found by it; a named one shows the email beneath', () => {
    expect(personOption({ id: 'a', name: '', email: 'ani@example.test' }, 'Unnamed')).toMatchObject({ label: 'ani@example.test', sub: undefined, searchTerms: ['ani@example.test'] });
    expect(personOption({ id: 'b', name: 'Ani', email: 'ani@example.test' }, 'Unnamed')).toMatchObject({ label: 'Ani', sub: 'ani@example.test' });
    expect(personText({ id: 'a', name: null, email: 'ani@example.test' }, 'Unnamed')).toBe('ani@example.test');
    expect(personOption({ id: 'c', name: null, email: null }, 'Unnamed').label).toBe('Unnamed');
  });
});
