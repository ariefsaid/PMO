import React, { useContext } from 'react';
import { QueryClient, QueryClientContext, useIsFetching } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/src/components/ui/icons';
import { isRefreshingDeviceCopy } from '@/src/lib/queryPersistence';

// Shell chrome also renders without a query provider (tests, pre-auth): there it simply shows nothing.
const IDLE_CLIENT = new QueryClient();

/** Shown while any screen paints from the device copy and its fresh read is still in flight (#3021). */
export const DeviceCopyRefreshing: React.FC = () => {
  const { t } = useTranslation('ui');
  const qc = useContext(QueryClientContext);
  const refreshing = useIsFetching({ predicate: isRefreshingDeviceCopy }, qc ?? IDLE_CLIENT) > 0;
  if (!refreshing) return null;
  return (
    <span role="status" data-testid="device-copy-refreshing" className="inline-flex items-center gap-1.5 text-control text-muted-foreground">
      <Icon name="refresh" className="size-3.5 animate-spin" aria-hidden="true" />
      <span className="max-[639px]:sr-only">{t('ui:deviceCopyRefreshing', 'Refreshing…')}</span>
    </span>
  );
};
