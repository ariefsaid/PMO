import React, { Suspense, useEffect, useRef, useState } from 'react';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { useTranslation } from 'react-i18next';
import { CheckIcon, CircleAlertIcon, ClockIcon, InfoIcon } from 'lucide-react';
import { FieldError } from '@/src/components/blocks/form';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import type { MyHomeCheckIn, MyHomeWorkOrder } from '@/src/lib/repositories/myHome';
import { useMyAbsence, useWithdrawAbsence } from '@/src/hooks/useMyHome';
import { useBuiltInRoleName } from '@/src/hooks/useOrgRoleNames';
import {
  clearResumeGuard, documentAllowsCamera, documentAllowsGeolocation, hardNavigateForGeolocation,
} from '@/src/lib/position';
import { formatInstantTime, formatNumberMax2 } from '@/src/lib/format';
import { metresOutside } from '@/src/lib/position';

// The form (camera, slide, position) loads when someone opens it, so the phone home does not carry it.
const ClockInForm = lazyWithPreload(() => import('./ClockInForm'));

type Seen = MyHomeCheckIn & { distance_m?: number | null };

/**
 * Clock in at a work order where the person is rostered today, or whose crew the person leads (a Foreman). The home card holds no
 * field and records nothing on a tap: "Clock in" opens the form (#3237), where the person takes a photo and slides to send. The card
 * says what became of the clock-in: clocked in with the time, waiting for the supervisor (and who decides), or refused with the
 * reason; the state comes from the database (`my_home`), so it survives a reload and a second send never meets "already clocked in".
 * SEAM FOR #2705: `locationCheck` runs before the write and may refuse (returns a reason) or pass (null).
 *
 * #2705: a work order with a check-in area (`has_area`) reads the position ONCE, when the form opens, and sends it to the
 * `phone_check_in` RPC, which decides inside / outside. A work order with no area asks for no position.
 *
 * #3238: a day holds a clock-in or an absence report. A person who reported not coming in today gets no Clock in, and the card
 * says why. The database refuses the second of the two as well. The person can withdraw the report there; Clock in is then offered.
 */
export const ClockInSection: React.FC<{
  today: string; workOrders: MyHomeWorkOrder[];
  /** The built-in role key that decides outside-area check-ins; null = the crew's Foreman or a crew manager. */
  deciderRole?: string | null;
  locationCheck?: (workOrderId: string) => Promise<string | null>;
}> = ({ today, workOrders, deciderRole = null, locationCheck }) => {
  const { t } = useTranslation('myHome');
  const roleName = useBuiltInRoleName();
  const { toast } = useToast();
  const [error, setError] = useState<string | null>(null);
  // What the form just did, shown at once; the database state (`wo.check_in`) takes over after the next read.
  const [seen, setSeen] = useState<Record<string, Seen>>({});
  const [openKey, setOpenKey] = useState<string | null>(null);
  const resumed = useRef(false);
  const absence = useMyAbsence(today, workOrders.find((w) => w.my_worker_id)?.my_worker_id ?? null);
  const reportedAbsent = Boolean(absence.data);
  const checkingAbsence = absence.isFetching && !absence.data;
  const keyOf = (wo: MyHomeWorkOrder) => `${wo.work_order_id}:${wo.crew_id}`;
  const timeText = (at: string | null | undefined) => at ? formatInstantTime(at) : '';
  const who = deciderRole ? roleName(deciderRole) : t('myHome:clockIn.whoDefault', 'your supervisor');
  const opened = workOrders.find((w) => keyOf(w) === openKey) ?? null;

  const open = (wo: MyHomeWorkOrder) => {
    setError(null);
    if (reportedAbsent || checkingAbsence) return;
    // The permissions policy is per document: a client-side navigation into /my keeps the earlier page's policy, so load /my afresh once.
    if ((!documentAllowsCamera() || (wo.has_area && !documentAllowsGeolocation())) && hardNavigateForGeolocation(wo.work_order_id)) {
      setError(t('myHome:clockIn.reloading', 'Opening the clock-in page…'));
      return;
    }
    setOpenKey(keyOf(wo));
  };

  // A fresh read of the home is the truth: what the form showed gives way to it.
  useEffect(() => { setSeen({}); }, [workOrders]);

  // After the hard navigation (`/my?clockin=<work order>`) the form opens once, in a document that allows both.
  useEffect(() => {
    if (resumed.current || workOrders.length === 0) return;
    const wanted = new URLSearchParams(window.location.search).get('clockin');
    if (!wanted) return;
    const wo = workOrders.find((w) => w.work_order_id === wanted);
    if (!wo) return;
    resumed.current = true;
    window.history.replaceState(null, '', window.location.pathname);
    if (documentAllowsCamera() && documentAllowsGeolocation()) clearResumeGuard();
    if (wo.my_worker_id && !wo.check_in) open(wo);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open is re-made each render, and the resumed ref lets the form open only once
  }, [workOrders]);

  const stateOf = (wo: MyHomeWorkOrder): Seen | null => seen[keyOf(wo)] ?? wo.check_in ?? null;
  const whyWaits = (c: Seen, wo: MyHomeWorkOrder) => c.outcome === 'not_rostered' ? t('myHome:clockIn.pendingNotRostered', "You are not on this work order's roster today.")
    : c.outcome === 'outside' ? (metresOutside(c.distance_m, wo.area?.radius_m) !== null
      ? t('myHome:clockIn.pendingOutside', '{{m}} m outside the work area.', { m: formatNumberMax2(metresOutside(c.distance_m, wo.area?.radius_m) as number) })
      : t('myHome:clockIn.pendingOutsideShort', 'You are outside the work area.'))
      : c.outcome === 'no_photo' ? t('myHome:clockIn.pendingNoPhoto', 'No photo.')
        : c.outcome === 'no_position' ? t('myHome:clockIn.pendingNoPosition', 'No position.') : '';

  const stateRow = (c: Seen, wo: MyHomeWorkOrder) => {
    if (c.state === 'clocked_in') {
      return (
        <StateRow data-testid="clock-in-state" icon={<CheckIcon className="size-5 text-success-text" aria-hidden="true" />}
          title={t('myHome:clockIn.clockedInAt', 'Clocked in at {{time}}', { time: timeText(c.at) })}
          sub={t('myHome:clockIn.hoursFromReport', 'The foreman records working hours in the daily report')} />
      );
    }
    if (c.state === 'pending') {
      return (
        <StateRow data-testid="clock-in-state" icon={<ClockIcon className="size-5 text-warning-icon" aria-hidden="true" />}
          title={t('myHome:clockIn.sentAt', 'Sent at {{time}}', { time: timeText(c.at) })}
          sub={`${whyWaits(c, wo)} ${t('myHome:clockIn.waitingFor', 'Waiting for {{who}} to approve.', { who })}`.trim()} />
      );
    }
    return (
      <StateRow data-testid="clock-in-state" icon={<CircleAlertIcon className="size-5 text-destructive-text" aria-hidden="true" />}
        title={t('myHome:clockIn.refusedTitle', '{{who}} refused this clock-in', { who: c.by ?? who.charAt(0).toUpperCase() + who.slice(1) })}
        sub={c.reason ? `\u201C${c.reason}\u201D` : ''} />
    );
  };

  return (
    <section id="my-clock-in" aria-label={t('myHome:clockIn.title', 'Clock in')} className="space-y-3">
      {workOrders.length === 0 ? (
        <p className="text-control text-muted-foreground">{t('myHome:clockIn.empty', 'You are not rostered on a work order today. Ask your supervisor.')}</p>
      ) : (
        <ul className="space-y-3">
          {workOrders.map((wo) => {
            const c = stateOf(wo);
            const canAct = Boolean(wo.my_worker_id) && !reportedAbsent && !checkingAbsence && (!c || c.state === 'rejected');
            return (
              <li key={keyOf(wo)} className="grid gap-3 rounded-card border border-border bg-card p-4">
                <div className="min-w-0">
                  <p className="text-base font-semibold leading-6">{wo.title}</p>
                  <p className="text-control text-muted-foreground">{[wo.project_name, wo.crew_name].filter(Boolean).join(' \u00B7 ')}</p>
                </div>
                {reportedAbsent && (
                  <>
                    <StateRow data-testid="clock-in-absent" icon={<InfoIcon className="size-5 text-muted-foreground" aria-hidden="true" />}
                      title={t('myHome:clockIn.reportedAbsentTitle', 'You reported not coming in today')}
                      sub={t('myHome:clockIn.reportedAbsentSub', 'Ask your foreman to record your attendance if you do come.')} />
                    {wo.my_worker_id && <WithdrawAbsence />}
                  </>
                )}
                {!reportedAbsent && c && stateRow(c, wo)}
                {!wo.my_worker_id && (
                  <p className="text-control">{t('myHome:clockIn.noPersonHere', 'You are not in the workforce list yet, so you cannot clock in. Ask your supervisor to add you.')}</p>
                )}
                {canAct && (
                  <Button variant={workOrders.length === 1 || c ? 'primary' : 'outline'} className="min-h-12 w-full text-base" onClick={() => open(wo)}>
                    {c ? t('myHome:clockIn.again', 'Clock in again') : t('myHome:clockIn.action', 'Clock in')}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {error && <FieldError>{error}</FieldError>}
      {opened && (
        <Suspense fallback={null}>
          <ClockInForm workOrder={opened} locationCheck={locationCheck} onClose={() => setOpenKey(null)}
            onDone={(state) => {
              setSeen((d) => ({ ...d, [keyOf(opened)]: state }));
              if (state.state === 'clocked_in') toast(t('myHome:clockIn.saved', 'Clocked in'), undefined, 'success');
              setOpenKey(null);
            }} />
        </Suspense>
      )}
    </section>
  );
};

const StateRow: React.FC<{ icon: React.ReactNode; title: string; sub: string; 'data-testid'?: string }> = ({ icon, title, sub, ...rest }) => (
  <div role="status" className="grid grid-cols-[24px_minmax(0,1fr)] items-start gap-3" {...rest}>
    <span className="mt-0.5">{icon}</span>
    <span className="min-w-0"><b className="block font-semibold">{title}</b>{sub && <small className="block text-sm text-muted-foreground">{sub}</small>}</span>
  </div>
);

/** Takes back the person's own absence report for today. The people who were told about the report are told that it is withdrawn. */
const WithdrawAbsence: React.FC = () => {
  const { t } = useTranslation('myHome');
  const withdraw = useWithdrawAbsence();
  return (
    <>
      <Button variant="outline" className="min-h-12 w-full text-base" loading={withdraw.isPending} onClick={() => withdraw.mutate()}>
        {t('myHome:clockIn.withdrawAbsence', 'Withdraw my report')}
      </Button>
      {withdraw.isError && <FieldError>{t('myHome:absent.error', 'Could not send. Check your connection and try again.')}</FieldError>}
    </>
  );
};
