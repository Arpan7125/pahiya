import { useCallback, useEffect, useState } from 'react';
import { call, savedToken, saveToken } from './api.js';
import Rides from './Rides.jsx';
import Start from './Start.jsx';

export default function App() {
  const [config, setConfig] = useState(null);
  const [problem, setProblem] = useState('');
  const [token, setToken] = useState(savedToken);
  const [notice, setNotice] = useState('');

  const load = useCallback(() => call('/config').then(setConfig, (error) => setProblem(error.message)), []);
  useEffect(() => { load(); }, [load]);

  const enter = (next) => { saveToken(next); setNotice(''); setToken(next); };
  const leave = useCallback((message) => { saveToken(null); setNotice(message); setToken(null); }, []);

  if (problem) {
    return <main className="loading"><p role="alert">{problem}</p><button type="button" onClick={() => { setProblem(''); load(); }}>Try again</button></main>;
  }
  if (!config) return <main className="loading"><p role="status">Starting…</p></main>;
  if (!token) return <Start demo={config.demo} notice={notice} onToken={enter} />;
  return <Rides key={token} token={token} config={config} onLeave={leave} />;
}
