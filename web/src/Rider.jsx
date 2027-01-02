import { useEffect, useRef, useState } from 'react';
import { call } from './api.js';
import Bags from './Bags.jsx';
import { bagWords, km, minutes, rupees, VEHICLE_NAMES } from './format.js';
import { useFocusWhenLost } from './useFocusWhenLost.js';

const CANCELLED = {
  rider: 'You ended this ride.',
  driver: 'The driver ended this ride. You can ask for another.',
  lost: 'The driver’s phone stopped answering, so the ride was ended. You can ask for another.',
};
const ENDINGS = {
  completed: (ride) => ({ title: 'You have arrived', text: `Pay the driver ${rupees(ride.fare)} in cash.` }),
  cancelled: (ride) => ({ title: 'Ride cancelled', text: CANCELLED[ride.endedBy] }),
  expired: () => ({ title: 'No driver took this ride', text: 'Nobody accepted within a minute. Try again or choose another vehicle.' }),
};

/** The trip being planned. Lives in Rides, because the map shows and changes it too. */
export const EMPTY_PLAN = { from: null, to: null, bags: { small: 0, medium: 0, large: 0 }, picking: null, quote: null };

/** What the server needs to know about a place. */
const bare = ({ placeId, lat, lng }) => (placeId ? { placeId } : { lat, lng });

function PlaceField({ name, label, plan, changePlan, places, useMe }) {
  const spot = plan[name];
  const choose = (next) => changePlan((old) => ({ ...old, [name]: next, picking: null, quote: null }));
  const value = spot ? spot.placeId ?? (spot.me ? 'me' : 'pin') : '';
  return (
    <div className="place">
      <label>{label}
        <select value={value} onChange={(e) => (e.target.value === 'me' ? useMe() : choose(e.target.value ? { placeId: e.target.value } : null))}>
          <option value="">Choose a place</option>
          {useMe && <option value="me">{spot?.waiting ? 'Finding you…' : 'My location'}</option>}
          {spot?.lat !== undefined && !spot.me && <option value="pin">Pin at {spot.lat.toFixed(4)}, {spot.lng.toFixed(4)}</option>}
          {places.map((place) => <option key={place.id} value={place.id}>{place.name}</option>)}
        </select>
      </label>
      <button type="button" aria-pressed={plan.picking === name} onClick={() => changePlan((old) => ({ ...old, picking: old.picking === name ? null : name }))}>
        {plan.picking === name ? 'Tap the map' : 'Use map'}<span className="hidden"> for the {label.toLowerCase()}</span>
      </button>
      {useMe && !spot?.me && <button type="button" className="me" onClick={useMe}>Use my location</button>}
      {spot?.me && <p className="small" role="status">{spot.waiting ? 'Finding your position…' : 'The pickup follows your live position. It goes to our server and the public route service (OSRM), only to plan this trip.'}</p>}
    </div>
  );
}

function Plan({ token, places, vehicles, plan, setPlan, changePlan, useMe, act, busy, setError, seen }) {
  const [vehicle, setVehicle] = useState('auto');
  const [checking, setChecking] = useState(false);
  const { from, to, bags, quote } = plan;
  const heading = useFocusWhenLost(seen);
  const fares = useRef(null);
  const quoted = Boolean(quote);
  useEffect(() => { if (quoted) fares.current.focus({ preventScroll: true }); }, [quoted]);
  const setBags = (change) => changePlan((old) => ({ ...old, bags: change(old.bags), from: old.from?.me ? { ...old.from, fixed: false } : old.from, quote: null }));

  const fits = quote?.fares.find((f) => f.vehicle === vehicle && f.fare !== null);

  async function check(event) {
    event.preventDefault();
    if (checking) return;
    setChecking(true);
    setError('');
    // A pickup that follows the rider stands still from here, so the fare stays the fare.
    const start = from.me ? { ...from, fixed: true } : from;
    if (from.me) setPlan((old) => (old.from?.me ? { ...old, from: start } : old));
    const trip = { from: bare(start), to: bare(to), luggage: bags };
    try {
      const result = await call('/quote', { token, body: trip });
      // The trip may have been changed while we waited. Then these fares are for another trip.
      setPlan((old) => (old.from === start && old.to === to && old.bags === bags
        ? { ...old, picking: null, quote: { ...result, asked: trip } } : old));
      const open = result.fares.filter((f) => f.fare !== null);
      if (open.length && !open.some((f) => f.vehicle === vehicle)) setVehicle(open[0].vehicle);
    } catch (problem) {
      setError(problem.message);
    } finally {
      setChecking(false);
    }
  }

  async function request() {
    const { fare } = quote.fares.find((f) => f.vehicle === vehicle);
    // On success the ride replaces this screen. On failure the fare may be out of date.
    if (await act('/ride', { ...quote.asked, vehicle, fare })) setPlan(EMPTY_PLAN);
    else setPlan((old) => ({ ...old, quote: null }));
  }

  return (
    <>
      <form onSubmit={check}>
        <h2 ref={heading} tabIndex={-1}>Where to?</h2>
        <PlaceField name="from" label="Pickup" {...{ plan, changePlan, places, useMe }} />
        <PlaceField name="to" label="Destination" {...{ plan, changePlan, places }} />
        <Bags bags={bags} onChange={setBags} />
        {!quote && <button className="primary" disabled={!from || from.waiting || !to} aria-disabled={checking}>{checking ? 'Checking the route…' : 'See fares'}</button>}
      </form>
      {quote && (
        <section aria-label="Fares">
          <h2 ref={fares} tabIndex={-1}>Choose a vehicle</h2>
          <p className="small">{km(quote.route.distance)}, {minutes(quote.route.duration)}.{quote.route.estimated && ' The route service is busy, so this is an estimate.'}</p>
          <div className="fares" role="radiogroup" aria-label="Vehicle">
            {quote.fares.map(({ vehicle: type, fare, reason }) => (
              <label key={type} className={vehicle === type ? 'fare chosen' : 'fare'}>
                <input type="radio" name="vehicle" checked={vehicle === type} disabled={fare === null} onChange={() => setVehicle(type)} />
                <span>{vehicles[type].name}<small>{reason ?? vehicles[type].holds}</small></span>
                {fare !== null && <strong>{rupees(fare)}</strong>}
              </label>
            ))}
          </div>
          {fits && fits.bags > 0 && <p className="small">Includes {rupees(fits.bags)} for your bags.</p>}
          {fits
            ? <button type="button" className="primary" aria-disabled={busy} onClick={request}>Request {VEHICLE_NAMES[vehicle].toLowerCase()}</button>
            : <p className="notice">These bags do not fit in one vehicle. Take some off and book a second ride for them.</p>}
        </section>
      )}
    </>
  );
}

function Current({ ride, act, busy }) {
  const heading = useFocusWhenLost(ride.status);
  const { status, driver, progress } = ride;
  const headline = {
    requested: 'Finding a driver',
    accepted: progress?.arrived ? `${driver?.name} is here` : `${driver?.name} is on the way`,
    ongoing: progress?.arrived ? 'Arriving' : 'On your way',
  }[status];
  return (
    <section>
      <h2 aria-live="polite" ref={heading} tabIndex={-1}>{headline}</h2>
      {status === 'requested' && <><div className="searching" aria-hidden="true" /><p>We are asking the nearest free drivers. This stops after a minute if nobody accepts.</p></>}
      {driver && <p className="driver"><strong>{driver.vehicle.model}</strong> <span className="plate">{driver.vehicle.plate}</span></p>}
      {progress?.metresLeft > 0 && !progress.arrived && <p>{km(progress.metresLeft)} away, {minutes(progress.secondsLeft)}.</p>}
      {ride.code && <p className="code">Start code <strong>{ride.code}</strong><small>Tell the driver only when you are at the car.</small></p>}
      <Trip ride={ride} />
      <button type="button" aria-disabled={busy} onClick={() => act('/ride/cancel')}>{status === 'ongoing' ? 'End trip early' : 'Cancel ride'}</button>
    </section>
  );
}

export function Trip({ ride }) {
  return (
    <dl className="trip">
      <div><dt>From</dt><dd>{ride.pickup.label}</dd></div>
      <div><dt>To</dt><dd>{ride.destination.label}</dd></div>
      {bagWords(ride.luggage) && <div><dt>Bags</dt><dd>{bagWords(ride.luggage)}</dd></div>}
      <div><dt>Fare</dt><dd>{rupees(ride.fare)}, cash</dd></div>
    </dl>
  );
}

export default function Rider({ state, seen, setSeen, ...rest }) {
  const { ride, lastRide } = state;
  if (ride) return <Current ride={ride} act={rest.act} busy={rest.busy} />;
  const ending = lastRide && seen !== lastRide.id && ENDINGS[lastRide.status](lastRide);
  return (
    <>
      {ending && (
        <div className="ending" role="status">
          <strong>{ending.title}</strong>
          <p>{ending.text}</p>
          <button type="button" className="link" onClick={() => setSeen(lastRide.id)}>Close</button>
        </div>
      )}
      <Plan {...rest} seen={seen} />
    </>
  );
}
