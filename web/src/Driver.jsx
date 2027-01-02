import { useEffect, useState } from 'react';
import { bagWords, km, minutes, rupees } from './format.js';
import { useFocusWhenLost } from './useFocusWhenLost.js';
import { Trip } from './Rider.jsx';

function SecondsLeft({ until }) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(performance.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <span className="small">{Math.max(0, Math.ceil((until - now) / 1000))} s left</span>;
}

function Offer({ offer, act, busy }) {
  return (
    <li className="offer">
      <p className="offer-top"><strong>{rupees(offer.fare)}</strong> <SecondsLeft until={offer.until} /></p>
      <p>{offer.riderName}, {offer.pickup.label} to {offer.destination.label}</p>
      <p className="small">{offer.metresAway !== null && `${km(offer.metresAway)} from you. `}Trip {km(offer.distance)}.{bagWords(offer.luggage) && ` Carrying ${bagWords(offer.luggage)}.`}</p>
      <div className="choices">
        <button type="button" className="primary" aria-disabled={busy} onClick={() => act(`/offers/${offer.id}/accept`)}>Accept</button>
        <button type="button" aria-disabled={busy} onClick={() => act(`/offers/${offer.id}/decline`)}>Decline</button>
      </div>
    </li>
  );
}

function Current({ ride, note, act, busy }) {
  const [code, setCode] = useState('');
  const { progress } = ride;
  const heading = useFocusWhenLost(ride.status);
  const going = ride.status === 'ongoing';
  const arrived = Boolean(progress?.arrived);
  return (
    <section>
      <h2 aria-live="polite" ref={heading} tabIndex={-1}>{going ? (arrived ? 'You are at the destination' : `Take ${ride.rider.name} to ${ride.destination.label}`) : (arrived ? `Meet ${ride.rider.name}` : `Pick up ${ride.rider.name}`)}</h2>
      {progress?.metresLeft > 0 && !arrived && <p>{km(progress.metresLeft)} to go, {minutes(progress.secondsLeft)}.</p>}
      {note && <p className="notice">{note}</p>}
      <Trip ride={ride} />
      {going ? (
        <button type="button" className="primary" disabled={!arrived} aria-disabled={busy} onClick={() => act('/ride/finish')}>Finish and take {rupees(ride.fare)}</button>
      ) : (
        <>
          <form onSubmit={(event) => { event.preventDefault(); act('/ride/start', { code }); }}>
            <label>Rider’s start code
              <input inputMode="numeric" autoComplete="off" pattern="\d{6}" title="6 digits" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value)} />
            </label>
            <button className="primary" disabled={!arrived} aria-disabled={busy}>Start trip</button>
          </form>
        </>
      )}
      <button type="button" aria-disabled={busy} onClick={() => act('/ride/cancel')}>{going ? 'End trip early' : 'Cancel ride'}</button>
      {!arrived && <p className="small">{going ? 'You can finish' : 'You can start'} once you are there.</p>}
    </section>
  );
}

/** The live message stays in place while the screens change, so screen readers notice it. */
export default function Driver(props) {
  const { ride, offers, note } = props.state;
  const [offer] = offers;
  const news = ride ? note : offer && `New offer: ${rupees(offer.fare)}, ${offer.pickup.label} to ${offer.destination.label}`;
  return (
    <>
      <p className="hidden" role="status">{news}</p>
      {ride ? <Current key={ride.id} ride={ride} note={note} act={props.act} busy={props.busy} /> : <Idle {...props} />}
    </>
  );
}

function Idle({ state, demo, gpsProblem, act, busy }) {
  const { account, offers, totals, lastRide } = state;
  const heading = useFocusWhenLost(offers.map((offer) => offer.id).join());
  return (
    <section>
      <div className="online">
        <h2 ref={heading} tabIndex={-1}>{account.online ? 'You are online' : 'You are offline'}</h2>
        <button type="button" className={account.online ? '' : 'primary'} aria-disabled={busy} onClick={() => act('/online', { online: !account.online })}>{account.online ? 'Go offline' : 'Go online'}</button>
      </div>
      <p className="small">{account.vehicle.model} <span className="plate">{account.vehicle.plate}</span></p>
      <p>{totals.rides === 0 ? 'No finished rides yet.' : `${totals.rides} finished ${totals.rides === 1 ? 'ride' : 'rides'}, ${rupees(totals.earned)} earned.`}</p>
      {lastRide?.status === 'cancelled' && lastRide.endedBy === 'rider' && <p className="notice">{lastRide.rider.name} ended the last ride.</p>}
      {lastRide?.status === 'cancelled' && lastRide.endedBy === 'lost' && <p className="notice">The last ride was ended because your phone stopped sending its position.</p>}
      {gpsProblem && account.online && <p className="error" role="alert">{gpsProblem}</p>}
      <div aria-live="polite">
        {account.online && !gpsProblem && offers.length === 0 && <><div className="searching" aria-hidden="true" /><p>Waiting for a rider near you{demo ? '. One will ask in a few seconds.' : '.'}</p></>}
        {!account.online && <p>Go online to get ride offers{demo ? '. In this demo your car drives itself.' : '. Your position is shared while you are online.'}</p>}
      </div>
      <ul className="offers">{offers.map((offer) => <Offer key={offer.id} {...{ offer, act, busy }} />)}</ul>
    </section>
  );
}
