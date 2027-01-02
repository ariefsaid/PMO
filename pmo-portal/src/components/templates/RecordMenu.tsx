import React from 'react';
import { Menu } from '@/src/components/shadcn/menu';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { cn } from '@/src/lib/ui/cn';
import { Icon } from '@/src/components/blocks/Icon';
import { menuItemClass, menuItemDanger, menuPopupClass, menuPopupOrigin, menuSeparatorClass } from '@/src/lib/ui/menuStyles';
import { useOverlayPortalContainer } from '@/src/hooks/useOverlayPortalContainer';

export interface RecordMenuItem {
  key: string;
  label: string;
  onSelect: () => void;
  /** Destructive verb: tinted, and set apart from the safe items above it by a divider. */
  danger?: boolean;
  /** A line under this item sets the record's other main step apart from the quiet items below it. */
  dividerAfter?: boolean;
  disabled?: boolean;
  testId?: string;
}

export interface RecordMenuProps {
  items: RecordMenuItem[];
  /** Accessible name of the trigger and the menu. */
  ariaLabel: string;
  /** Visible trigger text; omitted = the quiet ⋯ icon trigger. */
  label?: string;
  side?: 'top' | 'bottom';
  triggerClassName?: string;
}

/** Record action menu on Base UI Menu with the shared menu look: focus, arrow keys, Escape, outside-press and positioning come from the library. */
export const RecordMenu: React.FC<RecordMenuProps> = ({ items, ariaLabel, label, side = 'bottom', triggerClassName }) => {
  const rootRef = React.useRef<HTMLDivElement>(null);
  const portalContainer = useOverlayPortalContainer(rootRef);
  if (items.length === 0) return null;
  return (
    <div ref={rootRef} className="contents">
    <Menu.Root modal={false}>
      <Menu.Trigger
        aria-label={ariaLabel}
        className={label ? buttonClasses('outline', 'sm', cn('gap-1', triggerClassName)) : buttonClasses('outline', 'icon', cn('touch-target', triggerClassName))}
      >
        {label ? (
          <>
            {label}
            <Icon name="chev" aria-hidden className="size-3.5 rotate-90" />
          </>
        ) : (
          <span aria-hidden className="text-base leading-none">⋯</span>
        )}
      </Menu.Trigger>
      <Menu.Portal container={portalContainer}>
        <Menu.Positioner data-base-ui-swipe-ignore side={side} align="end" sideOffset={side === 'top' ? 8 : 4} collisionPadding={12} className="z-50">
          <Menu.Popup aria-label={ariaLabel} className={cn(menuPopupClass, 'min-w-48')} style={menuPopupOrigin}>
            {items.map((item, i) => (
              <React.Fragment key={item.key}>
                {i > 0 && (items[i - 1].dividerAfter || (item.danger && !items[i - 1].danger)) && <Menu.Separator className={menuSeparatorClass} />}
                <Menu.Item
                  data-testid={item.testId}
                  disabled={item.disabled}
                  className={cn(menuItemClass, 'min-h-10', item.danger && menuItemDanger)}
                  onClick={item.onSelect}
                >
                  {item.label}
                </Menu.Item>
              </React.Fragment>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
    </div>
  );
};
