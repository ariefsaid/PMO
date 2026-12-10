/** The reasons a transfer shortfall may give (#3103). The database holds the same list in a check constraint (2974). */
export const SHORT_REASONS = ['damaged', 'not_loaded', 'miscounted', 'lost_in_transit', 'other'] as const;
export type ShortReasonCode = (typeof SHORT_REASONS)[number];
