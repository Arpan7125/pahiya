import { AppError } from './errors.js';

export const VEHICLES = {
  bike: { name: 'Bike', base: 20, perKm: 8, perMinute: 1.5, carries: 'small' },
  auto: { name: 'Auto', base: 30, perKm: 10, perMinute: 2, carries: 'medium' },
  car: { name: 'Car', base: 50, perKm: 15, perMinute: 3, carries: 'large' },
};

// In centimetres and litres. A bag must meet both limits.
const SIZES = [
  { size: 'none', fee: 0 },
  { size: 'small', fee: 0, longest: 55, litres: 45 },
  { size: 'medium', fee: 20, longest: 70, litres: 90 },
  { size: 'large', fee: 50, longest: 120, litres: 200 },
];
const rank = (size) => SIZES.findIndex((entry) => entry.size === size);

/** Turn measured luggage into a size. Named sizes pass through. */
export function luggageSize({ size, length, width, height }) {
  if (size !== 'custom') return size;
  const longest = Math.max(length, width, height);
  const litres = (length * width * height) / 1000;
  const fit = SIZES.find((entry) => entry.longest >= longest && entry.litres >= litres);
  if (!fit) throw new AppError(422, 'This luggage is too big for our vehicles. The limit is 120 cm and 200 litres.');
  return fit.size;
}

/** Fare in whole rupees for every vehicle, or null with a reason when the luggage does not fit. */
export function quoteFares({ distance, duration }, size) {
  return Object.entries(VEHICLES).map(([vehicle, rate]) => {
    if (rank(size) > rank(rate.carries)) {
      return { vehicle, fare: null, reason: `Cannot carry ${size} luggage` };
    }
    const travel = rate.base + (distance / 1000) * rate.perKm + (duration / 60) * rate.perMinute;
    return { vehicle, fare: Math.round(travel) + SIZES[rank(size)].fee };
  });
}
