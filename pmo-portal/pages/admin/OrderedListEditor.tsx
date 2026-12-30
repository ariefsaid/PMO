import React, { useLayoutEffect, useRef } from 'react';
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
  const list = useRef<HTMLOListElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  /** The row that holds the focus; cleared when the focus moves out of the list. */
  const focusedKey = useRef<number | null>(null);
  const shownKeys = useRef<number[]>([]);
  const keys = items.map((item) => item.key);
  const keyList = keys.join();
  // The control that was pressed can go away: a removed row takes its own button with it, and Add turns off at the limit.
  // The focus then stays in the list instead of falling back to the top of the page (#3546).
  useLayoutEffect(() => {
    const before = shownKeys.current;
    shownKeys.current = keys;
    const rows = list.current?.children;
    if (!rows) return;
    const removedAt = focusedKey.current === null || keys.includes(focusedKey.current) ? -1 : before.indexOf(focusedKey.current);
    if (removedAt >= 0) {
      focusedKey.current = null;
      if (keys.length !== before.length - 1) return; // reloaded or reset, not a removal
      const buttons = rows[Math.min(removedAt, keys.length - 1)]?.querySelectorAll<HTMLElement>('button:not(:disabled)');
      (buttons?.[buttons.length - 1] ?? addButton.current)?.focus();
    } else if (draft.full && before.length > 0 && keys.length === before.length + 1 && [addButton.current, document.body].includes(document.activeElement as HTMLButtonElement)) {
      rows[rows.length - 1]?.querySelector<HTMLElement>('input:not(:disabled)')?.focus();
    }
  }, [keyList]); // eslint-disable-line react-hooks/exhaustive-deps -- only a change of the rows moves the focus
  return (
    <fieldset disabled={busy} className={className}>
      {draft.changed && <div role="status">
        <p>{t('common:uxs11.downPaymentRemoteChanged', 'The saved item changed. Your edit is kept; reload the saved value to discard it.')}</p>
        <Button type="button" variant="outline" size="sm" onClick={onReload}>{t('common:uxs11.reloadSaved', 'Reload saved values')}</Button>
      </div>}
      {errors}
      {unavailable ?? <>
        {items.length === 0 && empty}
        <ol ref={list} className="space-y-3"
          onFocus={(e) => { focusedKey.current = keys[Array.from(e.currentTarget.children).findIndex((row) => row.contains(e.target))] ?? null; }}
          onBlur={(e) => { if (e.relatedTarget) focusedKey.current = null; }}>
          {items.map((item, index) => <React.Fragment key={item.key}>{renderItem(item, index, items.length)}</React.Fragment>)}
        </ol>
        {readOnlyNote ?? <div className="flex flex-wrap items-center gap-3">
          <Button ref={addButton} type="button" variant="outline" disabled={draft.full} onClick={onAdd}>{addLabel}</Button>
          {actions}
        </div>}
      </>}
    </fieldset>
  );
}
