import { useEffect, useState } from 'react';

const WHY = {
  1: 'Location is blocked for this site. Allow it in the browser, or pick a place instead.',
  2: 'Your position is not available right now. Pick a place instead.',
  3: 'Finding your position took too long. Try again, or pick a place instead.',
};
const near = (a, b) => a && Math.abs(a.lat - b.lat) < 0.0001 && Math.abs(a.lng - b.lng) < 0.0001; // about 10 m

/** Where this phone is, followed live from the moment `active` is set. Nothing is asked before that. */
export function useMyPlace(active, onProblem) {
  const [me, setMe] = useState(null);
  useEffect(() => {
    if (!active) return undefined;
    if (!navigator.geolocation) { onProblem(WHY[2]); return undefined; }
    let found = false;
    const watch = navigator.geolocation.watchPosition(
      ({ coords }) => {
        found = true;
        const next = { lat: Number(coords.latitude.toFixed(5)), lng: Number(coords.longitude.toFixed(5)), accuracy: coords.accuracy };
        setMe((old) => (near(old, next) && Math.abs(old.accuracy - next.accuracy) < 10 ? old : next));
      },
      // Once found, a short gap in the signal only means that the dot stands still.
      (problem) => { if (!found || problem.code === 1) { setMe(null); onProblem(WHY[problem.code]); } },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 5000 },
    );
    return () => { navigator.geolocation.clearWatch(watch); setMe(null); };
  }, [active, onProblem]);
  return me;
}
