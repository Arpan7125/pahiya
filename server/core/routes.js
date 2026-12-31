import { AppError } from './errors.js';
import { distance, thin } from './geo.js';

const CACHE_SIZE = 500;
const MAX_SNAP = 250; // metres from the chosen spot to the nearest road. Below the arrival distance, so every trip can be finished
const COOL_DOWN = 30_000;

/** Used when the route service is busy or down. Marked, so the screens can say so. */
function estimate(from, to) {
  const metres = Math.round(distance(from, to) * 1.4);
  return {
    distance: metres,
    duration: Math.round(metres / (22_000 / 3600)), // 22 km/h
    path: [[from.lat, from.lng], [to.lat, to.lng]],
    estimated: true,
  };
}

/**
 * Driving routes from OSRM (free, OpenStreetMap data). The public server asks for
 * at most one request a second, so calls are spaced out, cached and never piled up.
 */
export function createRoutes({ baseUrl, fetch = globalThis.fetch, gapMs = 1000, maxWaiting = 4, timeoutMs = 4000 }) {
  const cache = new Map();
  let nextAt = 0;
  let waiting = 0;
  let downUntil = 0;

  async function ask(from, to) {
    waiting += 1;
    try {
      const now = Date.now();
      const startAt = Math.max(now, nextAt);
      nextAt = startAt + gapMs;
      if (startAt > now) await new Promise((resolve) => { setTimeout(resolve, startAt - now); });
      const spot = (point) => `${point.lng.toFixed(5)},${point.lat.toFixed(5)}`;
      const response = await fetch(`${baseUrl}/route/v1/driving/${spot(from)};${spot(to)}?overview=full&geometries=geojson`, {
        headers: { 'User-Agent': 'pahiya' }, signal: AbortSignal.timeout(timeoutMs),
      });
      const body = await response.json();
      if (body.code === 'NoRoute' || body.code === 'NoSegment') throw new AppError(422, 'No road connects these two places.');
      if (body.code !== 'Ok') throw new Error(`route service answered ${response.status} ${body.code}`);
      if (body.waypoints.some((waypoint) => waypoint.distance > MAX_SNAP)) {
        throw new AppError(422, 'One of these places is too far from a road.');
      }
      const [route] = body.routes;
      return {
        distance: Math.round(route.distance),
        duration: Math.round(route.duration),
        path: thin(route.geometry.coordinates.map(([lng, lat]) => [lat, lng])),
        estimated: false,
      };
    } finally {
      waiting -= 1;
    }
  }

  return async function routeBetween(from, to) {
    const key = [from.lat, from.lng, to.lat, to.lng].map((n) => n.toFixed(4)).join();
    if (cache.has(key)) return cache.get(key);
    if (waiting >= maxWaiting || Date.now() < downUntil) return estimate(from, to);
    // Everyone asking for the same route shares this promise, the estimate included.
    const answer = ask(from, to).catch((error) => {
      cache.delete(key);
      if (error instanceof AppError) throw error;
      console.warn('Route service:', error.message);
      downUntil = Date.now() + COOL_DOWN;
      return estimate(from, to);
    });
    cache.set(key, answer);
    if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value);
    return answer;
  };
}
