import { useState } from 'react';
import { bagSize, MOST_BAGS } from '../../server/core/fare.js';

const KINDS = [
  ['small', 'Small', 'Backpack, up to 55 cm'],
  ['medium', 'Medium', 'Cabin case, up to 70 cm'],
  ['large', 'Large', 'Big suitcase, up to 120 cm'],
];

/** How many bags of each size. `onChange` gets a function from the old counts to the new ones. */
export default function Bags({ bags, onChange }) {
  const [sides, setSides] = useState({ length: '', width: '', height: '' });
  const [answer, setAnswer] = useState('');
  const add = (size, by) => {
    // A dimmed button must not clear the fares.
    if (bags[size] + by < 0 || bags[size] + by > MOST_BAGS) return;
    onChange((old) => ({ ...old, [size]: Math.min(MOST_BAGS, Math.max(0, old[size] + by)) }));
  };

  function measure() {
    // The second tap of a double tap finds the fields already empty.
    if (answer.endsWith('Added.') && Object.values(sides).every((side) => side === '')) return undefined;
    const cm = Object.fromEntries(Object.entries(sides).map(([side, value]) => [side, Number(value)]));
    if (Object.values(cm).some((side) => !(side > 0))) return setAnswer('Enter all three sides in centimetres.');
    try {
      const size = bagSize(cm);
      if (bags[size] === MOST_BAGS) return setAnswer(`That is a ${size} bag, but ${MOST_BAGS} of one size is the limit.`);
      add(size, 1);
      setSides({ length: '', width: '', height: '' });
      return setAnswer(`That is a ${size} bag. Added.`);
    } catch (problem) {
      return setAnswer(problem.message);
    }
  }

  return (
    <fieldset className="bags">
      <legend>Bags</legend>
      {KINDS.map(([size, name, hint]) => (
        <div className="bag" key={size} role="group" aria-label={`${name} bags`}>
          <svg className={`bag-picture ${size}`} viewBox="0 0 24 32" aria-hidden="true">
            <path d="M8 8V3.5A1.5 1.5 0 0 1 9.5 2h5A1.5 1.5 0 0 1 16 3.5V8" fill="none" stroke="currentColor" strokeWidth="2" />
            <rect x="3" y="8" width="18" height="21" rx="3.5" fill="var(--yellow)" stroke="currentColor" strokeWidth="2" />
            <path d="M8.5 13v11M15.5 13v11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <p>{name}<small>{hint}</small></p>
          <button type="button" aria-label={`One ${size} bag less`} aria-disabled={bags[size] === 0} onClick={() => add(size, -1)}>−</button>
          <output aria-live="polite">{bags[size]}<span className="hidden"> {size}</span></output>
          <button type="button" aria-label={`One ${size} bag more`} aria-disabled={bags[size] === MOST_BAGS} onClick={() => add(size, 1)}>+</button>
        </div>
      ))}
      <details>
        <summary>Not sure of the size? Measure it</summary>
        <div className="sides">
          {Object.keys(sides).map((side) => (
            <label key={side}>{side[0].toUpperCase() + side.slice(1)}, cm
              <input
                type="number" min="1" max="1000" value={sides[side]}
                onChange={(e) => setSides({ ...sides, [side]: e.target.value })}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); measure(); } }}
              />
            </label>
          ))}
        </div>
        <button type="button" onClick={measure}>Add this bag</button>
        <p className="small" role="status">{answer}</p>
      </details>
    </fieldset>
  );
}
