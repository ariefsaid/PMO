import fs from 'fs';
import { execFileSync } from 'child_process';
const NAMES = new Set(['StatusPill', 'StatusVariant', 'StatusPillProps', 'Badge', 'BadgeProps']);
const NEW = '@/src/components/blocks/StatusPill';
const out0 = execFileSync('git', ['grep', '-lE', "components/ui(/StatusPill)?'", '--', '*.ts', '*.tsx'], { encoding: 'utf8', maxBuffer: 1e8 });
const files = out0.trim().split('\n');
let n = 0;
for (const f of files) {
  let s = fs.readFileSync(f, 'utf8');
  const o = s;
  s = s.replace(/^import\s+(type\s+)?\{([^}]*)\}\s+from\s+'(@\/src\/components\/ui(?:\/StatusPill)?)';?[ \t]*$/gm, (m, t, body, src) => {
    const items = body.split(',').map((x) => x.trim()).filter(Boolean);
    const nm = (x) => x.replace(/^type\s+/, '').split(/\s+as\s+/)[0].trim();
    const mv = items.filter((x) => NAMES.has(nm(x)));
    if (!mv.length) return m;
    const keep = items.filter((x) => !NAMES.has(nm(x)));
    const mk = (it, src2, ty) => `import ${ty ? 'type ' : ''}{ ${it.join(', ')} } from '${src2}';`;
    const out = [];
    if (src.endsWith('/StatusPill')) out.push(mk(items, NEW, t));
    else {
      if (keep.length) out.push(mk(keep, src, t));
      out.push(mk(mv, NEW, t));
    }
    return out.join('\n');
  });
  if (s !== o) { fs.writeFileSync(f, s); n++; }
}
console.log('rewrote', n);
