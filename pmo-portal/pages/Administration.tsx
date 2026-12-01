import { SettingsSaveProvider, SettingsSaveAction } from '@/src/components/admin/SettingsSave';
import React, { Suspense, useContext, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { useIsDesktop } from '@/src/components/ui/useIsDesktop';
import { AuthContext } from '@/src/auth/AuthContext';
import { usePermission } from '@/src/auth/usePermission';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useOperatorMembership } from '@/src/auth/useIsOperator';
import { cn } from '@/src/components/ui/cn';
import { GateNotice, ListState, PageHeader } from '@/src/components/ui';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { lazyWithPreload, type PreloadableLazy } from '@/src/lib/lazyWithPreload';
import { AccountingHelp } from './admin/AccountingHelp';
import { buildSectionLabels, type AdministrationSection } from './admin/sectionLabels';
import { SETTINGS_GROUPS, settingsGroupLabel } from './admin/settingsGroups';
import type { PanelProps } from './admin/panels/types';

export type { AdministrationSection } from './admin/sectionLabels';

/** Canonical section order (Task 4/6): the four organization destinations, then the Operator-only pair. */
const ORGANIZATION_SECTIONS: AdministrationSection[] = ['users', 'people', 'document-types', 'integrations', 'modules', 'accounting', 'projects', 'plan', 'credits', 'terminology', 'document-categories', 'exchange-rates'];
const OPERATOR_SECTIONS: AdministrationSection[] = ['usage', 'features'];
/** #1271: Finance's second destination, beside Exchange rates. Admin/Executive reach cost attribution inside Accounting setup, so it is not in their nav. */
const FINANCE_SECTIONS: AdministrationSection[] = ['people', 'document-types', 'exchange-rates', 'cost-attribution'];
const ALL_SECTIONS: AdministrationSection[] = [...ORGANIZATION_SECTIONS, 'clearance', 'cost-attribution', 'scheduled-reports', ...OPERATOR_SECTIONS];

/** The sections grouped by the job they serve, in the order the side navigation lists them (#1126). */
type NavGroup = 'access' | 'setup' | 'connections' | 'plan';
const NAV_GROUPS: ReadonlyArray<{ id: NavGroup; sections: ReadonlyArray<AdministrationSection> }> = [
  { id: 'access', sections: ['users', 'people', 'document-types', 'clearance'] },
  { id: 'setup', sections: ['modules', 'accounting', 'projects', 'terminology', 'document-categories', 'exchange-rates', 'cost-attribution'] },
  { id: 'connections', sections: ['integrations', 'scheduled-reports'] },
  { id: 'plan', sections: ['plan', 'credits'] },
];

const navGroupLabel = (t: TFunction, id: NavGroup): string => {
  switch (id) {
    case 'access': return t('administration:adminShell.navGroups.access', 'People and access');
    case 'setup': return t('administration:adminShell.navGroups.setup', 'Setup');
    case 'connections': return t('administration:adminShell.navGroups.connections', 'Connections');
    case 'plan': return t('administration:adminShell.navGroups.plan', 'Plan');
  }
};

function administrationSectionForPath(pathname: string): AdministrationSection | undefined {
  const prefix = '/administration/';
  if (!pathname.startsWith(prefix)) return undefined;
  const section = pathname.slice(prefix.length);
  if (section.includes('/')) return undefined;
  return ALL_SECTIONS.some((id) => id === section) ? (section as AdministrationSection) : undefined;
}

const isOperatorSection = (section: AdministrationSection): boolean =>
  section === 'usage' || section === 'features';

/**
 * One chunk per section (#3243). The shell used to import every section's settings components, so a
 * cold open of Accounting setup fetched 169 JS chunks — the Users directory, People, crews, projects,
 * work orders, journals, Odoo and the chart library — for a screen that shows none of them. Opening a
 * section now downloads only that section's panel.
 */
const PANELS: Record<AdministrationSection, PreloadableLazy<React.ComponentType<PanelProps>>> = {
  users: lazyWithPreload(() => import('./admin/panels/Users')),
  people: lazyWithPreload(() => import('./admin/panels/People')),
  'document-types': lazyWithPreload(() => import('./admin/panels/DocumentTypes')),
  clearance: lazyWithPreload(() => import('./admin/panels/Clearance')),
  integrations: lazyWithPreload(() => import('./admin/panels/Integrations')),
  modules: lazyWithPreload(() => import('./admin/panels/Modules')),
  accounting: lazyWithPreload(() => import('./admin/panels/Accounting')),
  projects: lazyWithPreload(() => import('./admin/panels/Projects')),
  plan: lazyWithPreload(() => import('./admin/panels/Plan')),
  credits: lazyWithPreload(() => import('./admin/panels/Credits')),
  'exchange-rates': lazyWithPreload(() => import('./admin/panels/ExchangeRates')),
  terminology: lazyWithPreload(() => import('./admin/panels/Terminology')),
  'document-categories': lazyWithPreload(() => import('./admin/panels/DocumentCategories')),
  'cost-attribution': lazyWithPreload(() => import('./admin/panels/CostAttribution')),
  'scheduled-reports': lazyWithPreload(() => import('./admin/panels/ScheduledReports')),
  usage: lazyWithPreload(() => import('./admin/panels/Usage')),
  features: lazyWithPreload(() => import('./admin/panels/Features')),
};

const AdministrationHeader: React.FC<{ section?: AdministrationSection; title?: string }> = ({ section, title }) => {
  const { t } = useTranslation();
  return (
    <PageHeader
      title={title ?? t('admin.nav.title', 'Administration')}
      action={<div className="flex flex-wrap items-center gap-2"><div id="administration-page-actions" className="flex gap-2" /><SettingsSaveAction /></div>}
      help={section === 'accounting' ? <AccountingHelp /> : undefined}
      helpSubject={t('admin.nav.accounting', 'Accounting setup')}
    />
  );
};

const AdministrationNavigation: React.FC<{
  section: AdministrationSection;
  sections: AdministrationSection[];
  isOperator: boolean;
  label: (id: AdministrationSection) => string;
  /** The All settings page (#2746) is its own route, listed after the sections for an org Admin. */
  showAllSettings?: boolean;
}> = ({ section, sections, isOperator, label, showAllSettings }) => {
  const { t } = useTranslation();
  const listed = [...ORGANIZATION_SECTIONS, 'clearance' as const, 'cost-attribution' as const, 'scheduled-reports' as const].filter((id) => sections.includes(id));
  const operatorListed = isOperator ? OPERATOR_SECTIONS : [];
  // Below the side-navigation width (768px) every section sits in one picker.
  const narrow = !useIsDesktop();
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = navRef.current; const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (nav && active) nav.scrollTop = Math.max(0, active.offsetTop - nav.clientHeight / 2);
  }, [section, narrow]);
  const navigate = useNavigate();
  const ariaLabel = t('admin.nav.ariaLabel', 'Administration sections');

  if (narrow) {
    // A phone shows every section in one control instead of a strip that scrolls out of sight.
    return (
      <nav aria-label={ariaLabel} className="mb-4 min-w-0">
        <label htmlFor="administration-section-picker" className="mb-1 block text-control font-medium text-muted-foreground">{ariaLabel}</label>
        <select id="administration-section-picker"
          aria-label={ariaLabel}
          value={section}
          onChange={(event) => navigate(`/administration/${event.target.value}`)}
          className="h-11 w-full rounded-md border border-input bg-card px-3 text-[16px] font-semibold"
        >
          {[...listed, ...operatorListed].map((id) => (
            <option key={id} value={id}>{label(id)}</option>
          ))}
          {showAllSettings && <option value="all-settings">{t('allSettings.title', 'All settings')}</option>}
        </select>
      </nav>
    );
  }

  // Wider screens: one list down the side, grouped by the job each section serves; the open section lists its own
  // setting groups under it, so a setting is found by what it does without scrolling a long page (#1126).
  const groups = NAV_GROUPS
    .map((g) => ({ id: g.id, items: g.sections.filter((id) => listed.includes(id)) }))
    .filter((g) => g.items.length > 0);
  const ungrouped = listed.filter((id) => !NAV_GROUPS.some((g) => g.sections.includes(id)));
  const subGroups = SETTINGS_GROUPS[section] ?? [];
  const groupHeading = 'px-3 pb-1 text-control font-medium text-muted-foreground';
  const item = (id: AdministrationSection) => (
    <li key={id}>
      <Link to={`/administration/${id}`} aria-current={section === id ? 'page' : undefined} className={sideLinkClass(section === id)}>
        {label(id)}
      </Link>
      {section === id && subGroups.length > 0 && (
        <ul className="mb-1 mt-0.5 space-y-0.5 border-l border-border pl-2 ml-3">
          {subGroups.map((g) => (
            <li key={g}>
              <a href={`#${g}`} className="flex min-h-8 items-center rounded-md px-2 text-control text-muted-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                {settingsGroupLabel(t, g)}
              </a>
            </li>
          ))}
        </ul>
      )}
    </li>
  );

  return (
    <nav aria-label={ariaLabel} ref={navRef} className="relative mb-4 min-w-0 md:mb-0 md:sticky md:top-0 md:self-start md:max-h-[calc(100dvh-8rem)] md:overflow-y-auto md:overscroll-contain">
      {groups.map((g) => (
        <div key={g.id} className="mt-5 first:mt-0">
          <p className={groupHeading}>{navGroupLabel(t, g.id)}</p>
          <ul className="space-y-0.5">{g.items.map(item)}</ul>
        </div>
      ))}
      {ungrouped.length > 0 && <ul className="mt-2 space-y-0.5">{ungrouped.map(item)}</ul>}
      {showAllSettings && (
        <ul className="mt-3 border-t border-border pt-3">
          <li><Link to="/administration/all-settings" className={sideLinkClass(false)}>{t('allSettings.title', 'All settings')}</Link></li>
        </ul>
      )}
      {operatorListed.length > 0 && (
        <div className="mt-5">
          <p className={groupHeading}>{t('admin.nav.platform', 'Platform')}</p>
          <ul className="space-y-0.5">{operatorListed.map(item)}</ul>
        </div>
      )}
    </nav>
  );
};

/** Side-navigation link: 32px row on desktop, the open section on the selected surface. */
const sideLinkClass = (active: boolean) =>
  cn(
    'touch-target flex min-h-8 min-w-0 items-center rounded-md px-3 py-1 text-control leading-tight transition-colors',
    'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
    active ? 'bg-secondary font-semibold text-nav-active-text' : 'text-foreground hover:bg-accent hover:text-accent-foreground',
  );

/** The frame every Administration section shares: the side navigation beside the section's content (#1126). */
const AdministrationFrame: React.FC<{ nav: React.ReactNode; children: React.ReactNode }> = ({ nav, children }) => {
  const { t } = useTranslation();
  const section = administrationSectionForPath(useLocation().pathname);
  const title = section ? buildSectionLabels(t)[section] : undefined;
  const content = <div className="min-w-0"><AdministrationHeader section={section} title={title} />{children}</div>;
  return !nav ? content : <div className="min-w-0 md:grid md:grid-cols-[11rem_minmax(0,1fr)] md:gap-6">{nav}{content}</div>;
};

const OperatorMembershipPending: React.FC = () => {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-start gap-2.5 rounded-lg border border-border bg-secondary/35 px-3.5 py-3 text-control text-muted-foreground"
    >
      <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-mark-neutral" />
      <span>{t('admin.access.checking', 'Checking your Administration access…')}</span>
    </div>
  );
};

/** The open section's own panel, in its own chunk; the skeleton holds the shell's shape while it arrives. */
const SectionPanel: React.FC<{ section: AdministrationSection; label: (id: AdministrationSection) => string; isOperator: boolean; orgId: string }> =
  ({ section, label, isOperator, orgId }) => {
    const Panel = PANELS[section];
    return (
      <Suspense fallback={<ListState variant="loading" rows={8} />}>
        <Panel label={label} isOperator={isOperator} orgId={orgId} />
      </Suspense>
    );
  };

const Administration: React.FC = () => {
  const { t } = useTranslation();
  const { pathname, hash } = useLocation();
  const may = usePermission();
  const { currentUser } = useAuth();
  const { realRole, effectiveRole } = useEffectiveRole();
  const operatorMembership = useOperatorMembership();
  const section = administrationSectionForPath(pathname);
  const isAdminViewer = may('view', 'user');
  const canFx = may('view', 'fxRate');
  const canManageCostAttribution = may('manage', 'costAttribution');
  const canManageDocumentCategories = may('manage', 'documentCategory');
  const canViewCostAttribution = isAdminViewer || canManageCostAttribution;
  const isFinance = realRole === 'Finance';
  const isOperator = operatorMembership.isOperator;
  const operatorRoute = section !== undefined && isOperatorSection(section);
  const fxRoute = section === 'exchange-rates';
  const costAttributionRoute = section === 'cost-attribution';
  const canViewPeople = may('view', 'person');
  const peopleRoute = (section === 'people' || section === 'document-types') && canViewPeople;
  // #2707: the Clearance section exists only while the organisation setting is on (default off: Administration is unchanged).
  const clearanceEnabled = useOrgSwitch('clearance').data === true;
  const clearanceRoute = section === 'clearance' && may('view', 'personClearance');
  const showClearance = clearanceEnabled && may('view', 'personClearance');
  const authCtx = useContext(AuthContext);
  const builtInRoleKey = currentUser?.built_in_role ?? authCtx?.currentUser?.built_in_role ?? null;
  const viewOnly = realRole !== effectiveRole;
  const pcmScheduledReportsEnabled = useOrgSwitch(
    'pcmScheduledReports',
    builtInRoleKey === 'project_control_manager' && !viewOnly,
  ).data === true;
  const canManageScheduledReports = may('manage', 'scheduledReport', {
    record: {
      viewOnly,
      pcm_scheduled_reports_enabled: pcmScheduledReportsEnabled,
    },
  });
  const scheduledReportsRoute = section === 'scheduled-reports' && canManageScheduledReports;
  const canEnterAdministration = isAdminViewer || isOperator || peopleRoute || clearanceRoute || scheduledReportsRoute || (fxRoute && isFinance && canFx) || (costAttributionRoute && isFinance && canManageCostAttribution);
  const needsOperatorCheck = operatorRoute || (!isAdminViewer && !isFinance && !peopleRoute && !clearanceRoute && !scheduledReportsRoute);
  const navigationSections: AdministrationSection[] = !isAdminViewer && !isFinance && !isOperator
    ? ['people', 'document-types', ...(showClearance ? ['clearance' as const] : []), ...(canManageScheduledReports ? ['scheduled-reports' as const] : [])]
    : isFinance
    ? [...FINANCE_SECTIONS.filter((id) => (id !== 'cost-attribution' || canManageCostAttribution) && (id !== 'document-types' || canViewPeople)), ...(showClearance ? ['clearance' as const] : [])]
    : [
      ...ORGANIZATION_SECTIONS.filter((id) => id !== 'exchange-rates' || canFx)
        // "Your plan" is the org Admin's read-only page (FR-PLN-014); an Operator reaches it too.
        .filter((id) => id !== 'plan' || isAdminViewer || isOperator)
        // #2579: document categories are an Admin-only page; the nav entry is not rendered for anyone else.
        .filter((id) => id !== 'document-categories' || canManageDocumentCategories),
      ...(showClearance ? ['clearance' as const] : []),
      ...(canViewCostAttribution ? ['cost-attribution' as const] : []),
      ...(canManageScheduledReports ? ['scheduled-reports' as const] : []),
    ];
  const sectionLabels = buildSectionLabels(t);
  const label = (id: AdministrationSection) => sectionLabels[id];

  useEffect(() => {
    if (!hash) return;
    const targetId = decodeURIComponent(hash.slice(1));
    // The section's panel is its own chunk (#3243), so the element a deep link names may not be in the
    // DOM on the first frame: keep looking for it for a moment instead of giving up after one frame.
    const deadline = performance.now() + 4000;
    let frame = 0;
    const aim = () => {
      const target = document.getElementById(targetId);
      if (target) {
        target.focus({ preventScroll: true });
        target.scrollIntoView?.({ block: 'start' });
        return;
      }
      if (performance.now() < deadline) frame = window.requestAnimationFrame(aim);
    };
    frame = window.requestAnimationFrame(aim);
    return () => window.cancelAnimationFrame(frame);
  }, [hash, pathname]);

  if (hash === '#org-project-number-pattern' && pathname === '/administration/accounting') {
    return <Navigate to="/administration/projects#org-project-number-pattern" replace />;
  }

  // The bare `/administration` entry redirect lives ONLY in the route table (App's
  // AdministrationEntryRedirect) — a section-less render here is otherwise unreachable, so it
  // falls through to the same destination logic below without a competing redirect copy.
  if (!section) {
    return <Navigate to={isFinance ? '/administration/exchange-rates' : '/administration/users'} replace />;
  }

  return (
    <SettingsSaveProvider key={section}><div className="min-w-0">
      {((operatorMembership.isPending && needsOperatorCheck) || !canEnterAdministration) && <AdministrationHeader section={section} title={label(section)} />}

      {operatorMembership.isPending && needsOperatorCheck ? (
        <OperatorMembershipPending />
      ) : operatorMembership.isError && needsOperatorCheck ? (
        <AdministrationFrame nav={isAdminViewer && <AdministrationNavigation section={section} sections={navigationSections} isOperator={false} label={label} />}>
          <ListState
            variant="error"
            title={t('admin.access.verifyError', 'Could not verify access')}
            sub={t('admin.access.verifyErrorSub', 'Try again to open Administration controls.')}
            onRetry={operatorMembership.retry}
          />
        </AdministrationFrame>
      ) : !canEnterAdministration ? (
        <GateNotice variant="blocked">
          {t(
            'admin.access.denied',
            "Administration is an Admin, Executive, or platform Operator area. You don't have access.",
          )}
        </GateNotice>
      ) : fxRoute && !canFx ? (
        <AdministrationFrame nav={isAdminViewer && <AdministrationNavigation section={section} sections={navigationSections} isOperator={isOperator} label={label} />}>
          <GateNotice variant="blocked">
            {t('fx.denied', 'Exchange rates are available to Finance and Admin.')}
          </GateNotice>
        </AdministrationFrame>
      ) : section === 'document-categories' && !canManageDocumentCategories ? (
        <AdministrationFrame nav={isAdminViewer && <AdministrationNavigation section={section} sections={navigationSections} isOperator={isOperator} label={label} />}>
          <GateNotice variant="blocked">
            {t('administration:documentCategories.denied', 'Document categories are managed by an Admin.')}
          </GateNotice>
        </AdministrationFrame>
      ) : section === 'scheduled-reports' && !canManageScheduledReports ? (
        <AdministrationFrame nav={isAdminViewer && <AdministrationNavigation section={section} sections={navigationSections} isOperator={isOperator} label={label} />}>
          <GateNotice variant="blocked">
            {t('emailNotifications:scheduled.denied', 'Scheduled reports are managed by an Admin or an enabled Project Control Manager.')}
          </GateNotice>
        </AdministrationFrame>
      ) : operatorRoute && !isOperator ? (
        <AdministrationFrame nav={<AdministrationNavigation section={section} sections={navigationSections} isOperator={false} label={label} />}>
          <GateNotice variant="blocked">
            {t(
              'admin.access.operatorOnly',
              'Operator-only access: Usage and Features are available to platform Operators.',
            )}
          </GateNotice>
        </AdministrationFrame>
      ) : (
        <AdministrationFrame nav={<AdministrationNavigation section={section} sections={navigationSections} isOperator={isOperator} label={label} showAllSettings={isAdminViewer} />}>
          <SectionPanel
            section={section}
            label={label}
            isOperator={isOperator}
            orgId={currentUser?.org_id ?? ''}
          />
        </AdministrationFrame>
      )}
    </div></SettingsSaveProvider>
  );
};

export default Administration;
