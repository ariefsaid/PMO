import React from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { cn } from '@/src/components/shadcn/cn';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';

export interface ReasonLineProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> {
  /** One sentence that names the cause: the role, the state of the record, or a setting and who owns it. */
  children: React.ReactNode;
  link?: { label: string; to: string };
  /** Shows a × for a line that answers a one-time event, such as a link that did not open. */
  onClose?: () => void;
}

/** One quiet sentence that says why an action or a part of the page is not here. A fault with a Retry is a `ListState` error. */
export const ReasonLine: React.FC<ReasonLineProps> = ({ children, link, onClose, className, ...rest }) => {
  const { t } = useTranslation();
  return (
    <div role="status" className={cn('flex min-w-0 items-start gap-x-2 text-control text-muted-foreground', className)} {...rest}>
      <span className="flex h-lh shrink-0 items-center">
        <Icon name="info" aria-hidden className="size-4" />
      </span>
      <span className="min-w-0 break-words">
        {children}
        {link && <>{' '}<Link to={link.to} className="text-primary-text underline-offset-4 hover:underline">{link.label}</Link></>}
      </span>
      {onClose && (
        <Button variant="ghost" size="sm" iconOnly aria-label={t('entityForm.close', 'Close')} onClick={onClose} className="touch-target -my-1 ms-auto shrink-0">
          <Icon name="x" aria-hidden className="size-4" />
        </Button>
      )}
    </div>
  );
};
