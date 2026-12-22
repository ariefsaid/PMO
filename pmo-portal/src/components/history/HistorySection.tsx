import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { Icon } from '@/src/components/blocks/Icon';
import { RecordHistory } from './RecordHistory';

/**
 * Collapsed History card for record pages that have no tab bar (company, contact): same structure as
 * the page's other Card sections, and nothing is fetched until it is opened.
 */
export const HistorySection: React.FC<{ entityType: string; entityId: string; className?: string }> = ({ entityType, entityId, className = 'mt-4' }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <Card variant="bare" className={className}>
      <CardHead>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`history-${entityId}`}
          onClick={() => setOpen((o) => !o)}
          className="flex min-h-8 w-full items-center justify-between gap-2 text-left"
        >
          <span>{t('history.title', 'History')}</span>
          <Icon name="chev" className={`text-muted-foreground transition-transform ${open ? 'rotate-90' : ''}`} />
        </button>
      </CardHead>
      {/* Collapsed renders no padded body: only the heading shows. */}
      <div id={`history-${entityId}`} hidden={!open}>
        {open && (
          <CardPad>
            <RecordHistory entityType={entityType} entityId={entityId} />
          </CardPad>
        )}
      </div>
    </Card>
  );
};
