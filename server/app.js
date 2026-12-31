import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import proxyAddress from 'proxy-addr';
import { Server } from 'socket.io';
import { AppError } from './core/errors.js';
import { VEHICLES } from './core/fare.js';
import { PLACES } from './core/places.js';
import { RideService } from './core/rides.js';
import * as accounts from './core/accounts.js';
import { Visitors } from './demo/visitors.js';
import * as schemas from './schemas.js';

const SOCKETS_EACH = 5;
const WEB = fileURLToPath(new URL('../web/dist', import.meta.url));

/** Sign-in against the database. The demo swaps in Visitors, which has the same find, end and tick. */
function realPeople(store, service) {
  return {
    async find(token) {
      const account = await accounts.accountForToken(store, token);
      return account && { service, account };
    },
    end: (token) => accounts.closeSession(store, token),
    tick: () => service.tick(),
  };
}

/** At most this many new connections a minute from one address. */
function connectionLimit(max) {
  const counts = new Map();
  setInterval(() => counts.clear(), 60_000).unref();
  return (address) => {
    counts.set(address, (counts.get(address) ?? 0) + 1);
    return counts.get(address) <= max;
  };
}

export function createApp({ store = null, routeBetween, trustProxyHops = 0, limits = {} }) {
  const demo = !store;
  const app = express();
  const server = createServer(app);
  const mayConnect = connectionLimit(limits.sockets ?? 60);
  const io = new Server(server, {
    serveClient: false,
    maxHttpBufferSize: 10_000,
    allowRequest: (req, done) => done(null, mayConnect(proxyAddress(req, app.get('trust proxy fn')))),
  });
  const hangUp = (token) => io.in(`token ${token}`).disconnectSockets(true);
  const notify = (accountId, event, data) => io.to(accountId).emit(event, data);
  const people = demo ? new Visitors({ routeBetween, notify, onDrop: hangUp }) : realPeople(store, new RideService({ store, routeBetween, notify }));

  app.set('trust proxy', trustProxyHops);
  app.disable('x-powered-by');
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'https://tile.openstreetmap.org'],
        styleSrc: ["'self'", "'unsafe-inline'"], // Leaflet positions the map with inline styles
        fontSrc: ["'self'"],
        upgradeInsecureRequests: null,
      },
    },
    // OpenStreetMap's tile servers refuse requests that hide where they come from.
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  }));

  const limit = (perWindow, windowMs, message) => rateLimit({
    limit: perWindow, windowMs, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: message },
  });
  const api = express.Router();
  api.use(limit(limits.all ?? 300, 60_000, 'Too many requests. Wait a minute.'));
  api.use(express.json({ limit: '10kb' }));
  const entry = limit(limits.entry ?? 20, 15 * 60_000, 'Too many tries. Wait 15 minutes.');
  const routing = limit(limits.routing ?? 30, 60_000, 'Too many fare checks. Wait a minute.');

  const body = (schema) => (req, res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const [issue] = result.error.issues;
      throw new AppError(400, `${issue.path.join('.') || 'Request'}: ${issue.message}`);
    }
    req.input = result.data;
    next();
  };

  // Open to everyone

  api.get('/config', (req, res) => res.json({ demo, places: PLACES, vehicles: VEHICLES }));
  if (demo) {
    api.post('/demo', entry, body(schemas.role), async (req, res) => res.status(201).json({ token: await people.start(req.input.role, req.ip) }));
  } else {
    api.post('/register', entry, body(schemas.register), async (req, res) => res.status(201).json({ token: await accounts.register(store, req.input) }));
    api.post('/sign-in', entry, body(schemas.signIn), async (req, res) => res.json({ token: await accounts.signIn(store, req.input) }));
  }

  // Signed in

  api.use(async (req, res, next) => {
    const [, token] = /^Bearer ([0-9a-f]{64})$/.exec(req.get('authorization') ?? '') ?? [];
    const found = token && await people.find(token);
    if (!found) throw new AppError(401, 'Please sign in again.');
    Object.assign(req, found, { token });
    next();
  });
  const only = (role) => (req, res, next) => {
    if (req.account.role !== role) throw new AppError(403, `Only a ${role} can do this.`);
    next();
  };
  /** Run an action, then answer with the person's fresh state. */
  const act = (action) => async (req, res) => {
    await action(req);
    res.json(await req.service.state(req.account.id));
  };

  api.get('/state', act(async () => {}));
  api.post('/sign-out', async (req, res) => {
    // A driver who leaves must not keep getting offers.
    if (req.account.role === 'driver') await req.service.setOnline(req.account, false);
    await people.end(req.token);
    hangUp(req.token);
    res.json({ ok: true });
  });
  api.post('/quote', only('rider'), routing, body(schemas.quote), async (req, res) => res.json(await req.service.quote(req.input)));
  api.post('/ride', only('rider'), routing, body(schemas.rideRequest), act((req) => req.service.request(req.account, req.input)));
  api.post('/ride/cancel', act((req) => req.service.cancel(req.account)));
  api.post('/online', only('driver'), body(schemas.online), act((req) => req.service.setOnline(req.account, req.input.online)));
  api.post('/offers/:id/accept', only('driver'), act((req) => req.service.accept(req.account, req.params.id)));
  api.post('/offers/:id/decline', only('driver'), act((req) => req.service.decline(req.account, req.params.id)));
  api.post('/ride/start', only('driver'), body(schemas.startCode), act((req) => req.service.start(req.account, req.input.code)));
  api.post('/ride/finish', only('driver'), act((req) => req.service.finish(req.account)));
  api.use(() => { throw new AppError(404, 'Not found'); });

  app.get('/health', (req, res) => res.json({ ok: true, demo }));
  app.use('/api', api);
  app.use(express.static(WEB));
  app.use((req, res) => res.status(404).json({ error: 'Not found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    const status = error.status >= 400 && error.status < 500 ? error.status : 500;
    if (status === 500) console.error(error);
    res.status(status).json({ error: error instanceof AppError ? error.message : status === 500 ? 'Something went wrong on our side.' : 'The request could not be read.' });
  });

  // Live updates

  io.use(async (socket, next) => {
    const { token } = socket.handshake.auth;
    const found = typeof token === 'string' && await people.find(token).catch(() => null);
    if (!found) return next(new Error('unauthorized'));
    if ((io.sockets.adapter.rooms.get(`token ${token}`)?.size ?? 0) >= SOCKETS_EACH) return next(new Error('too many tabs'));
    // Who this is comes from the token, never from what the client says later.
    Object.assign(socket.data, { token, accountId: found.account.id, role: found.account.role });
    return next();
  });
  io.on('connection', async (socket) => {
    const { token, accountId, role } = socket.data;
    socket.join([accountId, `token ${token}`]);
    let lastMove = 0;
    socket.on('location', async (data) => {
      const location = schemas.point.safeParse(data);
      if (demo || role !== 'driver' || !location.success || Date.now() - lastMove < 900) return;
      lastMove = Date.now();
      try {
        const found = await people.find(token);
        if (found) await found.service.moveDriver(accountId, location.data);
        else socket.disconnect(true);
      } catch (error) {
        console.error(error);
      }
    });
    try {
      const found = await people.find(token);
      if (found) socket.emit('state', await found.service.state(accountId));
    } catch (error) {
      console.error(error);
    }
  });

  let ticking = false;
  const timer = setInterval(async () => {
    if (ticking) return;
    ticking = true;
    await people.tick().catch((error) => console.error(error));
    ticking = false;
  }, demo ? 1000 : 3000);
  timer.unref();
  // A session can run out while its page is open.
  const sessions = demo ? null : setInterval(async () => {
    for (const token of new Set([...io.sockets.sockets.values()].map((socket) => socket.data.token))) {
      const found = await people.find(token).catch(() => true);
      if (!found) hangUp(token);
    }
  }, 5 * 60_000);
  sessions?.unref();

  async function close() {
    clearInterval(timer);
    clearInterval(sessions);
    await io.close();
  }
  return { app, server, close };
}
