import type { ProjectBinding } from '@/src/lib/repositories/types';

/**
 * True while the ClickUp members could not be read for this link (#3833). `external-link` and `clickup-onboard` save the flag
 * together with their `member-map-unavailable` warning, and the sweep clears it after its next successful read.
 */
export const memberMapUnavailable = (binding: ProjectBinding): boolean => binding.config?.member_map_unavailable === true;
