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
    expect(transform.handler('', { bundle: { 'routes.js': { type: 'chunk', facadeModuleId: '/app/routePreload.ts', imports: [] } } })).toEqual([]);
  });

  it('hints the split routePreload chunk beside startup without following dynamic page imports', () => {
    const transform = startupPreload().transformIndexHtml as unknown as { handler: (html: string, context: unknown) => Array<{ tag: string; attrs: { href: string; rel?: string; crossorigin?: boolean }; children?: string }> };
    const tags = transform.handler('', { bundle: {
      'app.js': { type: 'chunk', facadeModuleId: '/app/startupApp.tsx', imports: ['shell.js'], dynamicImports: ['routes.js', 'chart.js'] },
      'shell.js': { type: 'chunk', imports: ['react.js'] },
      'react.js': { type: 'chunk', imports: [] },
      'routes.js': { type: 'chunk', facadeModuleId: '/app/routePreload.ts', imports: ['shell.js'], dynamicImports: ['page.js'] },
      'page.js': { type: 'chunk', imports: ['page-dep.js'] },
      'page-dep.js': { type: 'chunk', imports: [] },
      'chart.js': { type: 'chunk', imports: [] },
    } });
    expect(tags.map((tag) => tag.attrs.href)).toEqual(['/app.js', '/shell.js', '/react.js', '/routes.js']);
    expect(tags.every((tag) => tag.tag === 'link' && tag.attrs.rel === 'modulepreload' && tag.attrs.crossorigin === true)).toBe(true);
    expect(tags.some((tag) => tag.tag === 'script')).toBe(false);
  });

  it('finds routePreload in a merged route-table chunk where it is not a facade, once', () => {
    const transform = startupPreload().transformIndexHtml as unknown as { handler: (html: string, context: unknown) => Array<{ tag: string; attrs: { href: string } }> };
    const tags = transform.handler('', { bundle: {
      'app-startup.js': { type: 'chunk', facadeModuleId: null, moduleIds: ['/app/startupApp.tsx'], imports: ['react.js'] },
      'react.js': { type: 'chunk', imports: [] },
      'app-routes.js': { type: 'chunk', facadeModuleId: '/app/appRoutes.tsx', moduleIds: ['/app/appRoutes.tsx', '/app/routePreload.ts'], imports: ['app-startup.js'], dynamicImports: ['Home.js'] },
      'Home.js': { type: 'chunk', imports: [] },
    } });
    expect(tags.map((tag) => tag.attrs.href)).toEqual(['/app-startup.js', '/react.js', '/app-routes.js']);
  });

  it('does not add routePreload twice when it is merged into the startup chunk', () => {
    const transform = startupPreload().transformIndexHtml as unknown as { handler: (html: string, context: unknown) => Array<{ attrs: { href: string } }> };
    const tags = transform.handler('', { bundle: {
      'app-startup.js': { type: 'chunk', facadeModuleId: null, moduleIds: ['/app/startupApp.tsx', '/app/routePreload.ts'], imports: ['react.js'] },
      'react.js': { type: 'chunk', imports: [] },
    } });
    expect(tags.map((tag) => tag.attrs.href)).toEqual(['/app-startup.js', '/react.js']);
  });

  it('uses the configured base path for the routePreload hint', () => {
    const plugin = startupPreload();
    (plugin.configResolved as unknown as (config: unknown) => void)({ base: '/portal/' });
    const transform = plugin.transformIndexHtml as unknown as { handler: (html: string, context: unknown) => Array<{ attrs: { href: string } }> };
    const tags = transform.handler('', { bundle: {
      'app.js': { type: 'chunk', facadeModuleId: '/app/startupApp.tsx', imports: ['react.js'] },
      'react.js': { type: 'chunk', imports: [] },
      'routes.js': { type: 'chunk', facadeModuleId: '/app/routePreload.ts', imports: ['react.js'] },
    } });
    expect(tags.map((tag) => tag.attrs.href)).toEqual(['/portal/app.js', '/portal/react.js', '/portal/routes.js']);
  });

  it('dedupes the routePreload hint with existing HTML and route-specific first-paint hints', () => {
    const existing = startupPreload({ '/projects': ['src/lib/repositories/projects.ts'] });
    const existingTransform = existing.transformIndexHtml as unknown as { handler: (html: string, context: unknown) => Array<{ tag: string; attrs: { href: string }; children?: string }> };
    const existingTags = existingTransform.handler('<link rel="modulepreload" href="/routes.js">', { bundle: {
      'app.js': { type: 'chunk', facadeModuleId: '/app/startupApp.tsx', imports: ['react.js'] },
      'react.js': { type: 'chunk', imports: [] },
      'routes.js': { type: 'chunk', facadeModuleId: '/app/routePreload.ts', imports: ['react.js'] },
      'projects.js': { type: 'chunk', facadeModuleId: '/app/src/lib/repositories/projects.ts', imports: ['routes.js'] },
    } });
    expect(existingTags.filter((tag) => tag.tag === 'link').map((tag) => tag.attrs.href)).toEqual(['/app.js', '/react.js']);
    const existingScript = existingTags.find((tag) => tag.tag === 'script')?.children;
    expect(existingScript).toBeTypeOf('string');
    const existingDownloaded: string[] = [];
    const existingDocument = { createElement: () => ({}), head: { appendChild: (link: { href: string }) => existingDownloaded.push(link.href) } };
    new Function('location', 'document', existingScript!)({ pathname: '/projects' }, existingDocument);
    expect(existingDownloaded).toEqual(['/projects.js']);

    const fresh = startupPreload({ '/projects': ['src/lib/repositories/projects.ts'] });
    const freshTransform = fresh.transformIndexHtml as unknown as { handler: (html: string, context: unknown) => Array<{ tag: string; attrs: { href: string }; children?: string }> };
    const freshTags = freshTransform.handler('', { bundle: {
      'app.js': { type: 'chunk', facadeModuleId: '/app/startupApp.tsx', imports: ['react.js'] },
      'react.js': { type: 'chunk', imports: [] },
      'routes.js': { type: 'chunk', facadeModuleId: '/app/routePreload.ts', imports: ['react.js'] },
      'projects.js': { type: 'chunk', facadeModuleId: '/app/src/lib/repositories/projects.ts', imports: ['routes.js'] },
    } });
    expect(freshTags.filter((tag) => tag.tag === 'link').map((tag) => tag.attrs.href)).toEqual(['/app.js', '/react.js', '/routes.js']);
    const freshScript = freshTags.find((tag) => tag.tag === 'script')?.children;
    const freshDownloaded: string[] = [];
    const freshDocument = { createElement: () => ({}), head: { appendChild: (link: { href: string }) => freshDownloaded.push(link.href) } };
    new Function('location', 'document', freshScript!)({ pathname: '/projects' }, freshDocument);
    expect(freshDownloaded).toEqual(['/projects.js']);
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
