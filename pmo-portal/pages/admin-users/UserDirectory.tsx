import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ListState, DataTable, type Column, type RowMenuItem } from '@/src/components/ui';
import { ChevronLeftIcon, ChevronRightIcon, FunnelIcon, FunnelXIcon, Settings2Icon } from 'lucide-react';
import { Badge } from '@/src/components/reui/badge';
import { Card } from '@/src/components/shadcn/card';
import { Button } from '@/src/components/shadcn/button';
import { ButtonGroup, ButtonGroupText } from '@/src/components/shadcn/button-group';
import { Input } from '@/src/components/shadcn/input';
import { NativeSelect, NativeSelectOption } from '@/src/components/shadcn/native-select';
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel,
  DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/src/components/shadcn/dropdown-menu';
import { Avatar, AvatarFallback } from '@/src/components/shadcn/avatar';
import { useTranslation } from 'react-i18next';
import { formatNumberWhole } from '@/src/lib/format';
import { scrollBehavior } from '@/src/lib/motion';
import type { UserDirectoryRow, UserRole } from '@/src/lib/db/adminUsers';
import { initialsOf } from './avatar';
import { useRoleLabels } from '@/src/hooks/useRoleLabels';
import { useBuiltInRoleName } from '@/src/hooks/useOrgRoleNames';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { useAllCrewMembers } from '@/src/hooks/useCrews';
import { usePeople } from '@/src/hooks/usePeople';
import { formatCalendarDayInTimeZone } from '@/src/lib/format';
import { getActiveOrgTimezone } from '@/src/lib/locale/activeLocale';

/**
 * The Administration › Users directory (CROSS-65 / XG01-002): the body block — toolbar + search,
 * the load/empty/error states, the columns, the per-row action menu and the same-screen manager
 * navigation — moved off AdminUsers. The PAGE stays the authorization and mutation coordinator:
 * it resolves permissions and owns every mutation, confirm and modal; this component receives the
 * resolved facts and callbacks, and decides only how the directory presents and which row
 * affordances a resolved permission set exposes.
 */
export interface UserDirectoryProps {
  /** The visible server page (never the whole org). */
  rows: UserDirectoryRow[];
  /** Exact count of people matching the current search, over the WHOLE org. */
  total: number;
  page: number;
  pageSize: number;
  /** The committed (debounced) search term the current page was read with. */
  search: string;
  onSearchChange: (search: string) => void;
  onPageChange: (page: number) => void;
  state: 'loading' | 'empty' | 'error' | undefined;
  onRetry: () => void;
  /** True while a page/search change is in flight; the previous page stays visible. */
  busy?: boolean;
  canManage: boolean;
  canDisable: boolean;
  currentUserId: string | undefined;
  isSoleAdmin: (u: UserDirectoryRow) => boolean;
  /** True when the sole-Admin count could not be resolved — never treated as "not sole". */
  isAdminStateUnknown: (u: UserDirectoryRow) => boolean;
  /**
   * The manager jump target. `userId` is the identity that is highlighted (never a name match);
   * `state` distinguishes a lookup still running / succeeded / failed / person-not-readable so
   * every case can be shown and recovered from.
   */
  focus: {
    userId: string;
    name: string;
    state: 'locating' | 'located' | 'error' | 'unavailable';
    onReturn: () => void;
    onRetry: () => void;
  } | null;
  /** Move the directory to the page holding this person (bounded exact-person lookup). */
  onJumpToUser: (userId: string, name: string) => void;
  onEditRole: (u: UserDirectoryRow) => void;
  onChangeManager: (u: UserDirectoryRow) => void;
  onSetStatus: (u: UserDirectoryRow, status: 'active' | 'disabled') => void;
  onPageSizeChange?: (pageSize: number) => void;
  /** Access levels to keep; empty keeps all. The server applies it, so the count stays exact. */
  roleFilter?: UserRole[];
  onRoleFilterChange?: (roles: UserRole[]) => void;
  statusFilter?: 'active' | 'disabled';
  onStatusFilterChange?: (status: 'active' | 'disabled' | undefined) => void;
  /** The card's title band: the screen name, a line under the count, and the header action. */
  title?: string;
  note?: string;
  actions?: React.ReactNode;
}

const NO_ROLES: UserRole[] = [];
const noop = () => {};

/** One colour per access level, so a column of roles reads at a glance. */
const ROLE_BADGE: Record<string, React.ComponentProps<typeof Badge>['variant']> = {
  Admin: 'destructive-light',
  Executive: 'info-light',
  Finance: 'warning-light',
  'Project Manager': 'success-light',
};

export const UserDirectory: React.FC<UserDirectoryProps> = ({
  rows,
  total,
  page,
  pageSize,
  search,
  onSearchChange,
  onPageChange,
  state,
  onRetry,
  busy = false,
  canManage,
  canDisable,
  currentUserId,
  isSoleAdmin,
  isAdminStateUnknown,
  focus,
  onJumpToUser,
  onEditRole,
  onChangeManager,
  onSetStatus,
  onPageSizeChange,
  roleFilter = NO_ROLES,
  onRoleFilterChange = noop,
  statusFilter,
  onStatusFilterChange = noop,
  title,
  note,
  actions,
}) => {
  const { t } = useTranslation();
  const roleNames = useRoleLabels();
  const roleDisplayName = useBuiltInRoleName();
  const builtInRolesOn = useOrgSwitch('builtInRoles').data === true;
  // A Foreman or Field user works through a person record in a crew. When their login is not linked to a person, or the person is
  // in no crew, they cannot do their day: say so here, with the one action that fixes it. Read only when such a user is listed.
  const fieldRoleKeys = ['foreman', 'field_user'];
  const hasFieldUsers = rows.some((u) => u.built_in_role && fieldRoleKeys.includes(u.built_in_role));
  const peopleForSetup = usePeople('active');
  const placements = useAllCrewMembers(hasFieldUsers);
  const todayIso = formatCalendarDayInTimeZone(new Date(), getActiveOrgTimezone());
  const setupGap = (u: UserDirectoryRow): 'unlinked' | 'noCrew' | 'unknown' | null => {
    if (!hasFieldUsers || !u.built_in_role || !fieldRoleKeys.includes(u.built_in_role)) return null;
    if (peopleForSetup.isError || placements.isError) return 'unknown';
    if (!peopleForSetup.data || !placements.data) return null;
    const person = peopleForSetup.data.find((p) => p.profile_id === u.id);
    if (!person) return 'unlinked';
    const inCrew = placements.data.some((m) => m.worker_id === person.id && m.valid_from <= todayIso && (!m.valid_to || m.valid_to >= todayIso));
    return inCrew ? null : 'noCrew';
  };
  const tableRef = useRef<HTMLDivElement>(null);
  // The input stays local and responsive; the SERVER query is only issued after the person stops
  // typing (300 ms), so one keystroke never becomes one whole-org read.
  const [typed, setTyped] = useState(search);
  useEffect(() => { setTyped(search); }, [search]);
  useEffect(() => {
    const next = typed.trim();
    if (next === search) return;
    const timer = setTimeout(() => onSearchChange(next), 300);
    return () => clearTimeout(timer);
  }, [typed, search, onSearchChange]);

  const byId = useMemo(() => {
    const m = new Map<string, UserDirectoryRow>();
    rows.forEach((u) => m.set(u.id, u));
    return m;
  }, [rows]);

  /**
   * AD-1 (AC-JR-W3B-E1): a manager click resolves the manager's actual PAGE (bounded exact-person
   * lookup) and highlights that row. Both the same-page and the other-page case go through the
   * person's ID: a name is not an identity in a directory (two people can share one, and an earlier
   * row's manager cell can contain the same name).
   */
  const rowDomId = (userId: string) => `admin-user-row-${userId}`;

  // Manager jump landed: bring the TARGET ROW into view and ring it once, by id.
  useEffect(() => {
    if (focus?.state !== 'located') return;
    const container = tableRef.current;
    if (!container) return;
    const target = container.querySelector<HTMLElement>(`[id="${rowDomId(focus.userId)}"]`);
    if (!target) return;
    target.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
    target.style.outline = '2px solid hsl(var(--primary))';
    target.style.outlineOffset = '-2px';
    target.style.borderRadius = '4px';
    const timer = setTimeout(() => {
      target.style.outline = '';
      target.style.outlineOffset = '';
      target.style.borderRadius = '';
    }, 1600);
    return () => clearTimeout(timer);
  }, [focus?.state, focus?.userId, rows]);

  const [hiddenColumns, setHiddenColumns] = useState<ReadonlySet<string>>(new Set());
  const filterCount = roleFilter.length + (statusFilter ? 1 : 0);
  const allColumns: Column<UserDirectoryRow>[] = [
    {
      key: 'user',
      header: t('admin.users.columns.user', 'User'),
      cell: (u) => (
        <div className="flex min-w-0 items-center gap-2.5">
          <Avatar aria-hidden><AvatarFallback className="text-xs font-medium">{initialsOf(u.full_name)}</AvatarFallback></Avatar>
          <div className="flex min-w-0 flex-col leading-tight">
            <span className="truncate text-sm font-medium" title={u.full_name}>
              {u.full_name}
            </span>
            <span className="truncate text-xs text-muted-foreground" title={u.email}>
              {u.email}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: 'role',
      header: t('admin.users.columns.role', 'Access level'),
      cell: (u) => (
        <span>
          <Badge variant={ROLE_BADGE[u.role] ?? 'secondary'} size="lg">{u.built_in_role ? roleDisplayName(u.built_in_role) : roleNames.label(u.role)}</Badge>
          {u.built_in_role && <span className="ml-2 text-muted-foreground">{roleNames.label(u.role)}</span>}
          {isSoleAdmin(u) && <span className="ml-2 text-muted-foreground">{t('administration:onlyActiveAdmin', 'The only active Admin cannot be disabled')}</span>}
          {setupGap(u) === 'unknown' && (
            <span className="mt-1 block text-control text-warning-foreground">
              {t('administration:admin.users.setup.readError', "Couldn't check field setup")}
            </span>
          )}
          {setupGap(u) === 'unlinked' && (
            <span className="mt-1 block text-control text-warning-foreground" data-testid={`setup-gap-${u.id}`}>
              {t('administration:admin.users.setup.unlinked', 'Login not linked to a person, so they cannot be placed in a crew.')}{' '}
              <Link to="/people" className="underline underline-offset-2">{t('administration:admin.users.setup.linkAction', 'Link them to a person')}</Link>
            </span>
          )}
          {setupGap(u) === 'noCrew' && (
            <span className="mt-1 block text-control text-warning-foreground" data-testid={`setup-gap-${u.id}`}>
              {t('administration:admin.users.setup.noCrew', 'Not in any crew, so they have no work to check in to.')}{' '}
              <Link to="/crews" className="underline underline-offset-2">{t('administration:admin.users.setup.crewAction', 'Add them to a crew')}</Link>
            </span>
          )}
        </span>
      ),
    },
    // Everyone active is the normal case: the column appears only once someone is disabled.
    ...(statusFilter !== undefined || rows.some((u) => u.status === 'disabled') ? [{
      key: 'status',
      header: t('admin.users.columns.status', 'Status'),
      cell: (u: UserDirectoryRow) => (
        <Badge variant="outline" size="lg">
          <span aria-hidden className={`size-1.5 rounded-full ${u.status === 'disabled' ? 'bg-muted-foreground' : 'bg-success'}`} />
          {u.status === 'disabled' ? t('admin.users.status.disabled', 'Disabled') : t('admin.users.status.active', 'Active')}
        </Badge>
      ),
    }] : []),
    {
      key: 'manager',
      header: t('admin.users.columns.manager', 'Manager'),
      colClassName: 'hidden md:table-cell',
      // AD-1 (AC-JR-W3B-E1): clicking the manager name shows that person: their page (bounded
      // exact-person lookup), their row highlighted, and a way back. The manager's NAME comes from
      // the row's server-side embed, so it is correct even when the manager sits on another page;
      // the TARGET is always the real id.
      cell: (u) => {
        const manager = u.manager_id ? byId.get(u.manager_id) : undefined;
        const name = manager?.full_name ?? u.manager?.full_name ?? null;
        if (!u.manager_id) return <span className="text-muted-foreground">{t('admin.users.noManager', 'No manager')}</span>;
        if (!name) return <span className="text-muted-foreground">{t('administration:admin.users.managerUnavailable', 'Manager name unavailable')}</span>;
        return (
          <button
            type="button"
            onClick={() => onJumpToUser(u.manager_id as string, name)}
            className="touch-target-overlay inline-flex items-baseline truncate p-0 text-left text-control underline-offset-2 hover:text-primary-text hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
          >
            {name}
          </button>
        );
      },
    },
  ];

  const columns = allColumns.filter((c) => !hiddenColumns.has(c.key));

  const rowMenu = (u: UserDirectoryRow): RowMenuItem[] => {
    const items: RowMenuItem[] = [];
    // 0179 (profiles_hierarchy_write): the write RLS denies an Admin editing their OWN
    // role or manager_id. Gate the two self-edit affordances off on the caller's own row
    // (UX-only per ADR-0016 — `can()` may be stricter than RLS; RLS stays the authority) so
    // the action surfaces as an omitted control. The status RPC retains its lockout guard. The page
    // convention for an unavailable action is to omit it (RowMenuItem has no disabled field).
    const isSelf = !!currentUserId && currentUserId === u.id;
    if (canManage && !isSelf) {
      items.push(
        { label: builtInRolesOn ? t('administration:admin.users.builtIn.menuEdit', 'Change job role') : t('admin.users.menu.editRole', 'Edit access level'), onClick: () => onEditRole(u) },
        { label: t('admin.users.menu.changeManager', 'Change manager'), onClick: () => onChangeManager(u) },
      );
    }
    if (canDisable) {
      if (u.status === 'disabled') {
        items.push({ label: t('admin.users.menu.reEnable', 'Re-enable'), onClick: () => onSetStatus(u, 'active') });
      } else if (!isSelf && !isSoleAdmin(u) && !isAdminStateUnknown(u)) {
        items.push({ label: t('admin.users.menu.disable', 'Disable'), danger: true, onClick: () => onSetStatus(u, 'disabled') });
      }
    }
    return items;
  };

  const range = t('administration:admin.users.pager.range', '{{from}}–{{to}} of {{total}}', {
    from: formatNumberWhole((page - 1) * pageSize + 1),
    to: formatNumberWhole(Math.min(page * pageSize, total)),
    total: formatNumberWhole(total),
  });

  return (
    <Card className="gap-0 bg-muted/50 py-0">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold leading-5">{title ?? t('admin.users.allUsers', 'All users')}</p>
          <p className="text-xs leading-4 text-muted-foreground">
            {state === undefined && <span data-testid="admin-users-total" className="tabular-nums">{t('administration:admin.users.count', '{{count}} users', { count: total })}</span>}
            {state === undefined && note && <span aria-hidden> · </span>}
            {note}
          </p>
        </div>
        {actions}
      </div>
      <div className="min-w-0 overflow-hidden rounded-xl border-t bg-card">
        {state !== 'loading' && (
          <div data-testid="admin-users-toolbar" className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5">
            <ButtonGroup className="max-sm:w-full">
              <ButtonGroupText className="bg-background">{t('admin.users.columns.user', 'User')}</ButtonGroupText>
              <ButtonGroupText className="bg-background font-normal text-muted-foreground">{t('administration:admin.users.search.contains', 'contains')}</ButtonGroupText>
              <Input
                type="search"
                placeholder={t('admin.users.search.placeholder', 'Search by name or email…')}
                aria-label={t('admin.users.search.label', 'Search users')}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                className="w-64 max-sm:w-auto"
              />
            </ButtonGroup>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="outline" />}>
                <FunnelIcon aria-hidden />{t('administration:admin.users.filters.button', 'Filters')}
                {filterCount > 0 && <Badge variant="secondary" radius="full" className="tabular-nums">{filterCount}</Badge>}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-auto min-w-52">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>{t('admin.users.columns.role', 'Access level')}</DropdownMenuLabel>
                  {roleNames.options.map((o) => (
                    <DropdownMenuCheckboxItem
                      key={o.value}
                      checked={roleFilter.includes(o.value)}
                      onCheckedChange={(on) => onRoleFilterChange(on ? [...roleFilter, o.value] : roleFilter.filter((r) => r !== o.value))}
                    >
                      {o.label}
                    </DropdownMenuCheckboxItem>
                  ))}
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuLabel>{t('admin.users.columns.status', 'Status')}</DropdownMenuLabel>
                  <DropdownMenuRadioGroup value={statusFilter ?? 'all'} onValueChange={(v) => onStatusFilterChange(v === 'all' ? undefined : (v as 'active' | 'disabled'))}>
                    <DropdownMenuRadioItem value="all">{t('administration:admin.users.filters.anyStatus', 'Any status')}</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="active">{t('admin.users.status.active', 'Active')}</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="disabled">{t('admin.users.status.disabled', 'Disabled')}</DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            <div className="ms-auto flex items-center gap-2">
              {(filterCount > 0 || typed !== '') && (
                <Button variant="outline" onClick={() => { setTyped(''); onRoleFilterChange([]); onStatusFilterChange(undefined); }}>
                  <FunnelXIcon aria-hidden />{t('administration:admin.users.filters.clear', 'Clear')}
                </Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="outline" />}>
                  <Settings2Icon aria-hidden />{t('administration:admin.users.viewSettings', 'View settings')}
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-auto min-w-48">
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>{t('administration:admin.users.columnsLabel', 'Columns')}</DropdownMenuLabel>
                    {allColumns.map((c) => (
                      <DropdownMenuCheckboxItem
                        key={c.key}
                        disabled={c.key === 'user'}
                        checked={!hiddenColumns.has(c.key)}
                        onCheckedChange={() => setHiddenColumns((prev) => { const next = new Set(prev); if (next.has(c.key)) next.delete(c.key); else next.add(c.key); return next; })}
                      >
                        {c.header}
                      </DropdownMenuCheckboxItem>
                    ))}
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        )}

        {state === 'loading' && <ListState variant="loading" shape="table" columns={7} rows={6} />}

        {state === 'error' && (
          <ListState
            variant="error"
            title={t('admin.users.error.title', "Couldn't load users")}
            sub={t('admin.loadErrorSub', 'The request failed. Check your connection and try again.')}
            retryLabel={t('admin.retry', 'Retry')}
            onRetry={onRetry}
          />
        )}

        {state === 'empty' && (
          <ListState
            variant="empty"
            icon="admin"
            title={t('admin.users.empty.title', 'No users yet')}
            sub={t('admin.users.empty.sub', 'People appear here once they are invited to the workspace.')}
          />
        )}

        {state === undefined && (
          <>
            {focus && (
              <div role="status" data-testid="admin-users-focus" className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/50 px-3 py-2 text-sm">
                <span>
                  {focus.state === 'locating'
                    ? t('administration:admin.users.focus.locating', 'Finding {{name}}…', { name: focus.name })
                    : focus.state === 'error'
                      ? t('administration:admin.users.focus.error', "Couldn't find where {{name}} is in the directory.", { name: focus.name })
                      : focus.state === 'unavailable'
                        ? t('administration:admin.users.focus.unavailable', '{{name}} is no longer in your directory.', { name: focus.name })
                        : t('administration:admin.users.focus.showing', 'Showing {{name}}', { name: focus.name })}
                </span>
                <span className="flex gap-2">
                  {focus.state === 'error' && (
                    <Button variant="ghost" size="sm" onClick={focus.onRetry}>{t('administration:admin.users.focus.retry', 'Retry')}</Button>
                  )}
                  <Button variant="ghost" size="sm" onClick={focus.onReturn}>{t('administration:admin.users.focus.return', 'Back to your page')}</Button>
                </span>
              </div>
            )}
            <div ref={tableRef} aria-busy={busy || undefined}>
              <DataTable<UserDirectoryRow>
                embedded
                rows={rows}
                columns={columns}
                rowKey={(u) => u.id}
                rowTarget={(u) => rowDomId(u.id)}
                rowMenu={canManage || canDisable ? rowMenu : undefined}
                state={rows.length === 0 ? 'empty' : undefined}
                emptyTitle={t('admin.users.noMatch.title', 'No users match your search')}
                emptySub={t('admin.users.noMatch.sub', 'Try a different name or email.')}
                tableId="adminusers-table"
              />
            </div>
            {total > 0 && (
              <nav aria-label={t('administration:admin.users.pager.label', 'Pages')} className="flex items-center justify-between gap-3 border-t px-3 py-2 text-xs text-muted-foreground tabular-nums">
                {onPageSizeChange ? <label className="flex items-center gap-2">
                  {t('administration:admin.users.pager.rowsPerPage', 'Rows per page')}
                  <NativeSelect size="sm" value={String(pageSize)} onChange={(e) => onPageSizeChange(Number(e.target.value))}>
                    {[10, 25, 50].map((n) => <NativeSelectOption key={n} value={String(n)}>{n}</NativeSelectOption>)}
                  </NativeSelect>
                </label> : <span />}
                <span className="flex items-center gap-1.5">
                  <span data-testid="admin-users-range" aria-live="polite" aria-atomic="true" className="me-1.5">{range}</span>
                  <Button variant="outline" size="icon-sm" disabled={page <= 1 || busy} onClick={() => onPageChange(page - 1)} aria-label={t('administration:admin.users.pager.prev', 'Previous page')}><ChevronLeftIcon aria-hidden /></Button>
                  <Button variant="outline" size="icon-sm" disabled={page * pageSize >= total || busy} onClick={() => onPageChange(page + 1)} aria-label={t('administration:admin.users.pager.next', 'Next page')}><ChevronRightIcon aria-hidden /></Button>
                </span>
              </nav>
            )}
          </>
        )}
      </div>
    </Card>
  );
};
