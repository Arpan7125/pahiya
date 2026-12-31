import { useState } from 'react';
import { call } from './api.js';
import { km, minutes, rupees, VEHICLE_NAMES } from './format.js';

const SIZES = [['none', 'No luggage'], ['small', 'Small, like a backpack'], ['medium', 'Medium, like a cabin case'], ['large', 'Large, like a big suitcase'], ['custom', 'I will enter the size']];
const ENDINGS = {
  completed: (ride) => ({ title: 'You have arrived', text: `Pay the driver ${rupees(ride.fare)} in cash.` }),
  cancelled: (ride) => ({ title: 'Ride cancelled', text: ride.endedBy === 'driver' ? 'The driver cancelled. You can ask again.' : 'You cancelled this ride.' }),
  expired: () => ({ title: 'No driver took this ride', text: 'Nobody accepted within a minute. Try again or choose another vehicle.' }),
};

/** The trip being planned. Lives in Rides, because the map shows and changes it too. */
export const EMPTY_PLAN = { from: null, to: null, picking: null, quote: null };

function PlaceField({ name, label, plan, setPlan, places }) {
  const spot = plan[name];
  const choose = (next) => setPlan((old) => ({ ...old, [name]: next, picking: null, quote: null }));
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
      <button type="button" aria-pressed={plan.picking === name} onClick={() => setPlan((old) => ({ ...old, picking: old.picking === name ? null : name }))}>
        {plan.picking === name ? 'Tap the map' : 'Use map'}
      </button>
    </div>
  );
}

function Plan({ token, places, vehicles, plan, setPlan, act, busy, setError }) {
  const [size, setSize] = useState('none');
  const [sides, setSides] = useState({ length: '', width: '', height: '' });
  const [vehicle, setVehicle] = useState('auto');
  const [checking, setChecking] = useState(false);
  const { from, to, quote } = plan;
  const clearQuote = () => setPlan((old) => ({ ...old, quote: null }));
  const luggage = size === 'custom' ? { size, ...Object.fromEntries(Object.entries(sides).map(([k, v]) => [k, Number(v)])) } : { size };

  async function check(event) {
    event.preventDefault();
    setChecking(true);
    setError('');
    try {
      const result = await call('/quote', { token, body: { from, to, luggage } });
      setPlan((old) => ({ ...old, picking: null, quote: { ...result, asked: { from, to, luggage } } }));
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
    else clearQuote();
  }

  return (
    <>
      <form onSubmit={check}>
        <h2>Where to?</h2>
        <PlaceField name="from" label="Pickup" {...{ plan, setPlan, places }} />
        <PlaceField name="to" label="Destination" {...{ plan, setPlan, places }} />
        <label>Luggage
          <select value={size} onChange={(e) => { setSize(e.target.value); clearQuote(); }}>
            {SIZES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {size === 'custom' && (
          <div className="sides">
            {Object.keys(sides).map((side) => (
              <label key={side}>{side[0].toUpperCase() + side.slice(1)}, cm
                <input type="number" min="1" max="1000" required value={sides[side]} onChange={(e) => { setSides({ ...sides, [side]: e.target.value }); clearQuote(); }} />
              </label>
            ))}
          </div>
        )}
        {!quote && <button className="primary" disabled={!from || !to || checking}>{checking ? 'Checking the route…' : 'See fares'}</button>}
      </form>
      {quote && (
        <section aria-label="Fares">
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
          <button type="button" className="primary" disabled={busy} onClick={request}>Request {VEHICLE_NAMES[vehicle].toLowerCase()}</button>
        </section>
      )}
    </>
  );
}

function Current({ ride, act, busy }) {
  const { status, driver, progress } = ride;
  const headline = {
    requested: 'Finding a driver',
    accepted: progress?.arrived ? `${driver?.name} is here` : `${driver?.name} is on the way`,
    ongoing: progress?.arrived ? 'Arriving' : 'On your way',
  }[status];
  return (
    <section>
      <h2 aria-live="polite">{headline}</h2>
      {status === 'requested' && <><div className="searching" aria-hidden="true" /><p>We are asking the nearest free drivers. This stops after a minute if nobody accepts.</p></>}
      {driver && <p className="driver"><strong>{driver.vehicle.model}</strong> <span className="plate">{driver.vehicle.plate}</span></p>}
      {progress?.metresLeft > 0 && !progress.arrived && <p>{km(progress.metresLeft)} away, about {minutes(progress.secondsLeft)}.</p>}
      {ride.code && <p className="code">Start code <strong>{ride.code}</strong><small>Tell the driver only when you are at the car.</small></p>}
      <Trip ride={ride} />
      {status !== 'ongoing' && <button type="button" disabled={busy} onClick={() => act('/ride/cancel')}>Cancel ride</button>}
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
      <Plan {...rest} />
    </>
  );
}
