import { MongoClient } from 'mongodb';
import { FINISHED } from '../core/rides.js';

const NO_ID = { projection: { _id: 0, point: 0 } };
const AFTER = { returnDocument: 'after', ...NO_ID };

/** Every check and change is one MongoDB operation, so it also holds with several servers. */
export class MongoStore {
  static async connect(uri) {
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
    await client.connect();
    const store = new MongoStore(client);
    await Promise.all([
      store.accounts.createIndex({ id: 1 }, { unique: true }),
      store.accounts.createIndex({ email: 1 }, { unique: true, partialFilterExpression: { email: { $type: 'string' } } }),
      store.accounts.createIndex({ point: '2dsphere' }),
      store.sessions.createIndex({ hash: 1 }, { unique: true }),
      store.sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      store.rides.createIndex({ id: 1 }, { unique: true }),
      store.rides.createIndex({ status: 1, offeredTo: 1 }),
      store.rides.createIndex({ riderId: 1, endedAt: -1 }),
      store.rides.createIndex({ driverId: 1, endedAt: -1 }),
    ]);
    return store;
  }

  constructor(client) {
    this.client = client;
    const db = client.db();
    this.accounts = db.collection('pahiya_accounts');
    this.sessions = db.collection('pahiya_sessions');
    this.rides = db.collection('pahiya_rides');
  }
  close() { return this.client.close(); }

  async createAccount(account) {
    try {
      await this.accounts.insertOne({ ...account });
      return true;
    } catch (error) {
      if (error.code === 11000) return false;
      throw error;
    }
  }
  account(id) { return this.accounts.findOne({ id }, NO_ID); }
  accountByEmail(email) { return this.accounts.findOne({ email }, NO_ID); }
  async updateAccount(id, patch) {
    // GeoJSON is longitude first.
    const point = patch.location && { point: { type: 'Point', coordinates: [patch.location.lng, patch.location.lat] } };
    await this.accounts.updateOne({ id }, { $set: { ...patch, ...point } });
  }
  async lock(id, rideId) {
    return (await this.accounts.updateOne({ id, activeRide: null }, { $set: { activeRide: rideId } })).modifiedCount === 1;
  }
  async unlock(id, rideId) { await this.accounts.updateOne({ id, activeRide: rideId }, { $set: { activeRide: null } }); }

  async createSession(hash, accountId, expiresAt) { await this.sessions.insertOne({ hash, accountId, expiresAt: new Date(expiresAt) }); }
  async sessionAccount(hash, now) {
    const session = await this.sessions.findOne({ hash, expiresAt: { $gt: new Date(now) } });
    return session ? this.account(session.accountId) : null;
  }
  async deleteSession(hash) { await this.sessions.deleteOne({ hash }); }

  freeDriversNear({ vehicle, point, radius, seenAfter, except, limit }) {
    return this.accounts.find({
      role: 'driver', online: true, activeRide: null, 'vehicle.type': vehicle, locationAt: { $gte: seenAfter }, id: { $nin: except },
      point: { $nearSphere: { $geometry: { type: 'Point', coordinates: [point.lng, point.lat] }, $maxDistance: radius } },
    }, NO_ID).limit(limit).toArray();
  }

  countFree(ids, seenAfter) {
    return this.accounts.countDocuments({ id: { $in: ids }, online: true, activeRide: null, locationAt: { $gte: seenAfter } });
  }

  async createRide(ride) { await this.rides.insertOne({ ...ride }); }
  async deleteRide(id) { await this.rides.deleteOne({ id }); }
  ride(id) { return this.rides.findOne({ id }, NO_ID); }
  transition(id, { status, offeredTo, ...same }, patch) {
    const offered = offeredTo && { offeredTo, declinedBy: { $ne: offeredTo } };
    return this.rides.findOneAndUpdate({ id, status: { $in: status }, ...offered, ...same }, { $set: patch }, AFTER);
  }
  addOffers(id, driverIds) {
    return this.rides.findOneAndUpdate({ id, status: 'requested' }, { $addToSet: { offeredTo: { $each: driverIds } } }, AFTER);
  }
  addDecline(id, driverId) {
    return this.rides.findOneAndUpdate({ id, status: 'requested', offeredTo: driverId }, { $addToSet: { declinedBy: driverId } }, AFTER);
  }
  countCodeTry(id, max) {
    return this.rides.findOneAndUpdate({ id, status: 'accepted', codeTries: { $lt: max } }, { $inc: { codeTries: 1 } }, AFTER);
  }

  openRides() { return this.rides.find({ status: { $in: ['draft', 'requested', 'accepted', 'ongoing'] } }, NO_ID).toArray(); }
  offersFor(driverId) { return this.rides.find({ status: 'requested', offeredTo: driverId, declinedBy: { $ne: driverId } }, NO_ID).toArray(); }
  lastFinished(accountId) {
    return this.rides.findOne({ status: { $in: FINISHED }, $or: [{ riderId: accountId }, { driverId: accountId }] }, { ...NO_ID, sort: { endedAt: -1 } });
  }
  async totals(driverId) {
    const [sum] = await this.rides.aggregate([
      { $match: { driverId, status: 'completed' } },
      { $group: { _id: null, rides: { $sum: 1 }, earned: { $sum: '$fare' } } },
    ]).toArray();
    return { rides: sum?.rides ?? 0, earned: sum?.earned ?? 0 };
  }
}
