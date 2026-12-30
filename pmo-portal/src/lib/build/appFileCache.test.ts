import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appFileCache, buildIdFor, collectPrecacheFiles, stampWorker, isHashedBuildFile } from './appFileCache';

const roots: string[] = [];
afterEach(() => { roots.splice(0).forEach((r) => fs.rmSync(r, { recursive: true, force: true })); });

function fakeBuild(extra: Record<string, string> = {}): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'app-file-cache-'));
  roots.push(root);
  const files: Record<string, string> = {
    'dist/index.html': '<script type="module" src="/assets/index-AAAAAAAA.js"></script><link rel="modulepreload" href="/assets/vendor-react-BBBBBBBB.js"><link rel="stylesheet" href="/assets/index-CCCCCCCC.css"><link rel="icon" href="/favicon.svg">',
    'dist/assets/index-AAAAAAAA.js': '1', 'dist/assets/vendor-react-BBBBBBBB.js': '1', 'dist/assets/index-CCCCCCCC.css': '1',
    'dist/assets/Projects-DDDDDDDD.js': '1', 'dist/assets/Projects-DDDDDDDD.js.map': '{}',
    'dist/catalogues/0123456789ab/en/common.json': '{}', 'dist/catalogues/0123456789ab/id/common.json': '{}', 'dist/catalogues/0123456789ab/en/home.json': '{}',
    'dist/locales/en/common.json': '{}', 'dist/fonts/inter.woff2': 'f', 'dist/favicon.svg': '<svg/>', 'dist/manifest.webmanifest': '{}',
    'dist/sw.js': "const BUILD_ID = '__BUILD_ID__';\nconst PRECACHE_FILES = ['__PRECACHE_FILES__'].filter((f) => f.startsWith('/'));\n",
    ...extra,
  };
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
  }
  return root;
}

describe('appFileCache build step (#3027)', () => {
  it('AC-PWA-001: precache = files the shell loads + each language\'s common file; no data, fonts, maps, unversioned copies or other files', () => {
    const root = fakeBuild();
    expect(collectPrecacheFiles(path.join(root, 'dist'))).toEqual([
      '/assets/index-AAAAAAAA.js', '/assets/index-CCCCCCCC.css', '/assets/vendor-react-BBBBBBBB.js',
      '/catalogues/0123456789ab/en/common.json', '/catalogues/0123456789ab/id/common.json',
    ]);
  });

  it('AC-PWA-001: the list follows the build — a new asset name in index.html is listed with no hand edit', () => {
    const root = fakeBuild({ 'dist/index.html': '<script src="/assets/index-ZZZZZZZZ.js"></script>', 'dist/assets/index-ZZZZZZZZ.js': '2' });
    expect(collectPrecacheFiles(path.join(root, 'dist'))).toContain('/assets/index-ZZZZZZZZ.js');
    expect(collectPrecacheFiles(path.join(root, 'dist'))).not.toContain('/assets/index-AAAAAAAA.js');
  });

  it('keeps the sign-in page, its own parts and its language files, so a sign-out with no connection can show it (#3201)', () => {
    const root = fakeBuild({
      'dist/assets/LoginPage-EEEEEEEE.js': 'import{a}from"./index-AAAAAAAA.js";import{b as c}from"./authFormPrimitives-FFFFFFFF.js";import("./Projects-DDDDDDDD.js")',
      'dist/assets/authFormPrimitives-FFFFFFFF.js': 'import"./AppVersion-GGGGGGGG.js";', 'dist/assets/AppVersion-GGGGGGGG.js': '1',
      'dist/catalogues/0123456789ab/en/auth.json': '{}', 'dist/catalogues/0123456789ab/id/auth.json': '{}',
    });
    const kept = collectPrecacheFiles(path.join(root, 'dist'));
    expect(kept).toEqual(expect.arrayContaining([
      '/assets/LoginPage-EEEEEEEE.js', '/assets/authFormPrimitives-FFFFFFFF.js', '/assets/AppVersion-GGGGGGGG.js',
      '/catalogues/0123456789ab/en/auth.json', '/catalogues/0123456789ab/id/auth.json',
    ]));
    expect(kept).not.toContain('/assets/Projects-DDDDDDDD.js');
    expect(new Set(kept).size).toBe(kept.length);
  });

  it('AC-PWA-001: only content-hashed addresses count as build files', () => {
    expect(isHashedBuildFile('/assets/index-BQo-AAlk.js')).toBe(true);
    expect(isHashedBuildFile('/assets/plain.js')).toBe(false);
    expect(isHashedBuildFile('/assets/a-ABCDEFGH.js.map')).toBe(false);
    expect(isHashedBuildFile('/locales/en/common.json')).toBe(false);
    expect(isHashedBuildFile('/rest/v1/projects')).toBe(false);
    expect(isHashedBuildFile('/auth/v1/token')).toBe(false);
    expect(isHashedBuildFile('/fonts/inter.woff2')).toBe(false);
  });

  it('AC-PWA-002: the build stamps the worker, so each release is a different worker file, and writes the version signal', () => {
    const root = fakeBuild();
    const plugin = appFileCache(root);
    (plugin.configResolved as (c: unknown) => void)({ root, build: { outDir: 'dist' } });
    const close = plugin.closeBundle as { handler: () => void };
    vi.stubEnv('CF_PAGES_COMMIT_SHA', '00275a6ece9dfc1219f7113f58d6bf07354955d4');
    close.handler();
    vi.unstubAllEnvs();
    const sw = fs.readFileSync(path.join(root, 'dist/sw.js'), 'utf8');
    const signal = JSON.parse(fs.readFileSync(path.join(root, 'dist/version.json'), 'utf8'));
    expect(sw).toContain(`'${signal.build}'`);
    expect(sw).toContain('"/assets/index-AAAAAAAA.js"');
    expect(sw).not.toContain('__PRECACHE_FILES__');
    expect(signal.maxAgeDays).toBe(7);
    expect(signal.commit, 'the deployed commit, so a release waiter can match its tag').toBe('00275a6ece9dfc1219f7113f58d6bf07354955d4');
    expect(Date.parse(signal.builtAt)).not.toBeNaN();
    // a changed asset name is a changed build id
    expect(buildIdFor(['/assets/a-AAAAAAAA.js'], 'sw')).not.toBe(buildIdFor(['/assets/a-BBBBBBBB.js'], 'sw'));
  });

  it('AC-PWA-002: a worker without its markers fails the build instead of shipping an empty list', () => {
    expect(() => stampWorker('self.addEventListener', ['/a'], 'x')).toThrow(/markers/);
  });

  it('AC-PWA-002: a file name with "$" is written literally', () => {
    const out = stampWorker("const B='__BUILD_ID__'; ['__PRECACHE_FILES__']", ['/assets/a$&-AAAAAAAA.js'], 'x');
    expect(out).toContain('"/assets/a$&-AAAAAAAA.js"');
  });
});
