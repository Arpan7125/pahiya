import { useEffect, useRef } from 'react';

/** When a change of screen removes the focused control, move focus to this heading instead of losing it. */
export function useFocusWhenLost(stage) {
  const heading = useRef(null);
  useEffect(() => {
    if (!document.activeElement || document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
  }, [stage]);
  return heading;
}
