import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { Icon } from '@/src/components/blocks/Icon';
import StockLedger from '@/pages/stock/StockLedger';
import ConsumptionReport from './ConsumptionReport';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useMyStockLocations } from '@/src/hooks/useStock';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import { WhenNearViewport } from '@/src/components/blocks/WhenNearViewport';

/** Materials used by this project against its allowances (#1512 S5), then the trace of every movement (S3). */
const MaterialsTab: React.FC<{ projectId: string }> = ({ projectId }) => {
  const { t } = useTranslation('stock');
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const isKeeper = useMyStockLocations(true, { skipAdmin: true }).keepsAny;
  const afterFirstData = useAfterFirstData();
  const canIssue = may('create', 'stockDocument', { record: { isKeeper, viewOnly: realRole !== effectiveRole } });
  return (
    <RecordSection
      headingRowTestId="list-page-header"
      title={t('materials.title')}
      actions={canIssue ? (
        <Link to={`/stock/new/issue?project=${projectId}`} className={buttonClasses('primary', 'sm')}>
          <Icon name="plus" />{t('materials.issue')}
        </Link>
      ) : undefined}
    >
      <div className="flex min-w-0 flex-col gap-6">
        <section aria-labelledby="materials-consumption" className="flex min-w-0 flex-col gap-4">
          <h3 id="materials-consumption" className="text-base font-semibold">{t('materials.consumption')}</h3>
          <ConsumptionReport projectId={projectId} />
        </section>
        <section aria-labelledby="materials-movements" className="flex min-w-0 flex-col gap-4">
          <h3 id="materials-movements" className="text-base font-semibold">{t('materials.movements')}</h3>
          {afterFirstData && <WhenNearViewport><StockLedger projectId={projectId} embedded /></WhenNearViewport>}
        </section>
      </div>
    </RecordSection>
  );
};

export default MaterialsTab;
