/**
 * Startup closure guard (#3526, #3534). What `startupApp.tsx` imports STATICALLY is downloaded by every route before any
 * content, and it must fit the 300,000-byte shared ceiling. This walks the real static import graph of the source
 * (type-only imports are erased first, as the build does) and refuses a dependency that belongs on a lazy path.
 * A change that re-adds one must name it here with the measured byte cost, never silently.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';

const ROOT = resolve(__dirname, '../../..');
const EXTS = ['', '.ts', '.tsx', '.mjs', '.js', '/index.ts', '/index.tsx'];
const resolveSpec = (from: string, spec: string): string | null => {
  const base = spec.startsWith('@/') ? join(ROOT, spec.slice(2)) : spec.startsWith('.') ? resolve(dirname(from), spec) : null;
  if (!base) return null;
  for (const ext of EXTS) { const p = base + ext; if (existsSync(p) && statSync(p).isFile()) return p; }
  return null;
};
const staticImports = (file: string): string[] => {
  if (!/\.(tsx?|mjs|js)$/.test(file)) return [];
  const js = ts.transpileModule(readFileSync(file, 'utf8'), { fileName: file, compilerOptions: { module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX, isolatedModules: true } }).outputText;
  return [...js.matchAll(/^\s*(?:import|export)\s+(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)].map((m) => m[1]);
};
const closure = (entry: string): Set<string> => {
  const seen = new Set<string>();
  const queue = [resolve(ROOT, entry)];
  for (let f = queue.pop(); f; f = queue.pop()) {
    if (seen.has(f)) continue;
    seen.add(f);
    for (const spec of staticImports(f)) { const r = resolveSpec(f, spec); if (r && !seen.has(r)) queue.push(r); }
  }
  return seen;
};
const rel = (set: Set<string>) => [...set].map((f) => f.slice(ROOT.length + 1));

describe('startup closure (static imports of startupApp.tsx)', () => {
  const startup = rel(closure('startupApp.tsx'));
  const has = (part: string) => startup.some((f) => f.endsWith(part));

  it('keeps the rail and the data code behind it off the opening path (it is a lazy slot)', () => {
    for (const part of ['components/shell/Rail.tsx', 'lib/db/revenue.ts', 'lib/db/materialRequests.ts', 'lib/db/expenseClaims.ts',
      'lib/db/workOrderAcceptances.ts', 'lib/db/timesheetTransition.ts', 'lib/db/leave.ts', 'lib/approvals/inboxMappers.ts']) {
      expect(has(part), part).toBe(false);
    }
  });

  it('keeps optional shell code off the opening path: feedback, surveys, the sign-in form', () => {
    for (const part of ['components/feedback/FeedbackWidget.tsx', 'components/feedback/SurveyHost.tsx', 'auth/LoginPage.tsx']) {
      expect(has(part), part).toBe(false);
    }
  });

  it('keeps the account menu, the toast library and the document viewer dialog off the opening path', () => {
    for (const part of ['components/shell/AccountMenu.tsx', 'components/shadcn/menu.tsx', 'components/documents/DocumentViewer.tsx']) {
      expect(has(part), part).toBe(false);
    }
    // `sonner` and the menu library are packages: no module of the opening path may import them statically.
    const bare = (pkg: string) => startup.filter((f) => staticImports(join(ROOT, f)).some((spec) => spec === pkg || spec.startsWith(pkg + '/')));
    expect(bare('sonner')).toEqual([]);
    expect(bare('@base-ui/react/menu')).toEqual([]);
  });

  it('the rail reads the leave, safety and clearance switches from leaf modules', () => {
    const rail = staticImports(join(ROOT, 'src/components/shell/Rail.tsx'));
    for (const full of ['@/src/hooks/useLeave', '@/src/hooks/useSafetyDays', '@/src/hooks/useClearance']) expect(rail).not.toContain(full);
  });

  it('the phone bar and the rail share one destination gate, so the bar does not load the rail', () => {
    expect(has('components/shell/navVisibility.ts')).toBe(true);
    expect(readFileSync(join(ROOT, 'src/components/shell/PhoneNavBar.tsx'), 'utf8')).not.toMatch(/from '\.\/Rail'/);
  });

  it('does not grow past the measured module count (a7e: 279 modules; after this change 218)', () => {
    expect(startup.length).toBeLessThanOrEqual(225);
  });
});
