#!/usr/bin/env node
/**
 * Guard: screens are assembled from the library (src/components/shadcn, src/components/reui), and the
 * hand-built set (src/components/ui) only shrinks. Counts app files outside those folders that import
 * the hand-built set. More than BASELINE fails: build the screen from library parts
 * (scripts/ui-add.sh adds one). Fewer also fails until BASELINE is lowered, so the gain is kept.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASELINE = 749;
const APP = resolve(dirname(fileURLToPath(import.meta.url)), '../pmo-portal');
const SKIP = /node_modules|src\/components\/(ui|shadcn|reui)\/|\.test\.|\/e2e\//;
export const usesHandBuilt = (source) => /from\s+['"][^'"]*components\/ui(\/[^'"]*)?['"]/.test(source);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (SKIP.test(path + (statSync(path).isDirectory() ? '/' : ''))) continue;
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

if (process.argv.includes('--self-test')) {
  const ok = usesHandBuilt("import { Button } from '@/src/components/ui';")
    && usesHandBuilt('import X from "../components/ui/DataTable";')
    && !usesHandBuilt("import { Button } from '@/src/components/shadcn/button';")
    && !usesHandBuilt("import { cn } from '@/src/components/uikit';");
  if (!ok) { console.error('check-ui-library self-test failed'); process.exit(1); }
  process.exit(0);
}

const count = [...walk(join(APP, 'pages')), ...walk(join(APP, 'src')), join(APP, 'App.tsx')]
  .filter((file) => usesHandBuilt(readFileSync(file, 'utf8'))).length;
if (count > BASELINE) {
  console.error(`check-ui-library: ${count} files import the hand-built components (limit ${BASELINE}).\nBuild from src/components/shadcn and src/components/reui; add a part with scripts/ui-add.sh.`);
  process.exit(1);
}
if (count < BASELINE) {
  console.error(`check-ui-library: down to ${count} files. Lower BASELINE in scripts/check-ui-library.mjs to ${count}.`);
  process.exit(1);
}
