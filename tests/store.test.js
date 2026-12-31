import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { MongoClient } from 'mongodb';
import { MemoryStore } from '../server/store/memory.js';
import { MongoStore } from '../server/store/mongo.js';
import { resolvePlace } from '../server/core/places.js';
import { RULES } from '../server/core/rides.js';
import { newAccount } from '../server/core/accounts.js';
import { setup, TRIP } from './helpers.js';

const uri = process.env.TEST_MONGODB_URI;

/** The same checks run on both stores, so the demo behaves like the real thing. */
for (const kind of ['memory', 'mongo']) {
  const skip = kind === 'mongo' && !uri ? 'set TEST_MONGODB_URI to run' : false;
  let store;
  before(async () => {
    if (skip) return;
    if (kind === 'mongo') {
      const client = await new MongoClient(uri).connect();
      await client.db().dropDatabase();
      await client.close();
    }
    store = kind === 'mongo' ? await MongoStore.connect(uri) : new MemoryStore();
  });
  after(() => store?.close?.());

  test(`${kind}: a whole ride`, { skip }, async () => {
    const t = setup({ store });
    const [rider, far, near] = [await t.rider(), await t.driver(2000), await t.driver(500)];
    const outside = await t.driver(RULES.searchRadius + 300);
    const ride = await t.request(rider);
    assert.deepEqual(ride.offeredTo, [near.id, far.id]);
    assert.ok(!ride.offeredTo.includes(outside.id));
    const results = await Promise.allSettled([near, far].map(async (d) => t.service.accept(await t.fresh(d), ride.id)));
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    const driver = [near, far].find((d, i) => results[i].status === 'fulfilled');
    const loser = driver === near ? far : near;
    assert.equal((await t.fresh(loser)).activeRide, null);
    await t.service.moveDriver(driver.id, resolvePlace(TRIP.from));
    await assert.rejects(t.service.start(await t.fresh(driver), '000000'), /wrong/);
    await t.service.start(await t.fresh(driver), ride.code);
    await t.service.moveDriver(driver.id, resolvePlace(TRIP.to));
    await t.service.finish(await t.fresh(driver));
    assert.deepEqual((await t.service.state(driver.id)).totals, { rides: 1, earned: ride.fare });
    assert.equal((await t.service.state(rider.id)).lastRide.id, ride.id);
    for (const d of [near, far, outside]) await store.updateAccount(d.id, { online: false });
  });

  test(`${kind}: declining, code tries and locks hold under a rush`, { skip }, async () => {
    const t = setup({ store });
    const [rider, driver] = [await t.rider(), await t.driver()];
    const ride = await t.request(rider);
    const locks = await Promise.all(['a', 'b', 'c'].map((id) => store.lock(driver.id, id)));
    assert.equal(locks.filter(Boolean).length, 1);
    await store.updateAccount(driver.id, { activeRide: null });
    await t.service.accept(await t.fresh(driver), ride.id);
    const tries = await Promise.all(Array.from({ length: 12 }, () => store.countCodeTry(ride.id, RULES.codeTries)));
    assert.equal(tries.filter(Boolean).length, RULES.codeTries);
    assert.equal(await store.addDecline(ride.id, driver.id), null);
  });

  test(`${kind}: one account per email, and sessions end`, { skip }, async () => {
    const account = newAccount({ role: 'rider', name: 'Asha', email: 'asha@example.com' });
    assert.equal(await store.createAccount(account), true);
    assert.equal(await store.createAccount({ ...account, id: 'other' }), false);
    await store.createSession('h', account.id, 2000);
    assert.equal((await store.sessionAccount('h', 1000)).id, account.id);
    assert.equal(await store.sessionAccount('h', 3000), null);
    await store.deleteSession('h');
    assert.equal(await store.sessionAccount('h', 1000), null);
  });
}
