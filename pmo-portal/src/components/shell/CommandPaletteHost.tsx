import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { CommandPalette, type PaletteItem } from './CommandPalette';
import { useMenuSwitchOn } from '@/src/hooks/useClearanceMenuOn';
import { modulesForRoleWithOperator } from './routeMatch';
import { useRecordSearch } from '@/src/hooks/useRecordSearch';
import { usePermission } from '@/src/auth/usePermission';
import { buildViewsPaletteItems } from '@/src/lib/viewspec/paletteItems';
import { buildSettingsPaletteItems } from '@/src/lib/orgSettingsPalette';
import { FEATURE_ENV_DEFAULT, type EntitleableKey } from '@/src/lib/features';
import { i18next } from '@/src/lib/i18n';
import { UserRole } from '@/types';
import type { Role } from '@/src/auth/AuthContext';

export interface CommandPaletteHostProps {
  open: boolean;
  onClose: () => void;
  returnFocusTo: HTMLElement | null;
  realRole: UserRole | string | null | undefined;
  isOperator: boolean;
  needsOperatorRecovery: boolean;
  orgFeatures: Partial<Record<EntitleableKey, boolean>> | undefined;
  userViewsEntitled: boolean;
  userViewsList: { id: string; name: string; description?: string | null }[] | undefined;
  /** Present only when the assistant is entitled; the palette then offers "Ask AI". */
  onAskAi?: (query: string) => void;
}

/**
 * The command palette with everything only it needs: the record index (six list reads while open, #840), the navigate, settings and
 * views rows, and their builders. Loaded as one chunk (#3041) so the first download carries none of it; the shell prefetches the chunk
 * when idle so the shortcut still opens it at once. Same rows, order and states as when this lived in the shell.
 */
export function CommandPaletteHost({
  open, onClose, returnFocusTo, realRole, isOperator, needsOperatorRecovery, orgFeatures, userViewsEntitled, userViewsList, onAskAi,
}: CommandPaletteHostProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const recordSearch = useRecordSearch(navigate, { enabled: open });
  const may = usePermission();
  const paymentRequestsEnabled = useMenuSwitchOn('paymentRequests');

  const openModules = useMemo(
    () => (realRole ? modulesForRoleWithOperator(realRole as UserRole, isOperator) : [])
        .filter((module) => !module.feature || (orgFeatures?.[module.feature] ?? FEATURE_ENV_DEFAULT[module.feature]) === true)
        .filter((module) => !module.unlessFeature || (orgFeatures?.[module.unlessFeature] ?? FEATURE_ENV_DEFAULT[module.unlessFeature]) !== true)
        .filter((module) => module.module !== 'views' || userViewsEntitled)
        // Payment requests have no entry and no shortcut while the organisation keeps them off.
        .filter((module) => (module.path !== '/payment-requests' && module.path !== '/finance/payment-lists') || paymentRequestsEnabled)
        .filter((module) => !module.permission || may(module.permission[0], module.permission[1])),
    [realRole, isOperator, orgFeatures, userViewsEntitled, may, paymentRequestsEnabled],
  );
  const listOpen = (path: string) => openModules.some((module) => module.path === path);

  const items = useMemo<PaletteItem[]>(
    () => (!open ? [] : [
      ...recordSearch.records,
      ...openModules.map((m) => ({
          id: `nav-${m.module}`,
          group: 'Navigate',
          title: m.module === 'administration'
            ? t('shell.nav.administration', 'Administration')
            : m.labelKey ? t(m.labelKey, m.label) : m.label,
          sub: m.module === 'my-tasks'
            ? t('shell.nav.myTasksHint', 'Your assigned work across projects')
            : undefined,
          icon: m.icon,
          run: () => navigate(m.path),
        })),
      // The one Administration section a Project Administrator manages; the module entry itself opens Users, which refuses them.
      ...(realRole === UserRole.Engineer && may('manage', 'scheduledReport') ? [{
        id: 'nav-administration-scheduled-reports',
        group: 'Navigate' as const,
        title: t('emailNotifications:scheduled.title', 'Scheduled reports'),
        icon: 'admin' as const,
        run: () => navigate('/administration/scheduled-reports'),
      }] : []),
      ...(needsOperatorRecovery ? [{
        id: 'nav-administration-check',
        group: 'Navigate' as const,
        title: t('admin.access.checkEntry', 'Check Administration access'),
        icon: 'admin' as const,
        run: () => navigate('/administration/users'),
      }] : []),
      // "Settings" group: every organisation setting this role may change, found by name in either language (#2746)
      ...buildSettingsPaletteItems(t, i18next, realRole as unknown as Role | undefined, navigate),
      // "Views" group — appended after "Navigate" when the feature is on (FR-VR-070..071)
      ...(userViewsEntitled
        ? buildViewsPaletteItems(userViewsList, navigate)
        : []),
    ]),
    [open, navigate, recordSearch.records, openModules, realRole, needsOperatorRecovery, t, userViewsList, userViewsEntitled, may],
  );

  return (
    <CommandPalette
      open={open}
      items={items}
      onClose={onClose}
      returnFocusTo={returnFocusTo}
      loading={recordSearch.nothingAnswered}
      loadingMore={recordSearch.isPending && !recordSearch.nothingAnswered}
      error={recordSearch.isError}
      onRetry={recordSearch.refetch}
      searchWorkOrders={listOpen('/work-orders') && may('view', 'workOrder')}
      searchMaterialRequests={listOpen('/material-requests') && may('view', 'materialRequest')}
      onAskAi={onAskAi}
    />
  );
}
