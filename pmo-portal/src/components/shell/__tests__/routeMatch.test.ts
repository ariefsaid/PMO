import { describe, it, expect } from 'vitest';
import { breadcrumbForPath, recordLabelForPath, recordContractualNameForPath, MODULES, RAIL_PARENT_FOR_PATH, railParentForPath } from '../routeMatch';
import {
  createListReturnContext,
  LIST_RETURN_CONTEXT_KEY,
  listReturnNavigation,
  type ListReturnNavigation,
} from '@/src/lib/listReturnContext';

/**
 * B-6 (AC-W2-IA-001): /approvals breadcrumb must resolve to "Approvals" not "Dashboard".
 * B-7 (AC-W2-IA-002): /companies and /incidents are first-class MODULES (promoted from
 *   PLACEHOLDER_TITLES) so the breadcrumb resolves through the module path and ⌘K Navigate
 *   includes them.
 */

// C-MIN-4: unknown route breadcrumb must read "Not found", not "Dashboard".
describe('UIP-001: navigation module icon semantics', () => {
  it('keeps each module on its distinct entity metaphor', () => {
    const icons = Object.fromEntries(MODULES.map(({ path, icon }) => [path, icon]));
    expect(icons).toMatchObject({
      '/': 'dashboard',
      '/sales': 'funnel',
      '/procurement': 'procurement',
      '/projects': 'projects',
      '/timesheets': 'clock',
      '/companies': 'companies',
      '/contacts': 'contacts',
      '/approvals': 'approvals',
      '/my-tasks': 'clipboard-check',
    });
  });
});

describe('UXS-038 expense breadcrumb labels', () => {
  it('uses the localized Expenses label and resolved claim identity', () => {
    expect(breadcrumbForPath('/expenses/claim-1', 'EXP-2048')).toEqual([
      { label: 'Expenses', i18nKey: 'shell.nav.expenses', href: '/expenses', onClick: expect.any(Function) },
      { label: 'EXP-2048' },
    ]);
  });
});

it('names the material request creation screen without a loading crumb', () => {
  expect(breadcrumbForPath('/material-requests/new').at(-1)).toMatchObject({ i18nKey: 'materialRequests:form.title' });
});

describe('UXS-007 shell label consistency', () => {
  it('uses the canonical My Tasks locale key for its breadcrumb', () => {
    expect(breadcrumbForPath('/my-tasks')).toEqual([
      { label: 'My Tasks', i18nKey: 'shell.nav.myTasks' },
    ]);
  });
});

describe('stock setup breadcrumb (#1512)', () => {
  it('FR-STK-007 /stock/setup crumbs read Stock > Setup and link Stock back to its section', () => {
    const crumbs = breadcrumbForPath('/stock/setup');
    expect(crumbs.map((c) => c.label)).toEqual(['Stock', 'Setup']);
    expect(crumbs[0]).toMatchObject({ i18nKey: 'shell.nav.stock', href: '/stock' });
    expect(crumbs[1]).toMatchObject({ i18nKey: 'stock:tabs.setup' });
  });
});

describe('UXS-006 shared route vocabulary', () => {
  it('every navigable module owns the translation key used across shell surfaces', () => {
    expect(MODULES.every((module) => typeof module.labelKey === 'string')).toBe(true);
    expect(MODULES.find((module) => module.module === 'vendors')).toMatchObject({
      path: '/companies?type=Vendor',
      label: 'Suppliers',
      labelKey: 'shell.nav.vendors',
    });
    expect(MODULES.find((module) => module.module === 'my-tasks')).toMatchObject({
      path: '/my-tasks',
      label: 'My Tasks',
      labelKey: 'shell.nav.myTasks',
    });
  });

  it('keeps the filtered Suppliers doorway vocabulary on its canonical breadcrumb', () => {
    expect(breadcrumbForPath('/companies', undefined, undefined, false, undefined, '?type=Vendor')).toEqual([
      { label: 'Suppliers', i18nKey: 'shell.nav.vendors' },
    ]);
  });
});

describe('breadcrumbForPath — unknown route (C-MIN-4)', () => {
  it('C-MIN-4: an unknown path resolves breadcrumb label to "Not found"', () => {
    const crumbs = breadcrumbForPath('/no-such-route');
    expect(crumbs).toHaveLength(1);
    expect(crumbs[0].label).toBe('Not found');
    expect(crumbs[0].label).not.toBe('Dashboard');
  });

  it('C-MIN-4: another unknown path also resolves to "Not found"', () => {
    const crumbs = breadcrumbForPath('/some/deeply/nested/unknown');
    expect(crumbs).toHaveLength(1);
    expect(crumbs[0].label).toBe('Not found');
  });

  it('C-MIN-4: real module paths are NOT affected', () => {
    // Dashboard still resolves correctly
    const crumbs = breadcrumbForPath('/');
    expect(crumbs[0].label).toBe('Dashboard');
  });

  // OD-4/I4 (owner report 2026-07-14): the /views index must read "My Views", not "Not found".
  it('/views index resolves breadcrumb label to "My Views" (not "Not found")', () => {
    const crumbs = breadcrumbForPath('/views');
    expect(crumbs).toHaveLength(1);
    expect(crumbs[0].label).toBe('My Views');
    expect(crumbs[0].label).not.toBe('Not found');
  });
});

describe('breadcrumbForPath — Administration route prefix matching', () => {
  it('AC-ADMIA-004: each canonical child keeps its own current crumb', () => {
    expect(breadcrumbForPath('/administration/usage')[1]).toEqual({
      label: 'Usage',
      i18nKey: 'admin.nav.usage',
    });
    expect(breadcrumbForPath('/administration/features')[1]).toEqual({
      label: 'Features',
      i18nKey: 'admin.nav.features',
    });
    expect(breadcrumbForPath('/administration/accounting')[1]).toEqual({
      label: 'Accounting setup',
      i18nKey: 'admin.nav.accounting',
    });
    // #770 added Project setup; its crumb must name it, not fall back to Users.
    expect(breadcrumbForPath('/administration/projects')[1]).toEqual({
      label: 'Project setup',
      i18nKey: 'admin.nav.projects',
    });
    expect(breadcrumbForPath('/administration/usage')[1]).not.toEqual({ label: 'Users' });
  });

  it('AC-ADMIA-003: an unknown Administration section falls back to Users', () => {
    expect(breadcrumbForPath('/administration/unknown')).toEqual([
      {
        label: 'Administration',
        i18nKey: 'shell.nav.administration',
        href: '/administration/users',
        onClick: expect.any(Function),
      },
      { label: 'Users', i18nKey: 'admin.nav.users' },
    ]);
  });
});

describe('breadcrumbForPath — IA cleanup (B-6/B-7)', () => {
  it('AC-W2-IA-001: /approvals resolves to "Approvals", not "Dashboard"', () => {
    const crumbs = breadcrumbForPath('/approvals');
    expect(crumbs).toHaveLength(1);
    expect(crumbs[0].label).toBe('Approvals');
    expect(crumbs[0].label).not.toBe('Dashboard');
  });

  it('AC-W2-IA-002: /companies resolves to "Companies" via MODULES (not placeholder fallback)', () => {
    const crumbs = breadcrumbForPath('/companies');
    expect(crumbs).toHaveLength(1);
    expect(crumbs[0].label).toBe('Companies');
    // Must be in MODULES so ⌘K Navigate includes it.
    expect(MODULES.some((m) => m.path === '/companies')).toBe(true);
  });

  it('AC-W2-IA-002: /incidents resolves to "Incidents" via MODULES', () => {
    const crumbs = breadcrumbForPath('/incidents');
    expect(crumbs).toHaveLength(1);
    expect(crumbs[0].label).toBe('Incidents');
    expect(MODULES.some((m) => m.path === '/incidents')).toBe(true);
  });
});

// CW-4a: /incidents/:id is now a routable detail page — the breadcrumb drills
// [Incidents (link) > <record>] and the record name resolves from the cached list.
describe('breadcrumbForPath / recordLabelForPath — incident detail (CW-4a)', () => {
  it('CW-4a: /incidents/:id breadcrumb reads [Incidents > <record>]', () => {
    const crumbs = breadcrumbForPath('/incidents/i1', 'Near Miss');
    expect(crumbs).toHaveLength(2);
    expect(crumbs[0].label).toBe('Incidents');
    expect(crumbs[0].onClick).toBeTypeOf('function');
    expect(crumbs[1].label).toBe('Near Miss');
    expect(crumbs[1].onClick).toBeUndefined();
  });

  it('CW-4a: an unresolved incident keeps its parent until the record settles', () => {
    expect(breadcrumbForPath('/incidents/i1').map((part) => part.label)).toEqual(['Incidents']);
    expect(breadcrumbForPath('/incidents/i1', undefined, undefined, true)[1].label).toBe('Not found');
  });

  it('CW-4a: incidents MODULE carries a detail pattern so the drill resolves', () => {
    const incidents = MODULES.find((m) => m.path === '/incidents');
    expect(incidents?.detail).toEqual({ pattern: '/incidents/:incidentId', param: 'incidentId' });
  });

  it('CW-4a: recordLabelForPath resolves an incident title from the cached list', () => {
    const label = recordLabelForPath('/incidents/i1', {
      incidents: [{ id: 'i1', type: 'Near Miss' }],
    });
    expect(label).toBe('Near Miss');
  });

  it('CW-4a: recordLabelForPath returns undefined for an uncached incident id', () => {
    expect(recordLabelForPath('/incidents/zzz', { incidents: [{ id: 'i1', type: 'Near Miss' }] })).toBeUndefined();
  });
});

// CW-4b: /companies/:id and /contacts/:id are now routable detail pages (retiring the
// drawer-as-record) — the breadcrumb drills [Module (link) > <record>] and the record name
// resolves from the cached list.
describe('breadcrumbForPath / recordLabelForPath — company + contact detail (CW-4b)', () => {
  it('CW-4b: /companies/:id breadcrumb reads [Companies > <record>]', () => {
    const crumbs = breadcrumbForPath('/companies/co1', 'Cascade Port Authority');
    expect(crumbs).toHaveLength(2);
    expect(crumbs[0].label).toBe('Companies');
    expect(crumbs[0].onClick).toBeTypeOf('function');
    expect(crumbs[1].label).toBe('Cascade Port Authority');
    expect(crumbs[1].onClick).toBeUndefined();
  });

  it('CW-4b: /contacts/:id breadcrumb reads [Contacts > <record>]', () => {
    const crumbs = breadcrumbForPath('/contacts/ct1', 'Jane Doe');
    expect(crumbs).toHaveLength(2);
    expect(crumbs[0].label).toBe('Contacts');
    expect(crumbs[1].label).toBe('Jane Doe');
  });

  it('CW-4b: an unresolved company keeps its parent until the record settles', () => {
    expect(breadcrumbForPath('/companies/co1').map((part) => part.label)).toEqual(['Companies']);
    expect(breadcrumbForPath('/companies/co1', undefined, undefined, true)[1].label).toBe('Not found');
  });

  it('CW-4b: companies + contacts MODULES carry a detail pattern so the drill resolves', () => {
    expect(MODULES.find((m) => m.path === '/companies')?.detail).toEqual({
      pattern: '/companies/:companyId',
      param: 'companyId',
    });
    expect(MODULES.find((m) => m.path === '/contacts')?.detail).toEqual({
      pattern: '/contacts/:contactId',
      param: 'contactId',
    });
  });

  it('CW-4b: recordLabelForPath resolves a company name + a contact full_name from the cached lists', () => {
    expect(
      recordLabelForPath('/companies/co1', { companies: [{ id: 'co1', name: 'Cascade Port Authority' }] }),
    ).toBe('Cascade Port Authority');
    expect(
      recordLabelForPath('/contacts/ct1', { contacts: [{ id: 'ct1', full_name: 'Jane Doe' }] }),
    ).toBe('Jane Doe');
  });

  it('CW-4b: recordLabelForPath returns undefined for an uncached company/contact id', () => {
    expect(
      recordLabelForPath('/companies/zzz', { companies: [{ id: 'co1', name: 'Cascade Port Authority' }] }),
    ).toBeUndefined();
    expect(
      recordLabelForPath('/contacts/zzz', { contacts: [{ id: 'ct1', full_name: 'Jane Doe' }] }),
    ).toBeUndefined();
  });
});

describe('breadcrumbForPath — contextual list return', () => {
  it('FR-LRC-005: keeps canonical Projects ancestry while navigating to the validated list URL with restore state', () => {
    let target: string | ListReturnNavigation = '';
    const navigate = (next: string | ListReturnNavigation) => {
      target = next;
    };
    const contextualParent = listReturnNavigation(
      {
        [LIST_RETURN_CONTEXT_KEY]: createListReturnContext(
          'projects',
          '/projects?filter=Ongoing&q=harbor',
          88,
        ),
      },
      'projects',
    );
    const crumbs = breadcrumbForPath(
      '/projects/project-1',
      'Example project',
      navigate,
      true,
      contextualParent,
    );

    expect(crumbs[0].label).toBe('Projects');
    crumbs[0].onClick!();
    expect(target).toEqual({
      path: '/projects?filter=Ongoing&q=harbor',
      state: {
        pmoListScrollRestore: {
          list: 'projects',
          path: '/projects?filter=Ongoing&q=harbor',
          scrollTop: 88,
        },
      },
    });
    expect(crumbs[1]).toEqual({ label: 'Example project' });
  });

  it('AC-LRC-010: a missing return descriptor falls back to the bare module path', () => {
    let target: string | ListReturnNavigation = '';
    const navigate = (next: string | ListReturnNavigation) => {
      target = next;
    };
    const crumbs = breadcrumbForPath('/projects/project-1', 'Example project', navigate, true);
    crumbs[0].onClick!();
    expect(target).toBe('/projects');
  });

  it('AC-LRC-010: accepts only a resolver-minted descriptor as the contextual parent', () => {
    const crumbs = breadcrumbForPath(
      '/projects/project-1',
      'Example project',
      undefined,
      true,
      undefined,
      // @ts-expect-error a hand-built {path,state} is not a validated ListReturnNavigation.
      { path: '/projects?filter=Ongoing', state: {} },
    );
    expect(crumbs[0].label).toBe('Projects');
  });
});

// ── /views/:viewId breadcrumb and recordLabel (FR-VR-053, FR-VR-082) ─────────
import { vi } from 'vitest';

describe('AC-002 #1325 project breadcrumb identities', () => {
  const lists = {
    projects: [{ id: 'delivery-1', name: 'Contractual Delivery', short_name: 'Site North' }],
    opportunities: [{ id: 'pipeline-1', name: 'Contractual Pipeline', short_name: 'Tender West' }],
  };

  it('shows cached short names and resolves contractual titles for canonical and legacy detail paths', () => {
    expect(recordLabelForPath('/projects/delivery-1', lists)).toBe('Site North');
    expect(recordContractualNameForPath('/projects/delivery-1/budget', lists)).toBe('Contractual Delivery');
    expect(recordLabelForPath('/projects/pipeline-1', lists)).toBe('Tender West');
    expect(recordContractualNameForPath('/sales/pipeline-1', lists)).toBe('Contractual Pipeline');
  });

  it('falls back to the legal name and keeps cold details free of a foreign identity', () => {
    const noAlias = { projects: [{ id: 'plain', name: 'Contractual Only', short_name: '  ' }] };
    expect(recordLabelForPath('/projects/plain', noAlias)).toBe('Contractual Only');
    expect(recordContractualNameForPath('/projects/missing', noAlias)).toBeUndefined();
  });
});

describe('routeMatch — /views/:viewId (FR-VR-053, FR-VR-082)', () => {
  const navigate = vi.fn();

  it('recordLabelForPath resolves view name from userViews cache', () => {
    const label = recordLabelForPath('/views/v1', {
      userViews: [{ id: 'v1', name: 'Revenue View' }],
    });
    expect(label).toBe('Revenue View');
  });

  it('recordLabelForPath returns undefined when view not in cache', () => {
    const label = recordLabelForPath('/views/v1', { userViews: [] });
    expect(label).toBeUndefined();
  });

  it('breadcrumbForPath for /views/:viewId returns [My Views, <name>] linked to the /views index', () => {
    const crumbs = breadcrumbForPath('/views/v1', 'Revenue View', navigate);
    expect(crumbs).toHaveLength(2);
    expect(crumbs[0].label).toBe('My Views');
    // The parent crumb leads to the /views index (the shipped My Views list), not Dashboard.
    expect(crumbs[0].href).toBe('/views');
    expect(typeof crumbs[0].onClick).toBe('function');
    crumbs[0].onClick?.();
    expect(navigate).toHaveBeenCalledWith('/views');
    expect(crumbs[1].label).toBe('Revenue View');
  });

  it('breadcrumbForPath keeps the parent while the record is unresolved', () => {
    const crumbs = breadcrumbForPath('/views/v1', undefined, navigate, false);
    expect(crumbs.map((part) => part.label)).toEqual(['My Views']);
  });

  it('breadcrumbForPath shows Not found when resolved but absent', () => {
    const crumbs = breadcrumbForPath('/views/v1', undefined, navigate, true);
    expect(crumbs[1].label).toBe('Not found');
  });
});

describe('review 7: /erp-purchases breadcrumb', () => {
  it('reads Procurement (link) > ERPNext documents not in a purchase, never "Not found"', () => {
    const navigate = vi.fn();
    const parts = breadcrumbForPath('/erp-purchases', undefined, navigate);
    expect(parts.map((p) => p.label)).toEqual(['Procurement', 'ERPNext documents not in a purchase']);
    expect(parts[0]).toMatchObject({ href: '/procurement', i18nKey: 'shell.nav.procurement' });
    expect(parts[1].i18nKey).toBe('finance:erpLinks.orphansTitle');
    parts[0].onClick?.();
    expect(navigate).toHaveBeenCalledWith('/procurement');
  });

  it('maps /erp-purchases to the Procurement rail item', () => {
    expect(RAIL_PARENT_FOR_PATH['/erp-purchases']).toBe('/procurement');
  });
});


describe('breadcrumbForPath: Stock module (#1512 S3)', () => {
  it('/stock reads [Stock]', () => {
    const crumbs = breadcrumbForPath('/stock');
    expect(crumbs).toHaveLength(1);
    expect(crumbs[0].label).toBe('Stock');
  });
  it('/stock/documents/:id reads [Stock > <record>]', () => {
    const crumbs = breadcrumbForPath('/stock/documents/d1', 'ISS-1');
    expect(crumbs).toHaveLength(2);
    expect(crumbs[0].label).toBe('Stock');
    expect(crumbs[1].label).toBe('ISS-1');
  });
  it.each([['/stock/ledger', 'Ledger'], ['/stock/reorder', 'Reorder'], ['/stock/documents', 'Documents'], ['/stock/new/issue', 'Issue to project'], ['/stock/new/receive', 'Receive'], ['/stock/new/count', 'Stock count'], ['/stock/new/adjustment', 'Adjustment']])('%s reads [Stock > %s]', (p, label) => {
    const crumbs = breadcrumbForPath(p);
    expect(crumbs.map((c) => c.label)).toEqual(['Stock', label]);
  });
  it('/stock/setup is never "Not found" or "Dashboard"', () => {
    const labels = breadcrumbForPath('/stock/setup').map((c) => c.label);
    expect(labels).not.toContain('Not found');
    expect(labels).not.toContain('Dashboard');
  });
});

describe('#1519 equipment routes', () => {
  it('AC-EQU-017 the asset record returns to the Assets register, which has its own rail item', () => {
    expect(breadcrumbForPath('/equipment')).toEqual([{ label: 'Equipment', i18nKey: 'equipment:nav.equipment' }]);
    expect(breadcrumbForPath('/equipment/assets')).toEqual([
      { label: 'Equipment', i18nKey: 'equipment:nav.equipment', href: '/equipment', onClick: expect.any(Function) },
      { label: 'Assets', i18nKey: 'equipment:nav.assets' },
    ]);
    expect(breadcrumbForPath('/equipment/assets/a1', 'Loader 1')).toEqual([
      { label: 'Assets', i18nKey: 'equipment:nav.assets', href: '/equipment/assets', onClick: expect.any(Function) },
      { label: 'Loader 1' },
    ]);
    expect(recordLabelForPath('/equipment/assets/a1', { equipmentAssets: [{ id: 'a1', name: 'Loader 1' }] })).toBe('Loader 1');
    expect(railParentForPath('/equipment/assets')).toBe('/equipment/assets');
    expect(railParentForPath('/equipment/assets/a1')).toBe('/equipment/assets');
  });
});

describe('FR-IMP-074 site cash routes', () => {
  it('FR-IMP-074 /imprest and /imprest/:id map to the Site cash module with the project name as the record crumb', () => {
    expect(breadcrumbForPath('/imprest')).toEqual([{ label: 'Site cash', i18nKey: 'imprest:nav.siteCash' }]);
    expect(breadcrumbForPath('/imprest/f1', 'Site Alpha')).toEqual([
      { label: 'Site cash', i18nKey: 'imprest:nav.siteCash', href: '/imprest', onClick: expect.any(Function) },
      { label: 'Site Alpha' },
    ]);
    expect(recordLabelForPath('/imprest/f1', { imprestFloats: [{ id: 'f1', name: 'Site Alpha' }] })).toBe('Site Alpha');
    expect(MODULES.find((m) => m.path === '/imprest')?.icon).toBe('site-cash');
  });
});

describe('#3093 safety day breadcrumb names the record', () => {
  it('reads Projects > project > work order number > Safety day once the day is cached', () => {
    const parts = breadcrumbForPath('/safety-days/sd1', undefined, undefined, true, undefined, '', { id: 'p1', name: 'Harbour' }, { id: 'wo1', label: 'WO-0007' });
    expect(parts.map((p) => p.label)).toEqual(['Projects', 'Harbour', 'WO-0007', 'Safety day']);
    expect(parts[2].href).toBe('/work-orders/wo1');
    expect(parts[3].i18nKey).toBe('safety:form.title');
  });
  it('never reads "Not found" while the day is still loading', () => {
    const parts = breadcrumbForPath('/safety-days/sd1');
    expect(parts.at(-1)?.label).toBe('Safety day');
  });
  it('reads "Not found" only when the day is resolved and absent', () => {
    const parts = breadcrumbForPath('/safety-days/sd1', undefined, undefined, true);
    expect(parts.at(-1)?.i18nKey).toBe('shell.breadcrumb.recordNotFound');
  });
});

describe('#3281 task page breadcrumb trail', () => {
  it('a work order that does not exist reads Work orders > Not found, not Projects > Not found', () => {
    const parts = breadcrumbForPath('/work-orders/missing', undefined, undefined, true);
    expect(parts.map((part) => part.href ?? part.label)).toEqual(['/work-orders', 'Not found']);
  });

  it('reads Projects > project > SPK > Tasks > task when the task has an SPK, with Tasks linking to /work-orders/:id/tasks', () => {
    const navigate = vi.fn();
    const parts = breadcrumbForPath(
      '/tasks/t1',
      'Inspect manifold',
      navigate,
      true,
      undefined,
      '',
      { id: 'p1', name: 'Harbour' },
      undefined,
      {
        projectId: 'p1',
        workOrderId: 'wo1',
        workOrder: { id: 'wo1', label: 'WO-0007' },
      },
    );
    expect(parts.map((p) => p.label)).toEqual(['Projects', 'Harbour', 'WO-0007', 'Tasks', 'Inspect manifold']);
    expect(parts[0].href).toBe('/projects');
    expect(parts[1].href).toBe('/projects/p1');
    expect(parts[2].href).toBe('/work-orders/wo1');
    expect(parts[3].href).toBe('/work-orders/wo1/tasks');
    parts[3].onClick?.();
    expect(navigate).toHaveBeenCalledWith('/work-orders/wo1/tasks');
    expect(parts[4]).toEqual({ label: 'Inspect manifold' });
  });

  it('reads Projects > project > Tasks > task when the task has no SPK, with Tasks linking to /projects/:id/tasks', () => {
    const parts = breadcrumbForPath(
      '/tasks/t1',
      'Inspect manifold',
      undefined,
      true,
      undefined,
      '',
      { id: 'p1', name: 'Harbour' },
      undefined,
      { projectId: 'p1', workOrderId: null },
    );
    expect(parts.map((p) => p.label)).toEqual(['Projects', 'Harbour', 'Tasks', 'Inspect manifold']);
    expect(parts[2].href).toBe('/projects/p1/tasks');
  });

  it('reads Meetings > meeting > task for a project-less meeting task and My Tasks > task for a standalone task', () => {
    const meetingParts = breadcrumbForPath(
      '/tasks/t2',
      'Send minutes',
      undefined,
      true,
      undefined,
      '',
      undefined,
      undefined,
      { projectId: null, meetingId: 'm1', meeting: { id: 'm1', title: 'Weekly Sync' } },
    );
    expect(meetingParts.map((p) => p.label)).toEqual(['Meetings', 'Weekly Sync', 'Send minutes']);
    expect(meetingParts[1].href).toBe('/meetings/m1');

    const standaloneParts = breadcrumbForPath(
      '/tasks/t3',
      'Follow up',
      undefined,
      true,
      undefined,
      '',
      undefined,
      undefined,
      { projectId: null, meetingId: null },
    );
    expect(standaloneParts.map((p) => p.label)).toEqual(['My Tasks', 'Follow up']);
    expect(standaloneParts[0].href).toBe('/my-tasks');
  });

  it('keeps the parent while unresolved and shows Not found when absent', () => {
    const loading = breadcrumbForPath('/tasks/t1');
    expect(loading.map((part) => part.label)).toEqual(['My Tasks']);
    const missing = breadcrumbForPath('/tasks/t1', undefined, undefined, true);
    expect(missing.at(-1)?.i18nKey).toBe('shell.breadcrumb.recordNotFound');
  });
});
