import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { ListState } from '@/src/components/blocks/ListState';
import type { MinutesEditorHandle, MinutesEditorProps } from './MinutesEditor';

type EditorProps = MinutesEditorProps & React.RefAttributes<MinutesEditorHandle>;
type EditorModule = typeof import('./MinutesEditor');

// Share only the loaded module, never a document or a failed attempt. The
// preload handle already coalesces in-flight requests across both routes.
export function createMinutesSlot(load: () => Promise<EditorModule | null>) {
  let loaded: EditorModule | undefined;
  return function MinutesSlot(props: EditorProps) {
    const { t } = useTranslation('meetings');
    const [result, setResult] = useState<EditorModule | null | undefined>(() => loaded);
    useEffect(() => {
      if (result !== undefined) return;
      let active = true;
      void load().then((editor) => {
        if (editor) loaded = editor;
        if (active) setResult(editor);
      });
      return () => { active = false; };
    }, [result]);

    if (result === undefined) return <ListState variant="loading" rows={3} className="h-28 overflow-hidden" />;
    if (result) {
      const Editor = result.default;
      return <Editor {...props} />;
    }
    return (
      <div role="alert" className="flex min-h-28 items-start justify-between gap-2 rounded-lg border border-border p-3 text-control">
        <span className="min-w-0 pt-1">{t('editor.unavailable', 'The minutes editor could not load.')}</span>
        <Button type="button" variant="outline" size="sm" className="h-auto min-h-8 max-w-[55%] whitespace-normal" onClick={() => setResult(undefined)}>
          {t('editor.retry', 'Retry editor')}
        </Button>
      </div>
    );
  };
}
