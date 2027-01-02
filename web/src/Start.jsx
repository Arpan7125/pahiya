import { useState } from 'react';
import { call } from './api.js';
import City from './City.jsx';
import { VEHICLE_NAMES } from './format.js';
import { useFocusWhenLost } from './useFocusWhenLost.js';

export default function Start({ demo, notice, onToken }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [role, setRole] = useState('rider');
  const heading = useFocusWhenLost('start');

  async function enter(path, body) {
    setBusy(true);
    setError('');
    try {
      onToken((await call(path, { body })).token);
    } catch (problem) {
      setError(problem.message);
      setBusy(false);
    }
  }

  function submit(event) {
    event.preventDefault();
    const { as: _as, type, model, plate, ...person } = Object.fromEntries(new FormData(event.currentTarget));
    if (!creating) enter('/sign-in', person);
    else enter('/register', { role, ...person, ...(role === 'driver' && { vehicle: { type, model, plate } }) });
  }

  return (
    <main className="start">
      <City />
      <p className="brand"><img src="/wheel.svg" alt="" width="40" height="40" /> Pahiya</p>
      <div className="start-words">
        <h1 ref={heading} tabIndex={-1}>A ride, and a map that shows it coming.</h1>
        <p className="lead">Say how many bags you have and see which scooter, bike, auto or car can take them. Then follow your driver on the map.</p>
        {notice && <p className="notice">{notice}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {demo ? (
          <>
            <div className="choices">
              <button type="button" className="primary" disabled={busy} onClick={() => enter('/demo', { role: 'rider' })}>Try as a rider</button>
              <button type="button" disabled={busy} onClick={() => enter('/demo', { role: 'driver' })}>Try as a driver</button>
            </div>
            <p className="small">This is a demo. The other person is simulated and trips run faster than real life. No account, no real cars, and only you see your rides.</p>
          </>
        ) : (
          <form className="start-form" onSubmit={submit}>
            {creating && (
              <>
                <fieldset className="segmented">
                  <legend>I want to</legend>
                  {[['rider', 'Ride'], ['driver', 'Drive']].map(([value, label]) => (
                    <label key={value}><input type="radio" name="as" checked={role === value} onChange={() => setRole(value)} />{label}</label>
                  ))}
                </fieldset>
                <label>Name<input name="name" autoComplete="name" required minLength={2} maxLength={60} /></label>
              </>
            )}
            <label>Email<input name="email" type="email" autoComplete="email" required /></label>
            <label>Password<input name="password" type="password" autoComplete={creating ? 'new-password' : 'current-password'} required minLength={creating ? 10 : 1} /></label>
            {creating && role === 'driver' && (
              <>
                <label>Vehicle<select name="type" defaultValue="auto">{Object.entries(VEHICLE_NAMES).map(([type, name]) => <option key={type} value={type}>{name}</option>)}</select></label>
                <label>Model<input name="model" required minLength={2} maxLength={40} /></label>
                <label>Number plate<input name="plate" required minLength={4} maxLength={15} /></label>
              </>
            )}
            <button className="primary" disabled={busy}>{creating ? 'Create account' : 'Sign in'}</button>
            <button type="button" className="link" onClick={() => { setCreating(!creating); setError(''); }}>
              {creating ? 'I already have an account' : 'Create an account'}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
