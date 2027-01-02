import { randomUUID } from 'node:crypto';
import { newAccount } from '../server/core/accounts.js';
import { distance, offset } from '../server/core/geo.js';
import { RideService } from '../server/core/rides.js';
import { MemoryStore } from '../server/store/memory.js';

export const CENTRE = { lat: 12.975, lng: 77.607 };
export const TRIP = { from: { placeId: 'mg-road' }, to: { placeId: 'indiranagar' }, luggage: { small: 0, medium: 0, large: 0 } };

/** Straight-line routes, so no test needs the internet. */
export async function straightRoute(from, to) {
  const metres = Math.round(distance(from, to));
  return { distance: metres, duration: Math.round(metres / 6), path: [[from.lat, from.lng], [to.lat, to.lng]], estimated: false };
}

export function setup({ store = new MemoryStore(), ...options } = {}) {
  const clock = { now: Date.now() };
  const sent = [];
  const service = new RideService({ store, routeBetween: straightRoute, notify: (id, event, data) => sent.push({ id, event, data }), now: () => clock.now, ...options });

  const add = async (details) => {
    const account = { ...newAccount(details), id: randomUUID() };
    await store.createAccount(account);
    return account;
  };
  return {
    store, service, clock, sent,
    fresh: (person) => store.account(person.id),
    rider: (name = 'Asha Nair') => add({ role: 'rider', name }),
    async driver(metres = 500, type = 'auto') {
      const driver = await add({ role: 'driver', name: `Driver ${metres}`, vehicle: { type, model: 'Bajaj RE', plate: 'KA 01' } });
      await store.updateAccount(driver.id, { online: true });
      await service.moveDriver(driver.id, offset(CENTRE, metres, 90));
      return driver;
    },
    async request(rider, vehicle = 'auto', trip = TRIP) {
      const { fares } = await service.quote(trip);
      await service.request(rider, { ...trip, vehicle, fare: fares.find((f) => f.vehicle === vehicle).fare });
      return store.ride((await store.account(rider.id)).activeRide);
    },
  };
}
