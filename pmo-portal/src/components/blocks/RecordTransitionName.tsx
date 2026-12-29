import { cloneElement, useContext, useLayoutEffect, type CSSProperties, type ReactElement } from 'react';
import { UNSAFE_ViewTransitionContext, useLocation } from 'react-router';
import { recordTransitionDirection, recordTransitionName } from '@/src/lib/recordTransition';

/**
 * Marks the element that shows a record's name, in its list row and in its header. It adds no element. The name is set
 * only while the router moves to or from this record, so a list never holds more than the clicked row's name.
 * The router's own hook throws outside a data router (test and embedded routers), so its context is read here.
 */
export function RecordTransitionName({ record, children }: { record?: string; children: ReactElement<{ style?: CSSProperties }> }) {
  const move = useContext(UNSAFE_ViewTransitionContext);
  const name = record && move.isTransitioning ? recordTransitionName(record) : null;
  if (!name || !move.isTransitioning) return children;
  const taking = recordTransitionDirection(move.currentLocation.pathname, move.nextLocation.pathname)
    && [move.currentLocation, move.nextLocation].some(({ pathname }) => recordTransitionName(pathname) === name);
  return taking ? cloneElement(children, { style: { ...children.props.style, viewTransitionName: name } }) : children;
}

/**
 * Tells the style sheet which way a record transition runs. The router can also start one on a Back between two other
 * pages; those get no direction and stay still. On Back the router reports the two addresses swapped, so the page on the
 * screen when the transition starts says which one is being left.
 */
export function RecordTransitionDirection() {
  const move = useContext(UNSAFE_ViewTransitionContext);
  const { pathname } = useLocation();
  useLayoutEffect(() => {
    if (!move.isTransitioning) return;
    const { currentLocation, nextLocation } = move;
    const [from, to] = nextLocation.pathname === pathname ? [nextLocation, currentLocation] : [currentLocation, nextLocation];
    const direction = recordTransitionDirection(from.pathname, to.pathname);
    if (!direction) return;
    const root = document.documentElement;
    root.dataset.recordTransition = direction;
    return () => { delete root.dataset.recordTransition; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `pathname` is read once, when the transition starts; the new page changes it midway
  }, [move]);
  return null;
}
