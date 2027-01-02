import React from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { usePermission } from '@/src/auth/usePermission';
import CostAttribution from '../CostAttribution';
import LabourCost from '../labour/LabourCost';

/** Administration › Cost attribution. Its own chunk (#3243). The attribution page renders its own section heading. */
export default function CostAttributionPanel() {
  const { t } = useTranslation('labourCost');
  const may = usePermission();
  return (
    <div data-testid="administration-panel-cost-attribution" className="min-w-0">
      <CostAttribution />
      {may('view', 'labourCost') && <p className="mt-6 text-control"><Link to="/administration/labour-cost" className="text-primary-text underline-offset-4 hover:underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center">{t('title', 'Labour cost')}</Link></p>}
    </div>
  );
}

/** Administration › Labour cost. It shares the chunk of Cost attribution: both stand in the same menu group for the same people. */
export function LabourCostPanel() {
  return <div data-testid="administration-panel-labour-cost" className="min-w-0"><LabourCost /></div>;
}
