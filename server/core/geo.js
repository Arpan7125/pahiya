/** Points are { lat, lng }. Paths are arrays of [lat, lng]. Distances are in metres. */
const EARTH = 6371000;
const rad = (degrees) => (degrees * Math.PI) / 180;

export function distance(a, b) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The point this many metres away in a direction (0 is north, 90 is east). */
export function offset(point, metres, bearing) {
  const dLat = (metres * Math.cos(rad(bearing))) / EARTH;
  const dLng = (metres * Math.sin(rad(bearing))) / (EARTH * Math.cos(rad(point.lat)));
  return { lat: point.lat + (dLat * 180) / Math.PI, lng: point.lng + (dLng * 180) / Math.PI };
}

const toPoint = ([lat, lng]) => ({ lat, lng });

/** Distance from the start to each point of the path. */
function runningLengths(path) {
  const lengths = [0];
  for (let i = 1; i < path.length; i += 1) lengths.push(lengths[i - 1] + distance(toPoint(path[i - 1]), toPoint(path[i])));
  return lengths;
}

/** The point a fraction (0 to 1) of the way along the path. */
export function pointAlong(path, fraction) {
  if (fraction >= 1) return toPoint(path.at(-1));
  const lengths = runningLengths(path);
  const target = Math.max(0, fraction) * lengths.at(-1);
  const next = lengths.findIndex((length) => length > target);
  if (next <= 0) return toPoint(path[0]);
  const part = (target - lengths[next - 1]) / (lengths[next] - lengths[next - 1]);
  const [a, b] = [path[next - 1], path[next]];
  return { lat: a[0] + (b[0] - a[0]) * part, lng: a[1] + (b[1] - a[1]) * part };
}

/** How much of the path is left (1 to 0) for someone at this point. */
export function shareLeft(path, point) {
  const lengths = runningLengths(path);
  const total = lengths.at(-1);
  if (total === 0) return 0;
  let best = { gap: Infinity, at: 0 };
  for (let i = 1; i < path.length; i += 1) {
    const length = lengths[i] - lengths[i - 1];
    // Project onto the segment, treating a short stretch of road as flat.
    const scale = Math.cos(rad(point.lat));
    const [ax, ay] = [path[i - 1][1] * scale, path[i - 1][0]];
    const [dx, dy] = [path[i][1] * scale - ax, path[i][0] - ay];
    const size = dx * dx + dy * dy;
    const t = size === 0 ? 0 : Math.min(1, Math.max(0, ((point.lng * scale - ax) * dx + (point.lat - ay) * dy) / size));
    const gap = distance(point, { lat: ay + dy * t, lng: (ax + dx * t) / scale });
    if (gap < best.gap) best = { gap, at: lengths[i - 1] + length * t };
  }
  return 1 - best.at / total;
}

/** Keep the first and last point and an even spread between them. */
export function thin(path, max = 300) {
  if (path.length <= max) return path;
  const step = (path.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => path[Math.round(i * step)]);
}
