import { describe, expect, it } from 'vitest';
import { startupPreload } from './startupPreload';

describe('early application download without early application evaluation', () => {
  it('preloads the app and only its static dependencies from HTML, without duplicating entry preloads', () => {
    const plugin = startupPreload();
    const transform = plugin.transformIndexHtml as unknown as { handler: (html: string, context: unknown) => Array<{ attrs: { href: string } }> };
    const tags = transform.handler('<link rel="modulepreload" href="/react.js">', { bundle: {
      'app.js': { type: 'chunk', fileName: 'app.js', facadeModuleId: '/app/startupApp.tsx', imports: ['shell.js'], dynamicImports: ['chart.js'] },
      'shell.js': { type: 'chunk', fileName: 'shell.js', imports: ['react.js', 'app.js'] },
      'react.js': { type: 'chunk', fileName: 'react.js', imports: [] },
      'chart.js': { type: 'chunk', fileName: 'chart.js', imports: [] },
    } });
    expect(tags.map((tag) => tag.attrs.href)).toEqual(['/app.js', '/shell.js']);
  });

  it('#3428 finds the app in a merged chunk where startupApp.tsx is no longer a facade', () => {
    const transform = startupPreload().transformIndexHtml as unknown as { handler: (html: string, context: unknown) => Array<{ attrs: { href: string } }> };
    const tags = transform.handler('', { bundle: {
      'app-startup.js': { type: 'chunk', facadeModuleId: null, moduleIds: ['/app/src/a.ts', '/app/startupApp.tsx'], imports: ['react.js'] },
      'react.js': { type: 'chunk', imports: [] },
    } });
    expect(tags.map((tag) => tag.attrs.href)).toEqual(['/app-startup.js', '/react.js']);
  });

  it('leaves builds without the split app unchanged', () => {
    const transform = startupPreload().transformIndexHtml as unknown as { handler: (html: string, context: unknown) => unknown[] };
    expect(transform.handler('', { bundle: {} })).toEqual([]);
  });
});

describe('first-paint implementation hints', () => {
  it('rejects an obsolete route hint rather than silently losing its early download', () => {
    const transform = startupPreload({ '/projects': ['missing.ts'] }).transformIndexHtml as unknown as { handler: (html: string, context: unknown) => unknown };
    expect(() => transform.handler('', { bundle: { 'app.js': { type: 'chunk', facadeModuleId: '/app/startupApp.tsx', imports: [] } } })).toThrow('Missing first-paint module');
  });

  it.each(['/projects', '/projects/', '/'])('downloads only the opening route adapters for %s, without evaluating them', (pathname) => {
    const plugin = startupPreload({ '/projects': ['src/lib/repositories/projects.ts', 'src/lib/repositories/companies.ts'] });
    const transform = plugin.transformIndexHtml as unknown as { handler: (html: string, context: unknown) => Array<{ tag: string; children?: string }> };
    const tags = transform.handler('', { bundle: {
      'app.js': { type: 'chunk', facadeModuleId: '/app/startupApp.tsx', imports: ['react.js'] },
      'react.js': { type: 'chunk', imports: [] },
      'project.js': { type: 'chunk', facadeModuleId: '/app/src/lib/repositories/projects.ts', imports: ['react.js'], dynamicImports: ['billing.js'] },
      'companies.js': { type: 'chunk', facadeModuleId: '/app/src/lib/repositories/companies.ts', imports: ['react.js'] },
      'billing.js': { type: 'chunk', imports: [] },
    } });
    const script = tags.find((tag) => tag.tag === 'script')?.children;
    expect(script).toBeTypeOf('string');
    const downloaded: string[] = [];
    const document = { createElement: () => ({}), head: { appendChild: (link: { href: string }) => downloaded.push(link.href) } };
    new Function('location', 'document', script!)({ pathname }, document);
    expect(downloaded).toEqual(pathname === '/' ? [] : ['/project.js', '/companies.js']);
  });
});
