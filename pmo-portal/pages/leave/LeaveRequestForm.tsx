import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { FormGrid, type SubmitError } from '@/src/components/blocks/form';
import { DateField, SelectField, TextArea } from '@/src/components/blocks/fields';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { useLeaveMutations, useLeaveTypes } from '@/src/hooks/useLeave';
import { supabase } from '@/src/lib/supabase/client';
import { toAppError } from '@/src/lib/appError';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { useLeaveErrorText } from '../crews/crewErrors';

interface Requestable { id: string; name: string; is_self: boolean }

function useRequestablePeople() {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['leave-requestable', orgId],
    enabled: Boolean(orgId),
    queryFn: async (): Promise<Requestable[]> => {
      const { data, error } = await supabase.rpc('leave_requestable_people');
      if (error) throw toAppError(error);
      return data ?? [];
    },
  });
}

/** Request leave or report sickness (FR-LV-002): a person, a type from the organisation's list, a range, an optional reason. */
export const LeaveRequestForm: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { t } = useTranslation('crews');
  const writeError = useLeaveErrorText();
  const { toast } = useToast();
  const people = useRequestablePeople();
  const types = useLeaveTypes();
  const { submit } = useLeaveMutations();
  const today = useOrgToday();
  const liveTypes = (types.data ?? []).filter((x) => !x.archived_at);
  const [personId, setPersonId] = useState('');
  const [typeId, setTypeId] = useState('');
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<SubmitError | null>(null);
  // Nobody is pre-chosen when there is a choice to make; only a person who can request for no one but themselves needs no pick.
  const onlySelf = (people.data ?? []).length === 1 ? (people.data ?? [])[0].id : '';
  const effectivePerson = personId || onlySelf;
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (people.isError || types.isError || people.isPending || types.isPending) return;
    setError(null);
    try {
      await submit.mutateAsync({ person_id: effectivePerson, leave_type_id: typeId, start_date: start, end_date: end || start, reason: reason || null });
      toast(t('crews:leave.requested', 'Request sent'), undefined, 'success');
      onClose();
    } catch (err) {
      setError({ headline: t('crews:saveFailed', 'Not saved'), detail: writeError(err) });
    }
  };
  return (
    <EntityFormModal open title={t('crews:leave.formTitle', 'Request leave or report sickness')} submitLabel={t('crews:leave.send', 'Send request')}
      onSubmit={(e) => void send(e)} onClose={onClose} loading={submit.isPending} dirty={Boolean(typeId || reason)}
      submitDisabled={people.isError || types.isError || people.isPending || types.isPending || !effectivePerson || !typeId || !start} submitError={error}>
      {people.isError && <ListState variant="error" title={t('common:ui.listState.readError')} onRetry={() => void people.refetch()} />}
      {types.isError && <ListState variant="error" title={t('common:ui.listState.readError')} onRetry={() => void types.refetch()} />}
      {!people.isError && !types.isError && (!people.isPending && (people.data ?? []).length === 0
        ? <p className="text-control text-muted-foreground" data-testid="leave-nobody">{t('crews:leave.nobodyToFileFor', 'You can file leave only for yourself and the people you manage. Ask your line manager or an Admin to file it.')}</p>
        : <FormGrid>
        {(people.data ?? []).length > 1 && (
          <SelectField label={t('crews:leave.person', 'Person')} required value={effectivePerson} onChange={setPersonId}
            placeholder={t('crews:leave.pickPerson', 'Choose a person')}
            options={(people.data ?? []).map((p) => ({ value: p.id, label: p.name }))} />
        )}
        {!types.isPending && liveTypes.length === 0
          ? <p className="text-control text-muted-foreground" data-testid="leave-no-types">{t('crews:leave.noTypesToChoose', 'No leave types yet. An Admin adds them under Leave settings.')}</p>
          : <SelectField label={t('crews:leave.type', 'Type')} required value={typeId} onChange={setTypeId}
            placeholder={t('crews:leave.pickType', 'Choose a type')} options={liveTypes.map((x) => ({ value: x.id, label: x.name }))} />}
        <DateField label={t('crews:from', 'From')} required value={start} onChange={setStart} />
        <DateField label={t('crews:leave.lastDay', 'Last day')} value={end} onChange={setEnd} min={start} />
        <TextArea label={t('crews:leave.reason', 'Reason (optional)')} value={reason} onChange={setReason} fullWidth />
        <p className="col-span-full text-sm text-muted-foreground">
          {t('crews:leave.goesTo', 'Your person record manager decides. If that manager is missing or inactive, an HR Manager decides, then an Admin. The person who enters the request cannot decide it. You get a notification with the result.')}
        </p>
      </FormGrid>)}
    </EntityFormModal>
  );
};
