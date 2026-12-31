import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { call } from './api.js';

/** Live state of the signed-in person: pushed by the server, never polled. */
export function useSession(token, onExpired) {
  const [state, setState] = useState(null);
  const [connected, setConnected] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const socket = useRef(null);
  const seq = useRef(0);
  const running = useRef(false);

  // Answers can arrive out of order, so an older one never replaces a newer one.
  const accept = useCallback((next) => {
    if (next.seq < seq.current) return;
    seq.current = next.seq;
    // Count down from when it arrived, so a wrong clock on this device does not matter.
    const offers = next.offers?.map((offer) => ({ ...offer, until: performance.now() + offer.msLeft }));
    setState({ ...next, offers });
  }, []);

  useEffect(() => {
    const live = io({ auth: { token } });
    socket.current = live;
    live.on('connect', () => { seq.current = 0; setConnected(true); setError(''); });
    live.on('disconnect', (reason) => {
      setConnected(false);
      if (reason === 'io server disconnect') onExpired();
    });
    live.on('connect_error', (problem) => {
      if (problem.message === 'unauthorized') onExpired();
      else setConnected(false);
    });
    live.on('state', accept);
    live.on('moved', (progress) => setState((old) => {
      if (!old || !progress) return old;
      const account = old.account.role === 'driver' ? { ...old.account, location: progress.location } : old.account;
      return { ...old, account, ride: old.ride && { ...old.ride, progress } };
    }));
    return () => live.close();
  }, [token, onExpired, accept]);

  /** Run an action. True when it worked. */
  const act = useCallback(async (path, body) => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      accept(await call(path, { token, body, method: 'POST' }));
      return true;
    } catch (problem) {
      if (problem.status === 401) onExpired();
      else setError(problem.message);
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, [token, onExpired, accept]);

  const sendLocation = useCallback((location) => socket.current?.volatile.emit('location', location), []);
  return { state, connected, error, setError, busy, act, sendLocation };
}
