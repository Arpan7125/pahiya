import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWorld } from '../server/demo/world.js';
import { Visitors } from '../server/demo/visitors.js';
import { straightRoute, TRIP } from './helpers.js';

test('one address cannot push out the others, and a dropped visitor is told', async () => {
  const dropped = [];
  const visitors = new Visitors({ routeBetween: straightRoute, notify: () => {}, onDrop: (token) => dropped.push(token), max: 4, maxEach: 2 });
  const other = await visitors.start('rider', 'b');
  const mine = [];
  for (let i = 0; i < 5; i += 1) mine.push(await visitors.start('rider', 'a'));
  assert.deepEqual(dropped, mine.slice(0, 3));
  assert.ok(await visitors.find(other));
});

test('a slow route in one world does not hold up the rest', async () => {
  const visitors = new Visitors({ routeBetween: straightRoute, notify: () => {} });
  await visitors.start('rider', 'a');
  await visitors.start('rider', 'b');
  const [slow, quick] = [...visitors.worlds.values()];
  slow.step = () => new Promise(() => {});
  let steps = 0;
  quick.step = async () => { steps += 1; };
  await visitors.tick();
  await visitors.tick();
  assert.equal(steps, 2);
});

async function start(role) {
  const clock = { now: 1_000_000 };
  const sent = [];
  const world = await createWorld({ role, routeBetween: straightRoute, notify: (id, event, data) => sent.push({ event, data }), now: () => clock.now });
  return {
    world, sent,
    state: () => world.service.state(world.visitorId),
    async run(until, seconds = 200) {
      for (let i = 0; i < seconds; i += 1) {
        clock.now += 1000;
        await world.step();
        const state = await world.service.state(world.visitorId);
        if (until(state)) return state;
      }
      throw new Error('the demo never got there');
    },
  };
}

test('rider demo: a simulated driver comes, starts and finishes the ride', async () => {
  const { world, run, sent } = await start('rider');
  const { fares } = await world.service.quote(TRIP);
  await world.service.request(await world.visitor(), { ...TRIP, vehicle: 'car', fare: fares.find((f) => f.vehicle === 'car').fare });
  assert.equal((await run((s) => s.ride?.status === 'accepted')).ride.driver.vehicle.type, 'car');
  await run((s) => s.ride?.status === 'ongoing');
  assert.equal((await run((s) => !s.ride)).lastRide.status, 'completed');
  assert.ok(sent.filter((m) => m.event === 'moved').length > 20);
});

test('driver demo: a rider asks, reads out the code, and the visitor is paid', async () => {
  const { world, run } = await start('driver');
  await world.service.setOnline(await world.visitor(), true);
  const { offers } = await run((s) => s.offers.length > 0);
  await world.service.accept(await world.visitor(), offers[0].id);
  const { note } = await run((s) => s.note);
  await world.service.start(await world.visitor(), note.match(/\d{6}/)[0]);
  await run((s) => s.ride.progress.arrived);
  await world.service.finish(await world.visitor());
  assert.equal((await world.service.state(world.visitorId)).totals.rides, 1);
  await run((s) => s.offers.length > 0);
});

test('driver demo: after a decline another rider asks', async () => {
  const { world, run } = await start('driver');
  await world.service.setOnline(await world.visitor(), true);
  const first = await run((s) => s.offers.length > 0);
  await world.service.decline(await world.visitor(), first.offers[0].id);
  const second = await run((s) => s.offers.length > 0);
  assert.notEqual(second.offers[0].id, first.offers[0].id);
});
