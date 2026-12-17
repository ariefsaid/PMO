import { describe, expect, it } from 'vitest';
import { personLabel, personSearchTerms } from './personLabel';

describe('personLabel (#3486)', () => {
  it('uses the name, then the email when the name is blank or missing', () => {
    expect(personLabel({ full_name: 'Sari Dewi', email: 'sari@example.test' })).toBe('Sari Dewi');
    expect(personLabel({ full_name: '  ', email: 'new@example.test' })).toBe('new@example.test');
    expect(personLabel({ full_name: null, email: 'new@example.test' })).toBe('new@example.test');
    expect(personLabel({ full_name: null, email: null })).toBe('');
  });
  it('offers the email as a search word', () => {
    expect(personSearchTerms({ full_name: 'Sari Dewi', email: 'sari@example.test' })).toEqual(['sari@example.test']);
    expect(personSearchTerms({ full_name: 'Sari Dewi', email: null })).toBeUndefined();
  });
});
