import { describe, expect, it } from 'vitest';
import { incidentSubject } from './subject';

describe('incidentSubject (#3861)', () => {
  it('joins the type and the first written line', () => {
    expect(incidentSubject('Material', '\n  Cable   drum damaged \nmore')).toBe('Material · Cable drum damaged');
  });
  it('keeps the type alone when nothing was described', () => {
    expect(incidentSubject('Material', null)).toBe('Material');
    expect(incidentSubject('Material', '  \n ')).toBe('Material');
  });
  it('cuts a long line at a word and says it was cut', () => {
    const subject = incidentSubject('Material', 'word '.repeat(40));
    expect(subject.length).toBeLessThanOrEqual('Material · '.length + 61);
    expect(subject).toMatch(/word…$/);
    expect(incidentSubject('Material', 'x'.repeat(100))).toBe(`Material · ${'x'.repeat(60)}…`);
  });
});
