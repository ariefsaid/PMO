import React from 'react';
import { flushSync } from 'react-dom';

type TriggerRef = React.RefObject<HTMLButtonElement | null>;

/**
 * A menu or an explanation that exists once per row or figure costs more to build than the row itself (#3757). Until somebody uses it, only its
 * button is drawn. A press, a tap or a key then builds the real menu in its place and passes that press on to it, so
 * opening, focus and motion stay the library's own.
 */
export function MenuOnDemand({ children, menu, ...button }: Omit<React.ComponentProps<'button'>, 'onClick' | 'onKeyDown' | 'ref'> & { menu: (trigger: TriggerRef) => React.ReactNode }) {
  const [wanted, setWanted] = React.useState(false);
  const trigger = React.useRef<HTMLButtonElement>(null);
  if (wanted) return menu(trigger);
  const passOn = (event: React.SyntheticEvent, again: Event) => {
    event.preventDefault();
    event.stopPropagation();
    flushSync(() => setWanted(true));
    trigger.current?.focus({ preventScroll: true });
    trigger.current?.dispatchEvent(again);
  };
  return (
    <button
      type="button"
      aria-haspopup="menu"
      aria-expanded={false}
      data-slot="dropdown-menu-trigger"
      {...button}
      onClick={(event) => passOn(event, new MouseEvent('click', { bubbles: true, cancelable: true, detail: event.detail, clientX: event.clientX, clientY: event.clientY }))}
      onKeyDown={(event) => {
        if (button['aria-haspopup'] === 'dialog') return;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') passOn(event, new KeyboardEvent('keydown', { key: event.key, bubbles: true, cancelable: true }));
      }}
    >
      {children}
    </button>
  );
}
