import { describe, expect, it } from 'vitest';
import { rowActionName } from './rowActionName';

describe('rowActionName', () => {
  it('starts with the visible action and then names the row', () => {
    expect(rowActionName('Delete', 'Kickoff call', '15 May')).toBe('Delete: Kickoff call, 15 May');
  });
  it('leaves out blank facts, and is the bare action when nothing names the row', () => {
    expect(rowActionName('Delete', null, '  ', '15 May')).toBe('Delete: 15 May');
    expect(rowActionName('Delete', '', undefined)).toBe('Delete');
  });
  it('puts a long multi-line text on one line and shortens it', () => {
    expect(rowActionName('Delete', 'one\n two')).toBe('Delete: one two');
    expect(rowActionName('Delete', 'x'.repeat(200))).toBe(`Delete: ${'x'.repeat(80)}…`);
  });
});
