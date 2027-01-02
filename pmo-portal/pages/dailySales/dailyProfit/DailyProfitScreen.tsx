import React from 'react';
import { useTranslation } from 'react-i18next';
import { ListState } from '@/src/components/blocks/ListState';
import { ListPage } from '@/src/components/templates/ListPage';

/**
 * Daily profit, `/daily-profit`. The page shows its title and the empty state of its list, and reads nothing. It sits in the
 * file of the daily sales page, because one more lazy page is one more script file (chunkCount.test.ts).
 */
export const DailyProfitScreen: React.FC = () => {
  const { t } = useTranslation('dailyProfit');
  return (
    <ListPage title={t('page.title')} help={t('page.help')}>
      <div data-first-content="ready">
        <ListState variant="empty" icon="chart-column" title={t('list.empty')} />
      </div>
    </ListPage>
  );
};
