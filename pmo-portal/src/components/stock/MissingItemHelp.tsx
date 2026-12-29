import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { MissingMaterialRequest } from './MissingMaterialRequest';

interface Props {
  /** What was searched for; empty when the catalogue itself is empty. */
  name: string;
  /** The caller's `can('create', 'stockItem')`. */
  mayAddMaterial: boolean;
  /** A person who may add items adds the searched one here. Without it they get the Materials screen in a new tab. */
  onAddNew?: (name: string) => void;
  /** What the request is for, so its notice says so ("Receive goods"). */
  requestContext?: string;
  /** Whether a request for this name can be sent. */
  mayRequest?: boolean;
}

/**
 * The empty state shared by the item pickers. An empty catalogue and a search with no match are different: say which, then the way forward that this
 * person is allowed. The form and its typed values stay as they are.
 */
export const MissingItemHelp: React.FC<Props> = ({ name, mayAddMaterial, onAddNew, requestContext, mayRequest = true }) => {
  const { t } = useTranslation('stock');
  return (
    <span className="flex flex-col items-center gap-1" data-testid="material-missing-help">
      <span>{name ? t('form.itemNoMatch', { defaultValue: 'No item matches "{{query}}".', query: name }) : t('form.itemNoneYet', 'No items have been added yet.')}</span>
      {!mayAddMaterial
        ? <>
            <span data-testid="material-ask-help">{t('form.itemAskToAdd', 'You cannot add items. Ask someone who manages materials to add it. This form stays as it is.')}</span>
            {/* One request per searched name: a reply that arrives after the name changed never marks the new name as sent. */}
            {mayRequest && <MissingMaterialRequest key={name} name={name} context={requestContext} />}
          </>
        : onAddNew
          ? <Button type="button" variant="outline" size="sm" onClick={() => onAddNew(name)}>{t('form.itemAddHere', { defaultValue: 'Add "{{name}}" as a new item', name })}</Button>
          : <a className="font-semibold text-primary-text underline" href="/stock/materials" target="_blank" rel="noreferrer" data-testid="material-add-link">{t('form.itemAddLink', 'Add it on the Materials screen (opens in a new tab), then search again')}</a>}
    </span>
  );
};
