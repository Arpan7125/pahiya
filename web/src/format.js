export const rupees = (amount) => `₹${amount.toLocaleString('en-IN')}`;
export const km = (metres) => (metres < 1000 ? `${Math.round(metres / 10) * 10} m` : `${(metres / 1000).toFixed(1)} km`);
export const minutes = (seconds) => (seconds < 60 ? 'under a minute' : `about ${Math.round(seconds / 60)} min`);
export const VEHICLE_NAMES = { scooter: 'Scooter', bike: 'Bike', auto: 'Auto', car: 'Car', carrier: 'Car with roof carrier' };

/** "2 small bags and 1 large bag", or nothing. */
export function bagWords(luggage) {
  // Rides from before bags were counted hold one word.
  if (typeof luggage === 'string') return luggage === 'none' ? '' : `${luggage} bags`;
  const parts = Object.entries(luggage).filter(([, count]) => count).map(([size, count]) => `${count} ${size}`);
  if (!parts.length) return '';
  return `${parts.join(', ')} ${parts.length === 1 && parts[0].startsWith('1 ') ? 'bag' : 'bags'}`;
}
