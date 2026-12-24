import { posix } from 'node:path';
import type { HtmlTagDescriptor, Plugin } from 'vite';

/**
 * The files a page needs before it can ask for its data, read from the page list in `routePreload.ts`:
 * the page list itself, the route table, and the page. Without a hint the browser finds them one after
 * another, one network round trip each. Rules keep their order. The project tabs are a computed list there, so
 * their files are read from `lazyProjectChunks.ts` and go before the general project rule. Signed-out pages have no hint.
 */
export function pageHintSources(routePreload: string, projectChunks: string): Record<string, string[]> {
  const pages = new Map([...routePreload.matchAll(/export const (\w+)(?:: [^=]+)? = lazyWithPreload\(\(\) =>\s*import\('\.\/([^']+)'\)/g)].map((match) => [match[1], `${match[2]}.tsx`]));
  pages.set('OverviewContent', 'pages/project-detail/OverviewContent.tsx');
  const rules: Record<string, string[]> = {};
  const tabFiles = new Map([...projectChunks.matchAll(/export const (\w+) = lazyWithPreload\(\(\) =>\s*import\('([^']+)'\)/g)].map((match) => [match[1], `${posix.join('pages/project-detail', match[2])}.tsx`]));
  const tabs = projectChunks.slice(projectChunks.indexOf('export const PROJECT_TAB_CHUNKS'));
  for (const [, area, chunks] of tabs.matchAll(/^ {2}(\w+): \[([^\]]+)\],/gm)) {
    const files = ['routePreload.ts', 'appRoutes.tsx', pages.get('ProjectDetail') ?? '', ...chunks.split(',').map((name) => tabFiles.get(name.trim()) ?? '')];
    for (const name of [area, ...(area === 'contract' ? ['billing', 'work-orders'] : area === 'activity' ? ['history'] : [])]) rules[`/projects/:projectId/${name}`] = files;
  }
  if (!Object.keys(rules).length) throw new Error('No project tab found in lazyProjectChunks.ts');
  for (const [, path, chunks] of routePreload.matchAll(/\{\s*path: '([^']+)',\s*chunks: \[([^\]]+)\]/g)) {
    const files = chunks.split(',').map((name) => pages.get(name.trim())).filter((file): file is string => !!file);
    if (files.length && path !== '*') rules[path] ??= ['routePreload.ts', 'appRoutes.tsx', ...files];
  }
  return rules;
}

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
        const visited = new Set<string>();
        const tags: HtmlTagDescriptor[] = [];
        const visit = (file: string): void => {
          if (visited.has(file) || bundle[file]?.type !== 'chunk') return;
          visited.add(file);
          const href = `${base.endsWith('/') ? base : `${base}/`}${file}`;
          if (!html.includes(`href="${href}"`)) tags.push({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href }, injectTo: 'head' });
          // Dynamic page/chart/panel imports stay deferred; only the app's static graph belongs here.
          for (const dependency of bundle[file].imports ?? []) visit(dependency);
        };
        if (entry) visit(entry);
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
          // Public code hints only: no module evaluation, auth state, storage or data requests. The list comes after
          // the startup tags, each name appears once without its folder and ending, and pages with the same files share
          // one list. Low priority keeps the startup code ahead of the page code.
          const files = [...new Set(Object.values(routeHints).flat())].sort();
          const folder = files.every((file) => file.startsWith(`${base}assets/`)) ? `${base}assets/` : '';
          const lists: string[] = [];
          const routes = Object.entries(routeHints).map(([route, hints]) => {
            // Ascending positions as steps from the one before: neighbours are 1, so the text stays short.
            const positions = hints.map((file) => files.indexOf(file)).sort((x, y) => x - y);
            const steps = positions.map((position, index) => position - (positions[index - 1] ?? 0)).join(' ');
            if (!lists.includes(steps)) lists.push(steps);
            return [route, lists.indexOf(steps)];
          });
          const names = files.map((file) => file.slice(folder.length, -'.js'.length)).join(' ');
          const json = (value: unknown) => JSON.stringify(value).replaceAll('<', '\\u003c');
          tags.push({ tag: 'script', injectTo: 'head', children: `(() => {
            const files = ${json(names)}.split(' '), lists = ${json(lists)}, routes = ${json(routes)};
            const pathname = location.pathname.replace(/\\/+$/, '') || '/';
            const route = routes.find(([path]) => new RegExp('^' + path.replace(/:\\w+/g, '[^/]+') + '$').test(pathname));
            let position = 0;
            for (const step of route ? lists[route[1]].split(' ') : []) {
              position += Number(step);
              const link = document.createElement('link');
              link.rel = 'modulepreload'; link.crossOrigin = ''; link.fetchPriority = 'low'; link.href = ${json(folder)} + files[position] + '.js';
              document.head.appendChild(link);
            }
          })();` });
        }
        return tags;
      },
    },
  };
}
