import { useCallback, useEffect, useMemo, useState } from 'react';
import { call } from './api.js';
import Driver from './Driver.jsx';
import Map from './Map.jsx';
import Rider, { EMPTY_PLAN } from './Rider.jsx';
import { useMyPlace } from './useMyPlace.js';
import { useSession } from './useSession.js';

/** Send the phone's position while the driver is online. Repeated, so a parked driver stays visible. */
function useGps(active, send) {
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (!active) return undefined;
    let last = null;
    const share = () => last && send(last);
    const watch = navigator.geolocation.watchPosition(
      ({ coords }) => { last = { lat: coords.latitude, lng: coords.longitude }; setProblem(''); share(); },
      () => {
        // An old position must not keep a driver on the map.
        last = null;
        setProblem('Your position is not available, so riders cannot find you. Allow location for this site.');
      },
      { enableHighAccuracy: true },
    );
    const timer = setInterval(share, 15_000);
    return () => { navigator.geolocation.clearWatch(watch); clearInterval(timer); };
  }, [active, send]);
  return problem;
}

export default function Rides({ token, config, onLeave }) {
  const { demo, places, vehicles } = config;
  const expired = useCallback(() => onLeave(demo ? 'Your demo has ended. Start a new one.' : 'Please sign in again.'), [demo, onLeave]);
  const { state, connected, error, setError, busy, act, sendLocation } = useSession(token, expired);
  const [plan, setPlan] = useState(EMPTY_PLAN);
  const [seen, setSeen] = useState(() => sessionStorage.getItem('pahiya-seen'));
  const close = (id) => { sessionStorage.setItem('pahiya-seen', id); setSeen(id); };
  // Any change to the trip makes the last error about it out of date.
  const changePlan = useCallback((change) => { setError(''); setPlan(change); }, [setError]);
  const driver = state?.account.role === 'driver';
  const gpsProblem = useGps(!demo && driver && state.account.online, sendLocation);

  // The rider's own position, only after they press "Use my location".
  // It is followed only while it is the pickup of a trip being planned.
  const [checking, setChecking] = useState(false);
  const lost = useCallback((why) => {
    setError(why);
    setPlan((old) => (old.from?.me ? { ...old, from: null, quote: null } : old));
  }, [setError]);
  const me = useMyPlace(Boolean(plan.from?.me) && !driver && !state?.ride, lost);
  // The pickup moves along with the rider, but stands still while fares are asked for or shown.
  const still = checking || Boolean(plan.quote);
  useEffect(() => {
    if (me && !still) setPlan((old) => (old.from?.me ? { ...old, from: { me: true, ...me } } : old));
  }, [me, still]);
  const useMe = () => changePlan((old) => ({ ...old, from: old.from?.me ? null : { me: true, waiting: true }, picking: null, quote: null }));

  const placeOf = useCallback((spot) => (spot?.placeId ? places.find((place) => place.id === spot.placeId) : spot?.lat === undefined ? null : spot), [places]);
  const offer = state?.offers?.[0];
  const located = Boolean(state?.account.location);
  const shown = useMemo(() => {
    const ride = state?.ride;
    if (ride) {
      return {
        pickup: ride.pickup, destination: ride.destination, path: ride.path,
        approachPath: ride.status === 'accepted' ? ride.approachPath : null,
        fitKey: `${ride.id} ${ride.status} ${Boolean(ride.approachPath)}`,
      };
    }
    if (driver) return { pickup: offer?.pickup, fitKey: `idle ${located} ${offer?.id}` };
    return {
      pickup: placeOf(plan.from), destination: placeOf(plan.to), path: plan.quote?.route.path,
      fitKey: JSON.stringify([plan.from?.me ? ['me', Boolean(plan.from.lat)] : plan.from, plan.to, Boolean(plan.quote)]),
    };
  }, [state?.ride, driver, offer, located, plan, placeOf]);

  async function leave() {
    await call('/sign-out', { token, method: 'POST' }).catch(() => {});
    onLeave('');
  }

  if (!state) return <main className="loading"><p role="status">{connected ? 'Loading your rides…' : 'Connecting to the server…'}</p></main>;
  const car = driver ? state.account.location : state.ride?.progress?.location;
  const pick = plan.picking && !state.ride && !driver
    ? (spot) => changePlan((old) => ({ ...old, [old.picking]: spot, picking: null, quote: null })) : null;

  return (
    <div className="rides">
      <Map {...shown} car={car} me={driver ? null : me} onPick={pick} />
      <main className="panel">
        <header>
          <p className="brand"><img src="/wheel.svg" alt="" width="28" height="28" /> Pahiya</p>
          <button type="button" className="link" onClick={leave}>{demo ? 'End demo' : 'Sign out'}</button>
        </header>
        <h1 className="hidden">{driver ? 'Drive' : 'Ride'}</h1>
        {demo && <p className="demo-line">Demo: {driver ? 'riders are' : 'drivers are'} simulated and trips are sped up.</p>}
        {!connected && <p className="error" role="alert">Connection lost. Trying again…</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {driver
          ? <Driver {...{ state, demo, gpsProblem, act, busy }} />
          : <Rider {...{ state, token, places, vehicles, plan, setPlan, changePlan, useMe, act, busy, setError, checking, setChecking, seen, setSeen: close }} />}
      </main>
    </div>
  );
}
