export const rupees = (amount) => `₹${amount.toLocaleString('en-IN')}`;
export const km = (metres) => (metres < 1000 ? `${Math.round(metres / 10) * 10} m` : `${(metres / 1000).toFixed(1)} km`);
export const minutes = (seconds) => (seconds < 60 ? 'under a minute' : `about ${Math.round(seconds / 60)} min`);
export const VEHICLE_NAMES = { bike: 'Bike', auto: 'Auto', car: 'Car' };
