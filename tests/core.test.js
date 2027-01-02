import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bagSize, quoteFares } from '../server/core/fare.js';
import { distance, offset, pointAlong, shareLeft, thin } from '../server/core/geo.js';
import { createRoutes } from '../server/core/routes.js';
import { readConfig } from '../server/config.js';
import { RULES } from '../server/core/rides.js';
import { CENTRE } from './helpers.js';

test('distances and offsets agree', () => {
  for (const bearing of [0, 90, 200]) assert.ok(Math.abs(distance(CENTRE, offset(CENTRE, 1000, bearing)) - 1000) < 5);
});

test('moving along a path and the share left are two views of one thing', () => {
  const path = [[12.97, 77.60], [12.98, 77.60], [12.98, 77.62]];
  for (const fraction of [0, 0.25, 0.5, 0.9, 1]) assert.ok(Math.abs(shareLeft(path, pointAlong(path, fraction)) - (1 - fraction)) < 0.01);
  assert.equal(shareLeft([[1, 1], [1, 1]], { lat: 1, lng: 1 }), 0);
});

test('thinning keeps both ends', () => {
  const path = Array.from({ length: 1000 }, (_, i) => [i / 1000, 0]);
  const short = thin(path, 50);
  assert.equal(short.length, 50);
  assert.deepEqual([short[0], short.at(-1)], [path[0], path.at(-1)]);
});

const TEN_KM = { distance: 10_000, duration: 1200 };
const faresFor = (small, medium, large) => Object.fromEntries(quoteFares(TEN_KM, { small, medium, large }).map((f) => [f.vehicle, f.fare]));

test('fares by hand: 10 km and 20 minutes', () => {
  assert.deepEqual(faresFor(0, 0, 0), { scooter: 120, bike: 130, auto: 170, car: 260, carrier: 310 });
});

test('every bag adds its fee', () => {
  assert.equal(faresFor(1, 2, 0).car, 260 + 2 * 20);
  assert.equal(faresFor(1, 1, 1).carrier, 310 + 20 + 50);
});

test('a vehicle is ruled out by one bag that is too big, or by too many bags', () => {
  const open = (...bags) => Object.entries(faresFor(...bags)).filter(([, fare]) => fare !== null).map(([name]) => name);
  assert.deepEqual(open(1, 0, 0), ['scooter', 'bike', 'auto', 'car', 'carrier']);
  assert.deepEqual(open(2, 0, 0), ['scooter', 'auto', 'car', 'carrier']);
  assert.deepEqual(open(0, 1, 0), ['scooter', 'auto', 'car', 'carrier']);
  assert.deepEqual(open(0, 2, 0), ['auto', 'car', 'carrier']);
  assert.deepEqual(open(0, 0, 1), ['car', 'carrier']);
  assert.deepEqual(open(1, 0, 2), ['carrier']);
  assert.deepEqual(open(0, 0, 5), []);
  const why = (...bags) => quoteFares(TEN_KM, { small: bags[0], medium: bags[1], large: bags[2] }).find((f) => f.vehicle === 'auto').reason;
  assert.equal(why(0, 0, 1), 'Too small for a large bag');
  assert.equal(why(5, 0, 0), 'Not enough room for all your bags');
});

test('a measured bag gets a size from both its length and its volume', () => {
  assert.equal(bagSize({ length: 50, width: 40, height: 20 }), 'small');
  assert.equal(bagSize({ length: 60, width: 10, height: 10 }), 'medium');
  assert.equal(bagSize({ length: 50, width: 50, height: 50 }), 'large');
  assert.throws(() => bagSize({ length: 130, width: 10, height: 10 }), /too big/);
});

const answer = (body) => async () => ({ status: 200, json: async () => body });
const good = { code: 'Ok', waypoints: [{ distance: 5 }, { distance: 5 }], routes: [{ distance: 5000.4, duration: 700, geometry: { coordinates: [[77.6, 12.9], [77.7, 12.8]] } }] };
const far = { lat: 12.8, lng: 77.7 };

test('a route is read from OSRM once, then remembered', async () => {
  let calls = 0;
  const route = createRoutes({ baseUrl: 'http://osrm', gapMs: 0, fetch: async (...args) => { calls += 1; return answer(good)(...args); } });
  const first = await route(CENTRE, far);
  assert.deepEqual(first, { distance: 5000, duration: 700, path: [[12.9, 77.6], [12.8, 77.7]], estimated: false });
  await route(CENTRE, far);
  assert.equal(calls, 1);
});

test('when OSRM is down the ride gets an estimate, marked as one', async () => {
  const route = createRoutes({ baseUrl: 'http://osrm', gapMs: 0, fetch: async () => { throw new Error('down'); } });
  const result = await route(CENTRE, far);
  assert.equal(result.estimated, true);
  assert.ok(result.distance > distance(CENTRE, far));
});

test('two people asking for the same route during a failure both get the estimate', async () => {
  const route = createRoutes({ baseUrl: 'http://osrm', gapMs: 0, fetch: async () => { throw new Error('down'); } });
  const both = await Promise.all([route(CENTRE, far), route(CENTRE, far)]);
  assert.deepEqual(both.map((r) => r.estimated), [true, true]);
});

test('places without a road are refused', async () => {
  const none = createRoutes({ baseUrl: 'http://osrm', gapMs: 0, fetch: answer({ code: 'NoRoute' }) });
  await assert.rejects(none(CENTRE, far), /No road/);
  const sea = createRoutes({ baseUrl: 'http://osrm', gapMs: 0, fetch: answer({ ...good, waypoints: [{ distance: RULES.arrivedWithin }, { distance: 1 }] }) });
  await assert.rejects(sea(CENTRE, far), /too far from a road/);
});

test('calls to OSRM are spaced out and never pile up', async () => {
  const times = [];
  const route = createRoutes({ baseUrl: 'http://osrm', gapMs: 200, maxWaiting: 3, fetch: async () => { times.push(Date.now()); return { status: 200, json: async () => good }; } });
  const results = await Promise.all([1, 2, 3, 4, 5].map((i) => route(CENTRE, { lat: 12.8 + i / 100, lng: 77.7 })));
  assert.equal(times.length, 3);
  assert.ok(times[1] - times[0] >= 150 && times[2] - times[1] >= 150);
  assert.equal(results.filter((r) => r.estimated).length, 2);
});

test('settings: a database is needed unless this is the demo', () => {
  assert.throws(() => readConfig({}), /MONGODB_URI/);
  assert.equal(readConfig({ DEMO_MODE: 'true' }).DEMO_MODE, true);
});
