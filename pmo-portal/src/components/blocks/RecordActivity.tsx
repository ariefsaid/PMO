import React, { useCallback, useState } from 'react';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import { RecordHistory } from '@/src/components/history/RecordHistory';
import { ActivityPanel } from './ActivityPanel';

type CountChange = (count: number | null, hasMore: boolean) => void;

/** Shared record activity card. Its existing history read waits until first content is ready. */
export const RecordActivity: React.FC<{
  title: React.ReactNode;
  description?: React.ReactNode;
  entityType: string;
  entityId: string;
  includeChildren?: boolean;
  footer?: React.ReactNode;
  children?: (onCountChange: CountChange) => React.ReactNode;
}> = ({ title, description, entityType, entityId, includeChildren, footer, children }) => {
  const ready = useAfterFirstData();
  const [count, setCount] = useState<string | null>(null);
  const onCountChange = useCallback<CountChange>((value, hasMore) => {
    setCount(value === null ? null : `${value}${hasMore ? '+' : ''}`);
  }, []);
  if (!ready) return null;
  return (
    <ActivityPanel title={title} description={description} countLabel={count} footer={footer}>
      {children ? children(onCountChange) : <RecordHistory entityType={entityType} entityId={entityId} includeChildren={includeChildren} activity onCountChange={onCountChange} />}
    </ActivityPanel>
  );
};
