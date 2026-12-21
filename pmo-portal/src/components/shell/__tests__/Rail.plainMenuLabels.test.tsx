import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import i18next, { type i18n as I18nInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AuthContext, type AuthContextValue } from '@/src/auth/AuthContext';
import { orgTermsPlugin } from '@/src/lib/i18n';
import { rowsToOrgTerms, setOrgTerms, SHIPPED_FORMS } from '@/src/lib/i18n/orgTerms';
import { NAV_REGISTRY } from '../navRegistry';

const state = vi.hoisted(() => ({
  role: 'Project Manager',
}));

vi.mock('@/src/hooks/useWaitingForYou', () => ({ useApprovalsEntryOffered: () => false }));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({
    effectiveRole: state.role,
    realRole: state.role,
    canImpersonate: false,
    viewAs: vi.fn(),
  }),
}));
vi.mock('@/src/hooks/useUserViews', () => ({
  useUserViews: () => ({ data: [], isPending: false, isError: false }),
}));
vi.mock('@/src/hooks/useOrgFeatures', () => ({
  useOrgFeatures: () => ({
    data: {
      incidents: true,
      crm: true,
      procurement: true,
      timesheets: true,
      import_export: true,
      agent_assistant: false,
      user_views: false,
      imprest: true,
      stock: true,
      sales_pipeline: true,
    },
    isPending: false,
    isError: false,
  }),
}));
vi.mock('@/src/auth/useIsOperator', () => ({ useIsOperator: () => false }));

import { Rail } from '../Rail';
import { RailDrawerContext } from '../railDrawerContext';

const NAMESPACES = [
  'common',
  'commonPages',
  'ui',
  'materialRequests',
  'imprest',
  'expenseClaims',
  'financeHub',
  'finance',
  'equipment',
  'siteReport',
  'administration',
  'crews',
  'safety',
  'journals',
] as const;

function loadCatalogue(locale: 'en' | 'id', namespace: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(process.cwd(), `public/locales/${locale}/${namespace}.json`), 'utf8')) as Record<string, unknown>;
}

function createTerminologyI18n(lng: 'en' | 'id'): I18nInstance {
  const resources = {
    en: Object.fromEntries(NAMESPACES.map((ns) => [ns, loadCatalogue('en', ns)])),
    id: Object.fromEntries(NAMESPACES.map((ns) => [ns, loadCatalogue('id', ns)])),
  };
  const instance = i18next.createInstance();
  void instance
    .use(orgTermsPlugin)
    .use(initReactI18next)
    .init({
      lng,
      fallbackLng: false,
      defaultNS: 'common',
      fallbackNS: ['common', 'commonPages'],
      ns: [...NAMESPACES],
      resources,
      initImmediate: false,
      interpolation: { escapeValue: false },
    });
  return instance;
}

function renderRail(role: string, i18n: I18nInstance, initialEntry = '/') {
  state.role = role;
  const auth = { currentUser: { id: 'u1', org_id: 'org-1', role, built_in_role: null } } as unknown as AuthContextValue;
  return render(
    <I18nextProvider i18n={i18n}>
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={[initialEntry]}>
          <RailDrawerContext.Provider value>
            <Rail />
          </RailDrawerContext.Provider>
        </MemoryRouter>
      </AuthContext.Provider>
    </I18nextProvider>,
  );
}

afterEach(() => {
  setOrgTerms({});
});

describe('Story 12.5 — Plain Indonesian menu labels and org_terminology override resolution', () => {
  it('E12-REQ-15 / E12-REQ-16: shipped Indonesian menu shows Permintaan material, Kas lapangan and Biaya with no MRO or CA abbreviations', () => {
    const idI18n = createTerminologyI18n('id');
    renderRail('Project Manager', idI18n);

    expect(screen.getByRole('link', { name: 'Permintaan material' })).toHaveAttribute('href', '/material-requests');
    expect(screen.getByRole('link', { name: 'Kas lapangan' })).toHaveAttribute('href', '/imprest');
    expect(screen.getByRole('link', { name: 'Biaya' })).toHaveAttribute('href', '/expenses');

    expect(screen.queryByRole('link', { name: /MRO/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /CA \(cash advance\)/i })).not.toBeInTheDocument();
  });

  it.each([
    ['/material-requests', 'Permintaan material'],
    ['/imprest', 'Kas lapangan'],
    ['/expenses', 'Biaya'],
  ] as const)('marks only %s active while the other approved menu links keep their own destinations', (path, activeLabel) => {
    const idI18n = createTerminologyI18n('id');
    renderRail('Project Manager', idI18n, path);

    const approved = [
      { href: '/material-requests', label: 'Permintaan material' },
      { href: '/imprest', label: 'Kas lapangan' },
      { href: '/expenses', label: 'Biaya' },
    ];
    for (const { href, label } of approved) {
      const link = screen.getByRole('link', { name: label });
      expect(link).toHaveAttribute('href', href);
      if (label === activeLabel) expect(link).toHaveAttribute('aria-current', 'page');
      else expect(link).not.toHaveAttribute('aria-current');
    }
  });

  it('keeps employee cash advance wording distinct on /expenses while /imprest keeps site cash meaning', () => {
    const idI18n = createTerminologyI18n('id');
    const enI18n = createTerminologyI18n('en');

    // Distinct registry entries and destinations.
    expect(NAV_REGISTRY.find((entry) => entry.path === '/material-requests')?.labelKey).toBe('materialRequests:nav.materialRequests');
    expect(NAV_REGISTRY.find((entry) => entry.path === '/imprest')?.labelKey).toBe('imprest:nav.siteCash');
    expect(NAV_REGISTRY.find((entry) => entry.path === '/expenses')?.labelKey).toBe('shell.nav.expenses');

    // Distinct Indonesian wording: employee advances live under /expenses ("Biaya"), site floats under /imprest ("Kas lapangan").
    expect(idI18n.t('imprest:nav.siteCash')).toBe('Kas lapangan');
    expect(idI18n.t('imprest:list.title')).toBe('Kas lapangan');
    expect(idI18n.t('common:shell.nav.expenses')).toBe('Biaya');
    expect(idI18n.t('expenseClaims:list.views.advances')).toBe('Uang muka karyawan');
    expect(idI18n.t('expenseClaims:actions.requestAdvance')).toBe('Ajukan uang muka karyawan');
    expect(idI18n.t('expenseClaims:kind.advance')).toBe('Uang muka karyawan');

    // Shipped terminology registry holds plain Indonesian forms, never MRO or CA (cash advance).
    expect(SHIPPED_FORMS.id.materialRequest.singular).toEqual(['permintaan material']);
    expect(SHIPPED_FORMS.id.imprest.singular).toEqual(['kas lapangan']);

    // English parity remains intact.
    expect(enI18n.t('materialRequests:nav.materialRequests')).toBe('Material requests');
    expect(enI18n.t('imprest:nav.siteCash')).toBe('Site cash');
    expect(enI18n.t('common:shell.nav.expenses')).toBe('Expenses');
    expect(enI18n.t('expenseClaims:list.views.advances')).toBe('Advances');
    expect(enI18n.t('expenseClaims:actions.requestAdvance')).toBe('Request advance');
    expect(enI18n.t('expenseClaims:kind.advance')).toBe('Cash advance');
  });

  it('E12-REQ-16: org_terminology overrides rewrite /material-requests and /imprest without touching /expenses or employee advances, and clearing restores plain defaults', () => {
    setOrgTerms(rowsToOrgTerms([
      { term_key: 'materialRequest', locale: 'id', singular: 'MRO', plural: 'MRO' },
      { term_key: 'imprest', locale: 'id', singular: 'CA (cash advance)', plural: 'CA (cash advance)' },
    ]));
    const overriddenI18n = createTerminologyI18n('id');
    const { unmount } = renderRail('Project Manager', overriddenI18n);

    expect(screen.getByRole('link', { name: 'MRO' })).toHaveAttribute('href', '/material-requests');
    expect(screen.getByRole('link', { name: 'CA (cash advance)' })).toHaveAttribute('href', '/imprest');
    expect(screen.getByRole('link', { name: 'Biaya' })).toHaveAttribute('href', '/expenses');
    expect(overriddenI18n.t('expenseClaims:kind.advance')).toBe('Uang muka karyawan');
    unmount();

    // Clearing the org_terminology rows restores the plain Indonesian defaults.
    setOrgTerms({});
    const defaultI18n = createTerminologyI18n('id');
    renderRail('Project Manager', defaultI18n);
    expect(screen.getByRole('link', { name: 'Permintaan material' })).toHaveAttribute('href', '/material-requests');
    expect(screen.getByRole('link', { name: 'Kas lapangan' })).toHaveAttribute('href', '/imprest');
    expect(screen.getByRole('link', { name: 'Biaya' })).toHaveAttribute('href', '/expenses');
  });

  it('E12-REQ-16: explicit English org_terminology overrides take precedence on menu labels and clearing restores English defaults', () => {
    setOrgTerms(rowsToOrgTerms([
      { term_key: 'materialRequest', locale: 'en', singular: 'MRO', plural: 'MRO' },
      { term_key: 'imprest', locale: 'en', singular: 'CA (cash advance)', plural: 'CA (cash advance)' },
    ]));
    const overriddenI18n = createTerminologyI18n('en');
    const { unmount } = renderRail('Project Manager', overriddenI18n);

    expect(screen.getByRole('link', { name: 'MRO' })).toHaveAttribute('href', '/material-requests');
    expect(screen.getByRole('link', { name: 'CA (cash advance)' })).toHaveAttribute('href', '/imprest');
    expect(screen.getByRole('link', { name: 'Expenses' })).toHaveAttribute('href', '/expenses');
    expect(screen.queryByRole('link', { name: /Material requests|Site cash/ })).not.toBeInTheDocument();
    expect(overriddenI18n.t('expenseClaims:list.views.advances')).toBe('Advances');
    expect(overriddenI18n.t('expenseClaims:actions.requestAdvance')).toBe('Request advance');
    expect(overriddenI18n.t('expenseClaims:kind.advance')).toBe('Cash advance');
    unmount();

    setOrgTerms({});
    const defaultI18n = createTerminologyI18n('en');
    renderRail('Project Manager', defaultI18n);
    expect(screen.getByRole('link', { name: 'Material requests' })).toHaveAttribute('href', '/material-requests');
    expect(screen.getByRole('link', { name: 'Site cash' })).toHaveAttribute('href', '/imprest');
    expect(screen.getByRole('link', { name: 'Expenses' })).toHaveAttribute('href', '/expenses');
  });

  it('E12-REQ-16: distinct singular and plural English overrides follow the shipped menu wording number while Indonesian overrides still apply', () => {
    setOrgTerms(rowsToOrgTerms([
      { term_key: 'materialRequest', locale: 'en', singular: 'Material order', plural: 'Material orders' },
      { term_key: 'materialRequest', locale: 'id', singular: 'Pesanan material', plural: 'Pesanan material' },
      { term_key: 'imprest', locale: 'en', singular: 'Field float', plural: 'Field floats' },
      { term_key: 'imprest', locale: 'id', singular: 'Dana lapangan', plural: 'Dana lapangan' },
    ]));
    const enI18n = createTerminologyI18n('en');
    const enView = renderRail('Project Manager', enI18n);

    // "Material requests" is plural, so the English menu takes the plural override.
    expect(screen.getByRole('link', { name: 'Material orders' })).toHaveAttribute('href', '/material-requests');
    expect(screen.queryByRole('link', { name: 'Material order' })).not.toBeInTheDocument();
    // "Site cash" is both singular and plural in the registry, so the singular override wins.
    expect(screen.getByRole('link', { name: 'Field float' })).toHaveAttribute('href', '/imprest');
    expect(screen.queryByRole('link', { name: 'Field floats' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Expenses' })).toHaveAttribute('href', '/expenses');
    enView.unmount();

    const idI18n = createTerminologyI18n('id');
    renderRail('Project Manager', idI18n);
    expect(screen.getByRole('link', { name: 'Pesanan material' })).toHaveAttribute('href', '/material-requests');
    expect(screen.getByRole('link', { name: 'Dana lapangan' })).toHaveAttribute('href', '/imprest');
    expect(screen.getByRole('link', { name: 'Biaya' })).toHaveAttribute('href', '/expenses');
  });

  it('preserves English menu labels and the restricted Engineer gate on /imprest', () => {
    const enI18n = createTerminologyI18n('en');
    const { unmount } = renderRail('Project Manager', enI18n);
    expect(screen.getByRole('link', { name: 'Material requests' })).toHaveAttribute('href', '/material-requests');
    expect(screen.getByRole('link', { name: 'Site cash' })).toHaveAttribute('href', '/imprest');
    expect(screen.getByRole('link', { name: 'Expenses' })).toHaveAttribute('href', '/expenses');
    unmount();

    // Restricted role (Engineer) keeps /material-requests and /expenses, and still cannot see /imprest even with overrides set.
    setOrgTerms(rowsToOrgTerms([
      { term_key: 'imprest', locale: 'id', singular: 'CA (cash advance)', plural: 'CA (cash advance)' },
    ]));
    const idI18n = createTerminologyI18n('id');
    const engineerView = renderRail('Engineer', idI18n);
    expect(screen.getByRole('link', { name: 'Permintaan material' })).toHaveAttribute('href', '/material-requests');
    expect(screen.getByRole('link', { name: 'Biaya' })).toHaveAttribute('href', '/expenses');
    expect(screen.queryByRole('link', { name: /Kas lapangan|CA \(cash advance\)/i })).not.toBeInTheDocument();
    engineerView.unmount();

    const enEngineerI18n = createTerminologyI18n('en');
    renderRail('Engineer', enEngineerI18n);
    expect(screen.getByRole('link', { name: 'Material requests' })).toHaveAttribute('href', '/material-requests');
    expect(screen.getByRole('link', { name: 'Expenses' })).toHaveAttribute('href', '/expenses');
    expect(screen.queryByRole('link', { name: /Site cash|CA \(cash advance\)/i })).not.toBeInTheDocument();
  });
});
