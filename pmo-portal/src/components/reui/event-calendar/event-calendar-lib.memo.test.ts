import { describe, expect, it } from 'vitest'
import { getDayKey, segmentOccurrence, zonedStartOfDay } from './event-calendar-lib'

// 2026-11-12 23:30 UTC: already the 13th in Auckland, still the 12th in Honolulu.
const instant = new Date(Date.UTC(2026, 10, 12, 23, 30))

describe('zoned day maths is remembered per (instant, zone), never across zones', () => {
  it('the same instant answers differently in two zones, before and after the answer is cached', () => {
    for (let pass = 0; pass < 2; pass++) {
      expect(getDayKey(instant, 'Pacific/Auckland')).toBe('2026-11-13')
      expect(getDayKey(instant, 'Pacific/Honolulu')).toBe('2026-11-12')
      expect(zonedStartOfDay(instant, 'Pacific/Auckland').getTime())
        .not.toBe(zonedStartOfDay(instant, 'Pacific/Honolulu').getTime())
    }
  })

  it('an all-day event segments onto its own day only (cached midnights are not shared wrongly)', () => {
    const zone = 'Pacific/Auckland'
    const start = zonedStartOfDay(instant, zone)
    const end = new Date(start.getTime() + 24 * 3600 * 1000)
    const occ = { key: 'a', eventId: 'a', event: { id: 'a', title: 'a', start, end }, start, end, allDay: true } as never
    const range = { start: new Date(start.getTime() - 7 * 86400000), end: new Date(start.getTime() + 7 * 86400000) }
    for (let pass = 0; pass < 2; pass++) {
      const segs = segmentOccurrence(occ, range, zone)
      expect(segs).toHaveLength(1)
      expect(getDayKey(segs[0]!.day, zone)).toBe('2026-11-13')
    }
  })
})
