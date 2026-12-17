import type { Tone } from '@/src/components/blocks/tone';
import { statusTone, type StatusTone } from '@/src/lib/status/statusMap';

const TONE: Record<StatusTone, Tone> = { neutral: 'neutral', waiting: 'warning', exception: 'danger', done: 'positive' };

/** The highlight tone of a procurement status. It reads the shared status map, so the same state has one colour on every screen. */
export function procurementTone(status: string): Tone {
  return TONE[statusTone('procurement', status)];
}
