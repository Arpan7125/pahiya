import { randomBytes } from 'node:crypto';
import { createWorld } from './world.js';

/** Private demo data per visitor, dropped after half an hour without use. */
export class Visitors {
  constructor({ routeBetween, notify, max = 200, idleMs = 30 * 60 * 1000 }) {
    Object.assign(this, { routeBetween, notify, max, idleMs });
    this.worlds = new Map(); // least recently used first
  }

  async start(role) {
    const world = await createWorld({ role, routeBetween: this.routeBetween, notify: this.notify });
    const token = randomBytes(32).toString('hex');
    this.worlds.set(token, world);
    world.usedAt = Date.now();
    if (this.worlds.size > this.max) this.worlds.delete(this.worlds.keys().next().value);
    return token;
  }

  async find(token) {
    const world = this.worlds.get(token);
    if (!world) return null;
    world.usedAt = Date.now();
    this.worlds.delete(token);
    this.worlds.set(token, world);
    return { service: world.service, account: await world.visitor() };
  }

  async end(token) { this.worlds.delete(token); }

  async tick() {
    await Promise.all([...this.worlds].map(async ([token, world]) => {
      if (Date.now() - world.usedAt > this.idleMs) this.worlds.delete(token);
      else await world.step().catch((error) => console.warn('Demo step:', error.message));
    }));
  }
}
