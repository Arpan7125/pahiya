import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RULES } from '../server/core/rides.js';
import { resolvePlace } from '../server/core/places.js';
import { setup, TRIP } from './helpers.js';

const status = (code) => (error) => error.status === code;

test('a whole ride: request, accept, drive, code, finish', async () => {
  const t = setup();
  const rider = await t.rider();
  const driver = await t.driver();
  const ride = await t.request(rider);
  assert.equal((await t.service.state(driver.id)).offers[0].id, ride.id);

  await t.service.accept(await t.fresh(driver), ride.id);
  let seen = (await t.service.state(rider.id)).ride;
  assert.equal(seen.status, 'accepted');
  assert.equal(seen.driver.vehicle.plate, 'KA 01');

  await t.service.moveDriver(driver.id, resolvePlace(TRIP.from));
  await t.service.start(await t.fresh(driver), seen.code);
  await t.service.moveDriver(driver.id, resolvePlace(TRIP.to));
  await t.service.finish(await t.fresh(driver));

  seen = await t.service.state(rider.id);
  assert.equal(seen.ride, null);
  assert.equal(seen.lastRide.status, 'completed');
  const after = await t.service.state(driver.id);
  assert.deepEqual(after.totals, { rides: 1, earned: ride.fare });
  assert.equal(after.ride, null);
});

test('offers go to the nearest free drivers with the right vehicle, inside the radius', async () => {
  const t = setup();
  const rider = await t.rider();
  const far = await t.driver(3000);
  const near = await t.driver(400);
  const outside = await t.driver(RULES.searchRadius + 500);
  const car = await t.driver(100, 'car');
  const offline = await t.driver(100);
  await t.store.updateAccount(offline.id, { online: false });
  const ride = await t.request(rider);
  assert.deepEqual(ride.offeredTo, [near.id, far.id]);
  for (const id of [outside.id, car.id, offline.id]) assert.ok(!ride.offeredTo.includes(id));
});

test('a driver whose position is old gets no offers', async () => {
  const t = setup();
  const rider = await t.rider();
  await t.driver();
  t.clock.now += RULES.locationMaxAge + 1;
  assert.deepEqual((await t.request(rider)).offeredTo, []);
});

test('a driver who comes near later is offered the waiting ride', async () => {
  const t = setup();
  const ride = await t.request(await t.rider());
  const driver = await t.driver();
  await t.service.tick();
  assert.deepEqual((await t.store.ride(ride.id)).offeredTo, [driver.id]);
});

test('when a driver declines, the next nearest is asked', async () => {
  const t = setup();
  const rider = await t.rider();
  const drivers = [];
  for (let i = 0; i <= RULES.offersAtOnce; i += 1) drivers.push(await t.driver(300 + i * 100));
  const ride = await t.request(rider);
  assert.ok(!ride.offeredTo.includes(drivers.at(-1).id));
  await t.service.decline(await t.fresh(drivers[0]), ride.id);
  assert.ok((await t.store.ride(ride.id)).offeredTo.includes(drivers.at(-1).id));
  await assert.rejects(t.service.accept(await t.fresh(drivers[0]), ride.id), status(409));
  assert.equal((await t.fresh(drivers[0])).activeRide, null);
});

test('two drivers accept at once: one gets the ride, the other stays free', async () => {
  const t = setup();
  const [a, b] = [await t.driver(300), await t.driver(400)];
  const ride = await t.request(await t.rider());
  const results = await Promise.allSettled([a, b].map(async (d) => t.service.accept(await t.fresh(d), ride.id)));
  assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
  const { driverId } = await t.store.ride(ride.id);
  for (const d of [a, b]) assert.equal((await t.fresh(d)).activeRide, d.id === driverId ? ride.id : null);
});

test('one driver cannot take two rides, and one rider cannot ask twice', async () => {
  const t = setup();
  const driver = await t.driver();
  const rider = await t.rider();
  const first = await t.request(rider);
  const second = await t.request(await t.rider('Imran Ali'));
  await assert.rejects(t.request(rider), status(409));
  const results = await Promise.allSettled([first, second].map(async (r) => t.service.accept(await t.fresh(driver), r.id)));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
});

test('a driver who was not offered the ride cannot take it', async () => {
  const t = setup();
  const ride = await t.request(await t.rider());
  const driver = await t.driver();
  await assert.rejects(t.service.accept(driver, ride.id), status(409));
  const online = await t.fresh(driver);
  await assert.rejects(t.service.accept(online, ride.id), status(409));
});

test('only the rider sees the start code', async () => {
  const t = setup();
  const [rider, driver] = [await t.rider(), await t.driver()];
  const ride = await t.request(rider);
  await t.service.accept(await t.fresh(driver), ride.id);
  assert.equal((await t.service.state(rider.id)).ride.code, ride.code);
  assert.ok(!JSON.stringify(await t.service.state(driver.id)).includes(ride.code));
  for (const { id, data } of t.sent) if (id === driver.id) assert.ok(!JSON.stringify(data).includes(ride.code));
});

test('starting needs the pickup and the right code, with five tries', async () => {
  const t = setup();
  const [rider, driver] = [await t.rider(), await t.driver(1500)];
  const ride = await t.request(rider);
  await t.service.accept(await t.fresh(driver), ride.id);
  await assert.rejects(t.service.start(await t.fresh(driver), ride.code), /not at the pickup/);
  await t.service.moveDriver(driver.id, resolvePlace(TRIP.from));
  const wrong = ride.code === '111111' ? '222222' : '111111';
  for (let i = 0; i < RULES.codeTries; i += 1) await assert.rejects(t.service.start(await t.fresh(driver), wrong), status(422));
  await assert.rejects(t.service.start(await t.fresh(driver), ride.code), status(429));
});

test('a ride cannot be finished away from the destination', async () => {
  const t = setup();
  const [rider, driver] = [await t.rider(), await t.driver()];
  const ride = await t.request(rider);
  await t.service.accept(await t.fresh(driver), ride.id);
  await t.service.moveDriver(driver.id, resolvePlace(TRIP.from));
  await t.service.start(await t.fresh(driver), ride.code);
  await assert.rejects(t.service.finish(await t.fresh(driver)), /not at the destination/);
});

test('nobody is stuck: either side can end a trip under way, and a lost driver ends it too', async () => {
  for (const how of ['rider', 'driver', 'lost']) {
    const t = setup();
    const people = { rider: await t.rider(), driver: await t.driver() };
    const ride = await t.request(people.rider);
    await t.service.accept(await t.fresh(people.driver), ride.id);
    await t.service.moveDriver(people.driver.id, resolvePlace(TRIP.from));
    await t.service.start(await t.fresh(people.driver), ride.code);
    if (how === 'lost') {
      t.clock.now += RULES.lostAfter;
      await t.service.tick();
    } else {
      await t.service.cancel(await t.fresh(people[how]));
    }
    for (const person of Object.values(people)) assert.equal((await t.fresh(person)).activeRide, null);
    const { lastRide } = await t.service.state(people.rider.id);
    assert.equal(lastRide.endedBy, how);
    assert.equal(lastRide.path, null);
    assert.equal(lastRide.approachPath, null);
    assert.deepEqual((await t.service.state(people.driver.id)).totals, { rides: 0, earned: 0 });
  }
});

test('drivers who went offline or got busy give their place to others', async () => {
  const t = setup();
  const first = [];
  for (let i = 0; i < RULES.offersAtOnce; i += 1) first.push(await t.driver(300 + i * 50));
  const ride = await t.request(await t.rider());
  const late = await t.driver(900);
  await t.service.tick();
  assert.ok(!(await t.store.ride(ride.id)).offeredTo.includes(late.id));
  await t.store.updateAccount(first[0].id, { online: false });
  await t.service.tick();
  assert.ok((await t.store.ride(ride.id)).offeredTo.includes(late.id));
});

test('a ride is never offered before its rider is linked to it', async () => {
  const t = setup();
  const [rider, driver] = [await t.rider(), await t.driver()];
  const lock = t.store.lock.bind(t.store);
  t.store.lock = async (id, rideId) => {
    await t.service.tick();
    assert.deepEqual((await t.service.state(driver.id)).offers, []);
    return lock(id, rideId);
  };
  await t.request(rider);
  assert.equal((await t.service.state(driver.id)).offers.length, 1);
});

test('the driver position reaches that rider and nobody else', async () => {
  const t = setup();
  const [rider, other, driver] = [await t.rider(), await t.rider('Imran Ali'), await t.driver(1500)];
  const ride = await t.request(rider);
  await t.request(other, 'car');
  await t.service.accept(await t.fresh(driver), ride.id);
  t.sent.length = 0;
  await t.service.moveDriver(driver.id, resolvePlace(TRIP.from));
  const moved = t.sent.filter((m) => m.event === 'moved');
  assert.deepEqual(moved.map((m) => m.id).sort(), [driver.id, rider.id].sort());
  assert.equal(moved[0].data.arrived, true);
  assert.equal(moved[0].data.metresLeft, 0);
});

test('either side can cancel before the trip starts, and both are free again', async () => {
  for (const side of ['rider', 'driver']) {
    const t = setup();
    const people = { rider: await t.rider(), driver: await t.driver() };
    const ride = await t.request(people.rider);
    await t.service.accept(await t.fresh(people.driver), ride.id);
    await t.service.cancel(await t.fresh(people[side]));
    for (const person of Object.values(people)) assert.equal((await t.fresh(person)).activeRide, null);
    assert.equal((await t.service.state(people.rider.id)).lastRide.endedBy, side);
  }
});

test('an unanswered request ends and frees the rider', async () => {
  const t = setup();
  const [rider, driver] = [await t.rider(), await t.driver()];
  const ride = await t.request(rider);
  t.clock.now += RULES.offerSeconds * 1000;
  await t.service.tick();
  assert.equal((await t.store.ride(ride.id)).status, 'expired');
  assert.equal((await t.fresh(rider)).activeRide, null);
  assert.deepEqual((await t.service.state(driver.id)).offers, []);
});

test('the server decides the fare', async () => {
  const t = setup();
  const rider = await t.rider();
  await assert.rejects(t.service.request(rider, { ...TRIP, vehicle: 'auto', fare: 1 }), status(409));
  assert.equal((await t.fresh(rider)).activeRide, null);
});

test('the bags are on the offer, and a vehicle they do not fit in is refused', async () => {
  const t = setup();
  const driver = await t.driver(300, 'carrier');
  const rider = await t.rider();
  const trip = { ...TRIP, luggage: { small: 1, medium: 0, large: 3 } };
  await assert.rejects(t.service.request(rider, { ...trip, vehicle: 'car', fare: 100 }), status(422));
  await t.request(rider, 'carrier', trip);
  const { offers } = await t.service.state(driver.id);
  assert.deepEqual(offers[0].luggage, trip.luggage);
});
