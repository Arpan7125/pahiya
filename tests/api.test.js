import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { once } from 'node:events';
import { io } from 'socket.io-client';
import { createApp } from '../server/app.js';
import { MemoryStore } from '../server/store/memory.js';
import { CENTRE, straightRoute, TRIP } from './helpers.js';

const running = [];
async function run(options) {
  const app = createApp({ routeBetween: straightRoute, limits: { all: 1000, entry: 1000, routing: 1000 }, ...options });
  // Some systems hand out ports that fetch refuses to call. The highest of those is 10080.
  do {
    if (app.server.listening) await new Promise((done) => { app.server.close(done); });
    app.server.listen(0);
    await once(app.server, 'listening');
  } while (app.server.address().port <= 10080);
  const url = `http://127.0.0.1:${app.server.address().port}`;
  running.push(app);
  const call = async (path, { token, body, method = body ? 'POST' : 'GET', headers = {} } = {}) => {
    const response = await fetch(`${url}/api${path}`, {
      method, body: body && JSON.stringify(body), headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }), ...headers },
    });
    return { status: response.status, body: await response.json() };
  };
  return { url, call };
}
const sockets = [];
const connect = (url, token) => {
  const socket = io(url, { auth: { token }, transports: ['websocket'], reconnection: false });
  sockets.push(socket);
  return socket;
};
after(async () => {
  sockets.forEach((s) => s.close());
  await Promise.all(running.map((app) => app.close()));
});

const person = { name: 'Asha Nair', password: 'correct horse battery' };
const vehicle = { type: 'auto', model: 'Bajaj RE', plate: 'ka 01 a 1' };
let real;
let rider;
let driver;
before(async () => {
  real = await run({ store: new MemoryStore() });
  rider = (await real.call('/register', { body: { ...person, role: 'rider', email: 'Asha@Example.com' } })).body.token;
  driver = (await real.call('/register', { body: { ...person, role: 'driver', email: 'ravi@example.com', vehicle } })).body.token;
});

test('sign in: right password works, wrong password and unknown email look the same', async () => {
  assert.equal((await real.call('/sign-in', { body: { email: 'asha@example.com', password: person.password } })).status, 200);
  const wrong = await real.call('/sign-in', { body: { email: 'asha@example.com', password: 'nope' } });
  const unknown = await real.call('/sign-in', { body: { email: 'nobody@example.com', password: 'nope' } });
  assert.deepEqual([wrong.status, wrong.body], [unknown.status, unknown.body]);
  assert.equal((await real.call('/register', { body: { ...person, role: 'rider', email: 'ASHA@example.com' } })).status, 409);
});

test('no answer contains a password hash or email', async () => {
  const text = JSON.stringify((await real.call('/state', { token: rider })).body);
  assert.ok(!/passwordHash|example\.com/.test(text));
});

test('without a token there is nothing, and each role keeps to its own actions', async () => {
  assert.equal((await real.call('/state')).status, 401);
  assert.equal((await real.call('/state', { token: 'f'.repeat(64) })).status, 401);
  assert.equal((await real.call('/online', { token: rider, body: { online: true } })).status, 403);
  assert.equal((await real.call('/quote', { token: driver, body: TRIP })).status, 403);
  assert.equal((await real.call('/demo', { token: rider, body: { role: 'rider' } })).status, 404);
});

test('bad input gets 400, not a crash', async () => {
  for (const body of [{}, { ...TRIP, extra: 1 }, { ...TRIP, from: { lat: 999, lng: 0 } }, { ...TRIP, from: { placeId: 'nowhere' } }, { ...TRIP, from: { placeId: '' } }, { ...TRIP, luggage: { size: 'small' } }, { ...TRIP, luggage: { small: -1, medium: 0, large: 0 } }, { ...TRIP, luggage: { small: 10, medium: 0, large: 0 } }, { ...TRIP, luggage: { small: 0.5, medium: 0, large: 0 } }]) {
    assert.equal((await real.call('/quote', { token: rider, body })).status, 400);
  }
  const broken = await fetch(`${real.url}/api/quote`, { method: 'POST', body: '{', headers: { 'content-type': 'application/json' } });
  assert.equal(broken.status, 400);
  assert.equal((await real.call('/offers/%E0%A4%A/accept', { token: driver, method: 'POST' })).status, 400);
});

test('sockets need a token, and the driver position travels to the rider', async () => {
  const stranger = connect(real.url, 'f'.repeat(64));
  const [refused] = await once(stranger, 'connect_error');
  assert.equal(refused.message, 'unauthorized');

  const [riderSocket, driverSocket] = [connect(real.url, rider), connect(real.url, driver)];
  await Promise.all([once(riderSocket, 'state'), once(driverSocket, 'state')]);
  await real.call('/online', { token: driver, body: { online: true } });
  const here = once(driverSocket, 'moved');
  driverSocket.emit('location', CENTRE);
  await here;

  const { fares } = (await real.call('/quote', { token: rider, body: TRIP })).body;
  const asked = await real.call('/ride', { token: rider, body: { ...TRIP, vehicle: 'auto', fare: fares.find((f) => f.vehicle === 'auto').fare } });
  assert.equal(asked.body.ride.status, 'requested');
  const { offers } = (await real.call('/state', { token: driver })).body;
  assert.equal((await real.call(`/offers/${offers[0].id}/accept`, { token: driver, method: 'POST' })).body.ride.status, 'accepted');

  // A rider cannot pretend to be the driver.
  let faked = false;
  driverSocket.once('moved', () => { faked = true; });
  riderSocket.emit('location', { lat: 1, lng: 1 });
  await new Promise((resolve) => { setTimeout(resolve, 950); });
  assert.equal(faked, false);
  const moved = once(riderSocket, 'moved');
  driverSocket.emit('location', { lat: 12.976, lng: 77.61 });
  assert.deepEqual((await moved)[0].location, { lat: 12.976, lng: 77.61 });
});

test('signing out ends the session and its sockets', async () => {
  const { token } = (await real.call('/sign-in', { body: { email: 'asha@example.com', password: person.password } })).body;
  const socket = connect(real.url, token);
  await once(socket, 'state');
  const gone = once(socket, 'disconnect');
  await real.call('/sign-out', { token, method: 'POST' });
  await gone;
  assert.equal((await real.call('/state', { token })).status, 401);
});

test('demo: every visitor has a private world and accounts are closed', async () => {
  const demo = await run({});
  const tokens = await Promise.all([1, 2].map(async () => (await demo.call('/demo', { body: { role: 'rider' } })).body.token));
  const { fares } = (await demo.call('/quote', { token: tokens[0], body: TRIP })).body;
  await demo.call('/ride', { token: tokens[0], body: { ...TRIP, vehicle: 'auto', fare: fares.find((f) => f.vehicle === 'auto').fare } });
  assert.equal((await demo.call('/state', { token: tokens[0] })).body.ride.status, 'requested');
  assert.equal((await demo.call('/state', { token: tokens[1] })).body.ride, null);
  assert.equal((await demo.call('/register', { token: tokens[0], body: { ...person, role: 'rider', email: 'a@example.com' } })).status, 404);
});

test('sockets are limited per visitor and per address', async () => {
  const demo = await run({ limits: { sockets: 7 } });
  const { token } = (await demo.call('/demo', { body: { role: 'rider' } })).body;
  for (let i = 0; i < 5; i += 1) await once(connect(demo.url, token), 'state');
  assert.equal((await once(connect(demo.url, token), 'connect_error'))[0].message, 'too many tabs');
  const other = (await demo.call('/demo', { body: { role: 'rider' } })).body.token;
  await once(connect(demo.url, other), 'state');
  await once(connect(demo.url, other), 'connect_error');
});

test('starting demos is limited per address', async () => {
  const demo = await run({ limits: { entry: 2 } });
  const codes = [];
  for (let i = 0; i < 3; i += 1) codes.push((await demo.call('/demo', { body: { role: 'rider' } })).status);
  assert.deepEqual(codes, [201, 201, 429]);
});

test('the map tiles are told which site asks for them', async () => {
  const demo = await run({});
  const headers = (await fetch(`${demo.url}/health`)).headers;
  assert.equal(headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
});
