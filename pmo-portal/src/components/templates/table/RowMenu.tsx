import React from 'react';
import { Menu } from '@/src/components/shadcn/menu';
import {
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/src/components/shadcn/dropdown-menu';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/src/components/blocks/Icon';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { menuPopupOrigin } from '@/src/lib/ui/menuStyles';
import { MenuOnDemand } from '@/src/components/blocks/MenuOnDemand';
import { MenuReason } from './MenuReason';
import { useOverlayPortalContainer } from '@/src/hooks/useOverlayPortalContainer';

export interface RowMenuItem {
  label: string;
  onClick: () => void;
  danger?: boolean;
  /** Dimmed, announced disabled and unclickable — e.g. a per-row action already in flight (AC-PDF-011). */
  disabled?: boolean;
}

/**
 * Overflow row actions menu on Base UI Menu (focus, roving keys, dismissal, flip/clamp positioning come from the
 * library). Default trigger is a quiet ⋯ glyph; when `label` is passed it is a small outline button showing that text
 * (e.g. "Link…") — exported as `MenuButton` for one labelled action per row; `ariaLabel` names the trigger for its row.
 * `reason` says at the foot of the menu why it holds fewer actions than the person may expect.
 */
export const RowMenu: React.FC<{ items: RowMenuItem[]; label?: string; ariaLabel?: string; onOpenChange?: (open: boolean) => void; reason?: string }> = ({ items, label, ariaLabel, onOpenChange, reason }) => {
  const { t } = useTranslation('projects');
  const reasonId = React.useId();
  const rootRef = React.useRef<HTMLDivElement>(null);
  const portalContainer = useOverlayPortalContainer(rootRef);
  const trigger = {
    'aria-label': ariaLabel ?? (label ? undefined : t('table.rowActions', 'Row actions')),
    // Always visible (AC-W2-IXD-006): reachable on touch + keyboard without a hover. Touch targets ≥44px
    // come from the `.touch-target` utility (coarse-pointer min hit area).
    className: label
      ? buttonClasses('outline', 'sm', 'touch-target gap-1')
      : 'touch-target grid size-7 place-items-center rounded-md text-muted-foreground transition-[opacity,background-color] hover:bg-accent hover:text-foreground',
    children: label ? (
      <>
        {label}
        <Icon name="chev" aria-hidden className="size-3.5 rotate-90 text-muted-foreground" />
      </>
    ) : (
      <span aria-hidden className="text-base leading-none">
        ⋯
      </span>
    ),
  };
  return (
    // Keeps row-level click handlers (DataTable onActivate) from seeing trigger or item clicks.
    <div ref={rootRef} className="contents" onClick={(e) => e.stopPropagation()}>
      <MenuOnDemand {...trigger} menu={(ref) => (
      <DropdownMenu onOpenChange={onOpenChange}>
        <DropdownMenuTrigger ref={ref} {...trigger} />
        <DropdownMenuPortal container={portalContainer}>
          {/* The toast stack is pinned to z-index 1000 (Toaster style) and may overlap the bottom row; keep row actions above it. */}
          {/* Inside a drawer a mouse press here would start the drawer's swipe, which takes the click from the item (#3851). */}
          <Menu.Positioner data-base-ui-swipe-ignore side="bottom" align="end" sideOffset={4} collisionPadding={16} style={{ zIndex: 1010 }}>
            <Menu.Popup aria-describedby={reason ? reasonId : undefined} className="popup-anim z-50 min-w-32 origin-(--transform-origin) overflow-y-auto rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none" style={menuPopupOrigin}>
              {items.map((item, i) => {
                // Spatially separate the first danger item from the non-danger items above it.
                const needsSep = item.danger && i > 0 && !items[i - 1].danger;
                // Keyed by label, not position: an item that arrives late must not rebuild (and unfocus) the items below it.
                const repeat = items.slice(0, i).filter((other) => other.label === item.label).length;
                return (
                  <React.Fragment key={`${item.label}-${repeat}`}>
                    {needsSep && <DropdownMenuSeparator />}
                    <DropdownMenuItem
                      disabled={item.disabled}
                      onClick={item.onClick}
                      variant={item.danger ? 'destructive' : 'default'}
                    >
                      {item.label}
                    </DropdownMenuItem>
                  </React.Fragment>
                );
              })}
              {reason && <MenuReason id={reasonId}>{reason}</MenuReason>}
            </Menu.Popup>
          </Menu.Positioner>
        </DropdownMenuPortal>
      </DropdownMenu>
      )} />
    </div>
  );
};

export const MenuButton = RowMenu;
