import { readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import path from 'node:path';
const root = process.cwd();
const UI = path.join(root, 'src/components/ui');
const NEW = '@/src/components/blocks/ListState';
const MOVED = new Set(['ListState', 'ListStateProps', 'SkeletonSpec', 'SkeletonShape']);
const files = execSync("git ls-files '*.ts' '*.tsx'", { encoding: 'utf8' }).split('\n').filter(Boolean).filter((f) => !f.startsWith('src/auth/')); // sign-in files move in their own change
const resolveSpec = (file, spec) => {
  if (spec.startsWith('@/')) return path.join(root, spec.slice(2));
  if (spec.startsWith('.')) return path.resolve(path.dirname(path.join(root, file)), spec);
  return null;
};
let changed = 0;
for (const f of files) {
  if (f.startsWith('src/components/blocks/')) continue;
  let s = readFileSync(f, 'utf8'); const o = s;
  s = s.replace(/^(import|export)(\s+type)?\s*\{([^}]*)\}\s*from\s*(['"])([^'"]+)\4;?/gm, (m, kw, typ, names, q, spec) => {
    const r = resolveSpec(f, spec);
    if (!r) return m;
    const items = names.split(',').map((x) => x.trim()).filter(Boolean);
    const nm = (x) => x.replace(/^type\s+/, '').split(/\s+as\s+/)[0].trim();
    if (r === UI) {
      const moved = items.filter((x) => MOVED.has(nm(x)));
      if (!moved.length) return m;
      const rest = items.filter((x) => !MOVED.has(nm(x)));
      const mk = `${kw}${typ ?? ''} { ${moved.join(', ')} } from '${NEW}';`;
      return rest.length ? `${kw}${typ ?? ''} { ${rest.join(', ')} } from ${q}${spec}${q};\n${mk}` : mk;
    }
    if (r === path.join(UI, 'ListState')) return `${kw}${typ ?? ''} {${names}} from '${NEW}';`;
    return m;
  });
  s = s.replace(/(import|mock|importActual)\((\s*)(['"])([^'"]+ListState)\3/g, (m, fn, ws, q, spec) => {
    const r = resolveSpec(f, spec);
    return r === path.join(UI, 'ListState') ? `${fn}(${ws}'${NEW}'` : m;
  });
  if (s !== o) { writeFileSync(f, s); changed++; console.log('rewrote', f); }
}
console.log('changed', changed);
