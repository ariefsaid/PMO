import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { TextArea } from '@/src/components/blocks/fields';
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle } from '@/src/components/shadcn/popover';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';

export interface DecisionPopoverProps {
  open: boolean;
  /** The button that opened it: the popover sits on it, and the focus goes back to it. */
  anchor: HTMLElement | null;
  kind: 'approve' | 'return' | 'reject';
  /** Names the item, so the tap stays a confirmed one. */
  title: string;
  /** The amount and what the decision does. */
  line?: React.ReactNode;
  /** Approve: who reads the note. */
  noteReader?: string | null;
  initialNote?: string;
  maxLength?: number;
  confirmLabel?: string;
  /** Another field of this decision, above the note. */
  children?: React.ReactNode;
  loading?: boolean;
  /** A failed save, shown under the field. The popover stays open. */
  error?: React.ReactNode;
  /** The trimmed text: an optional note for approve, the required reason for return and reject. */
  onConfirm: (text: string) => void;
  onCancel: () => void;
}

const Body: React.FC<DecisionPopoverProps & { fieldRef: React.RefObject<HTMLTextAreaElement | null>; cancelRef: React.RefObject<HTMLButtonElement | null> }> = ({
  kind, title, line, noteReader, initialNote = '', maxLength = 500, confirmLabel, children, loading = false, error, onConfirm, onCancel, fieldRef, cancelRef,
}) => {
  const { t } = useTranslation('approvalInbox');
  const wide = useIsDesktop(640);
  const [text, setText] = useState(initialNote);
  const [touched, setTouched] = useState(false);
  const approves = kind === 'approve';
  const missing = !approves && text.trim() === '';
  const required = t('popover.reasonRequired', 'A reason is required.');
  const words = approves
    ? {
        label: t('popover.note', 'Note (optional)'), confirm: t('popover.approve', 'Approve'), placeholder: wide ? undefined : t('popover.notePlaceholder', 'Add a note'),
        helper: noteReader ? t('popover.noteHelp', 'Shown to {{name}} and in the history.', { name: noteReader }) : t('popover.noteHelpNoName', 'Shown to the requester and in the history.'),
      }
    : kind === 'return'
      ? { label: t('reason.returnLabel', 'Reason for returning'), confirm: t('popover.return', 'Return'), placeholder: t('popover.returnPlaceholder', 'Type why it comes back.'), helper: required }
      : { label: t('reason.rejectLabel', 'Reason for rejecting'), confirm: t('popover.reject', 'Reject'), placeholder: t('popover.rejectPlaceholder', 'Type why it is refused.'), helper: required };
  const fieldError = error || (touched && missing ? required : undefined);
  return (
    <>
      <PopoverHeader>
        <PopoverTitle className="break-words font-semibold">{title}</PopoverTitle>
        {line && <PopoverDescription render={<div />} className="text-control tabular-nums">{line}</PopoverDescription>}
      </PopoverHeader>
      {children}
      <TextArea
        ref={fieldRef}
        label={words.label}
        required={!approves}
        fullWidth
        rows={3}
        maxLength={maxLength}
        placeholder={words.placeholder}
        value={text}
        disabled={loading}
        onChange={setText}
        onBlur={() => setTouched(true)}
        helper={fieldError === required ? undefined : approves
          ? <span className="flex justify-between gap-3"><span>{words.helper}</span><span className="shrink-0 tabular-nums">{`${text.length} / ${maxLength}`}</span></span>
          : words.helper}
        error={fieldError}
      />
      <div className="flex justify-end gap-2">
        <Button ref={cancelRef} variant="outline" className="max-sm:min-h-11" disabled={loading} onClick={onCancel}>{t('popover.cancel', 'Cancel')}</Button>
        <Button variant={kind === 'reject' ? 'destructive' : 'primary'} className="max-sm:min-h-11" loading={loading} disabled={missing} onClick={() => onConfirm(text.trim())}>{confirmLabel ?? words.confirm}</Button>
      </div>
    </>
  );
};

/** Back to the opener, or to the page when the decision took the opener away. */
const focusAfter = (anchor: HTMLElement | null) => (anchor?.isConnected ? anchor : document.querySelector<HTMLElement>('[data-app-shell="root"] main'));

/**
 * #2058: the small box a decision button opens. Approve takes an optional note, Return and Reject a required reason.
 * Escape, Cancel and a click outside close it and keep nothing. It only asks: the caller owns the write.
 */
export const DecisionPopover: React.FC<DecisionPopoverProps> = (props) => {
  const { open, anchor, kind, loading, onCancel, onConfirm } = props;
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmed = useRef(false);
  // The library leaves the focus on the page after a click outside, and has no owner left when a decided record takes this
  // box away with it. Focus that already sits on something is left alone.
  const rescueFocus = useCallback(() => {
    window.setTimeout(() => {
      const doc = anchor?.ownerDocument;
      if (!doc?.defaultView || doc.activeElement !== doc.body) return;
      focusAfter(anchor)?.focus({ preventScroll: true });
    }, 0);
  }, [anchor]);
  const cancel = () => { confirmed.current = false; onCancel(); };
  useEffect(() => (open ? rescueFocus : undefined), [open, rescueFocus]);
  return (
    <Popover
      open={open}
      modal="trap-focus"
      onOpenChange={(next, details) => {
        if (next) return;
        if (loading) { details.cancel(); return; }
        cancel();
      }}
    >
      <PopoverContent
        anchor={anchor}
        side="top"
        align="end"
        sideOffset={8}
        collisionPadding={16}
        positionerClassName="z-[800]"
        className="max-h-(--available-height) w-[calc(100vw-2rem)] gap-3 overflow-y-auto p-4 sm:w-96"
        initialFocus={() => (kind === 'approve' ? cancelRef.current : fieldRef.current)}
        // A decided item hands the focus to the next step on its page: `false` keeps the library from taking it back.
        finalFocus={() => {
          if (!confirmed.current) return focusAfter(anchor);
          rescueFocus();
          return false;
        }}
        onKeyDown={(event) => { if (event.key === 'Escape') event.stopPropagation(); }}
      >
        <Body {...props} onCancel={cancel} onConfirm={(text) => { confirmed.current = true; onConfirm(text); }} fieldRef={fieldRef} cancelRef={cancelRef} />
      </PopoverContent>
    </Popover>
  );
};
