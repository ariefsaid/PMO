import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/shadcn/button';
import { Input } from '@/src/components/shadcn/input';
import { useMaterialRequestMutations } from '@/src/hooks/useMaterialRequests';
import { useRefusalText } from './useMaterialRequestText';

/** The manifest number on a request's delivery note (#3103): shown to everyone, editable by the keeper of the transfer's source (the database decides). */
export const ManifestNumber: React.FC<{ request: { id: string; manifestNumber: string | null }; canEdit: boolean }> = ({ request, canEdit }) => {
  const { t } = useTranslation('materialRequests');
  const refusal = useRefusalText();
  const m = useMaterialRequestMutations();
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState('');
  const value = draft ?? request.manifestNumber ?? '';
  if (!canEdit) {
    return request.manifestNumber ? <p>{t('detail.manifestNumber', 'Manifest number')}: <span className="font-medium">{request.manifestNumber}</span></p> : null;
  }
  const save = async () => {
    setError('');
    try { await m.setManifestNumber.mutateAsync({ id: request.id, manifest: value }); setDraft(null); }
    catch (err) { setError(refusal(err)); }
  };
  return (
    <div className="mt-3 flex flex-wrap items-end gap-3">
      <div className="min-w-56 space-y-1">
        <label htmlFor="manifest-number" className="block text-sm font-medium">{t('detail.manifestNumber', 'Manifest number')}</label>
        <Input id="manifest-number" value={value} onChange={(e) => setDraft(e.currentTarget.value)} maxLength={60} autoComplete="off" />
      </div>
      <Button variant="outline" disabled={m.setManifestNumber.isPending || draft === null || value === (request.manifestNumber ?? '')} onClick={() => void save()}>{t('detail.manifestSave', 'Save manifest number')}</Button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
};
