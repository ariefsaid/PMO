/**
 * AC-CLI-016 — the deployed app may not be framed by any site (#728 security review). The consent
 * screen at /oauth/consent grants an outside program access to the user's account, so it — and, for
 * simplicity, every page — refuses to render inside a frame. Cloudflare Pages serves
 * `public/_headers` (copied verbatim into dist/ by Vite); the SPA fallback in `_redirects` serves
 * every route under the same `/*` rule.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const HEADERS = readFileSync(join(process.cwd(), 'public/_headers'), 'utf8');

/** Parse Cloudflare Pages `_headers`: a URL pattern line, then indented `Name: value` lines. */
function rules(text: string): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  let current: Map<string, string> | null = null;
  for (const line of text.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      current = new Map();
      out.set(line.trim(), current);
    } else if (current) {
      const i = line.indexOf(':');
      current.set(line.slice(0, i).trim().toLowerCase(), line.slice(i + 1).trim());
    }
  }
  return out;
}

describe('security headers (AC-CLI-016)', () => {
  it('AC-CLI-016: every page refuses to be framed — CSP frame-ancestors none and X-Frame-Options DENY', () => {
    const all = rules(HEADERS).get('/*');
    expect(all, 'a site-wide /* rule').toBeDefined();
    expect(all?.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(all?.get('x-frame-options')).toBe('DENY');
  });

  it('AC-SEC-206: response headers include safe content type, referrer and CSP directives', () => {
    const all = rules(HEADERS).get('/*');
    expect(all?.get('x-content-type-options')).toBe('nosniff');
    expect(all?.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    const csp = all?.get('content-security-policy') ?? '';
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toMatch(/(?:^|;)\s*(?:script-src|img-src|connect-src)\b/);
  });

  it('AC-SEC-207: app responses carry HSTS, a permissions policy and an opener policy', () => {
    const all = rules(HEADERS).get('/*');
    expect(all?.get('strict-transport-security')).toBe('max-age=31536000; includeSubDomains');
    expect(all?.get('permissions-policy')).toBe('camera=(self), microphone=(), geolocation=(self)');
    expect(all?.get('cross-origin-opener-policy')).toBe('same-origin');
  });

  it('AC-CLI-017: hashed /assets/* are cached for a year as immutable; index.html is not given that rule', () => {
    const all = rules(HEADERS);
    expect(all.get('/assets/*')?.get('cache-control')).toBe('public, max-age=31536000, immutable');
    // Content-addressed language catalogues are the only other long-lived path (src/lib/build/catalogueVersion.ts).
    expect(all.get('/catalogues/*')?.get('cache-control')).toBe('public, max-age=31536000, immutable');
    // The site-wide rule and any non-asset rule must not make the HTML shell long-lived.
    for (const [pattern, headers] of all) {
      if (pattern === '/assets/*' || pattern === '/catalogues/*' || pattern === '/fonts/*') continue; // catalogues and fonts are pinned by their own caching tests
      expect(headers.get('cache-control') ?? '', `rule ${pattern}`).not.toMatch(/immutable|max-age=[1-9]/);
    }
  });
});

describe('font caching', () => {
  it('fonts are cached for 30 days (not immutable: file names carry no hash)', () => {
    const fonts = rules(HEADERS).get('/fonts/*');
    expect(fonts?.get('cache-control')).toBe('public, max-age=2592000');
  });
});
