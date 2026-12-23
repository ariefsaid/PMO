import React from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/src/lib/ui/cn';
import { Button } from '@/src/components/blocks/ActionButton';

// ---- FormActions ----------------------------------------------------------

export interface FormActionsProps {
  submitLabel: string;
  cancelLabel?: string;
  /** Read-only dialogs: the submit is the one dismiss control, so no Cancel beside it. */
  hideCancel?: boolean;
  onCancel: () => void;
  /** When omitted, the submit button is type=submit (form submit path). */
  onSubmit?: () => void;
  disabled?: boolean;
  loading?: boolean;
  /** When the submit is disabled, the id of an element (visible or sr-only) explaining why (G6). */
  submitDescribedBy?: string;
  /** Omit the primary submit (a dialog whose job is done and only offers Cancel/Done). */
  hideSubmit?: boolean;
  /** Rendered between Cancel and the submit: a second action of the same form ("Save draft"). */
  extraActions?: React.ReactNode;
  /** Cancel look: `outline` (the default, page footers) or `ghost` (the docked form bar). */
  cancelVariant?: 'outline' | 'ghost';
  className?: string;
  /** Extra classes for the Cancel and the submit button (the docked bar shares its phone row between them). */
  cancelClassName?: string;
  submitClassName?: string;
}

/**
 * Footer button cluster — trailing-right, Cancel (`outline`) then the single
 * primary submit last (LTR convention). The submit is `type="submit"` so a
 * wrapping <form> drives it (Enter-to-submit); pass `onSubmit` for a
 * non-form caller.
 */
export const FormActions: React.FC<FormActionsProps> = ({
  submitLabel,
  cancelLabel: cancelLabelProp,
  hideCancel,
  onCancel,
  onSubmit,
  disabled,
  loading,
  submitDescribedBy,
  hideSubmit,
  extraActions,
  cancelVariant = 'outline',
  className,
  cancelClassName,
  submitClassName,
}) => {
  const { t } = useTranslation();
  const cancelLabel = cancelLabelProp ?? t('entityForm.cancel', 'Cancel');
  return (
  <div
    className={cn(
      'flex items-center justify-end gap-2',
      '[@media(pointer:coarse)]:[&_button]:px-4 [@media(pointer:coarse)]:[&_button]:py-2.5',
      className,
    )}
  >
    {!hideCancel && (
      <Button type="button" variant={cancelVariant} onClick={onCancel} disabled={loading} className={cancelClassName}>
        {cancelLabel}
      </Button>
    )}
    {extraActions}
    {!hideSubmit && (
      <Button
        type={onSubmit ? 'button' : 'submit'}
        variant="primary"
        disabled={disabled}
        loading={loading}
        onClick={onSubmit}
        aria-describedby={disabled ? submitDescribedBy : undefined}
        className={submitClassName}
      >
        {submitLabel}
      </Button>
    )}
  </div>
  );
};
