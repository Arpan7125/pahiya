import { useEffect, useRef, useState } from 'react';
import { call } from './api.js';
import { km, minutes, rupees, VEHICLE_NAMES } from './format.js';
import { useFocusWhenLost } from './useFocusWhenLost.js';

const SIZES = [['none', 'No luggage'], ['small', 'Small, like a backpack'], ['medium', 'Medium, like a cabin case'], ['large', 'Large, like a big suitcase'], ['custom', 'I will enter the size']];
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
export const EMPTY_PLAN = { from: null, to: null, size: 'none', sides: { length: '', width: '', height: '' }, picking: null, quote: null };

function PlaceField({ name, label, plan, changePlan, places }) {
  const spot = plan[name];
  const choose = (next) => changePlan((old) => ({ ...old, [name]: next, picking: null, quote: null }));
  const value = spot ? spot.placeId ?? 'pin' : '';
  return (
    <div className="place">
      <label>{label}
        <select value={value} onChange={(e) => choose(e.target.value ? { placeId: e.target.value } : null)}>
          <option value="">Choose a place</option>
          {spot?.lat !== undefined && <option value="pin">Pin at {spot.lat.toFixed(4)}, {spot.lng.toFixed(4)}</option>}
          {places.map((place) => <option key={place.id} value={place.id}>{place.name}</option>)}
        </select>
      </label>
      <button type="button" aria-pressed={plan.picking === name} onClick={() => changePlan((old) => ({ ...old, picking: old.picking === name ? null : name }))}>
        {plan.picking === name ? 'Tap the map' : 'Use map'}<span className="hidden"> for the {label.toLowerCase()}</span>
      </button>
    </div>
  );
}

function Plan({ token, places, vehicles, plan, setPlan, changePlan, act, busy, setError, seen }) {
  const [vehicle, setVehicle] = useState('auto');
  const [checking, setChecking] = useState(false);
  const { from, to, size, sides, quote } = plan;
  const heading = useFocusWhenLost(seen);
  const fares = useRef(null);
  const quoted = Boolean(quote);
  useEffect(() => { if (quoted) fares.current.focus({ preventScroll: true }); }, [quoted]);
  const luggage = size === 'custom' ? { size, ...Object.fromEntries(Object.entries(sides).map(([k, v]) => [k, Number(v)])) } : { size };

  async function check(event) {
    event.preventDefault();
    if (checking) return;
    setChecking(true);
    setError('');
    try {
      const result = await call('/quote', { token, body: { from, to, luggage } });
      // The trip may have been changed while we waited. Then these fares are for another trip.
      setPlan((old) => (['from', 'to', 'size', 'sides'].every((part) => old[part] === plan[part])
        ? { ...old, picking: null, quote: { ...result, asked: { from, to, luggage } } } : old));
      if (result.fares.find((f) => f.vehicle === vehicle).fare === null) setVehicle(result.fares.find((f) => f.fare !== null).vehicle);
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
        <PlaceField name="from" label="Pickup" {...{ plan, changePlan, places }} />
        <PlaceField name="to" label="Destination" {...{ plan, changePlan, places }} />
        <label>Luggage
          <select value={size} onChange={(e) => changePlan((old) => ({ ...old, size: e.target.value, quote: null }))}>
            {SIZES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {size === 'custom' && (
          <div className="sides">
            {Object.keys(sides).map((side) => (
              <label key={side}>{side[0].toUpperCase() + side.slice(1)}, cm
                <input type="number" min="1" max="1000" required value={sides[side]} onChange={(e) => changePlan((old) => ({ ...old, sides: { ...old.sides, [side]: e.target.value }, quote: null }))} />
              </label>
            ))}
          </div>
        )}
        {!quote && <button className="primary" disabled={!from || !to} aria-disabled={checking}>{checking ? 'Checking the route…' : 'See fares'}</button>}
      </form>
      {quote && (
        <section aria-label="Fares">
          <h2 ref={fares} tabIndex={-1}>Choose a vehicle</h2>
          <p className="small">{km(quote.route.distance)}, about {minutes(quote.route.duration)}.{quote.route.estimated && ' The route service is busy, so this is an estimate.'}</p>
          <div className="fares" role="radiogroup" aria-label="Vehicle">
            {quote.fares.map(({ vehicle: type, fare, reason }) => (
              <label key={type} className={vehicle === type ? 'fare chosen' : 'fare'}>
                <input type="radio" name="vehicle" checked={vehicle === type} disabled={fare === null} onChange={() => setVehicle(type)} />
                <span>{vehicles[type].name}{reason && <small>{reason}</small>}</span>
                {fare !== null && <strong>{rupees(fare)}</strong>}
              </label>
            ))}
          </div>
          <button type="button" className="primary" aria-disabled={busy} onClick={request}>Request {VEHICLE_NAMES[vehicle].toLowerCase()}</button>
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
      {progress?.metresLeft > 0 && !progress.arrived && <p>{km(progress.metresLeft)} away, about {minutes(progress.secondsLeft)}.</p>}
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
