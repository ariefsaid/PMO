/**
 * Hover intent for every tooltip in the app. Base UI's default `timeout` (400ms) is the
 * "instant neighbour" window: once one tooltip has opened, its neighbours open at once,
 * marked `data-instant` so their entrance does not animate.
 *
 * In its own file with no dependency (#3534): App.tsx reads it for the app-wide provider, and
 * must not load the tooltip component and its popup code to do so.
 */
export const TOOLTIP_OPEN_DELAY_MS = 400;
