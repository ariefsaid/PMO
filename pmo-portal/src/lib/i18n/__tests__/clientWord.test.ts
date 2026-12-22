import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

// In Indonesian the organisation's client is "klien". "Pelanggan" is kept only for the
// client's own customer: "Pelanggan akhir" (end customer).
const dir = join(process.cwd(), 'public/locales/id');
const walk = (node: unknown, path: string): Array<[string, string]> =>
  typeof node === 'string' ? [[path, node]]
    : node && typeof node === 'object'
      ? Object.entries(node as Record<string, unknown>).flatMap(([k, v]) => walk(v, `${path}.${k}`))
      : [];
const all = readdirSync(dir).filter((f) => f.endsWith('.json')).flatMap((f) =>
  walk(JSON.parse(readFileSync(join(dir, f), 'utf8')), f));

describe('client word (id)', () => {
  it('reads "klien", never "pelanggan", except "pelanggan akhir"', () => {
    expect(all.filter(([, v]) => /pelanggan(?! akhir)/i.test(v))).toEqual([]);
    expect(all.some(([, v]) => /pelanggan akhir/i.test(v))).toBe(true);
  });
});
