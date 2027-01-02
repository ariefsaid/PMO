import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { SettingsContentFrame } from '@/src/components/templates/SettingsContentFrame';
import { SettingsSaveContext } from '@/src/components/admin/settingsSaveContext';
import { SettingsSaveProvider, SettingsSaveAction } from '@/src/components/admin/SettingsSave';
import React, { Suspense, useContext, useEffect, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { AuthContext } from '@/src/auth/AuthContext';
import { usePermission } from '@/src/auth/usePermission';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useOperatorMembership } from '@/src/auth/useIsOperator';
import { cn } from '@/src/lib/ui/cn';
import { AccessDenied } from '@/src/components/blocks/AccessDenied';
import { PageHeader } from '@/src/components/templates/PageHeader';
import { ListState } from '@/src/components/blocks/ListState';
import { SelectField } from '@/src/components/blocks/fields';
import type { TFunction } from 'i18next';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { SETTINGS_GROUPS, settingsGroupForHash, settingsGroupLabel, type SettingsGroupId } from '@/src/lib/admin/settingsGroups';
import { ORG_SETTING_GROUPS, ORG_SETTINGS } from '@/src/lib/orgSettingsCatalogue';
import { orgSettingGroupLabels } from '@/src/lib/orgSettingsText';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { AccountingHelp } from './admin/AccountingHelp';
import { buildSectionLabels, type AdministrationSection } from './admin/sectionLabels';
import { SECTION_PANELS } from './admin/panels';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import { useDeferredRoutePreload } from '@/src/components/shell/useDeferredRoutePreload';
import { ADMINISTRATION_SECTIONS, administrationNavigationSections, canEnterAdministrationSection } from '@/src/components/shell/navRegistry';

export type { AdministrationSection } from './admin/sectionLabels';

/** Group the existing destinations without changing their section gates. */
type NavGroup = 'access' | 'finance' | 'purchasing' | 'stock' | 'projects' | 'equipment' | 'general' | 'connections' | 'plan';
const NAV_GROUPS: readonly NavGroup[] = ['access', 'finance', 'purchasing', 'stock', 'projects', 'equipment', 'general', 'connections', 'plan'];
const navGroupLabel = (t: TFunction, id: NavGroup): string => {
  switch (id) {
    case 'access': return t('administration:adminShell.navGroups.access', 'People and access');
    case 'finance': return t('administration:adminShell.navGroups.finance', 'Finance');
    case 'purchasing': return t('administration:adminShell.navGroups.purchasing', 'Purchasing');
    case 'stock': return t('administration:adminShell.navGroups.stock', 'Stock');
    case 'projects': return t('administration:adminShell.navGroups.projects', 'Projects and sites');
    case 'equipment': return t('administration:adminShell.navGroups.equipment', 'Equipment');
    case 'general': return t('administration:adminShell.navGroups.general', 'General');
    case 'connections': return t('administration:adminShell.navGroups.connections', 'Connections');
    case 'plan': return t('administration:adminShell.navGroups.plan', 'Plan');
  }
};

/** Billing and crew tools stay on their work pages so their existing editors keep access. */
const workLinks = (t: TFunction): { key: string; group: NavGroup; path: string; label: string }[] => [
  { key: 'work:crewTools', group: 'access', path: ORG_SETTINGS.crewTools.route, label: t('administration:adminShell.workLinks.crewTools', 'Crew tool reports') },
  { key: 'work:billingPlan', group: 'finance', path: ORG_SETTINGS.billingPlan.route, label: t('administration:adminShell.workLinks.billingPlan', 'Billing target and steps') },
  { key: 'work:billingSteps', group: 'finance', path: ORG_SETTINGS.billingSteps.route, label: t('administration:adminShell.workLinks.billingSteps', 'Billing steps') },
];

/**
 * The menu in the approved order. A section is its own item. An accounting group is a flat item that opens that part of the
 * accounting page, so the old addresses still work. A work link goes to its work page.
 */
type AccountingGroup = Extract<SettingsGroupId, `accounting-${string}`>;
const NAV_LAYOUT: Record<NavGroup, readonly string[]> = {
  access: ['users', 'people', 'document-types', 'leave-phone', 'site-clearance', 'work:crewTools'],
  finance: ['accounting-tax', 'accounting-approvals', 'accounting-payment-requests', 'accounting-posting', 'setup-workflows', 'work:billingPlan', 'work:billingSteps', 'exchange-rates', 'labour-cost', 'fuel-price', 'cost-attribution'],
  purchasing: ['purchase-types', 'material-requests', 'stock-receiving', 'accounting-orders'],
  stock: ['stock-transfers'],
  projects: ['projects', 'quantity-limit', 'task-templates'],
  equipment: ['equipment-plan', 'equipment-targets'],
  general: ['modules', 'terminology', 'document-categories'],
  connections: ['integrations', 'email-notifications', 'scheduled-reports'],
  plan: ['plan', 'credits'],
};
/** The board draws one entry per job. These links stay in the menu as indented links under their parent, so no destination is lost. */
const NESTED_UNDER: Record<string, string> = { 'work:billingSteps': 'work:billingPlan', 'accounting-posting': 'accounting-approvals' };
const isAccountingGroup = (key: string): key is AccountingGroup => key.startsWith('accounting-');
const accountingHref = (group: AccountingGroup) => group === SETTINGS_GROUPS.accounting![0] ? '/administration/accounting' : `/administration/accounting#${group}`;

function administrationSectionForPath(pathname: string): AdministrationSection | undefined {
  const prefix = '/administration/';
  if (!pathname.startsWith(prefix)) return undefined;
  const section = pathname.slice(prefix.length);
  if (section.includes('/')) return undefined;
  return ADMINISTRATION_SECTIONS.find((entry) => entry.id === section)?.id;
}

const isOperatorSection = (section: AdministrationSection): boolean =>
  ADMINISTRATION_SECTIONS.some((entry) => entry.id === section && entry.audience === 'operator');
const preloadSection = (section: AdministrationSection) => { void SECTION_PANELS[section].preload(); };

const AdministrationHeader: React.FC<{ section?: AdministrationSection; title?: string }> = ({ section, title }) => {
  const { t } = useTranslation();
  return (
    <PageHeader
      title={title ?? t('admin.nav.title', 'Administration')}
      action={<div className="flex flex-wrap items-center gap-2"><div id="administration-page-actions" className="flex gap-2" /></div>}
      subtitleLine={<span id="administration-title-addon" className="contents" />}
      help={section === 'accounting' ? <AccountingHelp /> : undefined}
      helpSubject={t('admin.nav.accounting', 'Accounting setup')}
    />
  );
};

export const AdministrationNavigation: React.FC<{
  section: AdministrationSection | 'all-settings' | null;
  sections: AdministrationSection[];
  isOperator: boolean;
  label: (id: AdministrationSection) => string;
  /** The All settings page (#2746) is its own route, listed after the sections for an org Admin. */
  showAllSettings?: boolean;
  showAllSettingsLink?: boolean;
  showWorkLinks?: boolean;
}> = ({ section, sections, isOperator, label, showAllSettings, showWorkLinks = false }) => {
  const { t } = useTranslation();
  const preloadOnIntent = useDeferredRoutePreload(preloadSection, useAfterFirstData());
  const listed = sections;
  const external = showWorkLinks ? workLinks(t) : [];
  const operatorListed = isOperator ? ADMINISTRATION_SECTIONS.filter((entry) => entry.audience === 'operator').map((entry) => entry.id) : section && section !== 'all-settings' && isOperatorSection(section) ? [section] : [];
  // Below the side-navigation width (768px) every section sits in one picker.
  const narrow = !useIsDesktop();
  const navRef = useRef<HTMLElement>(null);
  const { hash } = useLocation();
  useEffect(() => {
    const nav = navRef.current; const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (nav && active) nav.scrollTop = Math.max(0, active.offsetTop - nav.clientHeight / 2);
  }, [section, narrow, hash]);
  const navigate = useNavigate();
  const saveContext = useContext(SettingsSaveContext);
  const selectedGroup = section === 'accounting' || section === 'projects' ? settingsGroupForHash(section, hash) : undefined;
  const selectedValue = section === 'accounting' && selectedGroup ? accountingHref(selectedGroup as AccountingGroup) : selectedGroup ? `/administration/${section}#${selectedGroup}` : section ?? '';
  // One ordered list feeds the side menu and the phone picker, so both offer the same items.
  type MenuItem = { key: string; group: NavGroup; label: string; to: string; current: boolean; section?: AdministrationSection; preload?: AdministrationSection };
  const menu: MenuItem[] = NAV_GROUPS.flatMap((group) => NAV_LAYOUT[group].flatMap((key): MenuItem[] => {
    if (isAccountingGroup(key)) return listed.includes('accounting') ? [{ key, group, label: settingsGroupLabel(t, key), to: accountingHref(key), current: section === 'accounting' && selectedGroup === key, preload: 'accounting' }] : [];
    if (key.startsWith('work:')) { const link = external.find((entry) => entry.key === key); return link ? [{ key, group, label: link.label, to: link.path, current: false }] : []; }
    const id = key as AdministrationSection;
    return listed.includes(id) ? [{ key, group, label: label(id), to: `/administration/${id}`, current: section === id && (id !== 'projects' || !selectedGroup || !hash), section: id, preload: id }] : [];
  }));
  const ariaLabel = t('admin.nav.ariaLabel', 'Administration sections');

  if (narrow) {
    // A phone shows every section in one control instead of a strip that scrolls out of sight.
    return (
      <nav aria-label={ariaLabel} data-tab-kind="section" className="mb-4 min-w-0">
        <SelectField id="administration-section-picker"
          label={ariaLabel}
          hideLabel
          aria-label={ariaLabel}
          value={selectedValue}
          onChange={(value) => { if (value.startsWith('#')) document.getElementById(value.slice(1))?.scrollIntoView(); else (saveContext?.guard ?? ((leave: () => void) => leave()))(() => navigate(value.startsWith('/') ? value : `/administration/${value}`)); }}
          placeholder={ariaLabel}
          options={[
            ...menu.map((entry) => ({ value: entry.section ?? entry.to, label: entry.label })),
            ...[...new Set([...operatorListed, ...(section && section !== 'all-settings' && section !== 'accounting' && !listed.includes(section) ? [section] : [])])].map((id) => ({ value: id, label: label(id) })),
            ...(listed.includes('projects') ? SETTINGS_GROUPS.projects!.map((group) => ({ value: `/administration/projects#${group}`, label: settingsGroupLabel(t, group) })) : []),
            ...(showAllSettings ? [{ value: 'all-settings', label: t('allSettings.title', 'All settings') }] : []),
            ...(section === 'all-settings' ? ORG_SETTING_GROUPS.map((group) => ({ value: `#all-settings-${group}`, label: orgSettingGroupLabels(t)[group] })) : []),
          ]}
          className="min-h-11 text-base font-semibold"
        />
      </nav>
    );
  }

  // Wider screens: one list down the side, grouped by the job each section serves; the open section lists its own
  // setting groups under it, so a setting is found by what it does without scrolling a long page (#1126).
  const groups = NAV_GROUPS.map((id) => ({ id, items: menu.filter((entry) => entry.group === id) })).filter((g) => g.items.length > 0);
  const groupHeading = 'px-3 pb-1 text-control font-medium text-muted-foreground';
  const childrenOf = (entry: MenuItem) => menu.filter((other) => NESTED_UNDER[other.key] === entry.key);
  const item = (entry: MenuItem): React.ReactNode => (
    <li key={entry.key}>
      <Link
        to={entry.to}
        aria-current={entry.current ? 'page' : undefined}
        className={sideLinkClass(entry.current || entry.section === section)}
        // Speculation starts only after first content and an idle frame.
        onPointerOver={() => entry.preload && preloadOnIntent(entry.preload)}
        onFocus={() => entry.preload && preloadOnIntent(entry.preload)}
      >
        {entry.label}
      </Link>
      {childrenOf(entry).length > 0 && (
        <ul className="mb-1 ml-3 mt-0.5 space-y-0.5 border-l border-border pl-2">
          {childrenOf(entry).map((child) => (
            <li key={child.key}>
              <Link to={child.to} aria-current={child.current ? 'page' : undefined} onPointerOver={() => child.preload && preloadOnIntent(child.preload)} onFocus={() => child.preload && preloadOnIntent(child.preload)}
                className="touch-target flex min-h-8 min-w-0 items-center rounded-md px-2 text-control text-muted-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                {child.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {entry.section && (SETTINGS_GROUPS[entry.section]?.length ?? 0) > 0 && (
        <ul className="mb-1 mt-0.5 space-y-0.5 border-l border-border pl-2 ml-3">
          {SETTINGS_GROUPS[entry.section]!.map((g) => (
            <li key={g}>
              <Link to={`/administration/${entry.section}#${g}`} aria-current={section === entry.section && !!hash && selectedGroup === g ? 'page' : undefined} className="touch-target flex min-h-8 min-w-0 items-center rounded-md px-2 text-control text-muted-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                {settingsGroupLabel(t, g)}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </li>
  );

  return (
    <nav aria-label={ariaLabel} data-tab-kind="section" ref={navRef} className="relative mb-4 min-w-0 md:mb-0 md:sticky md:top-0 md:self-start md:max-h-[calc(100dvh-8rem)] md:overflow-y-auto md:overscroll-contain">
      {groups.map((g) => (
        <div key={g.id} className="mt-5 first:mt-0">
          <p className={groupHeading}>{navGroupLabel(t, g.id)}</p>
          <ul className="space-y-0.5">{g.items.filter((entry) => !NESTED_UNDER[entry.key] || !menu.some((other) => other.key === NESTED_UNDER[entry.key])).map(item)}</ul>
        </div>
      ))}
      {showAllSettings && (
        <ul className="mt-3 border-t border-border pt-3">
          <li><Link to="/administration/all-settings" aria-current={section === 'all-settings' ? 'page' : undefined} className={sideLinkClass(section === 'all-settings')}>{t('allSettings.title', 'All settings')}</Link>
            {section === 'all-settings' && <ul className="mb-1 ml-3 mt-0.5 space-y-0.5 border-l border-border pl-2">{ORG_SETTING_GROUPS.map((group) => <li key={group}><a className="flex min-h-8 items-center rounded-md px-2 text-control text-muted-foreground hover:bg-accent" href={`#all-settings-${group}`}>{orgSettingGroupLabels(t)[group]}</a></li>)}</ul>}
          </li>
        </ul>
      )}
      {operatorListed.length > 0 && (
        <div className="mt-5">
          <p className={groupHeading}>{t('admin.nav.platform', 'Platform')}</p>
          <ul className="space-y-0.5">{operatorListed.map((id) => item({ key: id, group: 'general', label: label(id), to: `/administration/${id}`, current: section === id, section: id, preload: id }))}</ul>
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
    active ? 'bg-card font-semibold text-nav-active-text ring-1 ring-border' : 'text-foreground hover:bg-accent hover:text-accent-foreground',
  );

/** The frame every Administration section shares: the side navigation beside the section's content (#1126). */
const AdministrationFrame: React.FC<{ nav: React.ReactNode; children: React.ReactNode; framedContent?: boolean; headerFromChild?: boolean }> = ({ nav, children, framedContent = false, headerFromChild = false }) => {
  const { t } = useTranslation();
  const { pathname, hash } = useLocation();
  const section = administrationSectionForPath(pathname);
  const title = section === 'accounting' || section === 'projects' ? settingsGroupLabel(t, settingsGroupForHash(section, hash)) : section ? buildSectionLabels(t)[section] : undefined;
  const contentRef = useRef<HTMLDivElement>(null);
  // The browser tab names the open page, as the menu item and the page title do.
  useEffect(() => {
    if (!title) return;
    const previous = document.title;
    document.title = `${title} · PMO Portal`;
    return () => { document.title = previous; };
  }, [title]);
  const save = <SettingsSaveAction />;
  const content = <div className="min-w-0">{!headerFromChild && <AdministrationHeader section={section} title={title} />}<SettingsContentFrame ref={contentRef} framed={framedContent}>{children}{save}</SettingsContentFrame></div>;
  return !nav ? content : <div className="min-w-0 md:grid md:grid-cols-[11rem_minmax(0,1fr)] md:gap-6">{nav}{content}</div>;
};

export const AdministrationAllSettingsFrame: React.FC<{ children: React.ReactNode; section?: AdministrationSection | 'all-settings' | null }> = ({ children, section = 'all-settings' }) => {
  const { t } = useTranslation();
  const may = usePermission();
  const { currentUser } = useAuth();
  const authCtx = useContext(AuthContext);
  const { realRole, effectiveRole } = useEffectiveRole();
  const isOperator = useOperatorMembership().isOperator;
  const builtInRoleKey = currentUser?.built_in_role ?? authCtx?.currentUser?.built_in_role ?? null;
  const viewOnly = realRole !== effectiveRole;
  const pcmScheduledReportsEnabled = useOrgSwitch('pcmScheduledReports', builtInRoleKey === 'project_control_manager' && !viewOnly).data === true;
  const access = {
    isAdminViewer: may('view', 'user'), isFinance: realRole === 'Finance', isOperator,
    canViewPeople: may('view', 'person'), canFx: may('view', 'fxRate'),
    canManageCostAttribution: may('manage', 'costAttribution'), canViewLabourCost: may('view', 'labourCost'), canManageFuelPrice: may('manage', 'equipmentCosting'),
    canManageDocumentCategories: may('manage', 'documentCategory'),
    canManageTaskTemplates: may('manage', 'taskTemplate'),
    canManageScheduledReports: may('manage', 'scheduledReport', { record: { viewOnly, pcm_scheduled_reports_enabled: pcmScheduledReportsEnabled } }),
  };
  const labels = buildSectionLabels(t);
  return <div className="min-w-0 md:grid md:grid-cols-[11rem_minmax(0,1fr)] md:gap-6"><AdministrationNavigation section={section} sections={administrationNavigationSections(access)} isOperator={isOperator} label={(id) => labels[id]} showAllSettings={access.isAdminViewer} showWorkLinks={access.isAdminViewer} /><div className="min-w-0">{children}</div></div>;
};

const OperatorMembershipPending: React.FC = () => {
  const { t } = useTranslation();
  return (
    <StatusNotice tone="neutral" density="roomy" layout="row" role="status" aria-live="polite">
      <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-mark-neutral" />
      <span>{t('admin.access.checking', 'Checking your Administration access…')}</span>
    </StatusNotice>
  );
};

/** A locked section retains the same single surface as an editable settings section. */
const LockedNotice: React.FC<{ title: string; children: string }> = ({ title, children }) => {
  const { t } = useTranslation();
  return <div role="alert"><AccessDenied title={title} sub={children} backTo="/administration" parent={t('shell.nav.administration', 'Administration')} /></div>;
};

/**
 * Brings a deep link's target into view. It sits INSIDE the Suspense boundary, so its layout effect runs
 * when the section's panel has committed — the exact moment the element the hash names exists (#3243).
 * A hash that names nothing this section holds is left alone.
 */
const DeepLinkTarget: React.FC = () => {
  const { pathname, hash } = useLocation();
  useLayoutEffect(() => {
    if (!hash) return;
    let id: string;
    try { id = decodeURIComponent(hash.slice(1)); } catch { return; }
    const focusTarget = () => {
      const target = document.getElementById(id);
      if (!target || target.closest('[hidden]')) return false;
      target.focus({ preventScroll: true });
      // A link to a whole settings group shows the page from its title; a link to one setting shows that setting.
      const title = target.hasAttribute('data-settings-group') ? document.querySelector('h1') : null;
      if (title) title.scrollIntoView?.({ block: 'center' }); else target.scrollIntoView?.({ block: 'start' });
      return true;
    };
    if (focusTarget()) return;
    // A lazy panel may add its target after the route has rendered.
    const observer = new MutationObserver(() => { if (focusTarget()) observer.disconnect(); });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    return () => observer.disconnect();
  }, [pathname, hash]);
  return null;
};

/** The open section's own panel, in its own chunk; the skeleton holds the shell's shape while it arrives. */
const SectionPanel: React.FC<{ section: AdministrationSection; label: (id: AdministrationSection) => string; isOperator: boolean; orgId: string }> =
  ({ section, label, isOperator, orgId }) => {
    const Panel = SECTION_PANELS[section];
    return (
      <Suspense fallback={<ListState variant="loading" rows={8} />}>
        <Panel label={label} isOperator={isOperator} orgId={orgId} />
        <DeepLinkTarget />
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
  const canViewLabourCost = may('view', 'labourCost');
  const canManageFuelPrice = may('manage', 'equipmentCosting');
  const canManageDocumentCategories = may('manage', 'documentCategory');
  const canManageTaskTemplates = may('manage', 'taskTemplate');
  const isFinance = realRole === 'Finance';
  const isOperator = operatorMembership.isOperator;
  const sectionEntry = ADMINISTRATION_SECTIONS.find((entry) => entry.id === section);
  const sectionGate = sectionEntry && 'gate' in sectionEntry ? sectionEntry.gate : undefined;
  const operatorRoute = section !== undefined && isOperatorSection(section);
  const fxRoute = sectionGate === 'fx';
  const canViewPeople = may('view', 'person');
  const peopleRoute = sectionEntry?.audience === 'people' && canViewPeople;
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
  const scheduledReportsRoute = sectionEntry?.audience === 'scheduled' && canManageScheduledReports;
  const access = { isAdminViewer, isFinance, isOperator, canViewPeople, canFx, canManageCostAttribution, canViewLabourCost, canManageFuelPrice,
    canManageDocumentCategories, canManageTaskTemplates, canManageScheduledReports };
  const canEnterAdministration = section !== undefined && canEnterAdministrationSection(section, access);
  const needsOperatorCheck = operatorRoute || (!isAdminViewer && !isFinance && !peopleRoute && !scheduledReportsRoute);
  const navigationSections = administrationNavigationSections(access);
  const sectionLabels = buildSectionLabels(t);
  const label = (id: AdministrationSection) => sectionLabels[id];

  if (hash === '#email-notifications-title' && pathname === '/administration/integrations') {
    return <Navigate to="/administration/email-notifications#email-notifications-title" replace />;
  }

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
    <SettingsSaveProvider key={section} administration sectionName={section === 'accounting' || section === 'projects' ? settingsGroupLabel(t, settingsGroupForHash(section, hash)) : label(section)}><div className="min-w-0">
      {operatorMembership.isPending && needsOperatorCheck ? (
        <AdministrationFrame nav={<AdministrationNavigation section={section} sections={navigationSections} isOperator={false} label={label} showAllSettings showAllSettingsLink />}><OperatorMembershipPending /></AdministrationFrame>
      ) : operatorMembership.isError && needsOperatorCheck ? (
        <AdministrationFrame nav={<AdministrationNavigation section={section} sections={navigationSections} isOperator={false} label={label} showAllSettings showAllSettingsLink />}>
          <ListState
            variant="error"
            title={t('admin.access.verifyError', 'Could not verify access')}
            sub={t('admin.access.verifyErrorSub', 'Try again to open Administration controls.')}
            onRetry={operatorMembership.retry}
          />
        </AdministrationFrame>
      ) : !canEnterAdministration ? (
        <AdministrationFrame headerFromChild nav={<AdministrationNavigation section={section} sections={navigationSections} isOperator={false} label={label} showAllSettings showAllSettingsLink />}><LockedNotice title={label(section)}>
          {t(
            'admin.access.denied',
            "Administration is an Admin, Executive, or platform Operator area. You don't have access.",
          )}
        </LockedNotice></AdministrationFrame>
      ) : fxRoute && !canFx ? (
        <AdministrationFrame headerFromChild nav={<AdministrationNavigation section={section} sections={navigationSections} isOperator={isOperator} label={label} showAllSettings showAllSettingsLink />}>
          <LockedNotice title={label(section)}>
            {t('fx.denied', 'Exchange rates are available to Finance and Admin.')}
          </LockedNotice>
        </AdministrationFrame>
      ) : sectionGate === 'documentCategories' && !canManageDocumentCategories ? (
        <AdministrationFrame headerFromChild nav={<AdministrationNavigation section={section} sections={navigationSections} isOperator={isOperator} label={label} showAllSettings showAllSettingsLink />}>
          <LockedNotice title={label(section)}>
            {t('administration:documentCategories.denied', 'Document categories are managed by an Admin.')}
          </LockedNotice>
        </AdministrationFrame>
      ) : sectionGate === 'labourCost' && !canViewLabourCost ? (
        <AdministrationFrame headerFromChild nav={<AdministrationNavigation section={section} sections={navigationSections} isOperator={isOperator} label={label} showAllSettings showAllSettingsLink />}>
          <LockedNotice title={label(section)}>
            {t('labourCost:denied', 'Labour cost is open to an Admin, Finance and an Executive.')}
          </LockedNotice>
        </AdministrationFrame>
      ) : sectionGate === 'fuelPrice' && !canManageFuelPrice ? (
        <AdministrationFrame headerFromChild nav={<AdministrationNavigation section={section} sections={navigationSections} isOperator={isOperator} label={label} showAllSettings showAllSettingsLink />}>
          <LockedNotice title={label(section)}>
            {t('administration:fuelPrice.denied', 'Fuel price is open to an Admin and Finance.')}
          </LockedNotice>
        </AdministrationFrame>
      ) : sectionGate === 'scheduledReports' && !canManageScheduledReports ? (
        <AdministrationFrame headerFromChild nav={<AdministrationNavigation section={section} sections={navigationSections} isOperator={isOperator} label={label} showAllSettings showAllSettingsLink />}>
          <LockedNotice title={label(section)}>
            {t('emailNotifications:scheduled.denied', 'Scheduled reports are managed by an Admin or an enabled Project Control Manager.')}
          </LockedNotice>
        </AdministrationFrame>
      ) : operatorRoute && !isOperator ? (
        <AdministrationFrame headerFromChild nav={<AdministrationNavigation section={section} sections={navigationSections} isOperator={false} label={label} showAllSettings showAllSettingsLink />}>
          <LockedNotice title={label(section)}>
            {t(
              'admin.access.operatorOnly',
              'Operator-only access: Usage and Features are available to platform Operators.',
            )}
          </LockedNotice>
        </AdministrationFrame>
      ) : (
        <AdministrationFrame headerFromChild={section === 'users' || section === 'labour-cost'} nav={<AdministrationNavigation section={section} sections={navigationSections} isOperator={isOperator} label={label} showAllSettings={isAdminViewer} showWorkLinks={isAdminViewer} />}>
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
