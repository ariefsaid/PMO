import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

/**
 * The installed app keeps its own files on the device (#3027). This build step writes, from each
 * build's own output, the list of files the service worker may keep: content-hashed build assets
 * and the versioned language files, nothing else. There is no hand-kept list. It also stamps the
 * build into `sw.js` (so a new release is a new worker file) and writes `version.json`, the small
 * answer the page asks the server to learn about a newer release.
 */

/** Content-hashed build files and content-addressed language folders: a changed file is a new address. */
const HASHED_AREAS = [/^\/assets\/[^/]+-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/, /^\/catalogues\/[0-9a-f]{12}\/[^/]+\/[^/]+\.json$/];
/** A client older than this must update on next open even if the server did not name a minimum. */
export const MAX_CLIENT_AGE_DAYS = 7;
export const SW_FILES_MARKER = '__PRECACHE_FILES__';
export const SW_BUILD_MARKER = '__BUILD_ID__';

function walk(dir: string, rel = ''): string[] {
  if (!fs.existsSync(path.join(dir, rel))) return [];
  return fs
    .readdirSync(path.join(dir, rel), { withFileTypes: true })
    .flatMap((entry) => {
      const next = path.posix.join(rel, entry.name);
      return entry.isDirectory() ? walk(dir, next) : [next];
    })
    .sort();
}

/** Source maps are never kept on a device. */
export const isHashedBuildFile = (url: string): boolean => HASHED_AREAS.some((re) => re.test(url)) && !url.endsWith('.map');

/** The page's own file and the files it imports at its start. A file it loads later is not one of them. */
function pageFiles(distDir: string, page: string): string[] {
  const names = walk(path.join(distDir, 'assets'));
  const found = new Set<string>();
  const add = (name: string): void => {
    if (found.has(name) || !names.includes(name)) return;
    found.add(name);
    const code = fs.readFileSync(path.join(distDir, 'assets', name), 'utf8');
    for (const [, next] of code.matchAll(/(?:from|import)\s*["']\.\/([^"']+\.js)["']/g)) add(next);
  };
  names.filter((name) => name.startsWith(`${page}-`)).forEach(add);
  return [...found].map((name) => `/assets/${name}`);
}

/**
 * What the worker keeps at install: every file the page shell loads to start (read from the built
 * index.html, so it follows each build) plus the `common` language file of every language, the one
 * catalogue every first paint needs. The sign-in page is kept too: a person can sign out with no connection (#3201). Other hashed files are kept the first time the person opens them.
 */
export function collectPrecacheFiles(distDir: string): string[] {
  const indexPath = path.join(distDir, 'index.html');
  const html = fs.existsSync(indexPath) ? fs.readFileSync(indexPath, 'utf8') : '';
  const shellFiles = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  const languages = walk(distDir)
    .map((f) => `/${f}`)
    .filter((u) => /^\/catalogues\/[0-9a-f]{12}\/[^/]+\/(common|auth)\.json$/.test(u));
  return [...new Set([...shellFiles, ...pageFiles(distDir, 'LoginPage'), ...languages])].filter(isHashedBuildFile).sort();
}

/** The build id: changes exactly when any precached file changes (names carry content hashes). */
export function buildIdFor(files: string[], sw: string): string {
  const hash = createHash('sha256');
  for (const f of files) hash.update(f).update('\0');
  hash.update(sw);
  return hash.digest('hex').slice(0, 12);
}

/** Stamps the worker source with this build's list and id. Fails loudly when a marker is missing. */
export function stampWorker(source: string, files: string[], buildId: string): string {
  const quotedFiles = `'${SW_FILES_MARKER}'`;
  if (!source.includes(quotedFiles) || !source.includes(SW_BUILD_MARKER)) {
    throw new Error('sw.js is missing its build markers');
  }
  // Function replacers: a file name containing "$" must not be read as a replacement pattern.
  return source.replace(quotedFiles, () => files.map((f) => JSON.stringify(f)).join(', ')).replace(SW_BUILD_MARKER, () => buildId);
}

export interface VersionSignal {
  /** This release's build id (matches the worker's). */
  build: string;
  /** ISO time the release was built. */
  builtAt: string;
  /** Clients built before this time must update (the release's contract floor). Empty = only the age rule applies. */
  minBuiltAt: string;
  maxAgeDays: number;
  /** The deployed git commit (Cloudflare's CF_PAGES_COMMIT_SHA), so a release can be checked against its tag. */
  commit: string;
}

export function appFileCache(root: string): Plugin {
  // The build may write to another folder (the consent lane builds to dist-consent): stamp the folder written.
  let outDir = path.join(root, 'dist');
  return {
    name: 'app-file-cache',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle: {
      order: 'post',
      handler() {
        const swPath = path.join(outDir, 'sw.js');
        if (!fs.existsSync(swPath)) return;
        const files = collectPrecacheFiles(outDir);
        const source = fs.readFileSync(swPath, 'utf8');
        const buildId = buildIdFor(files, source);
        fs.writeFileSync(swPath, stampWorker(source, files, buildId));
        const signal: VersionSignal = {
          build: buildId,
          builtAt: new Date().toISOString(),
          minBuiltAt: process.env.MIN_CLIENT_BUILT_AT ?? '',
          maxAgeDays: MAX_CLIENT_AGE_DAYS,
          commit: process.env.CF_PAGES_COMMIT_SHA ?? '',
        };
        fs.writeFileSync(path.join(outDir, 'version.json'), JSON.stringify(signal));
      },
    },
  };
}
