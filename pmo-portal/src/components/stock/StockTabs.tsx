import React from 'react';
import { NavLink, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import { SectionNavigation, sectionLinkClass } from '@/src/components/blocks/Tabs';
import { AuthContext } from '@/src/auth/AuthContext';
import { useIsTwoStep } from '@/src/hooks/useStockTransfers';

/** The filter row of a stock page: under the section tabs, so the tabs stay the first thing on every stock screen. */
export const StockFilters: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="mb-4 flex flex-wrap items-end gap-3">{children}</div>
);

/** Section strip shared by every /stock page: On hand | Materials | Documents | Ledger | Reorder | Setup (Setup only for master-data writers). */
/** #2690: the Transfers tab exists only once an organisation turns two-step transfers on. */
const TransfersTab: React.FC<{ current: boolean }> = ({ current }) => {
  const { t } = useTranslation('stock');
  const twoStep = useIsTwoStep();
  return twoStep || current ? <NavLink to="/stock/transfers" end={false} className={sectionLinkClass}>{t('tabs.transfers')}</NavLink> : null;
};

export const StockTabs: React.FC = () => {
  const { t } = useTranslation('stock');
  const may = usePermission();
  const auth = React.useContext(AuthContext);
  const { pathname } = useLocation();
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
    ...(pathname === '/stock/opening' ? [{ to: '/stock/opening', label: t('opening.title'), end: true }] : []),
    ...(pathname === '/stock/work-order-transfer' ? [{ to: '/stock/work-order-transfer', label: t('workOrderTransfer.title'), end: true }] : []),
  ];
  return (
    <SectionNavigation items={tabs} ariaLabel={t('tabs.label')}>
      {hasProviders ? <TransfersTab current={pathname.startsWith('/stock/transfers')} /> : pathname.startsWith('/stock/transfers') && <NavLink to="/stock/transfers" className={sectionLinkClass}>{t('tabs.transfers')}</NavLink>}
    </SectionNavigation>
  );
};
