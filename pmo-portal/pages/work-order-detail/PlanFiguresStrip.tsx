import React from 'react';
import { useTranslation } from 'react-i18next';
import { KPIRow, KPITile } from '@/src/components/blocks/figures';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { formatDayYear } from '@/src/lib/format';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { usePlanFigures, type FigureKey } from './PlanFiguresContext';

const ORDER: FigureKey[] = ['revenueToDate', 'revenueTotal', 'scheduled', 'targetToDate', 'targetMonth'];

export const PlanFiguresStrip: React.FC = () => {
  const context = usePlanFigures();
  const today = useOrgToday();
  const { t } = useTranslation('workOrderRevenuePlan');
  const figures = Object.values(context?.groups ?? {}).flatMap((group) => group.entries.map((entry) => ({ ...entry, retry: group.retry }))).sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key));
  if (!figures.length) return null;
  const title = t('figures.stripTitle', 'Plan and targets');
  return <div data-testid="wo-plan-figures" aria-label={title}>
    <RecordSection title={title} subline={t('figures.stripAsOf', 'As of {{date}}', { date: formatDayYear(today) })}>
      <KPIRow aria-label={title} className="grid-cols-2 min-[900px]:grid-cols-5">
        {figures.map((figure) => <div key={figure.key} data-testid={`wo-plan-figure-${figure.key}`}><KPITile tone="blue" label={figure.label} value={figure.value} caption={figure.caption} keepWhenUnknown footerContent={figure.state === 'value' && figure.value === null && (figure.caption || figure.reason) ? <span>{figure.reason}{figure.reason && figure.caption ? ' · ' : ''}{figure.caption}</span> : undefined} loading={figure.state === 'loading'} error={figure.state === 'error'} onRetry={figure.state === 'error' ? figure.retry : undefined} /></div>)}
      </KPIRow>
    </RecordSection>
  </div>;
};
