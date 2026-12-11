import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { applyAppUpdate, getAppUpdateState, subscribeAppUpdate } from '@/src/lib/pwa';

/**
 * The one visible part of the installed-app update path (#3027): a small notice when a newer release is
 * ready. Switching on the tap never happens under unsaved edits; the notice then asks the person to save first.
 */
export function AppUpdateNotice() {
  const { t } = useTranslation('appUpdate');
  const { status, blockedByEdits } = useSyncExternalStore(subscribeAppUpdate, getAppUpdateState, getAppUpdateState);
  if (status === 'none') return null;
  const message = blockedByEdits
    ? t('saveFirst', 'Save what you are entering first, then update.')
    : status === 'required'
      ? t('required', 'An update is required to keep using the app.')
      : t('ready', 'A new version is ready.');
  return (
    <div
      role="status"
      data-testid="app-update-notice"
      className="fixed bottom-3 left-3 right-3 z-[950] mx-auto flex max-w-md items-center justify-between gap-3 rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground shadow-md"
    >
      <span>{message}</span>
      <Button variant="outline" size="sm" onClick={() => applyAppUpdate()}>
        {t('action', 'Update')}
      </Button>
    </div>
  );
}
