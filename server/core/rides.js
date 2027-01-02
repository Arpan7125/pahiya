/**
 * The ride engine: matching, the ride's life, and what each side may see.
 *
 *   draft -> requested -> accepted -> ongoing -> completed
 *
 * A ride nobody accepts becomes expired. Either side can cancel at any stage,
 * so nobody is ever stuck in a ride. A draft lasts only until its rider is linked
 * to it, and drivers never see one.
 *
 * Every step is one conditional write in the store ("accept if still requested"),
 * so two drivers cannot take the same ride and a driver cannot take two.
 */
import { randomInt, randomUUID } from 'node:crypto';
import { AppError } from './errors.js';
import { distance, shareLeft } from './geo.js';
import { quoteFares } from './fare.js';
import { resolvePlace } from './places.js';

export const RULES = {
  searchRadius: 5000,
  offersAtOnce: 5,
  offerSeconds: 60,
  locationMaxAge: 60_000,
  arrivedWithin: 300,
  lostAfter: 10 * 60_000,
  codeTries: 5,
  minTrip: 300,
  maxTrip: 80_000,
};
export const FINISHED = ['completed', 'cancelled', 'expired'];

const firstName = (account) => account?.name.split(' ')[0] ?? 'Unknown';

export class RideService {
  /**
   * @param {object} options
   * @param {object} options.store
   * @param {Function} options.routeBetween
   * @param {Function} [options.notify]      (accountId, event, data) to that person's screens
   * @param {Function} [options.beforeOffer] demo hook, runs before a new ride is offered
   * @param {Function} [options.note]        demo hook, a line to show this person
   */
  constructor({ store, routeBetween, notify = () => {}, beforeOffer = async () => {}, note = () => null, now = Date.now }) {
    Object.assign(this, { store, routeBetween, notify, beforeOffer, note, now, seq: 0 });
  }

  // What each side sees

  /** The person's current ride. Clears a leftover link to a ride that is over. */
  async activeRide(account) {
    if (!account.activeRide) return null;
    const ride = await this.store.ride(account.activeRide);
    if (ride?.status === 'draft') return null;
    if (ride && !FINISHED.includes(ride.status) && (account.role === 'rider' || !ride.driverId || ride.driverId === account.id)) return ride;
    await this.store.unlock(account.id, account.activeRide);
    return null;
  }

  progress(ride, location) {
    const leg = ride.status === 'ongoing' ? ride : ride.approach;
    if (!location) return null;
    const left = leg ? shareLeft(leg.path, location) : null;
    const target = ride.status === 'ongoing' ? ride.destination : ride.pickup;
    return {
      location,
      metresLeft: leg ? Math.round(leg.distance * left) : null,
      secondsLeft: leg ? Math.round(leg.duration * left) : null,
      arrived: distance(location, target) <= RULES.arrivedWithin,
    };
  }

  /** A ride as one side may see it. Only the rider gets the start code. */
  async view(ride, role) {
    if (!ride) return null;
    const { id, status, vehicle, pickup, destination, luggage, fare, estimated, path, approach, requestedAt, endedAt, endedBy } = ride;
    const view = {
      id, status, vehicle, pickup, destination, luggage, fare, estimated, path, requestedAt, endedAt, endedBy,
      distance: ride.distance, duration: ride.duration, approachPath: status === 'accepted' ? approach?.path ?? null : null,
    };
    if (role === 'rider') {
      const driver = ride.driverId && await this.store.account(ride.driverId);
      if (driver) view.driver = { name: firstName(driver), vehicle: driver.vehicle };
      if (driver && !FINISHED.includes(status)) view.progress = this.progress(ride, driver.location);
      if (status === 'accepted') view.code = ride.code;
    } else {
      const [rider, driver] = await Promise.all([this.store.account(ride.riderId), this.store.account(ride.driverId)]);
      view.rider = { name: firstName(rider) };
      if (!FINISHED.includes(status)) view.progress = this.progress(ride, driver?.location);
    }
    return view;
  }

  async state(accountId) {
    // Numbered when the read starts, so a screen can ignore an answer older than the one it shows.
    this.seq += 1;
    const { seq } = this;
    const account = await this.store.account(accountId);
    if (!account) return null;
    const { id, role, name, vehicle, online, location } = account;
    const ride = await this.activeRide(account);
    const state = {
      seq,
      note: this.note(account, ride),
      account: { id, role, name, vehicle, online, location },
      // While a driver's acceptance is being written, the ride is not theirs yet.
      ride: role === 'driver' && ride?.driverId !== id ? null : await this.view(ride, role),
      lastRide: await this.view(await this.store.lastFinished(id), role),
    };
    if (role === 'driver') {
      state.totals = await this.store.totals(id);
      state.offers = online && !ride ? await this.offers(account) : [];
    }
    return state;
  }

  async offers(driver) {
    const rides = await this.store.offersFor(driver.id);
    return Promise.all(rides.map(async (ride) => ({
      id: ride.id,
      riderName: firstName(await this.store.account(ride.riderId)),
      pickup: ride.pickup,
      destination: ride.destination,
      luggage: ride.luggage,
      fare: ride.fare,
      distance: ride.distance,
      metresAway: driver.location ? Math.round(distance(driver.location, ride.pickup)) : null,
      msLeft: ride.requestedAt + RULES.offerSeconds * 1000 - this.now(),
    })));
  }

  /** Send everyone involved their fresh state. */
  async push(...ids) {
    await Promise.all([...new Set(ids.filter(Boolean))].map(async (id) => {
      const state = await this.state(id);
      if (state) this.notify(id, 'state', state);
    }));
  }

  // Rider

  async quote({ from, to, luggage }) {
    const pickup = resolvePlace(from);
    const destination = resolvePlace(to);
    if (distance(pickup, destination) > RULES.maxTrip) throw new AppError(422, 'This trip is too long. The limit is 80 km. The listed places are in Bengaluru; anywhere else, choose the destination with “Use map”.');
    const route = await this.routeBetween(pickup, destination);
    if (route.distance < RULES.minTrip) throw new AppError(422, 'These places are too close together for a ride.');
    if (route.distance > RULES.maxTrip) throw new AppError(422, 'This trip is too long. The limit is 80 km. The listed places are in Bengaluru; anywhere else, choose the destination with “Use map”.');
    return { pickup, destination, luggage, route, fares: quoteFares(route, luggage) };
  }

  async request(rider, { from, to, luggage, vehicle, fare }) {
    const quote = await this.quote({ from, to, luggage });
    const price = quote.fares.find((entry) => entry.vehicle === vehicle);
    if (price.fare === null) throw new AppError(422, price.reason);
    if (price.fare !== fare) throw new AppError(409, `The fare changed to ₹${price.fare}. Check it and ask again.`);

    const ride = {
      id: randomUUID(), riderId: rider.id, driverId: null, status: 'draft', vehicle,
      pickup: quote.pickup, destination: quote.destination, luggage: quote.luggage, fare, ...quote.route,
      approach: null, code: String(randomInt(100000, 1000000)), codeTries: 0,
      offeredTo: [], declinedBy: [], requestedAt: this.now(), endedAt: null, endedBy: null,
    };
    await this.store.createRide(ride);
    if (!(await this.store.lock(rider.id, ride.id))) {
      await this.store.deleteRide(ride.id);
      // The link may be left over from a ride that has ended.
      const account = await this.store.account(rider.id);
      if (account && !(await this.activeRide(account))) throw new AppError(409, 'Please try again.');
      throw new AppError(409, 'You already have a ride.');
    }
    const open = await this.store.transition(ride.id, { status: ['draft'] }, { status: 'requested' });
    await this.push(rider.id);
    await this.beforeOffer(open);
    await this.offer(open);
  }

  /** Offer the ride to the nearest free drivers with the right vehicle. */
  async offer(ride) {
    const seenAfter = this.now() - RULES.locationMaxAge;
    // Drivers who left or took another ride no longer hold a place.
    const waitingFor = await this.store.countFree(ride.offeredTo.filter((id) => !ride.declinedBy.includes(id)), seenAfter);
    const room = RULES.offersAtOnce - waitingFor;
    if (room <= 0) return;
    const near = await this.store.freeDriversNear({
      vehicle: ride.vehicle, point: ride.pickup, radius: RULES.searchRadius, seenAfter, except: ride.offeredTo, limit: room,
    });
    if (near.length === 0) return;
    const ids = near.map((driver) => driver.id);
    if (await this.store.addOffers(ride.id, ids)) await this.push(...ids);
  }

  async cancel(account) {
    const ride = await this.activeRide(account);
    if (!ride) throw new AppError(409, 'There is no ride to cancel.');
    const party = account.role === 'rider' ? { riderId: account.id } : { driverId: account.id };
    if (!(await this.end(ride, { status: ['requested', 'accepted', 'ongoing'], ...party }, 'cancelled', account.role))) {
      throw new AppError(409, 'This ride has already ended.');
    }
  }

  /** End a ride if it still matches. The roads driven are dropped, since they show where the driver was. */
  async end(ride, match, status, endedBy = null) {
    const ended = await this.store.transition(ride.id, match, { status, endedAt: this.now(), endedBy, path: null, approach: null });
    if (ended) await this.release(ended);
    return ended;
  }

  /** A finished ride frees both people and disappears from other drivers' offers. */
  async release(ride) {
    await this.store.unlock(ride.riderId, ride.id);
    if (ride.driverId) await this.store.unlock(ride.driverId, ride.id);
    await this.push(ride.riderId, ride.driverId, ...ride.offeredTo);
  }

  // Driver

  async setOnline(driver, online) {
    await this.store.updateAccount(driver.id, { online });
    await this.push(driver.id);
  }

  async moveDriver(driverId, { lat, lng }) {
    await this.store.updateAccount(driverId, { location: { lat, lng }, locationAt: this.now() });
    const driver = await this.store.account(driverId);
    const ride = driver && await this.activeRide(driver);
    const progress = ride?.driverId === driverId ? this.progress(ride, { lat, lng }) : { location: { lat, lng } };
    this.notify(driverId, 'moved', progress);
    if (ride?.driverId === driverId) this.notify(ride.riderId, 'moved', progress);
  }

  async accept(driver, rideId) {
    if (!driver.online) throw new AppError(409, 'Go online first.');
    if (!(await this.store.lock(driver.id, rideId))) throw new AppError(409, 'You already have a ride.');
    const ride = await this.store.transition(rideId, { status: ['requested'], offeredTo: driver.id }, { status: 'accepted', driverId: driver.id });
    if (!ride) {
      await this.store.unlock(driver.id, rideId);
      await this.push(driver.id);
      throw new AppError(409, 'This ride is no longer available.');
    }
    // Tell everyone now. The road to the pickup can take a moment.
    await this.push(ride.riderId, ...ride.offeredTo);
    const { location } = await this.store.account(driver.id);
    const approach = await this.routeBetween(location, ride.pickup).catch(() => null);
    if (approach && await this.store.transition(rideId, { status: ['accepted'], driverId: driver.id }, { approach })) {
      await this.push(ride.riderId, driver.id);
    }
  }

  async decline(driver, rideId) {
    const ride = await this.store.addDecline(rideId, driver.id);
    await this.push(driver.id);
    if (ride) await this.offer(ride);
  }

  async start(driver, code) {
    const ride = await this.currentFor(driver, 'accepted');
    if (!this.progress(ride, driver.location)?.arrived) throw new AppError(409, 'You are not at the pickup yet.');
    // Count the try before checking it, so parallel guesses cannot slip past the limit.
    const counted = await this.store.countCodeTry(ride.id, RULES.codeTries);
    if (!counted) throw new AppError(429, 'Too many wrong codes. This ride can only be cancelled.');
    if (counted.code !== code) throw new AppError(422, 'That code is wrong. Ask the rider for it.');
    if (!(await this.store.transition(ride.id, { status: ['accepted'], driverId: driver.id }, { status: 'ongoing' }))) {
      throw new AppError(409, 'This ride has changed.');
    }
    await this.push(ride.riderId, driver.id);
  }

  async finish(driver) {
    const ride = await this.currentFor(driver, 'ongoing');
    if (!this.progress(ride, driver.location)?.arrived) throw new AppError(409, 'You are not at the destination yet.');
    if (!(await this.end(ride, { status: ['ongoing'], driverId: driver.id }, 'completed', 'driver'))) throw new AppError(409, 'This ride has changed.');
  }

  async currentFor(driver, status) {
    const ride = await this.activeRide(driver);
    if (ride?.driverId !== driver.id || ride.status !== status) throw new AppError(409, 'You have no ride at this stage.');
    return ride;
  }

  /** Run every few seconds: end unanswered requests and lost rides, and offer the rest to drivers who have come near. */
  async tick() {
    for (const ride of await this.store.openRides()) {
      if (ride.driverId) {
        const driver = await this.store.account(ride.driverId);
        if (this.now() - driver.locationAt >= RULES.lostAfter) await this.end(ride, { status: ['accepted', 'ongoing'] }, 'cancelled', 'lost');
      } else if (this.now() - ride.requestedAt >= RULES.offerSeconds * 1000) {
        await this.end(ride, { status: ['draft', 'requested'] }, 'expired');
      } else if (ride.status === 'requested') {
        await this.offer(ride);
      }
    }
  }
}
