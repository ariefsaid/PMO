import React from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { DropTarget } from './dropTarget';

/** The 2 px landing line with its label: one part for the task List, the Board and the phone. No row moves under it. */
export const DropLine: React.FC<{ target: DropTarget | null }> = ({ target }) => {
  const { t } = useTranslation('boardDrag');
  if (!target) return null;
  return createPortal(
    <div
      data-testid="drop-line"
      aria-hidden
      className="pointer-events-none fixed z-50"
      style={{ top: target.top - 1, left: target.left, width: target.width }}
    >
      <div className="h-0.5 w-full rounded-full bg-primary" />
      <span className="absolute -top-2.5 end-2 rounded-sm border border-primary bg-background px-1.5 text-xs font-medium text-primary-text">
        {t('boardDrag:landHere', 'Drop here')}
      </span>
    </div>,
    document.body,
  );
};
