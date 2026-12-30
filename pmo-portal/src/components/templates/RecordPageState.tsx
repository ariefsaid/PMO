import React from 'react';
import { ListState, type ListStateIcon, type SkeletonShape } from '@/src/components/blocks/ListState';
import { BackBar } from '@/src/components/shell/BackBar';

interface RecordPageStateProps {
  read: { isPending: boolean; isError: boolean; refetch: () => unknown };
  /** The list the way back leads to, already translated. */
  backLabel: string;
  onBack: () => void;
  /** Names the test ids: `<testId>-loading` and `<testId>-not-found`. */
  testId?: string;
  /** The loading silhouette; a record is `detail`. */
  shape?: SkeletonShape;
  error: { title: string; sub?: string; titleAsPageHeading?: boolean };
  notFound?: { icon: ListStateIcon; title: string; sub: string };
  /** The page's own not found view, in place of `notFound`. It brings its own way back. */
  children?: React.ReactNode;
}

/**
 * What a record page shows while it has no record (#2989): the loading silhouette, a failed read with Retry, or not
 * found. A record the viewer may not read comes back empty, so not found never says which of the two it is.
 */
export const RecordPageState: React.FC<RecordPageStateProps> = ({
  read, backLabel, onBack, testId, shape = 'detail', error, notFound, children,
}) => {
  const back = <BackBar label={backLabel} phoneOnly onBack={onBack} />;
  if (read.isPending) {
    return <>{back}<div data-testid={testId && `${testId}-loading`}><ListState variant="loading" shape={shape} rows={5} /></div></>;
  }
  if (read.isError) return <>{back}<ListState variant="error" {...error} onRetry={() => void read.refetch()} /></>;
  if (children) return <>{children}</>;
  return <>{back}<div data-testid={testId && `${testId}-not-found`}>{notFound && <ListState variant="empty" {...notFound} />}</div></>;
};
