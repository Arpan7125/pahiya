import { distance } from '../core/geo.js';
import { FINISHED } from '../core/rides.js';

/** Everything in memory, for the demo and the tests. Same behaviour as MongoStore. */
export class MemoryStore {
  constructor({ maxRides = Infinity } = {}) {
    this.maxRides = maxRides;
    this.accounts = new Map();
    this.sessions = new Map();
    this.rides = new Map(); // oldest first
  }

  async createAccount(account) {
    if (account.email && await this.accountByEmail(account.email)) return false;
    this.accounts.set(account.id, structuredClone(account));
    return true;
  }
  async account(id) { return structuredClone(this.accounts.get(id) ?? null); }
  async accountByEmail(email) { return structuredClone([...this.accounts.values()].find((a) => a.email === email) ?? null); }
  async updateAccount(id, patch) {
    const account = this.accounts.get(id);
    if (account) Object.assign(account, structuredClone(patch));
  }

  /** Link a person to a ride if they have none. False when they do. */
  async lock(id, rideId) {
    const account = this.accounts.get(id);
    if (!account || account.activeRide) return false;
    account.activeRide = rideId;
    return true;
  }
  async unlock(id, rideId) {
    const account = this.accounts.get(id);
    if (account?.activeRide === rideId) account.activeRide = null;
  }

  async createSession(hash, accountId, expiresAt) { this.sessions.set(hash, { accountId, expiresAt }); }
  async sessionAccount(hash, now) {
    const session = this.sessions.get(hash);
    return session && session.expiresAt > now ? this.account(session.accountId) : null;
  }
  async deleteSession(hash) { this.sessions.delete(hash); }

  async freeDriversNear({ vehicle, point, radius, seenAfter, except, limit }) {
    return structuredClone([...this.accounts.values()]
      .filter((a) => a.role === 'driver' && a.online && !a.activeRide && a.vehicle.type === vehicle && a.location && a.locationAt >= seenAfter && !except.includes(a.id))
      .map((a) => ({ a, away: distance(a.location, point) }))
      .filter(({ away }) => away <= radius)
      .sort((x, y) => x.away - y.away)
      .slice(0, limit)
      .map(({ a }) => a));
  }

  async createRide(ride) {
    this.rides.set(ride.id, structuredClone(ride));
    for (const [id, old] of this.rides) {
      if (this.rides.size <= this.maxRides) break;
      if (FINISHED.includes(old.status)) this.rides.delete(id);
    }
  }
  async deleteRide(id) { this.rides.delete(id); }
  async ride(id) { return structuredClone(this.rides.get(id) ?? null); }

  /** Change the ride only if it still matches. Returns the new ride, or null. */
  async transition(id, { status, offeredTo, ...same }, patch) {
    const ride = this.rides.get(id);
    if (!ride || !status.includes(ride.status)) return null;
    if (offeredTo && (!ride.offeredTo.includes(offeredTo) || ride.declinedBy.includes(offeredTo))) return null;
    if (Object.entries(same).some(([key, value]) => ride[key] !== value)) return null;
    Object.assign(ride, structuredClone(patch));
    return structuredClone(ride);
  }
  async addOffers(id, driverIds) {
    const ride = this.rides.get(id);
    if (ride?.status !== 'requested') return null;
    ride.offeredTo = [...new Set([...ride.offeredTo, ...driverIds])];
    return structuredClone(ride);
  }
  async addDecline(id, driverId) {
    const ride = this.rides.get(id);
    if (ride?.status !== 'requested' || !ride.offeredTo.includes(driverId)) return null;
    ride.declinedBy = [...new Set([...ride.declinedBy, driverId])];
    return structuredClone(ride);
  }
  async countCodeTry(id, max) {
    const ride = this.rides.get(id);
    if (ride?.status !== 'accepted' || ride.codeTries >= max) return null;
    ride.codeTries += 1;
    return structuredClone(ride);
  }

  async requestedRides() { return structuredClone([...this.rides.values()].filter((r) => r.status === 'requested')); }
  async offersFor(driverId) {
    return (await this.requestedRides()).filter((r) => r.offeredTo.includes(driverId) && !r.declinedBy.includes(driverId));
  }
  async lastFinished(accountId) {
    const mine = [...this.rides.values()].filter((r) => FINISHED.includes(r.status) && (r.riderId === accountId || r.driverId === accountId));
    return structuredClone(mine.sort((a, b) => b.endedAt - a.endedAt)[0] ?? null);
  }
  async totals(driverId) {
    const done = [...this.rides.values()].filter((r) => r.driverId === driverId && r.status === 'completed');
    return { rides: done.length, earned: done.reduce((sum, r) => sum + r.fare, 0) };
  }
}
