/**
 * #2583 (FR-VSR-012/014) — the read-time warning on a work order that has an open order from a supplier marked at risk
 * or inactive. Informational only: it never blocks issuing, receiving or billing (OD-VSR-4). The warning is in words,
 * not colour alone (NFR-VSR-002). A project list passes the default project scope so its cards share ONE read; a page
 * for a single order passes `ownRow` to read only that order's rows (#3063).
 */
import React, { useContext } from 'react';
import { AuthContext } from '@/src/auth/AuthContext';

import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { supplyRiskLabel } from '@/src/lib/supplyRiskLabels';
import { useSupplyRiskWarnings } from '@/src/hooks/useSupplyRisk';
import { useCompany } from '@/src/hooks/useCompanies';

export const WorkOrderSupplyWarning: React.FC<{ workOrderId: string; projectId: string; ownRow?: boolean }> = ({ workOrderId, projectId, ownRow }) => {
  const { t } = useTranslation('supplyRisk');
  const warnings = useSupplyRiskWarnings(ownRow ? { workOrderId } : { projectId });
  const mine = (warnings.data ?? []).filter((w) => w.workOrderId === workOrderId);
  if (mine.length === 0) return null;
  return (
    <ul className="m-0 list-none space-y-1 p-0" data-testid="supply-risk-warning">
      {mine.map((w) => (
        <li key={w.supplierId} role="note" className="text-control text-warning-foreground">
          <strong className="font-semibold">{t('warning.lead', 'Supplier warning')}</strong>
          {': '}
          <Link to={`/companies/${w.supplierId}`} className="underline underline-offset-2">{w.supplierName}</Link>
          {' '}
          {t('warning.body', 'is {{status}} and has an open order on this work order.', {
            status: supplyRiskLabel(t as never, w.status).toLowerCase(),
          })}
        </li>
      ))}
    </ul>
  );
};

/** Walk PU18: the same warning on a purchase from a supplier marked at risk or inactive (the record the buyer opens). */
const SupplierRiskLine: React.FC<{ supplierId: string; name: string; status: string | null | undefined; hideSupplierName?: boolean }> = ({ supplierId, name, status, hideSupplierName = false }) => {
  const { t } = useTranslation('supplyRisk');
  if (status !== 'at_risk' && status !== 'inactive') return null;
  return (
    <p role="note" className="text-control text-warning-foreground" data-testid="supply-risk-purchase-warning">
      <strong className="font-semibold">{t('warning.lead', 'Supplier warning')}</strong>
      {': '}
      {hideSupplierName ? t('warning.anonymousSupplier', 'Supplier') : <Link to={`/companies/${supplierId}`} className="underline underline-offset-2">{name}</Link>}
      {' '}
      {t('warning.purchaseBody', 'is {{status}}.', { status: supplyRiskLabel(t as never, status).toLowerCase() })}
    </p>
  );
};

const SupplierRiskNoteBody: React.FC<{ supplierId: string; hideSupplierName?: boolean }> = ({ supplierId, hideSupplierName }) => {
  const supplier = useCompany(supplierId).data;
  if (!supplier) return null;
  return <SupplierRiskLine supplierId={supplier.id} name={supplier.name} status={supplier.supply_risk_status} hideSupplierName={hideSupplierName} />;
};

/**
 * Renders nothing outside the auth and query providers (bare renders of the page in unit tests). A caller that already holds
 * the supplier's name and risk status (the purchase read carries them) passes `supplier`, and no read is made.
 */
export const SupplierRiskNote: React.FC<{ supplierId: string; supplier?: { name: string; supply_risk_status?: string | null } | null; hideSupplierName?: boolean }> = ({ supplierId, supplier, hideSupplierName }) => {
  const auth = useContext(AuthContext);
  if (!auth) return null;
  if (supplier && supplier.supply_risk_status !== undefined) return <SupplierRiskLine supplierId={supplierId} name={supplier.name} status={supplier.supply_risk_status} hideSupplierName={hideSupplierName} />;
  return <SupplierRiskNoteBody supplierId={supplierId} hideSupplierName={hideSupplierName} />;
};
