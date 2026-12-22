import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { FormErrorStrip } from '@/src/components/blocks/form';
import { SettingSwitch } from '@/src/components/admin/SettingSwitch';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import { useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { useApproverInboxSetting, useSetApproverInbox } from '@/src/hooks/useApproverInbox';
import { useRefusalText } from './useMaterialRequestText';

const Editor: React.FC = () => {
  const { t } = useTranslation('materialRequests');
  const { toast } = useToast();
  const refusal = useRefusalText();
  const setting = useApproverInboxSetting();
  const save = useSetApproverInbox();
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<boolean | null>(null);
  const stored = setting.data === true;
  const held = useSettingsSaveEntry({
    dirty: draft !== null && draft !== stored,
    busy: save.isPending,
    reset: () => { setDraft(null); setError(null); },
    save: async () => {
      if (draft === null) return;
      setError(null);
      try { await save.mutateAsync(draft); setDraft(null); }
      catch (err) { setError(refusal(err)); throw err; }
    },
  });
  // On the Administration page the change waits for the one Save bar. Elsewhere it writes as it is flipped.
  const change = async (on: boolean) => {
    if (held) { setDraft(on); setError(null); return; }
    setError(null);
    try { await save.mutateAsync(on); toast(t('settings.approverInboxSaved', 'Approvals inbox setting saved'), undefined, 'success'); }
    catch (err) { setError(refusal(err)); }
  };
  if (setting.isError) return <ListState variant="error" title={t('settings.approverInboxError', 'This setting could not be loaded.')} onRetry={() => void setting.refetch()} />;
  return (
    <>
      {error && <FormErrorStrip>{error}</FormErrorStrip>}
      <SettingSwitch controlPosition="end" label={t('settings.approverInbox', 'Approvals inbox and notifications')}
        consequence={t('settings.approverInboxSub', 'When on, each approver is also notified in the app when a request step becomes theirs. The step is always listed on the Approvals page, whatever this says. Off by default.')}
        checked={draft ?? stored} disabled={setting.isPending || save.isPending} onChange={(v) => void change(v)}
        mark={held ? <SettingsChangedMark changed={draft !== null && draft !== stored} /> : undefined} />
    </>
  );
};

/** Admin-only toggle (#2685 FR-MRI-013). */
export const ApproverInboxSetting: React.FC = () => <Editor />;
