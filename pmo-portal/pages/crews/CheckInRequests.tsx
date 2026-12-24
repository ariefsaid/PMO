import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ReasonDialog } from '@/src/components/blocks/dialogs';
import { Card, CardHead } from '@/src/components/blocks/Card';
import { Avatar } from '@/src/components/blocks/Avatar';
import { FieldError } from '@/src/components/blocks/form';
import { Button } from '@/src/components/blocks/ActionButton';
import { SelectableTile } from '@/src/components/blocks/SelectableTile';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { DecisionBar, PhoneLayer } from '@/src/components/my/PhoneLayer';
import { useCheckInPhotoUrls, useCheckInRequests, useDecideCheckIn } from '@/src/hooks/usePhoneCheckIn';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import type { CheckInRequest } from '@/src/lib/repositories/phoneCheckIn';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { formatDay, formatInstantTime, formatNumberMax2 } from '@/src/lib/format';

/**
 * Phone check-ins that need a supervisor (#2705, #3237): outside the work area, off the roster, without a position or without a photo.
 * Renders NOTHING unless at least one request waits for the signed-in person. The queue shows who and why; the open request shows the
 * photo beside the decision (distance, limit, roster fact). Only the photo of the open request and the next one are signed, in one
 * call. A clock-in has no hours, so there is no Hours column. The database decides who may decide and refuses the requester.
 */
export const CheckInRequests: React.FC = () => {
  const { t } = useTranslation('crews');
  const { toast } = useToast();
  const desktop = useIsDesktop();
  const requests = useCheckInRequests();
  const decide = useDecideCheckIn();
  const [openId, setOpenId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<CheckInRequest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rows = requests.data ?? [];
  // Desk: the first request is open from the start. Phone: nothing opens until a row is tapped.
  const index = rows.findIndex((r) => r.id === openId);
  const openIndex = index >= 0 ? index : desktop && rows.length > 0 ? 0 : -1;
  const open = openIndex >= 0 ? rows[openIndex] : null;
  const next = openIndex >= 0 ? rows[openIndex + 1] ?? null : null;
  const photoPaths = [open?.photo_path, next?.photo_path].filter((p): p is string => Boolean(p));
  const photos = useCheckInPhotoUrls(photoPaths);
  if (requests.isError) return <ListState variant="error" title={t('common:ui.listState.readError')} onRetry={() => void requests.refetch()} />;
  if (rows.length === 0) return null;

  const reason = (r: CheckInRequest): string => r.outcome === 'not_rostered' ? t('crews:checkIn.outcomeNotRostered', 'Not on the roster today')
    : r.outcome === 'no_position' ? t('crews:checkIn.outcomeNoPosition', 'No position')
    : r.outcome === 'no_photo' ? t('crews:checkIn.outcomeNoPhoto', 'No photo')
    : r.distance_m != null ? t('crews:checkIn.outcomeOutsideBy', '{{m}} m outside the area', { m: formatNumberMax2(Math.round(Number(r.distance_m))) })
    : t('crews:checkIn.outcomeOutside', 'Outside the work area');
  const run = async (r: CheckInRequest, approve: boolean, why: string | null) => {
    setError(null);
    // The next request opens after a decision; the list refetches without this one.
    const after = rows[rows.findIndex((x) => x.id === r.id) + 1] ?? rows[rows.findIndex((x) => x.id === r.id) - 1] ?? null;
    try {
      await decide.mutateAsync({ id: r.id, approve, reason: why });
      toast(approve ? t('crews:checkIn.approvedToast', 'Check-in approved') : t('crews:checkIn.rejectedToast', 'Check-in rejected'), undefined, 'success');
      setOpenId(after && after.id !== r.id ? after.id : null);
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      setError(detail || headline || t('crews:checkIn.decideFailed', 'The decision could not be saved'));
    }
  };

  const oldestMin = Math.max(0, Math.round((Date.now() - Math.min(...rows.map((r) => new Date(r.checked_in_at).getTime()))) / 60000));
  const longest = oldestMin >= 90 ? t('crews:checkIn.hours', '{{n}} hours', { n: Math.round(oldestMin / 60) }) : t('crews:checkIn.minutes', '{{n}} minutes', { n: oldestMin });
  const detail = open && (
    <RequestDetail request={open} reason={reason(open)} pending={decide.isPending} index={openIndex} total={rows.length}
      photo={open.photo_path ? (photos.data?.[open.photo_path] ?? null) : null} photoLoading={Boolean(open.photo_path) && photos.isPending}
      onPhotoExpired={() => void photos.refetch()} onReject={() => setRejecting(open)} onApprove={() => void run(open, true, null)} phone={!desktop} />
  );

  return (
    <Card seam className="mb-6" role="region" aria-labelledby="checkin-requests-title">
      <CardHead id="checkin-requests-title" actions={<span className="text-sm text-muted-foreground">{rows.length}</span>}>{t('crews:checkIn.requestsTitle', 'Check-ins waiting for you')}</CardHead>
      <p className="px-4 pb-3 text-sm text-muted-foreground" data-testid="checkin-finding">
        {t('crews:checkIn.finding', '{{count}} waiting for you, the longest {{longest}}', { count: rows.length, longest })}
      </p>
      {error && <div className="px-4 pb-3"><FieldError>{error}</FieldError></div>}
      <div className="grid gap-4 px-4 pb-4 lg:grid-cols-[minmax(0,1fr)_25rem]">
        <ul className="grid content-start gap-1" aria-label={t('crews:checkIn.requestsTitle', 'Check-ins waiting for you')}>
          <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 px-3 pb-1 text-sm text-muted-foreground max-sm:hidden sm:grid-cols-[minmax(0,1fr)_13.5rem_3.5rem]">
            <span>{t('crews:person', 'Person')}</span><span>{t('crews:checkIn.why', 'Why it waits')}</span><span className="text-right">{t('crews:checkIn.time', 'Time')}</span>
          </li>
          {rows.map((r) => (
            <li key={r.id}>
              <SelectableTile fullWidth selected={open?.id === r.id} onClick={() => setOpenId(r.id)} data-testid={`checkin-row-${r.id}`}
                className="grid min-h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 sm:grid-cols-[minmax(0,1fr)_13.5rem_3.5rem]">
                <span className="flex min-w-0 items-center gap-3">
                  <Avatar name={r.worker_name} size="lg" />
                  <span className="min-w-0"><b className="block truncate font-medium">{r.worker_name}</b>
                    <span className="block text-sm text-muted-foreground sm:truncate">{[r.work_order_title, r.crew_name].filter(Boolean).join(' · ')}</span></span>
                </span>
                <span className="max-sm:hidden">{reason(r)}</span>
                <span className="text-right tabular-nums">{formatInstantTime(r.checked_in_at)}</span>
                <span className="col-span-2 text-sm text-muted-foreground sm:hidden">{reason(r)}</span>
              </SelectableTile>
            </li>
          ))}
        </ul>
        {desktop && open && <Card>{detail}</Card>}
      </div>
      {!desktop && open && (
        <PhoneLayer testId="checkin-detail-phone" backLabel={t('crews:checkIn.back', 'Back to the list')} onBack={() => setOpenId(null)}
          title={t('crews:checkIn.oneOf', 'Check-in {{n}} of {{total}}', { n: openIndex + 1, total: rows.length })}>{detail}</PhoneLayer>
      )}
      <ReasonDialog open={rejecting !== null} kind="reject" subject={t('crews:checkIn.rejectSubject', 'check-in')}
        onCancel={() => setRejecting(null)}
        onConfirm={(why: string) => { const r = rejecting; setRejecting(null); if (r) void run(r, false, why); }} />
    </Card>
  );
};

const RequestDetail: React.FC<{
  request: CheckInRequest; reason: string; pending: boolean; index: number; total: number; photo: string | null; photoLoading: boolean; phone: boolean;
  onPhotoExpired: () => void; onReject: () => void; onApprove: () => void;
}> = ({ request: r, reason, pending, photo, photoLoading, phone, onPhotoExpired, onReject, onApprove }) => {
  const { t } = useTranslation('crews');
  // A signed address lasts 60 seconds: when the picture fails to load, ask for new ones once instead of showing a broken picture.
  const retried = useRef<string | null>(null);
  useEffect(() => { retried.current = null; }, [r.id]);
  const first = r.worker_name.split(' ')[0];
  const place = r.distance_m != null && r.area_radius_m != null && r.outcome !== 'no_position';
  const bar = (
    <DecisionBar phone={phone}>
      <Button variant="outline" className="min-h-11" disabled={pending} onClick={onReject}>{t('crews:checkIn.reject', 'Reject')}</Button>
      <Button variant="primary" className="min-h-11" disabled={pending} onClick={onApprove}>
        {phone ? t('crews:checkIn.approve', 'Approve') : t('crews:checkIn.approveFor', 'Approve {{name}}', { name: first })}
      </Button>
    </DecisionBar>
  );
  const body = (
    <div className="grid gap-4 p-4">
      <div className="min-w-0"><b className="block text-base font-semibold">{r.worker_name}</b>
        <span className="text-sm text-muted-foreground">{[r.crew_name, r.work_order_title].filter(Boolean).join(' · ')}</span></div>
      {r.photo_path ? (
        <div className="h-56 overflow-hidden rounded-card bg-muted sm:h-60">
          {photo && <img src={photo} alt={t('crews:checkIn.photoAlt', 'Photo taken at clock-in by {{name}}', { name: r.worker_name })} className="size-full object-cover"
            onError={() => { if (retried.current !== r.id) { retried.current = r.id; onPhotoExpired(); } }} />}
          {!photo && !photoLoading && <p className="grid h-full place-items-center px-4 text-center text-sm text-muted-foreground">{t('crews:checkIn.photoGone', 'The photo is not available.')}</p>}
        </div>
      ) : (
        <p className="rounded-card border border-dashed border-input p-4 text-sm text-muted-foreground" data-testid="checkin-no-photo">
          {t('crews:checkIn.noPhoto', 'No photo: the camera was blocked on their phone.')}
        </p>
      )}
      <dl className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 gap-y-3 text-control">
        <dt className="text-muted-foreground">{t('crews:checkIn.sentAt', 'Time')}</dt>
        <dd>{formatDay(r.work_date)}, {formatInstantTime(r.checked_in_at)}</dd>
        <dt className="text-muted-foreground">{t('crews:checkIn.position', 'Position')}</dt>
        <dd>{reason}{place && <span className="block text-muted-foreground">{t('crews:checkIn.limit', 'Limit {{limit}} m, accuracy {{acc}} m', { limit: formatNumberMax2(Number(r.area_radius_m)), acc: formatNumberMax2(Math.round(Number(r.accuracy_m ?? 0))) })}</span>}</dd>
        <dt className="text-muted-foreground">{t('crews:checkIn.schedule', 'Today\'s roster')}</dt>
        <dd>{r.rostered ? t('crews:checkIn.rosteredYes', 'Yes, {{crew}}', { crew: r.crew_name ?? '' }) : t('crews:checkIn.rosteredNo', 'Not on today\'s roster')}</dd>
      </dl>
      <p className="text-sm text-muted-foreground">{t('crews:checkIn.approveNote', 'Approving records {{name}} as present. Working hours stay with the daily report.', { name: first })}</p>
    </div>
  );
  return phone ? <div className="flex min-h-full flex-col"><div className="flex-1">{body}</div>{bar}</div> : <>{body}{bar}</>;
};
