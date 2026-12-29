import { classifyMutationError } from '@/src/lib/classifyMutationError';

/**
 * Names a refusal from the certificate functions (#2584) by its Postgres code and the stable key in its DETAIL, never by its
 * words. A refusal with its own `SPC_` code (the cap, with its figures) reads from the `refusals` catalogue instead (#2745).
 */
export type CertificateErrorKey =
  | 'needsDifferentApprover' | 'overCap' | 'alreadyCertified' | 'alreadyBilled' | 'netNegative' | 'unrated' | 'empty'
  | 'notAllowed' | 'periodExists' | 'rateWindow' | 'rateMonthStart' | 'erpDeduction' | 'other';

interface ErrLike { code?: string; details?: string | null }

export function certificateErrorKey(err: unknown): CertificateErrorKey {
  const e = (err ?? {}) as ErrLike;
  const detail = `${e.details ?? ''}`;
  if (detail.includes('needs-different-approver')) return 'needsDifferentApprover';
  if (e.code === 'SC001') return 'overCap';
  if (detail.includes('cert-net-negative')) return 'netNegative';
  if (detail.includes('cert-unrated')) return 'unrated';
  if (detail.includes('cert-empty')) return 'empty';
  if (detail.includes('cert-billed') || detail.includes('cert-not-submittable')) return 'alreadyBilled';
  if (detail.includes('cert-period-exists')) return 'periodExists';
  if (detail.includes('already-certified')) return 'alreadyCertified';
  if (detail.includes('rate-overlap') || e.code === '23P01') return 'rateWindow';
  if (detail.includes('rate-not-month')) return 'rateMonthStart';
  if (detail.includes('erp-deduction-unsupported')) return 'erpDeduction';
  if (e.code === '42501') return 'notAllowed';
  return 'other';
}

/** The text to show, in the reader's language. */
export function certificateErrorMessage(err: unknown, translate: (key: CertificateErrorKey) => string): string {
  const key = certificateErrorKey(err);
  if (key === 'other') return classifyMutationError(err).headline;
  return translate(key);
}
