/** The Indonesian figure captions on Receivables stay short and never repeat their label (approved names-wording picture). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const r = JSON.parse(readFileSync('public/locales/id/finance.json', 'utf8')).receivables as Record<string, string>;
const fill = (s: string) => s.replace('{{date}}', '16 Jan 2027').replace('{{delta}}', 'US$0').replace('{{percent}}', '12');

describe('Indonesian receivables captions', () => {
  it.each(['overdueContext', 'nextDue', 'vsLastMonth', 'dueSoonContext', 'receivedContext', 'nothingLastMonth', 'overduePercent'])('%s has six words or fewer and fits a phone tile', (key) => {
    const caption = fill(r[key]);
    expect(caption.split(/\s+/).length).toBeLessThanOrEqual(6);
    expect(caption.length).toBeLessThanOrEqual(21);
  });
  it('does not repeat the tile label in its caption', () => {
    expect(r.dueSoonContext.toLowerCase()).not.toContain(r.dueNext30.toLowerCase());
    expect(r.receivedContext.toLowerCase()).not.toContain(r.receivedThisMonth.toLowerCase());
  });
});
