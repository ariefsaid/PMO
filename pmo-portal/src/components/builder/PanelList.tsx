/**
 * PanelList — ordered panel cards with edit/remove/move-up/move-down (FR-VB-036/037, OD-VB-5).
 */
import React from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { panelLabels } from '@/src/lib/viewspec/panelLabels';
import type { PanelSpec } from '@/src/lib/viewspec/types';

export interface PanelListProps {
  panels: PanelSpec[];
  onEdit: (index: number) => void;
  onRemove: (index: number) => void;
  onMoveUp: (index: number) => void;
  onMoveDown: (index: number) => void;
}

function panelSummary(p: PanelSpec, t: TFunction): string {
  const cols = p.querySpec.select.slice(0, 3).map(field => t('viewBuilder:fieldLabels.' + field, field === 'id' ? 'Reference' : field.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()))).join(', ');
  const more = p.querySpec.select.length > 3 ? ` +${p.querySpec.select.length - 3}` : '';
  return `${t('viewBuilder:datasetLabels.' + p.querySpec.entity, p.querySpec.entity.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()))} — ${cols}${more}`;
}

export const PanelList: React.FC<PanelListProps> = ({
  panels,
  onEdit,
  onRemove,
  onMoveUp,
  onMoveDown,
}) => {
  const { t } = useTranslation();
  const listRef = React.useRef<HTMLOListElement>(null);
  const moved = React.useRef<{ id: string; button: 'up' | 'down' } | null>(null);

  // #2084: keep focus with the panel that moved. At an end of the list its button is disabled, so its other move button takes focus.
  React.useLayoutEffect(() => {
    const move = moved.current;
    moved.current = null;
    if (!move) return;
    const row = listRef.current?.children[panels.findIndex((panel) => panel.id === move.id)];
    const pressed = row?.querySelector<HTMLButtonElement>(`[data-move="${move.button}"]`);
    (pressed?.disabled ? row?.querySelector<HTMLButtonElement>('[data-move]:not(:disabled)') : pressed)?.focus();
  }, [panels]);

  if (panels.length === 0) return null;

  return (
    <ol ref={listRef} aria-label={t('viewBuilder.panelList', 'Panel list')} className="flex flex-col gap-2">
      {panels.map((panel, idx) => (
        <li
          key={panel.id}
          className="flex flex-col items-stretch justify-between gap-2 rounded-md sm:flex-row sm:items-center border border-border bg-card px-3 py-2"
        >
          <div className="min-w-0 flex-1">
            <span className="block text-control font-semibold">{t('viewBuilder:panelLabels.' + panel.primitive, panelLabels[panel.primitive] ?? panel.primitive)}</span>
            <span className="block text-control text-muted-foreground">{panelSummary(panel, t)}</span>
          </div>
          <div className="flex shrink-0 justify-end gap-1 sm:ml-2">
            <Button
              variant="ghost"
              size="sm"
              aria-label={t('viewBuilder.movePanelUp', 'Move panel {{number}} up', { number: idx + 1 })}
              data-move="up"
              disabled={idx === 0}
              onClick={() => { moved.current = { id: panel.id, button: 'up' }; onMoveUp(idx); }}
            >
              ↑
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-label={t('viewBuilder.movePanelDown', 'Move panel {{number}} down', { number: idx + 1 })}
              data-move="down"
              disabled={idx === panels.length - 1}
              onClick={() => { moved.current = { id: panel.id, button: 'down' }; onMoveDown(idx); }}
            >
              ↓
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-label={t('viewBuilder.editPanel', 'Edit panel {{number}}', { number: idx + 1 })}
              onClick={() => onEdit(idx)}
            >
              {t('viewBuilder.edit', 'Edit')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-label={t('viewBuilder.removePanel', 'Remove panel {{number}}', { number: idx + 1 })}
              onClick={() => onRemove(idx)}
            >
              {t('viewBuilder.remove', 'Remove')}
            </Button>
          </div>
        </li>
      ))}
    </ol>
  );
};

export default PanelList;
