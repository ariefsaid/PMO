import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Avatar } from '@/src/components/blocks/Avatar';
import { Icon } from '@/src/components/blocks/Icon';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useBuiltInRoleName } from '@/src/hooks/useOrgRoleNames';
import { cn } from '@/src/lib/ui/cn';
import type { AccountMenu } from './AccountMenu';

type Handler = (...args: unknown[]) => unknown;
type Props = Record<string, unknown>;

/**
 * The account trigger is one button for the whole life of the shell. The menu and its positioning code load on
 * pointer or keyboard intent. Once loaded, the menu library hands its trigger props to this same button, so focus,
 * the expanded state and a held reference all survive the load. A press made while the code is still loading is
 * replayed to the library when it arrives.
 */
export const DeferredAccountMenu: React.FC<{
  showIdentity?: boolean;
  /** `rail`: the sidebar foot. The trigger spans the rail and the menu opens upward. */
  placement?: 'bar' | 'rail';
  className?: string;
}> = ({ showIdentity: showIdentityProp = false, placement = 'bar', className }) => {
  const inRail = placement === 'rail';
  const showIdentity = showIdentityProp || inRail;
  const { t } = useTranslation();
  const { currentUser } = useAuth();
  const { realRole, effectiveRole } = useEffectiveRole();
  const builtInRoleName = useBuiltInRoleName();
  const rootRef = useRef<HTMLDivElement>(null);
  const [Menu, setMenu] = useState<typeof AccountMenu | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  /** A press waiting for the menu code: the click's `detail`, which is 0 for a keyboard press. */
  const [waitingPress, setWaitingPress] = useState<number | null>(null);
  const [triggerProps, setTriggerProps] = useState<Props | null>(null);
  const libraryProps = useRef<Props>({});
  const handlers = useRef<Record<string, Handler>>({});

  const load = () => {
    if (Menu || loading) return;
    setLoading(true);
    setLoadFailed(false);
    void import('./AccountMenu').then(
      (module) => { setLoading(false); setMenu(() => module.AccountMenu); },
      (reason: unknown) => {
        setLoading(false);
        setLoadFailed(true);
        setWaitingPress(null);
        window.dispatchEvent(new PromiseRejectionEvent('unhandledrejection', {
          promise: Promise.resolve(),
          reason,
        }));
      },
    );
  };

  // The library builds new handler functions on every render. The button gets one stable function per handler name
  // that calls the newest one, so the button re-renders only when an attribute value changes.
  const takeTriggerProps = useCallback((props: object | null) => {
    libraryProps.current = (props ?? {}) as Props;
    if (!props) return setTriggerProps(null);
    const next: Props = {};
    for (const [name, value] of Object.entries(props)) {
      if (value === undefined) continue;
      next[name] = typeof value === 'function'
        ? (handlers.current[name] ??= (...args) => (libraryProps.current[name] as Handler | undefined)?.(...args))
        : value;
    }
    const names = Object.keys(next);
    setTriggerProps((current) => (
      current && names.length === Object.keys(current).length && names.every((name) => current[name] === next[name])
        ? current
        : next
    ));
  }, []);

  const attached = triggerProps !== null;
  useEffect(() => {
    if (!attached || waitingPress === null) return;
    setWaitingPress(null);
    rootRef.current?.querySelector('button')?.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: waitingPress }),
    );
  }, [attached, waitingPress]);

  const roleLabels: Record<string, string> = {
    Engineer: t('admin.roles.engineer', 'Engineer'),
    'Project Manager': t('admin.roles.projectManager', 'Project Manager'),
    Finance: t('admin.roles.finance', 'Finance'),
    Executive: t('admin.roles.executive', 'Executive'),
    Admin: t('admin.roles.admin', 'Admin'),
  };
  const role = currentUser?.built_in_role
    ? builtInRoleName(currentUser.built_in_role)
    : (realRole ?? effectiveRole);
  const roleLabel = role ? roleLabels[role] ?? role : role;

  const loadingProps: React.ComponentProps<'button'> = {
    'aria-haspopup': 'menu',
    'aria-expanded': waitingPress !== null,
    'aria-busy': loading || undefined,
    onPointerEnter: load,
    onFocus: load,
    onClick: (event) => {
      load();
      setWaitingPress((waiting) => (waiting === null ? event.detail : null));
    },
    onBlur: () => setWaitingPress(null),
    onKeyDown: (event) => { if (event.key === 'Escape') setWaitingPress(null); },
  };

  return (
    <div ref={rootRef} className={cn('relative flex shrink-0 items-center', inRail && 'w-full', className)}>
      <button
        {...(triggerProps as React.ComponentProps<'button'> | null ?? loadingProps)}
        type="button"
        aria-label={t('shell.contextBar.accountMenu', 'Account menu')}
        className={cn(
          'touch-target inline-flex h-auto min-h-11 min-w-11 max-w-[220px] shrink-0 items-center gap-2 rounded-lg border border-transparent bg-card py-1 pl-1.5 pr-2.5 hover:bg-accent',
          showIdentity && 'w-full max-w-full',
          inRail && 'bg-transparent hover:bg-accent',
        )}
      >
        <Avatar name={currentUser?.full_name} decorative fallback="U" />
        <span className={cn('min-w-0 flex-col items-start leading-tight', showIdentity ? 'flex flex-1' : 'hidden max-w-[160px] sm:flex')}>
          <span className="block max-w-full break-words text-control font-semibold">{currentUser?.full_name}</span>
          <span className="break-words text-control leading-tight text-muted-foreground">{roleLabel}</span>
        </span>
        <Icon name="chev" className={cn(inRail ? '-rotate-90' : 'rotate-90', 'text-muted-foreground [&_svg]:size-3.5', showIdentity ? 'block' : 'hidden sm:block')} />
        {loadFailed && <span className="sr-only" role="status">{t('common:errors.loadFailed', 'The account menu could not load.')}</span>}
      </button>
      {/* After the button, so the library's focus guards send Tab on to the control that follows the trigger. */}
      {Menu && <Menu containerRef={rootRef} roleLabel={roleLabel} onTriggerProps={takeTriggerProps} placement={placement} />}
    </div>
  );
};
