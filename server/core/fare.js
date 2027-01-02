import { AppError } from './errors.js';

/**
 * `space` is how much fits, where a small bag takes 1. `largest` is the biggest single bag.
 * `holds` says the same to the rider.
 */
export const VEHICLES = {
  scooter: { name: 'Scooter', base: 20, perKm: 7, perMinute: 1.5, space: 2, largest: 'medium', holds: 'One medium bag, or two small' },
  bike: { name: 'Bike', base: 20, perKm: 8, perMinute: 1.5, space: 1, largest: 'small', holds: 'One small bag' },
  auto: { name: 'Auto', base: 30, perKm: 10, perMinute: 2, space: 4, largest: 'medium', holds: 'Two medium bags, or four small' },
  car: { name: 'Car', base: 50, perKm: 15, perMinute: 3, space: 8, largest: 'large', holds: 'Two large bags in the boot' },
  carrier: { name: 'Car with roof carrier', base: 80, perKm: 17, perMinute: 3, space: 16, largest: 'large', holds: 'Four large bags, boot and roof' },
};

// In centimetres and litres. A bag must meet both limits. Fees are for each bag.
export const BAGS = {
  small: { space: 1, fee: 0, longest: 55, litres: 45 },
  medium: { space: 2, fee: 20, longest: 70, litres: 90 },
  large: { space: 4, fee: 50, longest: 120, litres: 200 },
};
export const MOST_BAGS = 9; // of one size
const SIZES = Object.keys(BAGS);

/** The size of one measured bag. Used by the screen, so the rider need not guess. */
export function bagSize({ length, width, height }) {
  const longest = Math.max(length, width, height);
  const litres = (length * width * height) / 1000;
  const size = SIZES.find((name) => BAGS[name].longest >= longest && BAGS[name].litres >= litres);
  if (!size) throw new AppError(422, 'This bag is too big for our vehicles. The limit is 120 cm and 200 litres.');
  return size;
}

const sum = (luggage, what) => SIZES.reduce((total, size) => total + luggage[size] * BAGS[size][what], 0);

function problem(vehicle, luggage) {
  const biggest = SIZES.findLast((size) => luggage[size] > 0);
  if (biggest && SIZES.indexOf(biggest) > SIZES.indexOf(vehicle.largest)) return `Too small for a ${biggest} bag`;
  if (sum(luggage, 'space') > vehicle.space) return 'Not enough room for all your bags';
  return null;
}

/** Fare in whole rupees for every vehicle, or null with a reason when the bags do not fit. */
export function quoteFares({ distance, duration }, luggage) {
  const bags = sum(luggage, 'fee');
  return Object.entries(VEHICLES).map(([vehicle, rate]) => {
    const reason = problem(rate, luggage);
    if (reason) return { vehicle, fare: null, reason };
    const travel = rate.base + (distance / 1000) * rate.perKm + (duration / 60) * rate.perMinute;
    return { vehicle, fare: Math.round(travel) + bags, bags };
  });
}
