import React, { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/shadcn/button';
import { cn } from '@/src/components/shadcn/cn';

export type FileInputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> & { chooseLabel?: string; hideFileName?: boolean };

/** File chooser for form and upload surfaces; preserves the browser FileList API and the input's id, label and ref. The native
 *  control's own words ("Choose file", "No file chosen") follow the browser's language, not the app's, so the input is hidden
 *  (still the focusable, labelled control) and the app draws the button and the chosen name in the reader's language. */
export const FileInput = React.forwardRef<HTMLInputElement, FileInputProps>(
  ({ className, onChange, disabled, multiple, chooseLabel, hideFileName = false, ...props }, forwardedRef) => {
    const { t } = useTranslation();
    const inner = useRef<HTMLInputElement | null>(null);
    const [chosen, setChosen] = React.useState('');
    const setRef = (node: HTMLInputElement | null) => {
      inner.current = node;
      if (typeof forwardedRef === 'function') forwardedRef(node);
      else if (forwardedRef) forwardedRef.current = node;
    };
    const describe = (input: HTMLInputElement) => {
      const files = Array.from(input.files ?? []);
      if (files.length === 0) return '';
      return files.length === 1 ? files[0].name : t('fileInput.many', '{{count}} files', { count: files.length });
    };
    return (
      <span className={cn('flex min-w-0 flex-wrap items-center gap-2', className)}>
        <input
          {...props}
          ref={setRef}
          type="file"
          multiple={multiple}
          disabled={disabled}
          className="peer sr-only"
          onChange={(e) => { onChange?.(e); setChosen(describe(e.currentTarget)); }}
        />
        <Button type="button" variant="outline" size="sm" tabIndex={-1} disabled={disabled}
          className="touch-target peer-focus-visible:ring-2 peer-focus-visible:ring-ring" onClick={() => inner.current?.click()}>
          {chooseLabel ?? t('fileInput.choose', 'Choose file')}
        </Button>
        {!hideFileName && <span className="min-w-0 truncate text-control text-muted-foreground">{chosen || t('fileInput.none', 'No file chosen')}</span>}
      </span>
    );
  },
);
FileInput.displayName = 'FileInput';
