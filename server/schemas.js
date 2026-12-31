import { z } from 'zod';

export const point = z.strictObject({ lat: z.number().min(-85).max(85), lng: z.number().min(-180).max(180) });
const place = z.union([z.strictObject({ placeId: z.string().min(1).max(40) }), point]);
const side = z.number().positive().max(1000);
const luggage = z.discriminatedUnion('size', [
  z.strictObject({ size: z.enum(['none', 'small', 'medium', 'large']) }),
  z.strictObject({ size: z.literal('custom'), length: side, width: side, height: side }),
]);
const vehicleType = z.enum(['bike', 'auto', 'car']);
const text = (min, max) => z.string().trim().min(min).max(max);
const email = z.string().trim().toLowerCase().max(200).pipe(z.email());

export const quote = z.strictObject({ from: place, to: place, luggage });
export const rideRequest = quote.extend({ vehicle: vehicleType, fare: z.number().int().positive() });
export const online = z.strictObject({ online: z.boolean() });
export const startCode = z.strictObject({ code: z.string().regex(/^\d{6}$/, 'The code has 6 digits.') });
export const role = z.strictObject({ role: z.enum(['rider', 'driver']) });
export const signIn = z.strictObject({ email, password: z.string().min(1).max(200) });

const person = { name: text(2, 60), email, password: z.string().min(10, 'Use at least 10 characters.').max(200) };
export const register = z.discriminatedUnion('role', [
  z.strictObject({ role: z.literal('rider'), ...person }),
  z.strictObject({
    role: z.literal('driver'), ...person,
    vehicle: z.strictObject({ type: vehicleType, model: text(2, 40), plate: text(4, 15).transform((plate) => plate.toUpperCase()) }),
  }),
]);
