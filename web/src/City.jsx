import { useEffect, useRef, useState } from 'react';

const possible = () => Boolean(window.WebGL2RenderingContext) && !navigator.connection?.saveData;

/** The 3D town behind the start page. Decoration only: the page is complete without it. */
export default function City() {
  const holder = useRef(null);
  const label = useRef(null);
  const city = useRef(null);
  const [state, setState] = useState(() => (possible() ? 'waiting' : 'none'));
  const [paused, setPaused] = useState(false);
  const [lost, setLost] = useState(false);

  useEffect(() => {
    if (!possible()) return undefined;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let left = false;
    // Three.js weighs more than the rest of the page, so the words and buttons come first.
    import('./city.js').then(({ createCity }) => {
      if (left) return;
      let said = '';
      city.current = createCity(holder.current, {
        still,
        onLost: setLost,
        onPlace({ x, y, metres }) {
          const tag = label.current;
          if (!tag) return;
          tag.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
          const words = metres ? `${metres} m away` : 'Your auto is here';
          if (words !== said) { said = words; tag.textContent = words; }
        },
      });
      setState(still ? 'still' : 'moving');
    }).catch((problem) => { console.warn('The 3D town could not start.', problem); if (!left) setState('none'); });
    return () => {
      left = true;
      city.current?.dispose();
      city.current = null;
    };
  }, []);

  // A graphics card that does not come back leaves no gap on the page.
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (!lost) { setGone(false); return undefined; }
    const wait = setTimeout(setGone, 5000, true);
    return () => clearTimeout(wait);
  }, [lost]);

  return (
    <>
      <div className="city" data-ready={(['still', 'moving'].includes(state) && !lost) || undefined} data-none={state === 'none' || gone || undefined} aria-hidden="true">
        <div className="city-view" ref={holder}><span className="city-label" ref={label} /></div>
      </div>
      {state === 'moving' && !lost && (
        <button type="button" className="city-pause" onClick={() => { city.current?.setPaused(!paused); setPaused(!paused); }}>
          {paused ? 'Play the animation' : 'Pause the animation'}
        </button>
      )}
    </>
  );
}
