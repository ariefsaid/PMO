import React from 'react';
import { useTranslation } from 'react-i18next';
import { Menu } from '@/src/components/shadcn/menu';
import { menuItemClass, menuPopupClass, menuPopupOrigin } from '@/src/lib/ui/menuStyles';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { cn } from '@/src/lib/ui/cn';
import type { ListColumnsConfig } from './useColumnVisibility';

export type ColumnChooserProps = Omit<ListColumnsConfig, 'hidden'> & {
  className?: string;
  compact?: boolean;
};

/** Consecutive columns of one group, in order. Columns without a group each stand alone. */
function runsOf(columns: ColumnChooserProps['columns']): Array<{ key: string; group: string | undefined; items: ColumnChooserProps['columns'] }> {
  const runs: Array<{ key: string; group: string | undefined; items: ColumnChooserProps['columns'] }> = [];
  for (const col of columns) {
    const last = runs.at(-1);
    if (last && col.group !== undefined && last.group === col.group) last.items = [...last.items, col];
    else runs.push({ key: `${col.group ?? 'plain'}:${col.key}`, group: col.group, items: [col] });
  }
  return runs;
}

/**
 * Toolbar column chooser popover: lets a person show or hide table columns,
 * persisted per person and per list via `useColumnVisibility`.
 */
export const ColumnChooser: React.FC<ColumnChooserProps> = ({
  columns,
  hiddenKeys,
  onChange,
  onReset,
  pending,
  compact,
  className,
  note,
}) => {
  const { t } = useTranslation('ui');
  if (columns.length === 0) return null;

  const hiddenCount = columns.filter((col) => !col.locked && hiddenKeys.has(col.key)).length;

  const toggle = (key: string) => {
    const next = new Set(hiddenKeys);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onChange(next);
  };

  return (
    <Menu.Root>
      <Menu.Trigger
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="list-columns-button"
            title={compact ? t('table.columns', 'Columns') : undefined}
            disabled={pending}
            aria-busy={pending ? 'true' : undefined}
            className={cn('shrink-0', className)}
          />
        }
      >
        <Icon name="cols" />
        <span className={compact ? 'sr-only' : undefined}>{t('table.columns', 'Columns')}</span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="bottom" align="end" sideOffset={4} collisionPadding={12} className="z-50">
          <Menu.Popup
            aria-label={t('table.columns', 'Columns')}
            className={cn(menuPopupClass, 'min-w-[200px]')}
            style={menuPopupOrigin}
          >
            {note && (
              <div className="flex items-start justify-between gap-3 border-b border-border px-3 py-2">
                <div className="min-w-0">
                  <p className="text-control font-medium" data-testid="column-chooser-count">
                    {t('table.columnsCount', { defaultValue: '{{shown}} of {{total}} columns', shown: columns.filter((c) => c.locked || !hiddenKeys.has(c.key)).length, total: columns.length })}
                  </p>
                  <p className="text-label text-muted-foreground">{note}</p>
                </div>
                {hiddenCount > 0 && onReset && (
                  <Menu.Item onClick={onReset} className={cn(menuItemClass, 'w-auto shrink-0 text-primary-text font-medium')}>
                    {t('table.defaultColumns', 'Default')}
                  </Menu.Item>
                )}
              </div>
            )}
            {runsOf(columns).map((run) => {
              const items = run.items.map((col) => {
                const checked = col.locked || !hiddenKeys.has(col.key);
                return (
                  <Menu.CheckboxItem
                    key={col.key}
                    checked={checked}
                    disabled={col.locked}
                    closeOnClick={false}
                    onCheckedChange={() => {
                      if (!col.locked) toggle(col.key);
                    }}
                    className={cn(menuItemClass, 'justify-between gap-3')}
                  >
                    <span className="truncate">{col.label}</span>
                    <span
                      aria-hidden="true"
                      className={cn(
                        'inline-flex size-4 shrink-0 items-center justify-center rounded border',
                        checked
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-input bg-background',
                        col.locked && 'opacity-50',
                      )}
                    >
                      {checked && <Icon name="check" className="size-3" />}
                    </span>
                  </Menu.CheckboxItem>
                );
              });
              // A group is a named group of items, so a screen reader announces its name as it enters it.
              return run.group === undefined ? <React.Fragment key={run.key}>{items}</React.Fragment> : (
                <Menu.Group key={run.key}>
                  <Menu.GroupLabel className="px-3 pb-1 pt-2 text-label font-medium text-muted-foreground">{run.group}</Menu.GroupLabel>
                  {items}
                </Menu.Group>
              );
            })}
            {hiddenCount > 0 && onReset && !note && (
              <>
                <Menu.Separator className="my-1 h-px bg-border" />
                <Menu.Item onClick={onReset} className={cn(menuItemClass, 'text-primary-text font-medium')}>
                  {t('table.resetColumns', 'Reset columns')}
                </Menu.Item>
              </>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
};
