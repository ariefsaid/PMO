import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { cn } from '@/src/components/shadcn/cn';
import { Icon } from '@/src/components/blocks/Icon';
import { Button, buttonVariants } from '@/src/components/shadcn/button';

export interface AccessDeniedProps {
  /** Region heading. Defaults to a generic no-access title. */
  title?: string;
  /** Supporting copy explaining who the surface is for. */
  sub?: string;
  /** Back action handler (e.g. navigate to the dashboard). */
  onBack?: () => void;
  /** Render the back action as a link to this path instead of a button. */
  backTo?: string;
  /** Override the whole back-button label (rare; prefer `parent`). */
  backLabel?: string;
  /** Name of the parent page the back action returns to ("Back to {parent}"). Defaults to the dashboard. */
  parent?: string;
  /** `noAccess` (default) or `notFound`: same card, different glyph. */
  variant?: 'noAccess' | 'notFound';
  className?: string;
}

/**
 * The single shared page-level "you don't have access to this page" surface (A-8).
 *
 * A CLARITY projection of the RBAC view-gates (rbac-visibility reading-rule 3): RLS/RPC
 * is the enforcement authority — this is a clean read-only denied state for a role that
 * reaches a page (via deep-link or ⌘K) it has no nav for. It is a titled landmark region
 * with a single keyboard-reachable Back action, never a wall of dead buttons.
 *
 * Strictly DESIGN.md tokens — mirrors the `ListState` empty surface (lock glyph + muted copy +
 * a primary action), so the three page gates read identically.
 */
export const AccessDenied: React.FC<AccessDeniedProps> = (props) => {
  const { t } = useTranslation('common');
  return <AccessDeniedView
    {...props}
    title={props.title ?? t('ui.accessDenied.title', "You don't have access to this page")}
    sub={props.sub ?? t('ui.accessDenied.sub', 'This area is limited to roles that need it. If you think this is a mistake, contact your administrator.')}
    backLabel={props.backLabel ?? (props.parent
      ? t('shell.backBar.label', 'Back to {{label}}', { label: props.parent })
      : t('notFound.back', 'Back to Dashboard'))}
  />;
};

const AccessDeniedView: React.FC<AccessDeniedProps> = ({
  title,
  sub,
  onBack,
  backTo,
  backLabel,
  variant = 'noAccess',
  className,
}) => (
  <section
    role="region"
    aria-label={title}
    className={cn(
      'flex flex-col items-center justify-center gap-3 rounded-card border border-border bg-card px-6 py-14 text-center',
      className,
    )}
  >
    <Icon name={variant === 'notFound' ? 'alert' : 'lock'} aria-hidden className="size-6 text-muted-foreground" strokeWidth={1.75} />
    <h1 className="text-group font-semibold">{title}</h1>
    <div className="max-w-[44ch] text-control text-muted-foreground">{sub}</div>
    {backTo ? (
      <Link to={backTo} className={cn(cn('touch-target', buttonVariants({ variant: 'default', size: 'default' })), 'mt-1 pointer-coarse:min-h-11')}>
        <Icon name="back" className="size-4" />
        {backLabel}
      </Link>
    ) : (
      <Button type="button" variant="default" size="sm" onClick={onBack} className="touch-target mt-1">
        <Icon name="back" />
        {backLabel}
      </Button>
    )}
  </section>
);
