/**
 * One visitor's private demo. Everyone else in it is simulated, but they act
 * through the same RideService calls a real person's screen would use.
 */
import { MemoryStore } from '../store/memory.js';
import { newAccount } from '../core/accounts.js';
import { RideService } from '../core/rides.js';
import { PLACES } from '../core/places.js';
import { offset, pointAlong } from '../core/geo.js';

const DRIVERS = [
  ['Ravi Kumar', 'bike', 'Honda Shine', 'DEMO 01'], ['Farah Ali', 'bike', 'Hero Splendor', 'DEMO 08'],
  ['Meena Rao', 'scooter', 'TVS Jupiter', 'DEMO 02'], ['Arun Das', 'scooter', 'Honda Activa', 'DEMO 09'],
  ['Salim Khan', 'auto', 'Bajaj RE', 'DEMO 03'], ['Lakshmi Devi', 'auto', 'Piaggio Ape', 'DEMO 04'],
  ['Joseph Mathew', 'car', 'Maruti Dzire', 'DEMO 05'], ['Anita Shah', 'car', 'Hyundai Aura', 'DEMO 06'],
  ['Gurpreet Singh', 'carrier', 'Maruti Ertiga', 'DEMO 10'], ['Latha Iyer', 'carrier', 'Toyota Innova', 'DEMO 11'],
];
const RIDERS = ['Asha', 'Imran', 'Kavya', 'Daniel'];
const TRIPS = [['mg-road', 'indiranagar'], ['indiranagar', 'koramangala'], ['koramangala', 'jayanagar'], ['jayanagar', 'majestic']];
const START = PLACES.find((place) => place.id === 'cubbon-park');

const ANSWER_AFTER = 3000;
const PAUSE = 4000;
const SPEED_UP = 40;
/** A leg takes 12 to 45 seconds on screen, whatever its real length. */
const legTime = (leg) => Math.min(45_000, Math.max(12_000, (leg.duration * 1000) / SPEED_UP));

export async function createWorld({ role, routeBetween, notify, now = Date.now }) {
  const world = new World({ routeBetween, notify, now });
  await world.fill(role);
  return world;
}

class World {
  constructor({ routeBetween, notify, now }) {
    this.now = now;
    this.store = new MemoryStore({ maxRides: 100 });
    this.service = new RideService({
      store: this.store,
      routeBetween,
      now,
      notify: (id, event, data) => { if (id === this.visitorId) notify(id, event, data); },
      beforeOffer: (ride) => this.placeDrivers(ride),
      note: (account, ride) => this.note(account, ride),
    });
    this.busy = false;
    this.leg = null;
    this.trips = 0;
    this.nextRiderAt = 0;
  }

  async fill(role) {
    const visitor = newAccount({
      role, name: 'You', vehicle: role === 'driver' ? { type: 'auto', model: 'Bajaj RE', plate: 'DEMO 07' } : null,
    });
    if (role === 'driver') visitor.location = { lat: START.lat, lng: START.lng };
    this.visitorId = visitor.id;
    await this.store.createAccount(visitor);
    for (const [name, type, model, plate] of role === 'rider' ? DRIVERS : []) {
      await this.store.createAccount(newAccount({ role: 'driver', name, vehicle: { type, model, plate } }));
    }
    if (role === 'driver') {
      this.rider = newAccount({ role: 'rider', name: RIDERS[0] });
      await this.store.createAccount(this.rider);
    }
  }

  visitor() { return this.store.account(this.visitorId); }

  /** Put the simulated drivers of the right kind near the pickup. Matching then finds them as usual. */
  async placeDrivers(ride) {
    if (ride.riderId !== this.visitorId) return;
    const drivers = [...this.store.accounts.values()].filter((account) => account.vehicle?.type === ride.vehicle);
    await Promise.all(drivers.map((driver, i) => this.store.updateAccount(driver.id, {
      online: true, location: offset(ride.pickup, 900 + i * 700, Math.random() * 360), locationAt: this.now(),
    })));
  }

  /** The simulated rider reads out the code once the visitor's car is there. */
  note(account, ride) {
    if (account.role !== 'driver' || ride?.status !== 'accepted' || !this.service.progress(ride, account.location)?.arrived) return null;
    return `${this.rider.name} says: “My code is ${ride.code}.”`;
  }

  /** Called every second. */
  async step() {
    if (this.busy) return;
    this.busy = true;
    try {
      const visitor = await this.visitor();
      const ride = await this.service.activeRide(visitor);
      if (visitor.role === 'rider') await this.playDriver(ride);
      else await this.playRider(visitor, ride);
      await this.service.tick();
    } finally {
      this.busy = false;
    }
  }

  async playDriver(ride) {
    if (!ride) return;
    if (ride.status === 'requested') {
      if (ride.offeredTo.length && this.now() - ride.requestedAt >= ANSWER_AFTER) {
        await this.service.accept(await this.store.account(ride.offeredTo[0]), ride.id);
      }
      return;
    }
    const arrivedFor = await this.drive(ride, ride.driverId);
    const driver = await this.store.account(ride.driverId);
    if (ride.status === 'accepted' && arrivedFor >= PAUSE) await this.service.start(driver, ride.code);
    if (ride.status === 'ongoing' && arrivedFor >= 0) await this.service.finish(driver);
  }

  async playRider(visitor, ride) {
    if (!visitor.online) return;
    if (ride) {
      this.nextRiderAt = this.now() + PAUSE;
      await this.drive(ride, visitor.id);
      return;
    }
    await this.store.updateAccount(visitor.id, { locationAt: this.now() });
    const rider = await this.store.account(this.rider.id);
    const asked = await this.service.activeRide(rider);
    if (asked) {
      if (asked.declinedBy.includes(visitor.id)) await this.service.cancel(rider);
      this.nextRiderAt = this.now() + PAUSE;
    } else if (this.now() >= this.nextRiderAt) {
      await this.askForRide();
    }
  }

  async askForRide() {
    const [from, to] = TRIPS[this.trips % TRIPS.length];
    this.rider.name = RIDERS[this.trips % RIDERS.length];
    this.trips += 1;
    this.nextRiderAt = this.now() + PAUSE;
    // Start the visitor close enough to be matched, wherever the last ride ended.
    const pickup = PLACES.find((place) => place.id === from);
    await this.store.updateAccount(this.visitorId, { location: offset(pickup, 1200, 250) });
    await this.store.updateAccount(this.rider.id, { name: this.rider.name });
    const trip = { from: { placeId: from }, to: { placeId: to }, luggage: { small: 1, medium: this.trips % 2, large: 0 } };
    const { fares } = await this.service.quote(trip);
    await this.service.request(await this.store.account(this.rider.id), { ...trip, vehicle: 'auto', fare: fares.find((f) => f.vehicle === 'auto').fare });
  }

  /** Move the car along its leg. Returns how long ago it arrived, below zero while driving. */
  async drive(ride, driverId) {
    const key = `${ride.id} ${ride.status}`;
    if (this.leg?.key !== key) {
      const { location } = await this.store.account(driverId);
      const straight = { duration: 0, path: [[location.lat, location.lng], [ride.pickup.lat, ride.pickup.lng]] };
      const leg = ride.status === 'ongoing' ? ride : ride.approach ?? straight;
      const target = ride.status === 'ongoing' ? ride.destination : ride.pickup;
      // Roads start and end beside a place, so finish at the place itself.
      this.leg = { key, path: [...leg.path, [target.lat, target.lng]], takes: legTime(leg), startedAt: this.now(), parked: false };
    }
    const { leg } = this;
    const driven = this.now() - leg.startedAt;
    if (!leg.parked) {
      await this.service.moveDriver(driverId, pointAlong(leg.path, driven / leg.takes));
      if (driven >= leg.takes) {
        leg.parked = true;
        await this.service.push(this.visitorId);
      }
    }
    return driven - leg.takes;
  }
}
