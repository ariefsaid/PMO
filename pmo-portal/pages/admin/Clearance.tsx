import React, { useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { Button } from '@/src/components/blocks/ActionButton';
import { Drawer } from '@/src/components/templates/Drawer';
import { PaginationFooter } from '@/src/components/templates/table/PaginationFooter';
import { usePermission } from '@/src/auth/usePermission';
import { SettingsReadOnlyNotice } from '@/src/components/blocks/SettingsSection';
import { usePeoplePage } from '@/src/hooks/usePeople';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import { firstContentState } from '@/src/components/shell/firstContentState';
import {
  useClearanceDue, useClearanceItems, useClearanceSummary,
} from '@/src/hooks/useClearance';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { clearanceOverdueByPerson } from '@/src/lib/checklistDue';
import { Marked } from '@/src/components/blocks/Marked';
import { splitHighlight } from '@/src/hooks/useLocalSearch';
import { usePageSize } from '@/src/hooks/usePageSize';
import { useClampPage } from '@/src/hooks/usePageParam';

/** The checklist items every person shares, in a side panel behind a button in the page header (#3856). An Admin gets the link to the setup page. */
export const ChecklistItemsButton: React.FC = () => {
  const { t } = useTranslation('administration');
  const canManage = usePermission()('manage', 'clearanceItem');
  const enabled = useOrgSwitch('clearance').data === true;
  const [open, setOpen] = useState(false);
  // The people come first; the items load after them, or at once when the panel is opened.
  const afterFirstData = useAfterFirstData();
  const q = useClearanceItems(enabled && (afterFirstData || open));
  if (!enabled) return null;
  const heading = t('clearance.items.heading', 'Checklist items');
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        {q.data ? t('clearance.items.openCount', 'Checklist items ({{total}})', { total: q.data.length }) : heading}
      </Button>
      <Drawer open={open} title={heading} onClose={() => setOpen(false)}>
        {q.isError ? <ListState variant="error" title={t('clearance.items.loadError', 'The checklist items could not be loaded.')} onRetry={() => void q.refetch()} />
          : q.isPending ? <ListState variant="loading" rows={3} />
          : q.data.length === 0 ? (
            <ListState variant="empty" title={t('clearance.items.emptyTitle', 'No checklist items yet')}
              sub={t('clearance.items.emptySub', 'List what a person needs before going to site. An Admin adds each item once; every person then gets the same checklist.')} />
          ) : (
            <ul className="divide-y divide-border">
              {q.data.map((item) => (
                <li key={item.id} className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2">
                  <span className="min-w-0 break-words font-medium">{item.name}</span>
                  <span className="flex items-center gap-2">
                    {item.target_days !== null && (
                      <span className="text-control text-muted-foreground">{t('clearance.items.targetValue', '{{count}} days', { count: item.target_days })}</span>
                    )}
                    <StatusPill variant={item.is_required ? 'open' : 'neutral'}>{item.is_required ? t('clearance.items.requiredTag', 'Required') : t('clearance.items.optionalTag', 'Optional')}</StatusPill>
                  </span>
                </li>
              ))}
            </ul>
          )}
        <div className="mt-3 border-t border-border pt-3">
          {canManage
            ? <Link className="text-primary-text underline" to="/administration/site-clearance">{t('clearance.items.manage', 'Set the checklist items')}</Link>
            : <SettingsReadOnlyNotice>{t('orgSwitch.adminOnly', 'Only an Admin can change this.')}</SettingsReadOnlyNotice>}
        </div>
      </Drawer>
    </>
  );
};

const PeopleSection: React.FC<{ search?: string; onClearSearch?: () => void }> = ({ search = '', onClearSearch }) => {
  const { t } = useTranslation('administration');
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [pageSize, setPageSize] = usePageSize(50);
  const requestedPage = Number(params.get('page'));
  const page = Math.max(1, Number.isInteger(requestedPage) ? requestedPage : 1);
  // One page of people, then the checklist state of those people only (#3757).
  const people = usePeoplePage({ status: 'active', page, pageSize, search });
  const visiblePeople = people.data?.rows ?? [];
  const personIds = people.data?.rows.map((p) => p.id);
  const summary = useClearanceSummary(personIds);
  const due = useClearanceDue(personIds);
  const byPerson = useMemo(() => new Map((summary.data ?? []).map((s) => [s.person_id, s])), [summary.data]);
  // One batch read from `person_clearance_due`: the database's own overdue answer per (person, item) (#2800).
  const overdueByPerson = useMemo(() => clearanceOverdueByPerson(due.data ?? []), [due.data]);
  const failed = people.isError || summary.isError || due.isError;
  const total = people.data?.total ?? 0;
  const term = search.trim();
  // The count of all active people is known only from an answer that had no search: no extra read for it.
  const allPeople = useRef<number | undefined>(undefined);
  if (!term && people.data && !people.isPlaceholderData) allPeople.current = people.data.total;
  const searching = Boolean(term) && people.isPlaceholderData;
  const setPage = (nextPage: number, options?: { replace: boolean }) => {
    const next = new URLSearchParams(params);
    if (nextPage === 1) next.delete('page'); else next.set('page', String(nextPage));
    setParams(next, options);
  };
  useClampPage(page, people.isPlaceholderData ? undefined : people.data?.total, pageSize, setPage);
  const firstContent = firstContentState({ isPending: people.isPending || (total > 0 && (summary.isPending || due.isPending)), isError: failed });
  return (
    <section data-first-content={firstContent} aria-label={t('clearance.people.heading', 'Who is cleared')} className="px-[var(--space-content-inset)] py-2">
      {failed ? <ListState variant="error" title={t('clearance.people.loadError', 'The people could not be loaded.')} onRetry={() => { void people.refetch(); if (personIds?.length) { void summary.refetch(); void due.refetch(); } }} />
        : people.isPending ? <ListState variant="loading" rows={4} />
        : total === 0 && term ? (
          <ListState variant="empty" title={t('clearance.people.noMatchTitle', 'No people for “{{q}}”', { q: term })}
            sub={t('clearance.people.noMatchSub', 'Check the spelling, or try the person code, for example P-012.')}
            action={{ label: t('clearance.people.clearSearch', 'Clear search'), onClick: () => onClearSearch?.() }} actionVariant="outline" />
        ) : total === 0 ? (
          <ListState variant="empty" title={t('clearance.people.emptyTitle', 'No people in the register')} sub={t('clearance.people.emptySub', 'Add people under People first. Then their checklist appears here.')}
            action={{ label: t('clearance.people.openPeople', 'Open People'), onClick: () => navigate('/people') }} actionVariant="outline" />
        ) : summary.isPending || due.isPending ? <ListState variant="loading" rows={4} /> : (
          <div aria-busy={searching || undefined} className={searching ? 'opacity-60' : undefined}>
          {term && (
            <p role="status" className="pb-1 text-control text-muted-foreground">
              {searching ? t('clearance.people.searching', 'Searching…')
                : allPeople.current !== undefined && allPeople.current >= total
                  ? t('clearance.people.matchOf', '{{count}} of {{total}} people match', { count: total, total: allPeople.current })
                  : t('clearance.people.matchCount', { count: total, defaultValue_one: '{{count}} person matches', defaultValue_other: '{{count}} people match' })}
            </p>
          )}
          <ul className="divide-y divide-border">
            {visiblePeople.map((p) => {
              const s = byPerson.get(p.id);
              const overdue = overdueByPerson.get(p.id) ?? 0;
              return (
                <li key={p.id}>
                  <Link to={`${pathname.startsWith('/administration/') ? '/administration/clearance' : '/clearance'}/${p.id}`} className="flex min-h-11 flex-wrap items-center justify-between gap-2 rounded-sm py-2 hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                    <span className="min-w-0 break-words"><span className="font-medium"><Marked parts={splitHighlight(p.name, [term])} /></span> <span className="record-id"><Marked parts={splitHighlight(p.code, [term])} /></span></span>
                    <span className="flex items-center gap-2 text-control text-muted-foreground">
                      {s && s.required_count > 0 && <span>{t('clearance.people.progress', '{{done}} of {{total}} required', { done: s.satisfied_count, total: s.required_count })}</span>}
                      {overdue > 0 && (
                        <span data-testid={`clearance-person-overdue-${p.id}`} className="tabular-nums text-warning-foreground">
                          {t('clearance.people.overdue', 'Overdue: {{count}}', { count: overdue })}
                        </span>
                      )}
                      <StatusPill variant={s?.cleared ? 'won' : 'warn'}>{s?.cleared ? t('clearance.cleared', 'Cleared') : t('clearance.notCleared', 'Not cleared')}</StatusPill>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <PaginationFooter pagination={{ page, pageSize, onPageChange: setPage, onPageSizeChange: setPageSize }} total={total} shown={visiblePeople.length} />
          </div>
        )}
    </section>
  );
};

/** The Clearance list (#2707): who is cleared. A not-enabled state while the setting is off. */
export default function Clearance({ search, onClearSearch }: { search?: string; onClearSearch?: () => void } = {}) {
  const { t } = useTranslation('administration');
  const enabled = useOrgSwitch('clearance');
  if (enabled.isError) return <ListState variant="error" title={t('clearance.setting.loadError', 'This setting could not be loaded.')} onRetry={() => void enabled.refetch()} />;
  if (enabled.isPending) return <div data-first-content="pending"><ListState variant="loading" rows={3} /></div>;
  if (!enabled.data) {
    return (
      <div data-first-content="ready"><ListState variant="empty" title={t('clearance.off.title', 'The clearance checklist is not turned on')}
        sub={t('clearance.off.sub', 'An Admin can turn it on under Modules, in People and crews.')} /></div>
    );
  }
  return <PeopleSection search={search} onClearSearch={onClearSearch} />;
}
