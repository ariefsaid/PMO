import { describe, expect, it } from 'vitest';
import { UserRole } from '@/types';
import type { OrgFeatureKey } from '@/src/lib/features';
import { ADMINISTRATION_SECTIONS, NAV_REGISTRY, NAV_PLACEMENTS, audienceRoles } from '../navRegistry';
import { ALL_ITEMS, visibleNavItems, type NavVisibility } from '../Rail';
import { MODULES, PLACEHOLDER_TITLES, breadcrumbForPath, modulesForRole } from '../routeMatch';
import { NAVIGATION_ORDER } from '../navigationOrder';

/**
 * #2986: the rail, the phone bar, the ⌘K palette, the breadcrumb and the navigation order all read
 * one registry. These tests pin each registry entry, for each viewer role, to what the menus show.
 */
const ROLES = Object.values(UserRole);

const open: NavVisibility = {
  role: UserRole.Admin,
  realRole: UserRole.Admin,
  featureEnabled: () => true,
  canViewStatements: true,
  userViewsEnabled: true,
  hasEligibleTimesheets: false,
  leaveEnabled: true,
  clearanceEnabled: true,
  safetyEnabled: true,
  paymentRequestsEnabled: true,
  mayOrderPurchases: false,
  may: () => true,
};

const railPaths = (input: Partial<NavVisibility>) => visibleNavItems({ ...open, ...input }).map((item) => item.to);

describe('navigation registry — every entry is complete', () => {
  it.each(ADMINISTRATION_SECTIONS)('Administration $id has a group and audience', (entry) => {
    expect(['access', 'setup', 'connections', 'plan', 'platform']).toContain(entry.group);
    expect(['organization', 'people', 'finance', 'scheduled', 'operator']).toContain(entry.audience);
  });

  it.each(NAV_REGISTRY.map((entry) => [entry.path, entry] as const))('%s has a placement, an audience, a label and an icon', (_path, entry) => {
    expect(NAV_PLACEMENTS).toContain(entry.placement);
    expect(audienceRoles(entry.audience).length).toBeGreaterThan(0);
    expect(entry.label.length).toBeGreaterThan(0);
    expect(entry.labelKey.length).toBeGreaterThan(0);
    expect(entry.icon.length).toBeGreaterThan(0);
  });

  it('names each path and each module once', () => {
    expect(new Set(NAV_REGISTRY.map((entry) => entry.path)).size).toBe(NAV_REGISTRY.length);
    expect(new Set(NAV_REGISTRY.map((entry) => entry.module)).size).toBe(NAV_REGISTRY.length);
  });

  it('derives the rail, the palette modules and the order from the registry, in registry order', () => {
    const paths = NAV_REGISTRY.map((entry) => entry.path);
    expect(NAVIGATION_ORDER).toEqual(paths);
    expect(MODULES.map((module) => module.path)).toEqual(paths);
    expect(ALL_ITEMS.map((item) => item.to)).toEqual(NAV_REGISTRY.filter((entry) => entry.placement !== 'foot').map((entry) => entry.path));
  });

  it('keeps no placeholder title for a path the registry already names', () => {
    const registered = new Set(NAV_REGISTRY.map((entry) => entry.path));
    expect(Object.keys(PLACEHOLDER_TITLES).filter((path) => registered.has(path))).toEqual([]);
  });

  it('resolves the quantity-change register breadcrumb without a registry entry', () => {
    expect(breadcrumbForPath('/quantity-changes')).toEqual([
      { label: 'Quantity change requests', i18nKey: 'quantityChanges:title' },
    ]);
  });
});

const cases = NAV_REGISTRY.flatMap((entry) => ROLES.map((role) => [entry.path, role, entry] as const));

describe('navigation registry — presence and gate per entry and viewer role', () => {
  it.each(cases)('%s for %s', (path, role, entry) => {
    const inAudience = audienceRoles(entry.audience).includes(role);
    const inRail = entry.placement !== 'foot';

    // The rail and phone bar: present exactly for the audience, with every switch in the entry's favour.
    const favoured = (key: OrgFeatureKey) => key !== entry.unlessFeature;
    expect(railPaths({ role, realRole: role, featureEnabled: favoured }).includes(path)).toBe(inRail && inAudience);
    // The palette: present exactly for the audience.
    expect(modulesForRole(role).some((module) => module.module === entry.module)).toBe(inAudience);

    if (!inRail || !inAudience) return;
    const asRole = { role, realRole: role, featureEnabled: favoured };
    // An entitlement gate hides the entry when its switch is off; an inverse gate when it is on.
    const featureOff = (key: OrgFeatureKey) => key !== entry.feature && key !== entry.unlessFeature;
    if (entry.feature) expect(railPaths({ ...asRole, featureEnabled: featureOff })).not.toContain(path);
    if (entry.unlessFeature) expect(railPaths({ ...asRole, featureEnabled: () => true })).not.toContain(path);
    // A page gate hides the entry when `can()` refuses the reader.
    if (entry.permission) expect(railPaths({ ...asRole, may: () => false })).not.toContain(path);
    else expect(railPaths({ ...asRole, may: () => false })).toContain(path);
    // A real-role entry hides while another role is previewed.
    if (entry.realRoleOnly) {
      const other = ROLES.find((candidate) => !audienceRoles(entry.audience).includes(candidate));
      if (other) expect(railPaths({ ...asRole, realRole: other })).not.toContain(path);
    }
  });
});

describe('payment requests in the menu', () => {
  it.each([false, undefined])('hides both entries while the switch reads %s', (paymentRequestsEnabled) => {
    const paths = railPaths({ paymentRequestsEnabled });
    expect(paths).not.toContain('/payment-requests');
    expect(paths).not.toContain('/finance/payment-lists');
  });
  it('places the request list after Expenses and the payment lists after Payables', () => {
    const paths = NAV_REGISTRY.map((entry) => entry.path);
    expect(paths.indexOf('/payment-requests')).toBe(paths.indexOf('/expenses') + 1);
    expect(paths.indexOf('/finance/payment-lists')).toBe(paths.indexOf('/finance/payables') + 1);
  });
});

// The app-menu audience before this refactor, independent of the registry's audience fields.
// A = Admin, X = Executive, P = Project Manager, F = Finance, E = Engineer.
const APP_AUDIENCES: Record<string, string> = {
  '/approvals': 'AXPF', '/': 'AXPFE', '/sales': 'AXPF', '/companies': 'AXPF', '/contacts': 'AXPF',
  '/projects': 'AXPFE', '/work-orders': 'AXPFE', '/procurement': 'AXPFE', '/stock': 'AXPFE',
  '/equipment': 'AXPFE', '/equipment/assets': 'AXPFE', '/safety': 'AXPFE', '/site-reports': 'AXPFE', '/daily-sales': 'AXPFE', '/daily-profit': 'AXPFE',
  '/people': 'AXPFE', '/crews': 'AXPFE', '/leave': 'AXPFE', '/clearance': 'AXPFE', '/expiring-documents': 'AXPFE',
  '/companies?type=Vendor': 'APF', '/incidents': 'AXPFE', '/meetings': 'AXPFE', '/calendar': 'AXPFE',
  '/finance': 'AXF', '/finance/billing-board': 'AXF', '/finance/billing-plan': 'PE',
  '/finance/receivables': 'AXF', '/finance/payables': 'AXF', '/finance/payment-lists': 'AXF', '/finance/reports': 'AXF',
  '/finance/statements': 'AXF', '/journals': 'AXF', '/timesheets': 'AXPE', '/expenses': 'AXPFE', '/payment-requests': 'AXPFE',
  '/imprest': 'AXPF', '/material-requests': 'AXPFE', '/my-tasks': 'APFE', '/views': 'AXPFE',
  '/administration': 'AXPF',
};
const ROLE_CODE: Record<UserRole, string> = {
  [UserRole.Admin]: 'A', [UserRole.Executive]: 'X', [UserRole.ProjectManager]: 'P',
  [UserRole.Finance]: 'F', [UserRole.Engineer]: 'E',
};

describe('app navigation audience baseline', () => {
  it('covers every app navigation entry', () => {
    expect(Object.keys(APP_AUDIENCES).sort()).toEqual(NAV_REGISTRY.map(({ path }) => path).sort());
  });
  it.each(NAV_REGISTRY.flatMap((entry) => ROLES.map((role) => [entry, role] as const)))(
    '$path is visible for %s according to the original role matrix', (entry, role) => {
      const expected = APP_AUDIENCES[entry.path]?.includes(ROLE_CODE[role]) ?? false;
      const featureEnabled = (key: OrgFeatureKey) => key !== entry.unlessFeature;
      expect(railPaths({ role, realRole: role, featureEnabled }).includes(entry.path)).toBe(entry.path !== '/administration' && expected);
      expect(modulesForRole(role).some((module) => module.module === entry.module)).toBe(expected);
    },
  );
});
