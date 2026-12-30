/**
 * Startup closure guard (#3526, #3534). What `startupApp.tsx` imports STATICALLY is downloaded by every route before any
 * content, and it must fit the 300,000-byte shared ceiling. This walks the real static import graph of the source
 * (type-only imports are erased first, as the build does) and refuses a dependency that belongs on a lazy path.
 * A change that re-adds one must name it here with the measured byte cost, never silently.
 */
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { ROOT, closure, staticImports } from './importGraph.testkit';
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
    for (const part of ['components/shell/AccountMenu.tsx', 'components/shadcn/menu.tsx', 'components/documents/DocumentViewer.tsx', 'components/blocks/Tooltip.tsx', 'components/shadcn/tooltip.tsx']) {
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
    // 226: `lib/readRepeatGuard.ts` (3.4 kB of source) watches every read, so it has to be there before the first one (#3314).
    // 227: `auth/offlineFrame.ts` (5 kB of source) holds every save while there is no connection, so it wraps the first request (#3201).
    expect(startup.length).toBeLessThanOrEqual(227);
  });
});
