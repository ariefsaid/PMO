import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import type { OrderedDraft } from './useOrderedDraft';

interface Props<Item extends { key: number }> {
  draft: OrderedDraft<Item>;
  busy: boolean;
  className: string;
  /** Loads the saved list again and drops the edits. */
  onReload: () => void;
  errors?: React.ReactNode;
  /** Stands in for the list while it is loading or could not be read. */
  unavailable?: React.ReactNode;
  empty: React.ReactNode;
  /** One row, drawn as its own list item. */
  renderItem: (item: Item, index: number, count: number) => React.ReactNode;
  addLabel: string;
  onAdd: () => void;
  /** What follows the Add button. */
  actions?: React.ReactNode;
  /** Shown in place of the Add button to a reader who cannot edit. */
  readOnlyNote?: React.ReactNode;
}

/** The body of an ordered list that is saved whole (#2750): the changed-elsewhere notice, the rows in order and Add up to the limit. */
export function OrderedListEditor<Item extends { key: number }>({
  draft, busy, className, onReload, errors, unavailable, empty, renderItem, addLabel, onAdd, actions, readOnlyNote,
}: Props<Item>) {
  const { t } = useTranslation();
  const items = draft.items ?? [];
  return (
    <fieldset disabled={busy} className={className}>
      {draft.changed && <div role="status">
        <p>{t('common:uxs11.downPaymentRemoteChanged', 'The saved item changed. Your edit is kept; reload the saved value to discard it.')}</p>
        <Button type="button" variant="outline" size="sm" onClick={onReload}>{t('common:uxs11.reloadSaved', 'Reload saved values')}</Button>
      </div>}
      {errors}
      {unavailable ?? <>
        {items.length === 0 && empty}
        <ol className="space-y-3">
          {items.map((item, index) => <React.Fragment key={item.key}>{renderItem(item, index, items.length)}</React.Fragment>)}
        </ol>
        {readOnlyNote ?? <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" disabled={draft.full} onClick={onAdd}>{addLabel}</Button>
          {actions}
        </div>}
      </>}
    </fieldset>
  );
}
