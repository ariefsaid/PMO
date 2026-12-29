import React from 'react';
import { Popover, PopoverContent } from '@/src/components/shadcn/popover';

/** The popover around the notification list. It holds the popover library, so the shell loads it on demand (#3534). */
export const NotificationInbox: React.FC<{
  bell: React.RefObject<HTMLButtonElement | null>;
  /** Open with no motion. */
  instant: boolean;
  /** True when a notice opened a record or the assistant: the destination takes the focus, not the bell. */
  leaving: React.RefObject<boolean>;
  onClose: () => void;
  children: React.ReactNode;
}> = ({ bell, instant, leaving, onClose, children }) => (
  <Popover
    open
    onOpenChange={(next, { event, reason }) => {
      if (next) return;
      // The bell closes the list itself: a press on it must not close and then open again.
      const onBell = [event.target, (event as FocusEvent).relatedTarget].some((node) => node instanceof Node && bell.current?.contains(node));
      if (reason === 'escape-key' || !onBell) onClose();
    }}
  >
    {/* #2086: the inbox is a labelled group, so the bell only says whether it is open. */}
    <PopoverContent
      role="group"
      aria-labelledby="notification-bell-inbox-heading"
      anchor={bell}
      data-instant={instant || undefined}
      align="end"
      sideOffset={8}
      finalFocus={() => (leaving.current ? false : bell.current)}
      className="block w-80 max-w-[calc(100vw-2rem)] p-1.5"
    >
      {children}
    </PopoverContent>
  </Popover>
);
