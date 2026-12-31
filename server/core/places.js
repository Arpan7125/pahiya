import { AppError } from './errors.js';

/** Well-known places in Bengaluru, positions rounded to about 100 m. Any other spot can be picked on the map. */
export const PLACES = [
  { id: 'majestic', name: 'Majestic bus station', lat: 12.977, lng: 77.572 },
  { id: 'cubbon-park', name: 'Cubbon Park', lat: 12.976, lng: 77.593 },
  { id: 'mg-road', name: 'MG Road metro', lat: 12.975, lng: 77.607 },
  { id: 'lalbagh', name: 'Lalbagh west gate', lat: 12.950, lng: 77.580 },
  { id: 'vidhana-soudha', name: 'Vidhana Soudha', lat: 12.980, lng: 77.591 },
  { id: 'indiranagar', name: 'Indiranagar metro', lat: 12.978, lng: 77.639 },
  { id: 'koramangala', name: 'Koramangala, Forum', lat: 12.934, lng: 77.611 },
  { id: 'jayanagar', name: 'Jayanagar 4th Block', lat: 12.929, lng: 77.583 },
  { id: 'malleshwaram', name: 'Malleshwaram, 8th Cross', lat: 13.000, lng: 77.571 },
  { id: 'hebbal', name: 'Hebbal flyover', lat: 13.036, lng: 77.597 },
  { id: 'hsr', name: 'HSR Layout, Sector 1', lat: 12.914, lng: 77.638 },
  { id: 'silk-board', name: 'Silk Board junction', lat: 12.917, lng: 77.623 },
  { id: 'whitefield', name: 'Whitefield, ITPL', lat: 12.986, lng: 77.737 },
  { id: 'electronic-city', name: 'Electronic City, Phase 1', lat: 12.845, lng: 77.661 },
  { id: 'airport', name: 'Bengaluru airport', lat: 13.199, lng: 77.706 },
];
const byId = new Map(PLACES.map((place) => [place.id, place]));

/** The label always comes from here, so a rider cannot send a driver free text. */
export function resolvePlace(input) {
  if (input.placeId) {
    const place = byId.get(input.placeId);
    if (!place) throw new AppError(400, 'Unknown place');
    return { lat: place.lat, lng: place.lng, label: place.name };
  }
  return { lat: input.lat, lng: input.lng, label: `Pin at ${input.lat.toFixed(4)}, ${input.lng.toFixed(4)}` };
}
