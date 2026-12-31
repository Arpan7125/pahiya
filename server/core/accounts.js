import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { AppError } from './errors.js';

const derive = promisify(scrypt);
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

async function hashPassword(password) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(password, salt, 32)).toString('hex')}`;
}

async function passwordMatches(password, stored) {
  const [salt, hash] = stored.split(':').map((part) => Buffer.from(part, 'hex'));
  return timingSafeEqual(await derive(password, salt, 32), hash);
}

// Compared against when the email is unknown, so both cases take equally long.
const NOBODY = hashPassword(randomUUID());

export function newAccount({ role, name, email = null, passwordHash = null, vehicle = null }) {
  return {
    id: randomUUID(), role, name, email, passwordHash, vehicle,
    activeRide: null, online: false, location: null, locationAt: 0, createdAt: Date.now(),
  };
}

/** Only a hash of the token is stored, so a leaked database gives nobody a session. */
export async function openSession(store, accountId) {
  const token = randomBytes(32).toString('hex');
  await store.createSession(sha256(token), accountId, Date.now() + SESSION_MS);
  return token;
}

export const accountForToken = (store, token) => store.sessionAccount(sha256(token), Date.now());
export const closeSession = (store, token) => store.deleteSession(sha256(token));

export async function register(store, { role, name, email, password, vehicle }) {
  const account = newAccount({ role, name, email, vehicle, passwordHash: await hashPassword(password) });
  if (!(await store.createAccount(account))) throw new AppError(409, 'This email already has an account.');
  return openSession(store, account.id);
}

export async function signIn(store, { email, password }) {
  const account = await store.accountByEmail(email);
  const matches = await passwordMatches(password, account?.passwordHash ?? await NOBODY);
  if (!account || !matches) throw new AppError(401, 'The email or password is wrong.');
  return openSession(store, account.id);
}
