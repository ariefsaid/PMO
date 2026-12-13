import React from 'react';
import { Button, type ButtonSize } from '@/src/components/blocks/ActionButton';

/** An unavailable action, with an optional pointer intent signal on its wrapper. */
export const ComingSoonAction = React.forwardRef<HTMLSpanElement, React.HTMLAttributes<HTMLSpanElement> & {
  label?: string;
  size?: ButtonSize;
}>(function ComingSoonAction({ label, size, children, ...props }, ref) {
  return <span ref={ref} className="inline-flex" {...props}>
    <Button variant="outline" size={size} disabled className="pointer-events-none" aria-label={label}>
      {children}
    </Button>
  </span>;
});
