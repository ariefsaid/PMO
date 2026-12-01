import type { TFunction } from 'i18next';
import type { UserViewListRow } from '@/src/lib/db/userViews';
import { textMatches } from './listSearch';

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
