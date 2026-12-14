import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { apiPreconnect } from './apiPreconnect';

it('adds the configured data origin before the entry script', () => {
  const plugin = apiPreconnect() as unknown as { configResolved: (c: unknown) => void; transformIndexHtml: (h: string) => string };
  plugin.configResolved({ env: { VITE_SUPABASE_URL: 'https://example.test/path' } });
  const html = plugin.transformIndexHtml(readFileSync('index.html', 'utf8'));
  const tag = '<link rel="preconnect" href="https://example.test" crossorigin />';
  expect(html.indexOf(tag)).toBeGreaterThan(-1);
  expect(html.indexOf(tag)).toBeLessThan(html.indexOf('src="/index.tsx"'));
});

it('assigns the unversioned fonts a 30 day cache and versioned catalogues one year', () => {
  const headers = readFileSync('public/_headers', 'utf8');
  expect(headers).toMatch(/\/fonts\/\*\s+Cache-Control: public, max-age=2592000/);
  expect(headers).toMatch(/\/catalogues\/\*\s+Cache-Control: public, max-age=31536000, immutable/);
});
