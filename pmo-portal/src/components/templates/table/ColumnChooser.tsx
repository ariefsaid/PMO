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
        {hiddenCount > 0 && (
          <span
            data-testid="list-columns-hidden-count"
            className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-secondary px-1 text-support font-semibold tabular text-muted-foreground"
          >
            {columns.length - hiddenCount}/{columns.length}
          </span>
        )}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="bottom" align="end" sideOffset={4} collisionPadding={12} className="z-50">
          <Menu.Popup
            aria-label={t('table.columns', 'Columns')}
            className={cn(menuPopupClass, 'min-w-[200px]')}
            style={menuPopupOrigin}
          >
            {columns.map((col) => {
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
            })}
            {hiddenCount > 0 && onReset && (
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
