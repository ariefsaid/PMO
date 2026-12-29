import React, { useState } from 'react';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/shadcn/button';
import { Icon } from '@/src/components/blocks/Icon';
import { Drawer } from '@/src/components/templates/Drawer';
import { ListState } from '@/src/components/blocks/ListState';

const History = lazyWithPreload(() => import('./RecordHistory').then((module) => ({ default: module.RecordHistory })));

/**
 * The "History" link at the end of a record header's holder row. It opens the record's change history in a drawer,
 * and nothing is read until it opens. A record with a held line carries its own link in `RecordHolderLine` instead.
 */
/** The history drawer alone, for a held line whose own "History" button opens it. Nothing is read until it mounts. */
export const RecordHistoryDrawer: React.FC<{ entityType: string; entityId: string; onClose: () => void; hideAmounts?: boolean; includeChildren?: boolean }> = ({ entityType, entityId, onClose, hideAmounts, includeChildren }) => {
  const { t } = useTranslation('ui');
  return (
    <Drawer open title={t('recordHeader.history', 'History')} onClose={onClose}>
      <React.Suspense fallback={<ListState variant="loading" />}>
        <History entityType={entityType} entityId={entityId} hideAmounts={hideAmounts} includeChildren={includeChildren} />
      </React.Suspense>
    </Drawer>
  );
};

export const RecordHistoryLink: React.FC<{ entityType: string; entityId: string; hideAmounts?: boolean; includeChildren?: boolean }> = ({ entityType, entityId, hideAmounts, includeChildren }) => {
  const { t } = useTranslation('ui');
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="link" onClick={() => setOpen(true)} className="hit-target touch-target h-auto shrink-0 gap-1.5 p-0 text-primary-text max-sm:min-h-11">
        <Icon name="clock" className="size-3.5" aria-hidden />{t('recordHeader.history', 'History')}
      </Button>
      {open && <RecordHistoryDrawer entityType={entityType} entityId={entityId} hideAmounts={hideAmounts} includeChildren={includeChildren} onClose={() => setOpen(false)} />}
    </>
  );
};
