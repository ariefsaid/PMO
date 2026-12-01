import type { TFunction } from 'i18next';
import type { UserViewListRow } from '@/src/lib/db/userViews';
import type { ListBaseline, ListFilterOption, ListSortSpec } from './listBaseline';
import { textMatches } from './listBaseline';

export const MY_VIEWS_LIST_ID = 'my-views';

export function myViewOwnerLabel(row: UserViewListRow, currentUserId: string | undefined, t: TFunction): string {
  return row.user_id === currentUserId
    ? t('financeCopy.ownerYou', 'You')
    : t('financeCopy.ownerTeammate', 'A teammate');
}

export function myViewSearchMatches(row: UserViewListRow, query: string, currentUserId: string | undefined, t: TFunction): boolean {
  const owner = myViewOwnerLabel(row, currentUserId, t);
  const shared = row.scope === 'shared_org' ? t('financeCopy.sharedWithOrg', 'shared with the organisation') : '';
  return textMatches([row.name, row.description, owner, shared], query);
}

export function myViewsSorts(t: TFunction): ListSortSpec<UserViewListRow>[] {
  return [
    { key: 'name', label: t('financeCopy.name', 'Name'), kind: 'text', value: (r) => r.name },
    { key: 'updated_at', label: t('financeCopy.updated', 'Updated'), kind: 'date', value: (r) => r.updated_at },
    { key: 'owner', label: t('financeCopy.owner', 'Owner'), kind: 'text', value: (r) => r.user_id },
  ];
}

export function myViewsBaseline(input: {
  t: TFunction;
  currentUserId?: string;
}): ListBaseline<UserViewListRow> {
  const { t, currentUserId } = input;
  const scopes: ListFilterOption[] = [
    { value: 'private', label: t('financeCopy.ownerYou', 'You') },
    { value: 'shared_org', label: t('financeCopy.sharedWithOrg', 'Shared with the organisation') },
  ];
  return {
    listId: MY_VIEWS_LIST_ID,
    title: t('financeCopy.myViews', 'My Views'),
    search: {
      label: t('financeCopy.searchViews', 'Search views'),
      fields: ['name', 'description', 'owner'],
      where: 'client',
      matches: (row, query) => myViewSearchMatches(row, query, currentUserId, t),
    },
    views: [
      { key: 'all', label: t('financeCopy.allViews', 'All views') },
      { key: 'mine', label: t('financeCopy.ownerYou', 'Mine'), includes: (row) => row.user_id === currentUserId },
      { key: 'shared', label: t('financeCopy.sharedWithOrg', 'Shared'), includes: (row) => row.scope === 'shared_org' },
    ],
    filters: [
      { key: 'scope', label: t('financeCopy.scope', 'Sharing'), control: 'select', where: 'client', options: scopes, passes: (row, value) => !value || row.scope === value },
    ],
    sorts: myViewsSorts(t),
    defaultSort: { key: 'updated_at', dir: 'desc' },
    groups: [
      { key: 'scope', label: t('financeCopy.scope', 'Sharing'), of: (row) => row.scope === 'shared_org' ? t('financeCopy.sharedWithOrg', 'Shared with the organisation') : t('financeCopy.private', 'Private') },
      { key: 'owner', label: t('financeCopy.owner', 'Owner'), of: (row) => myViewOwnerLabel(row, currentUserId, t) },
    ],
    defaultGroup: null,
    layouts: [{ layout: 'table', label: t('projects.view.table', 'Table') }],
    newAction: { label: t('financeCopy.newView', 'New View') },
    export: { entity: t('financeCopy.myViews', 'My Views'), fields: ['name', 'description', 'updated_at', 'owner', 'scope'] },
    import: { entity: null, reason: 'View specifications are created and validated through the view builder.' },
    columns: { fields: ['name', 'description', 'updated_at', 'owner'], hideable: ['description', 'updated_at', 'owner'] },
    exceptions: [
      { control: 'layout', reason: 'A saved view is opened and edited in its builder; the management collection has one table.' },
    ],
  };
}
