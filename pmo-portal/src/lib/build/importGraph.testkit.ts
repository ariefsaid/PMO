/** Test helper: the static import graph of the source, with type-only imports erased as the build does. */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';

export const ROOT = resolve(__dirname, '../../..');
const EXTS = ['', '.ts', '.tsx', '.mjs', '.js', '/index.ts', '/index.tsx'];
export const resolveSpec = (from: string, spec: string): string | null => {
  const base = spec.startsWith('@/') ? join(ROOT, spec.slice(2)) : spec.startsWith('.') ? resolve(dirname(from), spec) : null;
  if (!base) return null;
  for (const ext of EXTS) { const p = base + ext; if (existsSync(p) && statSync(p).isFile()) return p; }
  return null;
};
// One page reaches about a thousand files and several tests walk the same ones: compile each file once per test file.
const imports = new Map<string, string[]>();
export const staticImports = (file: string): string[] => {
  let known = imports.get(file);
  if (!known) imports.set(file, known = readStaticImports(file));
  return known;
};
const readStaticImports = (file: string): string[] => {
  if (!/\.(tsx?|mjs|js)$/.test(file)) return [];
  const js = ts.transpileModule(readFileSync(file, 'utf8'), { fileName: file, compilerOptions: { module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX, isolatedModules: true } }).outputText;
  return [...js.matchAll(/^\s*(?:import|export)\s+(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)].map((m) => m[1]);
};
export const closure = (entry: string): Set<string> => {
  const seen = new Set<string>();
  const queue = [resolve(ROOT, entry)];
  for (let f = queue.pop(); f; f = queue.pop()) {
    if (seen.has(f)) continue;
    seen.add(f);
    for (const spec of staticImports(f)) { const r = resolveSpec(f, spec); if (r && !seen.has(r)) queue.push(r); }
  }
  return seen;
};
