import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Menu } from '@/src/components/shadcn/menu';
import { Avatar } from '@/src/components/blocks/Avatar';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';
import type { Role } from '@/src/auth/AuthContext';
import { VIEW_AS_JOB_ROLES } from '@/src/auth/viewAsJobRoles';
import { useBuiltInRoleName } from '@/src/hooks/useOrgRoleNames';
import { UserRole } from '@/types';
import { cn } from '@/src/lib/ui/cn';
import { menuItemClass, menuPopupClass, menuPopupOrigin, menuSeparatorClass } from '@/src/lib/ui/menuStyles';
import { Icon } from '@/src/components/blocks/Icon';
import { HELP_URL } from '@/src/lib/legalConfig';
import { useTheme } from '@/src/hooks/useTheme';
import { useTextSize, type TextSize } from '@/src/hooks/useTextSize';
import { useOrgFeatures } from '@/src/hooks/useOrgFeatures';
import { useOverlayPortalContainer } from '@/src/hooks/useOverlayPortalContainer';

const SHOW_LEGAL_SUPPORT = false;

const IMPERSONATION_ROLES = Object.values(UserRole).filter((r) => r !== UserRole.Admin) as Role[];

/**
 * FIN-S9: the personal M365 connect doorway (/integrations), moved here from the rail. Shown only to an entitled
 * org (the `m365_integration` entitlement defaults OFF), so a non-entitled org sees no dead link. Mounted only while
 * the menu is open, so the entitlement read costs nothing until then.
 */
const MyIntegrationsItem: React.FC<{ className: string }> = ({ className }) => {
  const { t } = useTranslation();
  const { data: orgFeatures } = useOrgFeatures();
  if (orgFeatures?.m365_integration !== true) return null;
  return (
    <Menu.LinkItem render={<Link to="/integrations" />} className={className}>
      <Icon name="plug" className="text-muted-foreground [&_svg]:size-[17px]" />
      {t('shell.nav.integrations', 'My integrations')}
    </Menu.LinkItem>
  );
};

/**
 * AccountMenu — the ONE responsive avatar/identity account control in the top bar
 * (AC-ACCT-001), on Base UI Menu: focus, arrow/Home/End roving, Tab/Escape dismissal, focus return and
 * flip/clamp positioning come from the library. It is the sole home of:
 *   - the signed-in identity;
 *   - the Profile & preferences link (`/settings/profile`, still directly routable);
 *   - the Theme section (Light / Dark `menuitemradio`, driven by `useTheme`);
 *   - the sample-org-only, view-only View-as-role section (gated by `canImpersonate`);
 *   - Sign out.
 *
 * Authority contracts preserved: `canImpersonate` remains the sole UI eligibility input and
 * `viewAs` remains view-only; `useTheme` remains responsible for the document class + best-effort
 * storage; `signOut` is the auth context action. No new fetch, subscription, or persistence.
 */
const TEXT_SIZES: TextSize[] = ['default', 'large', 'larger'];

/** Hands the library's trigger props to the shell's own button, which is in the page before this code loads. */
const TriggerProps: React.FC<{ props: object; onProps: (props: object | null) => void }> = ({ props, onProps }) => {
  useLayoutEffect(() => { onProps(props); });
  useLayoutEffect(() => () => onProps(null), [onProps]);
  return null;
};

/** The menu behind the account trigger. `DeferredAccountMenu` owns the trigger button and loads this file on intent. */
export const AccountMenu: React.FC<{
  /** The element that holds the shell's trigger button: it tells the popup which modal it belongs to. */
  containerRef: React.RefObject<HTMLElement | null>;
  /** The signed-in person's job role or access level, as the trigger shows it. */
  roleLabel: string | null | undefined;
  onTriggerProps: (props: object | null) => void;
  /** `rail`: the sidebar foot. The menu opens upward. */
  placement?: 'bar' | 'rail';
}> = ({ containerRef, roleLabel: chipRole, onTriggerProps, placement = 'bar' }) => {
  const inRail = placement === 'rail';
  const { t } = useTranslation();
  const { currentUser, signOut } = useAuth();
  const { realRole, effectiveRole, canImpersonate, viewAs, effectiveJobRole } = useEffectiveRole();
  const jobRoleName = useBuiltInRoleName();
  const roleNames: Record<string, string> = {
    Engineer: t('admin.roles.engineer', 'Engineer'),
    'Project Manager': t('admin.roles.projectManager', 'Project Manager'),
    Finance: t('admin.roles.finance', 'Finance'),
    Executive: t('admin.roles.executive', 'Executive'),
    Admin: t('admin.roles.admin', 'Admin'),
  };
  const roleName = (role: string | null | undefined) => (role ? roleNames[role] ?? role : role);
  const { theme, setTheme } = useTheme();
  const { textSize, setTextSize } = useTextSize();
  const positionerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const portalContainer = useOverlayPortalContainer(containerRef);
  const [menuOpen, setMenuOpen] = useState(false);
  const [viewport, setViewport] = useState(() => typeof window === 'undefined'
    ? { width: 1280, height: 800 }
    : { width: window.innerWidth, height: window.innerHeight });

  useEffect(() => {
    const updateViewport = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', updateViewport);
    return () => window.removeEventListener('resize', updateViewport);
  }, []);

  const zoom = textSize === 'larger' ? 1.25 : textSize === 'large' ? 1.125 : 1;

  useLayoutEffect(() => {
    if (!menuOpen) return;

    let frame = 0;
    const correctPosition = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          const menu = menuRef.current;
          const positioner = positionerRef.current;
          if (!menu || !positioner) return;

          const bounds = menu.getBoundingClientRect();
          const padding = 12;
          const horizontalCorrection = bounds.left < padding
            ? padding - bounds.left
            : bounds.right > viewport.width - padding
              ? viewport.width - padding - bounds.right
              : 0;
          const verticalCorrection = bounds.top < padding
            ? padding - bounds.top
            : bounds.bottom > viewport.height - padding
              ? viewport.height - padding - bounds.bottom
              : 0;
          // The positioner cancels the page zoom (index.css), so its offset is in on-screen pixels.
          positioner.style.translate = `${horizontalCorrection}px ${verticalCorrection}px`;
        });
      });
    };

    correctPosition();
    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(correctPosition);
    if (menuRef.current) resizeObserver?.observe(menuRef.current);
    if (positionerRef.current) resizeObserver?.observe(positionerRef.current);
    window.addEventListener('resize', correctPosition);
    window.addEventListener('scroll', correctPosition, true);

    return () => {
      cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', correctPosition);
      window.removeEventListener('scroll', correctPosition, true);
    };
  }, [menuOpen, viewport.width, viewport.height, zoom]);

  const rowBase = cn(menuItemClass, 'transition-colors');
  const rowClass = cn(rowBase, 'text-foreground data-[highlighted]:bg-accent');
  const radioClass = cn(
    rowBase,
    'text-foreground data-[highlighted]:bg-accent data-[checked]:bg-primary/10 data-[checked]:font-medium data-[checked]:text-nav-active-text',
  );
  const groupLabelClass = 'px-2.5 pt-1 pb-0.5 text-control font-medium text-muted-foreground';
  const sep = <Menu.Separator className={menuSeparatorClass} />;
  const textSizeLabel = (size: TextSize) =>
    size === 'default' ? t('profilePreferences:textSize.default', 'Default') : size === 'large' ? t('profilePreferences:textSize.large', 'Large') : t('profilePreferences:textSize.larger', 'Larger');

  // The library's two focus guards sit after the shell's button, not around it. Tab from the trigger would reach the
  // first guard, which closes the menu. Focusing the second guard runs the library's own handler for Tab from the
  // trigger: it moves focus into the open menu.
  const enterOpenMenuOnTab = (event: React.KeyboardEvent<HTMLElement>) => {
    if (!menuOpen || event.key !== 'Tab' || event.shiftKey) return;
    // The portal adds its own guards, marked with `data-type`. The trigger's two guards carry no such mark.
    const guards = event.currentTarget.parentElement
      ?.querySelectorAll<HTMLElement>(':scope > [data-base-ui-focus-guard]:not([data-type])') ?? [];
    if (guards.length !== 2) return;
    event.preventDefault();
    guards[1].focus();
  };

  return (
      <Menu.Root open={menuOpen} onOpenChange={setMenuOpen}>
        <Menu.Trigger
          onKeyDown={enterOpenMenuOnTab}
          render={(props) => <TriggerProps props={props} onProps={onTriggerProps} />}
        />
        <Menu.Portal container={portalContainer}>
          <Menu.Positioner ref={positionerRef} side={inRail ? 'top' : 'bottom'} align={inRail ? 'start' : 'end'} sideOffset={8} collisionPadding={12} collisionAvoidance={{ side: 'none', align: 'shift' }} className="z-50">
            <Menu.Popup
              ref={menuRef}
              aria-label={t('shell.contextBar.accountMenu', 'Account menu')}
              className={cn(menuPopupClass, 'w-[min(320px,calc(100vw/var(--app-zoom)_-_24px))] max-h-[calc(100dvh/var(--app-zoom)_-_var(--header-h)_-_16px)]')}
              style={{
                ...menuPopupOrigin,
                maxWidth: `${Math.max(160, viewport.width - 24) / zoom}px`,
                // The popup is zoomed and the measured space is not, so the limit is divided by the zoom.
                maxHeight: `min(calc(var(--available-height) / ${zoom}), ${Math.max(0, viewport.height - 24) / zoom}px)`,
              }}
            >
              {/* Signed-in identity header */}
              <div className="flex items-center gap-2.5 px-2.5 py-2">
                <Avatar name={currentUser?.full_name} size="md" decorative />
                <span className="min-w-0">
                  <span className="block break-words text-control font-semibold leading-tight">{currentUser?.full_name}</span>
                  <span className="block break-words text-control leading-tight text-muted-foreground">{chipRole}</span>
                </span>
              </div>

              {sep}

              {/* Profile & preferences — same translated label the direct route/breadcrumb uses. */}
              <Menu.LinkItem render={<Link to="/settings/profile" />} className={rowClass}>
                <Icon name="pencil" className="text-muted-foreground [&_svg]:size-[17px]" />
                {t('shell.nav.profileSettings', 'Profile & preferences')}
              </Menu.LinkItem>
              <MyIntegrationsItem className={rowClass} />

              {sep}

              {/* Theme — explicit choices leave the popup open so the new selection is seen/announced. */}
              <Menu.Group>
                <Menu.GroupLabel className={groupLabelClass}>{t('shell.contextBar.themeHeading', 'Theme')}</Menu.GroupLabel>
                <Menu.RadioGroup value={theme} onValueChange={(v) => setTheme(v as typeof theme)}>
                  <Menu.RadioItem value="light" closeOnClick={false} className={radioClass}>
                    <Icon name="sun" className="text-muted-foreground [&_svg]:size-[15px]" />
                    {t('shell.contextBar.themeLight', 'Light')}
                  </Menu.RadioItem>
                  <Menu.RadioItem value="dark" closeOnClick={false} className={radioClass}>
                    <Icon name="moon" className="text-muted-foreground [&_svg]:size-[15px]" />
                    {t('shell.contextBar.themeDark', 'Dark')}
                  </Menu.RadioItem>
                </Menu.RadioGroup>
              </Menu.Group>

              {sep}
              <Menu.Group>
                <Menu.GroupLabel className={groupLabelClass}>{menuOpen && t('profilePreferences:textSize.label', 'Text size')}</Menu.GroupLabel>
                <Menu.RadioGroup value={textSize} onValueChange={(v) => setTextSize(v as TextSize)}>
                  {menuOpen && TEXT_SIZES.map((size) => (
                    <Menu.RadioItem key={size} value={size} closeOnClick={false} className={radioClass}>
                      {textSizeLabel(size)}
                    </Menu.RadioItem>
                  ))}
                </Menu.RadioGroup>
              </Menu.Group>

              {/* Sample-org-only, view-only role preview — gated by the existing canImpersonate. */}
              {canImpersonate && (
                <>
                  {sep}
                  <Menu.Group>
                    <Menu.GroupLabel className={groupLabelClass}>{t('shell.contextBar.viewAsRoleHeading', 'View as role')}</Menu.GroupLabel>
                    {effectiveRole !== realRole && (
                      <Menu.Item onClick={() => viewAs(null)} className={rowClass}>
                        {t('shell.contextBar.returnToAdmin', 'Return to Admin')}
                      </Menu.Item>
                    )}
                    <Menu.RadioGroup value={effectiveJobRole ? null : effectiveRole} onValueChange={(v) => viewAs(v as Role)}>
                      {IMPERSONATION_ROLES.map((role) => (
                        <Menu.RadioItem key={role} value={role} className={radioClass}>
                          {roleName(role)}
                        </Menu.RadioItem>
                      ))}
                    </Menu.RadioGroup>
                  </Menu.Group>
                  <Menu.Group>
                    <Menu.GroupLabel className={groupLabelClass}>{menuOpen && t('profilePreferences:viewAsJobRole', 'Job role')}</Menu.GroupLabel>
                    <Menu.RadioGroup value={effectiveJobRole ?? null}>
                      {menuOpen && VIEW_AS_JOB_ROLES.map(({ key, base }) => (
                        <Menu.RadioItem key={key} value={key} onClick={() => viewAs(base, key)} className={radioClass}>
                          {jobRoleName(key)}
                        </Menu.RadioItem>
                      ))}
                    </Menu.RadioGroup>
                  </Menu.Group>
                </>
              )}

              {SHOW_LEGAL_SUPPORT && (
                <>
                  {sep}
                  <Menu.Group>
                    <Menu.GroupLabel className={groupLabelClass}>{t('shell.contextBar.legalAndSupport', 'Legal & support')}</Menu.GroupLabel>
                    <Menu.LinkItem render={<Link to="/terms" />} className={rowClass}>
                      {t('shell.contextBar.terms', 'Terms')}
                    </Menu.LinkItem>
                    <Menu.LinkItem render={<Link to="/privacy" />} className={rowClass}>
                      {t('shell.contextBar.privacy', 'Privacy')}
                    </Menu.LinkItem>
                  </Menu.Group>
                </>
              )}

              {HELP_URL && (
                <Menu.LinkItem
                  render={<a href={HELP_URL} target="_blank" rel="noopener noreferrer" />}
                  aria-label={t('shell.contextBar.helpWhatsApp', 'Help, contact support via WhatsApp')}
                  className={rowClass}
                >
                  <Icon name="message" className="text-muted-foreground [&_svg]:size-[17px]" />
                  {t('shell.contextBar.help', 'Help')}
                </Menu.LinkItem>
              )}

              {sep}
              <Menu.Item onClick={() => void signOut()} className={cn(rowBase, 'text-destructive-text data-[highlighted]:bg-accent')}>
                <Icon name="alert" className="[&_svg]:size-[17px]" />
                {t('shell.contextBar.signOut', 'Sign out')}
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
  );
};
