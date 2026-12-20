import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * #3617 (F1): how many script files a first open fetches when a page loads its own code. The page chunks are the
 * dynamic imports of the route table (rolldown keeps them as `import("./Page-hash.js")`). A page's count is its static
 * import closure, less the files index.html already loads. Reads only the built files in `dist/`.
 */
export function pageLoadFiles(dist: string): Map<string, number> {
  const assets = join(dist, 'assets');
  const files = readdirSync(assets).filter((file) => file.endsWith('.js'));
  const source = new Map(files.map((file) => [file, readFileSync(join(assets, file), 'utf8')]));
  const refs = (file: string, pattern: RegExp) => [...(source.get(file) ?? '').matchAll(pattern)].map((match) => match[1]).filter((dep) => source.has(dep));
  const staticDeps = (file: string) => refs(file, /(?:\bfrom|\bimport)\s*["'`]\.\/([^"'`]+\.js)["'`]/g);
  const closure = (roots: string[]) => {
    const seen = new Set<string>();
    for (let queue = [...roots], file = queue.pop(); file; file = queue.pop()) {
      if (seen.has(file)) continue;
      seen.add(file);
      queue.push(...staticDeps(file));
    }
    return seen;
  };
  const html = readFileSync(join(dist, 'index.html'), 'utf8');
  const initial = closure([...html.matchAll(/(?:src|href)="\/assets\/([^"]+\.js)"/g)].map((match) => match[1]));
  const routeTable = files.filter((file) => /^(app-routes|routePreload|index)-/.test(file) && /\bimport\(\s*["'`]\.\/[^"'`]+\.js["'`]\s*\)/.test(source.get(file)!));
  const pages = new Set(routeTable.flatMap((file) => refs(file, /\bimport\(\s*["'`]\.\/([^"'`]+\.js)["'`]\s*\)/g)));
  return new Map([...pages].map((page) => [page, [...closure([page])].filter((file) => !initial.has(file)).length]));
}

export const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
