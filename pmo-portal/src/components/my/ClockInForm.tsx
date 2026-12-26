import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { CameraIcon, CheckIcon, CircleAlertIcon, MapPinIcon, RefreshCwIcon, XIcon } from 'lucide-react';
import { Dialog, DialogDescription, DialogPopup, DialogPortal, DialogTitle } from '@/src/components/shadcn/dialog';
import { Button } from '@/src/components/blocks/ActionButton';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { SlideToConfirm } from '@/src/components/blocks/SlideToConfirm';
import { useAuth } from '@/src/auth/useAuth';
import { useFrontCamera } from '@/src/hooks/useFrontCamera';
import { usePhoneCheckIn, useUploadCheckInPhoto } from '@/src/hooks/usePhoneCheckIn';
import { useRefusalText } from '@/src/lib/refusals';
import { parseRefusal } from '@/src/lib/refusals';
import { isNoReplyError } from '@/src/lib/classifyMutationError';
import { distanceMeters, metresOutside, PositionError, readPositionOnce, type Fix, type PositionFailure } from '@/src/lib/position';
import { formatInstantTime, formatNumberMax2 } from '@/src/lib/format';
import { safeTrack, trackJobDone, trackJobStarted } from '@/src/lib/analytics';
import type { CheckInOutcome } from '@/src/lib/repositories/phoneCheckIn';
import type { MyHomeCheckIn, MyHomeWorkOrder } from '@/src/lib/repositories/myHome';

/**
 * The clock-in form (#3237, picture clk-main / clk-form). It opens only when the person taps "Clock in" on the home: a tap on the home
 * records nothing. Inside: the front camera, the position read once, and a slide that sends. Loaded on demand, so /my does not grow.
 * The database decides inside / outside and the time; the client holds only whether the work order has an area (`has_area`), so it
 * never claims "inside" or "outside" before the answer.
 */
export interface ClockInFormProps {
  workOrder: MyHomeWorkOrder;
  /** Runs before the write and may refuse (returns a reason) or pass (null): the seam of #2705. */
  locationCheck?: (workOrderId: string) => Promise<string | null>;
  onClose: () => void;
  /** The database answered: the home shows what became of the tap. */
  onDone: (state: MyHomeCheckIn & { distance_m?: number | null }) => void;
}

type Pos = { state: 'reading' } | { state: 'ok'; fix: Fix } | { state: 'failed'; reason: PositionFailure } | { state: 'none' };
type Fail = { kind: 'lost' } | { kind: 'refused'; text: string };

export const ClockInForm: React.FC<ClockInFormProps> = ({ workOrder: wo, locationCheck, onClose, onDone }) => {
  const { t } = useTranslation('myHome');
  const refusal = useRefusalText();
  const qc = useQueryClient();
  const { currentUser } = useAuth();
  const camera = useFrontCamera();
  const checkIn = usePhoneCheckIn();
  const upload = useUploadCheckInPhoto();
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [pos, setPos] = useState<Pos>(wo.has_area ? { state: 'reading' } : { state: 'none' });
  const [sending, setSending] = useState(false);
  const [fail, setFail] = useState<Fail | null>(null);
  const [confirming, setConfirming] = useState(false);
  const sendingRef = useRef(false);
  const posStarted = useRef(false);
  const photoUrl = useRef<string | null>(null);

  const readPosition = useCallback(async () => {
    setPos({ state: 'reading' });
    try { setPos({ state: 'ok', fix: await readPositionOnce() }); } catch (err) {
      setPos({ state: 'failed', reason: err instanceof PositionError ? err.reason : 'unavailable' });
    }
  }, []);

  // Once, when the form opens: the camera, the position (only for a work order with an area) and the start of the job.
  useEffect(() => {
    safeTrack(() => trackJobStarted('CF-FM-2'));
    void camera.start();
    if (wo.has_area && !posStarted.current) { posStarted.current = true; void readPosition(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once when the form opens, and wo and readPosition are read at that moment
  }, []);
  // The photo lives in memory only; its address is released when it is replaced and when the form closes.
  useEffect(() => () => { if (photoUrl.current) URL.revokeObjectURL(photoUrl.current); }, []);

  const take = async () => {
    if (camera.state !== 'live') { await camera.start(); return; }
    try {
      const blob = await camera.capture();
      if (photoUrl.current) URL.revokeObjectURL(photoUrl.current);
      const url = URL.createObjectURL(blob);
      photoUrl.current = url;
      setPhoto({ blob, url }); setPhotoPath(null); setFail(null);
    } catch { /* the frame was not ready: the live view stays gone, "Take photo" starts it again */ }
  };
  const retake = () => {
    if (photoUrl.current) URL.revokeObjectURL(photoUrl.current);
    photoUrl.current = null; setPhoto(null); setPhotoPath(null);
    void camera.start();
  };

  const cameraBlocked = camera.state === 'blocked' && !photo;
  const position = pos.state === 'ok' ? pos.fix : undefined;
  // Without a photo or without the position of a work order with an area, the database makes it a request for the supervisor.
  // The phone holds the area (3095), so it can say inside or outside with the database's formula; the database answer stays final.
  const metres = position && wo.area ? distanceMeters(position, wo.area) : null;
  const outside = metres !== null && wo.area ? metres > wo.area.radius_m : false;
  const willAsk = cameraBlocked || (Boolean(wo.has_area) && !position) || outside;
  const slideReady = Boolean(photo) || cameraBlocked;
  const reading = pos.state === 'reading';
  const reason = !slideReady ? t('myHome:clockIn.form.photoFirst', 'Take a photo first')
    : reading ? t('myHome:clockIn.form.waitPosition', 'Waiting for your position') : undefined;

  const lost = (err: unknown) => {
    // A lost reply: the photo stays on the open form and a second send reuses the upload.
    setFail({ kind: 'lost' });
    return isNoReplyError(err) || (typeof navigator !== 'undefined' && navigator.onLine === false);
  };

  const send = async () => {
    if (sendingRef.current) return;
    sendingRef.current = true; setSending(true); setFail(null); setConfirming(false);
    try {
      const blocked = locationCheck ? await locationCheck(wo.work_order_id) : null;
      if (blocked) { setFail({ kind: 'refused', text: blocked }); return; }
      let path = photoPath;
      if (photo && !path) {
        try {
          path = await upload.mutateAsync({ photo: photo.blob, orgId: currentUser?.org_id ?? '', userId: currentUser?.id ?? '' });
          setPhotoPath(path);
        } catch { setFail({ kind: 'lost' }); return; }
      }
      const res = await checkIn.mutateAsync({
        workOrderId: wo.work_order_id, crewId: wo.crew_id, position, noPosition: !position && Boolean(wo.has_area), photoPath: path ?? undefined,
      });
      if (res.status === 'needs_position') { setPos({ state: 'failed', reason: 'unavailable' }); return; }
      const at = new Date().toISOString();
      safeTrack(() => trackJobDone('CF-FM-2'));
      if (res.status === 'recorded') onDone({ state: 'clocked_in', at });
      else onDone({ state: 'pending', at, outcome: res.outcome as CheckInOutcome | undefined, distance_m: res.distance_m ?? null });
    } catch (err) {
      const code = parseRefusal(err)?.code;
      if (code === 'PCI_PHOTO_USED') {
        // The earlier reply was lost and the clock-in was saved: show the true state, not an error.
        void qc.invalidateQueries({ queryKey: ['my-home'] });
        onClose();
        return;
      }
      if (!parseRefusal(err) && lost(err)) return;
      if (code === 'PCI_PHOTO_FOREIGN' || code === 'PCI_PHOTO_MISSING') { setPhoto(null); setPhotoPath(null); void camera.start(); }
      const { headline, detail } = refusal(err);
      setFail({ kind: 'refused', text: [headline, detail].filter(Boolean).join(' ') });
    } finally { sendingRef.current = false; setSending(false); }
  };

  const nowText = formatInstantTime(new Date().toISOString());
  const where = wo.has_area
    ? (metres !== null ? (outside ? t('myHome:clockIn.form.whereOutside', 'outside the work area') : t('myHome:clockIn.form.whereInside', 'inside the work area'))
      : position ? t('myHome:clockIn.form.whereRead', 'position read') : t('myHome:clockIn.form.whereNone', 'no position'))
    : t('myHome:clockIn.form.whereNoArea', 'no check-in area');
  const slideLabel = willAsk ? t('myHome:clockIn.form.slideAsk', 'Slide to ask for approval') : t('myHome:clockIn.form.slide', 'Slide to clock in');

  const posCard = (() => {
    if (fail) {
      return (
        <div className="grid grid-cols-[24px_minmax(0,1fr)] items-start gap-3" role="alert">
          <CircleAlertIcon className="mt-0.5 size-5 text-destructive-text" aria-hidden="true" />
          <span className="min-w-0">
            <b className="block font-semibold">{t('myHome:clockIn.form.notSent', 'Clock-in not sent')}</b>
            <small className="block text-sm text-muted-foreground">
              {fail.kind === 'lost' ? t('myHome:clockIn.form.lostConnection', 'No connection. Your photo is still here. The time is recorded when it is sent.') : fail.text}
            </small>
          </span>
        </div>
      );
    }
    if (!wo.has_area) {
      return <PosRow tone="muted" title={t('myHome:clockIn.form.noAreaTitle', 'Location not asked')} sub={t('myHome:clockIn.form.noAreaSub', 'This work order has no check-in area yet')} />;
    }
    if (pos.state === 'reading') return <PosRow tone="muted" title={t('myHome:clockIn.form.reading', 'Reading your position…')} sub={t('myHome:clockIn.form.readingSub', 'Usually a few seconds')} />;
    if (pos.state === 'ok' && metres !== null) {
      const accuracy = t('myHome:clockIn.form.accuracy', 'Accuracy about {{m}} m', { m: Math.round(pos.fix.accuracy) });
      return outside
        ? <PosRow tone="warn" title={t('myHome:clockIn.form.outside', '{{m}} m outside the work area', { m: formatNumberMax2(metresOutside(metres, wo.area?.radius_m) ?? 1) })}
            sub={t('myHome:clockIn.form.outsideSub', 'Your supervisor has to approve this clock-in')}
            action={<Button variant="outline" className="min-h-11 min-w-11 px-0" aria-label={t('myHome:clockIn.form.readAgain', 'Read position again')} onClick={() => void readPosition()}><RefreshCwIcon className="size-4" aria-hidden="true" /></Button>} />
        : <PosRow tone="ok" title={t('myHome:clockIn.form.inside', 'Inside the work area')} sub={accuracy}
            action={<CheckIcon className="size-5 text-success-text" aria-hidden="true" />} />;
    }
    if (pos.state === 'ok') {
      return (
        <PosRow tone="ok" title={t('myHome:clockIn.form.positionRead', 'Position read')}
          sub={t('myHome:clockIn.form.accuracy', 'Accuracy about {{m}} m', { m: Math.round(pos.fix.accuracy) })}
          action={<Button variant="outline" className="min-h-11 min-w-11 px-0" aria-label={t('myHome:clockIn.form.readAgain', 'Read position again')} onClick={() => void readPosition()}><RefreshCwIcon className="size-4" aria-hidden="true" /></Button>} />
      );
    }
    const denied = pos.state === 'failed' && pos.reason === 'denied';
    return (
      <div className="grid gap-3">
        <PosRow tone="warn" title={denied ? t('myHome:clockIn.form.locationBlocked', 'Location blocked') : t('myHome:clockIn.form.locationFailed', 'Position not read')}
          sub={denied ? t('myHome:clockIn.form.locationBlockedSub', 'Allow location in your browser, or ask your supervisor to approve')
            : t('myHome:clockIn.form.locationFailedSub', 'Try again, or ask your supervisor to approve')} />
        <Button variant="outline" className="min-h-11 w-full" onClick={() => void readPosition()}>
          <RefreshCwIcon className="size-4" aria-hidden="true" />{t('myHome:clockIn.form.readPositionAgain', 'Read position again')}
        </Button>
      </div>
    );
  })();

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !sending) onClose(); }}>
      <DialogPortal>
        <DialogPopup data-testid="clock-in-form" className="fixed inset-0 z-[800] flex flex-col bg-surface-canvas outline-none">
          <header className="flex h-14 flex-none items-center gap-1 border-b border-border bg-card px-3 font-semibold">
            <Button variant="ghost" className="min-h-11 min-w-11 px-0" aria-label={t('myHome:clockIn.form.close', 'Close')} disabled={sending} onClick={onClose}>
              <XIcon className="size-5" aria-hidden="true" />
            </Button>
            <DialogTitle className="text-base font-semibold">{t('myHome:clockIn.form.title', 'Clock in')}</DialogTitle>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto flex w-full max-w-xl flex-col gap-4 p-4">
              <DialogDescription render={<div />} className="text-foreground">
                <b className="block text-base font-semibold leading-6">{wo.title}</b>
                <span className="text-control text-muted-foreground">{[wo.project_name, wo.crew_name].filter(Boolean).join(' · ')}</span>
              </DialogDescription>
              <div className="relative grid h-80 [@media(max-height:700px)]:h-40 place-items-center overflow-hidden rounded-card border border-dashed border-input bg-card data-[has=true]:border-0 data-[has=true]:bg-muted"
                data-has={Boolean(photo) || camera.state === 'live'}>
                {photo && <img src={photo.url} alt={t('myHome:clockIn.form.photoAlt', 'Your photo')} className="absolute inset-0 size-full object-cover" />}
                {!photo && camera.state === 'live' && <video ref={camera.attach} playsInline muted autoPlay aria-label={t('myHome:clockIn.form.cameraAlt', 'Camera view')} className="absolute inset-0 size-full -scale-x-100 object-cover" />}
                {!photo && camera.state !== 'live' && !cameraBlocked && (
                  <div className="grid justify-items-center gap-3 px-6 text-center">
                    <span className="text-control text-muted-foreground">{t('myHome:clockIn.form.photoPrompt', 'A photo of your face at the site')}</span>
                    <Button variant="primary" className="min-h-12 text-base" loading={camera.state === 'starting'} onClick={() => void take()}>
                      <CameraIcon className="size-4" aria-hidden="true" />{t('myHome:clockIn.form.takePhoto', 'Take photo')}
                    </Button>
                  </div>
                )}
                {cameraBlocked && (
                  <div className="grid justify-items-center gap-3 px-6 text-center" data-testid="camera-blocked">
                    <CameraIcon className="size-5 text-warning-icon" aria-hidden="true" />
                    <span>
                      <b className="block font-semibold">{t('myHome:clockIn.form.cameraBlocked', 'Camera blocked')}</b>
                      <span className="text-control text-muted-foreground">{t('myHome:clockIn.form.cameraBlockedSub', 'Allow the camera in your browser. Without a photo, your supervisor has to approve this clock-in.')}</span>
                    </span>
                    <Button variant="outline" className="min-h-11" onClick={() => void camera.start()}>
                      <RefreshCwIcon className="size-4" aria-hidden="true" />{t('myHome:clockIn.form.cameraAgain', 'Try the camera again')}
                    </Button>
                  </div>
                )}
                {!photo && camera.state === 'live' && (
                  <div className="absolute inset-x-0 bottom-3 flex justify-center">
                    <Button variant="primary" className="min-h-12 text-base" onClick={() => void take()}>
                      <CameraIcon className="size-4" aria-hidden="true" />{t('myHome:clockIn.form.takePhoto', 'Take photo')}
                    </Button>
                  </div>
                )}
                {photo && (
                  <div className="absolute bottom-3 right-3">
                    <Button variant="outline" className="min-h-11 bg-card" disabled={sending} onClick={retake}>
                      <CameraIcon className="size-4" aria-hidden="true" />{t('myHome:clockIn.form.retake', 'Retake')}
                    </Button>
                  </div>
                )}
              </div>
              <div className="rounded-card border border-border bg-card px-4 py-3" data-testid="clock-in-position">{posCard}</div>
              <p className="text-control text-muted-foreground">{t('myHome:clockIn.form.privacy', 'Only your supervisor sees the photo. It is deleted after 90 days.')}</p>
            </div>
          </div>
          <div className="flex-none border-t border-border bg-card px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-3">
            <div className="mx-auto w-full max-w-xl">
              {fail?.kind === 'lost' ? (
                <Button variant="primary" className="h-15 w-full rounded-full text-base" loading={sending} onClick={() => void send()}>
                  <RefreshCwIcon className="size-4" aria-hidden="true" />{t('myHome:clockIn.form.sendAgain', 'Send again')}
                </Button>
              ) : (
                <SlideToConfirm label={slideLabel} onConfirm={() => void send()} disabled={!slideReady || reading} disabledReason={reason} busy={sending}
                  alternativeLabel={t('myHome:clockIn.form.cannotSlide', 'Cannot slide?')} onAlternative={() => setConfirming(true)} />
              )}
            </div>
          </div>
        </DialogPopup>
      </DialogPortal>
      <ConfirmDialog open={confirming} plainSheetOnMobile
        title={willAsk ? t('myHome:clockIn.form.confirmAskTitle', 'Send this clock-in for approval now?') : t('myHome:clockIn.form.confirmTitle', 'Record your clock-in now?')}
        description={t('myHome:clockIn.form.confirmBody', '{{title}}, at {{time}}, {{where}}.', { title: wo.title, time: nowText, where })}
        confirmLabel={willAsk ? t('myHome:clockIn.form.confirmAsk', 'Ask for approval') : t('myHome:clockIn.form.confirm', 'Clock in')}
        cancelLabel={t('myHome:clockIn.form.cancel', 'Cancel')}
        onCancel={() => setConfirming(false)} onConfirm={() => void send()} />
    </Dialog>
  );
};

const TONE = { ok: 'text-success-text', warn: 'text-warning-icon', muted: 'text-muted-foreground' } as const;
const PosRow: React.FC<{ tone: keyof typeof TONE; title: string; sub: string; action?: React.ReactNode }> = ({ tone, title, sub, action }) => (
  <div className="grid grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-3">
    <MapPinIcon className={`size-5 ${TONE[tone]}`} aria-hidden="true" />
    <span className="min-w-0"><b className="block font-semibold">{title}</b><small className="block text-sm text-muted-foreground">{sub}</small></span>
    {action}
  </div>
);

export default ClockInForm;
