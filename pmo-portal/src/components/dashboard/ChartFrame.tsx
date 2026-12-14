import React from 'react';
import { ListState } from '@/src/components/blocks/ListState';

export type ChartState = 'ready' | 'loading' | 'empty' | 'error';

interface ChartFramePropsBase {
  /** Skeleton row count for the loading variant (sized to the card body). */
  loadingRows?: number;
  emptyTitle?: string;
  emptySub?: string;
  emptyIcon?: import('@/src/components/blocks/Icon').IconName;
  errorTitle?: string;
  errorSub?: string;
  /** The surrounding card supplies the inset and surface. */
  embedded?: boolean;
  children: React.ReactNode;
}

export type ChartFrameProps = ChartFramePropsBase & (
  | { state: ChartState; onRetry: () => void }
  | { state: Exclude<ChartState, 'error'>; onRetry?: () => void }
);

/**
 * The single async wrapper for every chart/visual card. No card ever shows a
 * bare recharts axis frame or a blank chart: loading → skeleton, empty →
 * composed empty state, error → message + retry (ui-ux-pro-max §10
 * loading-chart / empty-data-state / error-state-chart). When ready it renders
 * the chart body unchanged.
 */
export const ChartFrame: React.FC<ChartFrameProps> = ({
  state,
  loadingRows = 6,
  emptyTitle = 'No data yet',
  emptySub,
  emptyIcon,
  errorTitle = 'Could not load this chart',
  errorSub,
  embedded = false,
  onRetry,
  children,
}) => {
  if (state === 'loading') {
    return <ListState variant="loading" shape="chart" rows={loadingRows} className={embedded ? 'p-0' : undefined} />;
  }
  if (state === 'empty') {
    return <ListState variant="empty" title={emptyTitle} sub={emptySub} icon={emptyIcon} className={embedded ? 'p-0' : undefined} />;
  }
  if (state === 'error') {
    return <ListState variant="error" title={errorTitle} sub={errorSub} onRetry={onRetry} quiet={embedded} className={embedded ? 'p-0' : undefined} />;
  }
  return <>{children}</>;
};
