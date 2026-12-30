import React from 'react';
import { NavLink } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Skeleton } from '@/src/components/shadcn/skeleton';
import { useHeldFailure } from '@/src/lib/ui/useHeldFailure';
import { usePermission } from '@/src/auth/usePermission';
import { SectionNavigation, sectionLinkClass } from '@/src/components/blocks/Tabs';
import { AuthContext } from '@/src/auth/AuthContext';
import { useTransferSettings } from '@/src/hooks/useStockTransfers';

/** The filter row of a stock page: under the section tabs, so the tabs stay the first thing on every stock screen. */
export const StockFilters: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="mb-4 flex flex-wrap items-end gap-3">{children}</div>
);

/** Section strip shared by every /stock page: On hand | Materials | Documents | Ledger | Reorder | Setup (Setup only for master-data writers). */
/** #2690: the Transfers tab exists only once an organisation turns two-step transfers on. A setting that could not be read keeps the tab: its page names the failure and offers Retry (#3546). Opening stock and Move leftover are not tabs: they open from Setup and from On hand's movements menu, with a breadcrumb back. */
const TransfersTab: React.FC = () => {
  const { t } = useTranslation('stock');
  const settings = useTransferSettings();
  const read = useHeldFailure(settings.isError, settings.data === undefined, { fetching: settings.isFetching });
  if (settings.data === undefined && !read.failed) return <span aria-hidden data-testid="transfers-tab-loading" className="flex w-24 shrink-0 items-center px-3"><Skeleton className="h-3 w-full" /></span>;
  return settings.data === undefined || settings.data.mode === 'two_step' ? <NavLink to="/stock/transfers" end={false} className={sectionLinkClass}>{t('tabs.transfers')}</NavLink> : null;
};

export const StockTabs: React.FC = () => {
  const { t } = useTranslation('stock');
  const may = usePermission();
  const auth = React.useContext(AuthContext);
  const hasProviders = Boolean(auth); // the Transfers tab reads the organisation's setting
  const tabs = [
    { to: '/stock', label: t('tabs.onHand'), end: true },
    // #3275: the material master list — Stock's own item list, no longer a tab of Setup.
    { to: '/stock/materials', label: t('tabs.materials', 'Materials'), end: true },
    { to: '/stock/documents', label: t('tabs.documents'), end: false },
    { to: '/stock/ledger', label: t('tabs.ledger'), end: true },
    { to: '/stock/reorder', label: t('tabs.reorder'), end: true },
    { to: '/stock/usage-standards', label: t('tabs.usageStandards', 'Usage standards'), end: true },
    { to: '/stock/at-risk', label: t('tabs.atRisk'), end: true },
    ...(may('create', 'stockItem') ? [{ to: '/stock/setup', label: t('tabs.setup'), end: true }] : []),
  ];
  return (
    <SectionNavigation items={tabs} ariaLabel={t('tabs.label')}>
      {hasProviders && <TransfersTab />}
    </SectionNavigation>
  );
};
