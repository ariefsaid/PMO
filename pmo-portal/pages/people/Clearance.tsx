import React from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { GateNotice } from '@/src/components/blocks/GateNotice';
import { ListPage } from '@/src/components/templates/ListPage';
import { usePermission } from '@/src/auth/usePermission';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { useUrlSearchInput } from '@/src/hooks/useListWorkingSet';
import Clearance, { ChecklistItemsButton } from '@/pages/admin/Clearance';

/**
 * HR › Clearance (#3275): who is cleared for site, with the checklist items every person shares in a panel (#3856).
 * The panel is the same one Administration showed; it moved out of settings with the HR group, and
 * the page itself owns the policy gate (RLS stays the authority). The organisation switch still
 * decides whether it is offered at all — the rail hides the entry while it is off.
 */
const ClearancePage: React.FC = () => {
  const { t } = useTranslation('administration');
  const may = usePermission();
  const enabled = useOrgSwitch('clearance').data === true;
  const [params, setParams] = useSearchParams();
  const urlSearch = params.get('q') ?? '';
  // The text lives in the address (?q=); a new search starts again at page 1 and keeps the page size.
  const [search, setSearch] = useUrlSearchInput(urlSearch, (q) => setParams((current) => {
    const next = new URLSearchParams(current);
    if (q.trim()) next.set('q', q); else next.delete('q');
    next.delete('page');
    return next;
  }, { replace: true }));
  if (!may('view', 'personClearance')) {
    return (
      <ListPage forceFrame title={t('clearance.title', 'Clearance')}>
        <GateNotice variant="blocked">
          {t('clearance.denied', 'Clearance is kept by the people team and the approvers. You do not have access.')}
        </GateNotice>
      </ListPage>
    );
  }
  return (
    <ListPage forceFrame bodyInset={false} title={t('clearance.title', 'Clearance')}
      headerSubtitle={t('clearance.people.heading', 'Who is cleared')} primaryAction={<ChecklistItemsButton />}
      searchConfig={enabled ? {
        value: search,
        onChange: setSearch,
        placeholder: t('clearance.people.searchPlaceholder', 'Search name or code'),
        ariaLabel: t('clearance.people.searchLabel', 'Search people'),
        searchSurface: 'clearance-people',
        module: 'people',
      } : undefined}>
      <Clearance search={urlSearch} onClearSearch={() => setSearch('')} />
    </ListPage>
  );
};

export default ClearancePage;
