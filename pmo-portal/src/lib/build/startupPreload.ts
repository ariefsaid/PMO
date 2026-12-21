import type { HtmlTagDescriptor, Plugin } from 'vite';

type BuiltFile = { type: string; facadeModuleId?: string | null; imports?: string[]; moduleIds?: string[] };

/** Download the routed app beside the small auth entry, while keeping its evaluation lazy. */
export function startupPreload(firstPaintModules: Record<string, readonly string[]> = {}): Plugin {
  let base = '/';
  return {
    name: 'startup-preload',
    apply: 'build',
    configResolved(config) { base = config.base; },
    transformIndexHtml: {
      order: 'post',
      handler(html, context) {
        const bundle: Record<string, BuiltFile> = context.bundle ?? {};
        // The chunk holding startupApp.tsx: its own facade chunk, or (#3428) the merged `app-startup` chunk,
        // where it is no longer a facade.
        const isStartupApp = (id: string | null | undefined): boolean => !!id?.replaceAll('\\', '/').endsWith('/startupApp.tsx');
        const entry = Object.keys(bundle).find((file) => bundle[file].type === 'chunk' && (isStartupApp(bundle[file].facadeModuleId) || bundle[file].moduleIds?.some(isStartupApp)));
        const isRoutePreload = (id: string | null | undefined): boolean => !!id?.replaceAll('\\', '/').endsWith('/routePreload.ts');
        const visited = new Set<string>();
        const tags: HtmlTagDescriptor[] = [];
        const visit = (file: string, followImports: boolean): void => {
          if (visited.has(file) || bundle[file]?.type !== 'chunk') return;
          visited.add(file);
          const href = `${base.endsWith('/') ? base : `${base}/`}${file}`;
          if (!html.includes(`href="${href}"`)) tags.push({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href }, injectTo: 'head' });
          // Dynamic page/chart/panel imports stay deferred; only the app's static graph belongs here.
          if (followImports) for (const dependency of bundle[file].imports ?? []) visit(dependency, true);
        };
        if (entry) {
          visit(entry, true);
          // The entry imports routePreload dynamically. Hint its chunk so the download starts beside
          // startup without evaluating it or following its lazy page imports.
          const routePreload = Object.keys(bundle).find((file) => {
            const chunk = bundle[file];
            return chunk.type === 'chunk' && (isRoutePreload(chunk.facadeModuleId) || chunk.moduleIds?.some(isRoutePreload));
          });
          if (routePreload) visit(routePreload, false);
        }
        const routeHints: Record<string, string[]> = {};
        if (entry) for (const [route, sources] of Object.entries(firstPaintModules)) {
          const files = new Set<string>();
          const collect = (file: string): void => {
            if (visited.has(file) || files.has(file) || bundle[file]?.type !== 'chunk') return;
            files.add(file);
            for (const dependency of bundle[file].imports ?? []) collect(dependency);
          };
          for (const source of sources) {
            const matches = (id: string): boolean => id.replaceAll('\\', '/').endsWith('/' + source);
            const file = Object.keys(bundle).find((key) => {
              const chunk = bundle[key];
              return (chunk.facadeModuleId && matches(chunk.facadeModuleId)) || chunk.moduleIds?.some(matches);
            });
            if (!file) throw new Error('Missing first-paint module: ' + source);
            collect(file);
          }
          if (files.size) routeHints[route] = [...files].map((file) => `${base.endsWith('/') ? base : `${base}/`}${file}`);
        }
        if (Object.keys(routeHints).length) {
          // Public code hints only: no module evaluation, auth state, storage or data requests.
          const hints = JSON.stringify(routeHints).replaceAll('<', '\\u003c');
          tags.push({ tag: 'script', injectTo: 'head', children: `(() => {
            const hints = ${hints};
            const pathname = location.pathname;
            const files = hints[pathname] || hints[pathname.endsWith('/') ? pathname.slice(0, -1) : pathname] || [];
            for (const href of files) {
              const link = document.createElement('link');
              link.rel = 'modulepreload'; link.crossOrigin = ''; link.href = href;
              document.head.appendChild(link);
            }
          })();` });
        }
        return tags;
      },
    },
  };
}
