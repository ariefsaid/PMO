import { describe, it, expect, vi } from 'vitest';
import { contextualListReturnNavigation } from '@/src/lib/listReturnContext';
import {
  agentEntityForPath,
  breadcrumbForPath,
  recordLabelForPath,
  PLACEHOLDER_TITLES,
  ADMINISTRATION_SECTION_LABELS,
} from '../routeMatch';

/**
 * Route-derived breadcrumb helper (replaces the tab-backed `deriveBreadcrumb`).
 * The helper is pure: a module-segment crumb's
 * `onClick` is built from a `navigate` fn passed in, so the helper never reaches
 * into the router itself. URL is the single source of truth (the existing
 * invariant) — the crumbs are derived from `pathname`, never from tab state.
 *
 * AC-NAV-003 (module route → single current crumb)
 * AC-NAV-004 (detail route → [module link > record current], module navigates)
 * AC-NAV-005 (placeholder route → its own page label, not "Dashboard")
 */
describe('breadcrumbForPath (route-derived breadcrumb)', () => {
  it('resolves the profile settings route to its page label', () => {
    // C4 (fan-out round 1): the label is the English source/fallback; the crumb now carries the
    // account menu's own key so a Bahasa session reads "Profil & preferensi".
    expect(breadcrumbForPath('/settings/profile')).toEqual([
      { label: 'Profile & preferences', i18nKey: 'shell.nav.profileSettings' },
    ]);
  });
  it('AC-PROJ1-001: the one-step create page reads Projects > New project, never Loading/Not found', () => {
    const [parent, current] = breadcrumbForPath('/projects/new', undefined, undefined, true);
    expect(parent.label).toBe('Projects');
    expect(current).toEqual({ label: 'New project', i18nKey: 'projectForm.title.create' });
  });
  it('shows the project between Projects and a work order, linking the project', () => {
    const navigate = vi.fn();
    const crumbs = breadcrumbForPath('/work-orders/w1', 'WO-1', navigate, true, undefined, '', { id: 'p1', name: 'Harbour' });
    expect(crumbs.map((c) => c.label)).toEqual(['Projects', 'Harbour', 'WO-1']);
    expect(crumbs[1].href).toBe('/projects/p1');
    crumbs[1].onClick?.();
    expect(navigate).toHaveBeenCalledWith('/projects/p1');
  });
  it('#3282 keeps the project > work order breadcrumb on path-tab routes (/work-orders/:id/:area)', () => {
    const navigate = vi.fn();
    const crumbs = breadcrumbForPath('/work-orders/w1/tasks', 'WO-1', navigate, true, undefined, '', { id: 'p1', name: 'Harbour' });
    expect(crumbs.map((c) => c.label)).toEqual(['Projects', 'Harbour', 'WO-1']);
    expect(crumbs[1].href).toBe('/projects/p1');
  });
  it('AC-NAV-003: a module index route renders a single current crumb', () => {
    expect(breadcrumbForPath('/projects')).toEqual([{ label: 'Projects', i18nKey: 'shell.nav.projects' }]);
    expect(breadcrumbForPath('/sales')).toEqual([{ label: 'Sales Pipeline', i18nKey: 'shell.nav.sales' }]);
    expect(breadcrumbForPath('/procurement')).toEqual([{ label: 'Procurement', i18nKey: 'shell.nav.procurement' }]);
    expect(breadcrumbForPath('/timesheets')).toEqual([{ label: 'Timesheets', i18nKey: 'shell.nav.timesheets' }]);
  });

  it('AC-NAV-003: the dashboard root renders the Dashboard crumb', () => {
    expect(breadcrumbForPath('/')).toEqual([{ label: 'Dashboard', i18nKey: 'shell.nav.dashboard' }]);
  });

  it('AC-NAV-004: a detail route with a resolved record name renders [module link > record current]', () => {
    const navigate = vi.fn();
    const crumbs = breadcrumbForPath('/projects/abc', 'Alpha', navigate);
    expect(crumbs).toHaveLength(2);
    expect(crumbs[0].label).toBe('Projects');
    expect(crumbs[0].href).toBe('/projects');
    expect(typeof crumbs[0].onClick).toBe('function');
    // the module segment navigates to the module index (not the detail route)
    crumbs[0].onClick!();
    expect(navigate).toHaveBeenCalledWith('/projects');
    // the record segment is the current crumb (no onClick)
    expect(crumbs[1]).toEqual({ label: 'Alpha' });
  });

  it('AC-NAV-004: every detail-bearing module derives its parent crumb', () => {
    const navigate = vi.fn();
    expect(breadcrumbForPath('/sales/o1', 'Acme Deal', navigate)[0].label).toBe('Sales Pipeline');
    expect(breadcrumbForPath('/procurement/pr1', 'Crane hire', navigate)[0].label).toBe('Procurement');
  });

  it('AC-NAV-004 (FIX-2): a pipeline-status project at /projects/:id ALWAYS roots at "Projects", never "Sales Pipeline"', () => {
    // The breadcrumb is URL-driven; "Sales Pipeline" is a filter lens, not the record home.
    // The breadcrumb API takes no status input at all — /projects/:id must read "Projects > <name>".
    const navigate = vi.fn();
    const pipelineCrumbs = breadcrumbForPath('/projects/abc', 'Pre-Win Deal', navigate, true);
    expect(pipelineCrumbs[0].label).toBe('Projects');
    pipelineCrumbs[0].onClick!();
    expect(navigate).toHaveBeenCalledWith('/projects');
    expect(pipelineCrumbs[1]).toEqual({ label: 'Pre-Win Deal' });

    const lostCrumbs = breadcrumbForPath('/projects/xyz', 'Lost Deal', navigate, true);
    expect(lostCrumbs[0].label).toBe('Projects');
    expect(lostCrumbs[1]).toEqual({ label: 'Lost Deal' });
  });

  it('AC-NAV-004: a detail route WITHOUT a resolved record name shows a neutral "Loading…" current segment (never a raw id)', () => {
    const crumbs = breadcrumbForPath('/projects/9f3a-uuid');
    expect(crumbs).toHaveLength(2);
    expect(crumbs[0].label).toBe('Projects');
    expect(crumbs[1].label).toBe('Loading…');
    // UXS-006: the pending crumb carries the shared shell vocabulary key so an
    // id-locale session reads the localized pending state.
    expect(crumbs[1].i18nKey).toBe('shell.breadcrumb.recordLoading');
    // the raw URL id must never leak into a visible label (fixes M3/M4)
    expect(crumbs[1].label).not.toContain('9f3a-uuid');
  });

  it('item I: while the backing list is still loading, the crumb stays "Loading…"', () => {
    // recordResolved=false (default) → cold deep-link still loading.
    const crumbs = breadcrumbForPath('/projects/9f3a-uuid', undefined, undefined, false);
    expect(crumbs[1].label).toBe('Loading…');
  });

  it('item I: once the list RESOLVED but the record is absent (not-found), the crumb is "Not found" — never a perpetual "Loading…"', () => {
    // recordResolved=true + no recordLabel → genuine not-found.
    const crumbs = breadcrumbForPath('/projects/9f3a-uuid', undefined, undefined, true);
    expect(crumbs).toHaveLength(2);
    expect(crumbs[0].label).toBe('Projects');
    expect(crumbs[1].label).toBe('Not found');
    // UXS-006: the not-found crumb carries the shared shell vocabulary key so an
    // id-locale session reads the localized not-found state.
    expect(crumbs[1].i18nKey).toBe('shell.breadcrumb.recordNotFound');
    expect(crumbs[1].label).not.toBe('Loading…');
    expect(crumbs[1].label).not.toContain('9f3a-uuid');
  });

  it('item I: a resolved record name still wins over the not-found fallback', () => {
    const crumbs = breadcrumbForPath('/projects/abc', 'Alpha', undefined, true);
    expect(crumbs[1]).toEqual({ label: 'Alpha' });
  });

  it('AC-NAV-004: the module segment is a no-op-safe crumb when no navigate fn is provided', () => {
    const crumbs = breadcrumbForPath('/projects/abc', 'Alpha');
    expect(crumbs[0].label).toBe('Projects');
    // onClick is still callable (a safe no-op) so the Breadcrumb renders it as a link
    expect(typeof crumbs[0].onClick).toBe('function');
    expect(() => crumbs[0].onClick!()).not.toThrow();
  });

  it('AC-NAV-005: a placeholder route reads its OWN page label, not "Dashboard"', () => {
    expect(breadcrumbForPath('/companies')).toEqual([{ label: 'Companies', i18nKey: 'shell.nav.companies' }]);
    // A redirecting address too carries its catalogue key (#3093): the Finance reports title, never an English constant.
    expect(breadcrumbForPath('/reports')).toEqual([{ label: 'Reports', i18nKey: 'financeHub:hub.reports' }]);
    // The shell-owned Administration placeholder carries its i18n key so the crumb localizes.
    expect(breadcrumbForPath('/administration')).toEqual([
      { label: 'Administration', i18nKey: 'shell.nav.administration' },
    ]);
  });

  it('AC-FX-010/013: Exchange rates breadcrumb returns Finance to its permitted section', () => {
    const navigate = vi.fn();
    const crumbs = breadcrumbForPath('/administration/exchange-rates', undefined, navigate);
    expect(crumbs).toEqual([
      { label: 'Administration', i18nKey: 'shell.nav.administration', href: '/administration/exchange-rates', onClick: expect.any(Function) },
      { label: 'Exchange rates', i18nKey: 'admin.nav.exchangeRates' },
    ]);
    crumbs[0].onClick?.();
    expect(navigate).toHaveBeenCalledWith('/administration/exchange-rates');
  });

  it('AC-ADMIA-004: Administration child routes derive a parent crumb that navigates to Users', () => {
    const expected = [
      ['/administration/users', 'Users', 'admin.nav.users'],
      ['/administration/integrations', 'Organization integrations', 'admin.nav.integrations'],
      ['/administration/accounting', 'Accounting setup', 'admin.nav.accounting'],
      ['/administration/credits', 'Credits', 'admin.nav.credits'],
      ['/administration/usage', 'Usage', 'admin.nav.usage'],
      ['/administration/features', 'Features', 'admin.nav.features'],
    ] as const;

    for (const [path, currentLabel, sectionKey] of expected) {
      const navigate = vi.fn();
      const crumbs = breadcrumbForPath(path, undefined, navigate);

      expect(crumbs).toHaveLength(2);
      // Parent crumb carries the i18n key that matches the shell's rail label (localized).
      expect(crumbs[0]).toMatchObject({
        label: 'Administration',
        i18nKey: 'shell.nav.administration',
        href: '/administration/users',
      });
      expect(crumbs[0].onClick).toBeTypeOf('function');
      crumbs[0].onClick!();
      expect(navigate).toHaveBeenCalledWith('/administration/users');
      // Section crumb carries the i18n key that matches the section nav (localized).
      expect(crumbs[1]).toEqual({ label: currentLabel, i18nKey: sectionKey });
    }
  });

  it('uses the validated list-return path for an adopting detail breadcrumb href', () => {
    const contextualParent = contextualListReturnNavigation('/companies/company-1', {
      pmoListReturn: {
        list: 'companies',
        path: '/companies?type=Client&q=harbor',
        scrollTop: 240,
      },
    });
    expect(contextualParent).toBeDefined();
    const navigate = vi.fn();
    const crumbs = breadcrumbForPath(
      '/companies/company-1',
      'Harbor Co',
      navigate,
      true,
      contextualParent,
    );

    expect(crumbs[0].href).toBe('/companies?type=Client&q=harbor');
    crumbs[0].onClick!();
    expect(navigate).toHaveBeenCalledWith(contextualParent);
  });

  it('AC-ADMIA-003: the unknown Administration section resolves to the Users destination', () => {
    const navigate = vi.fn();
    const crumbs = breadcrumbForPath('/administration/unknown', undefined, navigate);

    expect(crumbs).toHaveLength(2);
    expect(crumbs[0].label).toBe('Administration');
    crumbs[0].onClick!();
    expect(navigate).toHaveBeenCalledWith('/administration/users');
    expect(crumbs[1]).toEqual({ label: 'Users', i18nKey: 'admin.nav.users' });
  });

  it('AC-NAV-005: every placeholder route in the title map resolves to a non-Dashboard crumb', () => {
    for (const [path, title] of Object.entries(PLACEHOLDER_TITLES)) {
      expect(breadcrumbForPath(path)[0].label).toBe(title);
      expect(title).not.toBe('Dashboard');
    }
  });

  it('AC-ADMIA-006: the PERSONAL route breadcrumb resolves to "My integrations", distinct from the organization section label', () => {
    // The personal Microsoft 365 route (/integrations) is labelled "My integrations" — agreeing
    // with the H1 and the rail — and stays distinct from the ORGANIZATION section label
    // (ADMINISTRATION_SECTION_LABELS.integrations = "Organization integrations"). It carries the
    // shell's integrations i18n key so the crumb localizes like the rail's own entry.
    expect(breadcrumbForPath('/integrations')).toEqual([
      { label: 'My integrations', i18nKey: 'shell.nav.integrations' },
    ]);
    expect(PLACEHOLDER_TITLES['/integrations']).toBe('My integrations');
    expect(ADMINISTRATION_SECTION_LABELS.integrations).toBe('Organization integrations');
    expect(PLACEHOLDER_TITLES['/integrations']).not.toBe(
      ADMINISTRATION_SECTION_LABELS.integrations,
    );
  });

  // C-MIN-4: an unknown route renders "Not found" — the `*` route is a 404, not the dashboard.
  it('C-MIN-4: an unknown route resolves to a "Not found" crumb, not "Dashboard"', () => {
    expect(breadcrumbForPath('/totally-unknown')).toEqual([
      { label: 'Not found', i18nKey: 'shell.breadcrumb.recordNotFound' },
    ]);
  });

  it('the /budget deep-link route resolves under the Projects module', () => {
    // /projects/:id/budget is a detail variant — it still derives [Projects > record]
    const navigate = vi.fn();
    const crumbs = breadcrumbForPath('/projects/abc/budget', 'Alpha', navigate);
    expect(crumbs[0].label).toBe('Projects');
    expect(crumbs[1]).toEqual({ label: 'Alpha' });
  });
});

/**
 * `recordLabelForPath` resolves a detail route's record name from the cached
 * index lists (the same lists the ⌘K palette indexes) — the breadcrumb's
 * `recordLabel` source. Pure: it reads the passed-in lists, never a query.
 * It must return the human title, never a raw URL id (fixes M3/M4).
 */
describe('recordLabelForPath (cached-list label resolution)', () => {
  const lists = {
    projects: [
      { id: 'p1', name: 'Innovate HQ Fit-Out' },
      { id: 'p2', name: 'Northwind ERP' },
    ],
    opportunities: [{ id: 'o1', name: 'Acme Deal' }],
    procurements: [{ id: 'pr1', title: 'Crane hire' }],
  };

  it('resolves a project detail route to the project name', () => {
    expect(recordLabelForPath('/projects/p1', lists)).toBe('Innovate HQ Fit-Out');
  });

  it('resolves the /budget deep-link to the same project name', () => {
    expect(recordLabelForPath('/projects/p2/budget', lists)).toBe('Northwind ERP');
  });

  it('resolves an opportunity detail route to the opportunity name', () => {
    expect(recordLabelForPath('/sales/o1', lists)).toBe('Acme Deal');
  });

  it('resolves a procurement detail route to the procurement title', () => {
    expect(recordLabelForPath('/procurement/pr1', lists)).toBe('Crane hire');
  });

  it('returns undefined for a module index route (no record)', () => {
    expect(recordLabelForPath('/projects', lists)).toBeUndefined();
    expect(recordLabelForPath('/', lists)).toBeUndefined();
  });

  it('returns undefined (never the raw id) for an unresolved detail route — cold deep-link', () => {
    expect(recordLabelForPath('/projects/9f3a-not-cached', lists)).toBeUndefined();
  });
});

describe('agentEntityForPath (route context available before a lazy detail page mounts)', () => {
  const lists = {
    projects: [{ id: 'p1', name: 'Innovate HQ Fit-Out' }],
    procurements: [{ id: 'pr1', title: 'Crane hire' }],
    companies: [{ id: 'co1', name: 'Cascade Port Authority' }],
    contacts: [{ id: 'ct1', full_name: 'Jane Doe' }],
  };

  it('AC-AXP-015 resolves all four entity-detail route types from the shell caches', () => {
    expect(agentEntityForPath('/projects/p1', lists)).toEqual({
      type: 'project',
      id: 'p1',
      label: 'Innovate HQ Fit-Out',
    });
    expect(agentEntityForPath('/procurement/pr1', lists)).toEqual({
      type: 'procurement_case',
      id: 'pr1',
      label: 'Crane hire',
    });
    expect(agentEntityForPath('/companies/co1', lists)).toEqual({
      type: 'company',
      id: 'co1',
      label: 'Cascade Port Authority',
    });
    expect(agentEntityForPath('/contacts/ct1', lists)).toEqual({
      type: 'contact',
      id: 'ct1',
      label: 'Jane Doe',
    });
  });

  it('publishes the route identity before cache labels resolve, but never for an index route', () => {
    expect(agentEntityForPath('/projects', lists)).toBeUndefined();
    expect(agentEntityForPath('/projects/missing', lists)).toEqual({
      type: 'project',
      id: 'missing',
      label: 'missing',
    });
  });
});
