import { randomBytes } from 'node:crypto';
import { createWorld } from './world.js';

/** Private demo data per visitor, dropped after half an hour without use. */
export class Visitors {
  constructor({ routeBetween, notify, onDrop = () => {}, max = 60, maxEach = 8, idleMs = 30 * 60 * 1000 }) {
    Object.assign(this, { routeBetween, notify, onDrop, max, maxEach, idleMs });
    this.worlds = new Map(); // least recently used first
  }

  drop(token) {
    if (this.worlds.delete(token)) this.onDrop(token);
  }

  /** The address is kept only in memory, to stop one visitor from pushing out everyone else. */
  async start(role, address) {
    const world = await createWorld({ role, routeBetween: this.routeBetween, notify: this.notify });
    const token = randomBytes(32).toString('hex');
    Object.assign(world, { address, usedAt: Date.now() });
    this.worlds.set(token, world);
    const mine = [...this.worlds].filter(([, other]) => other.address === address);
    if (mine.length > this.maxEach) this.drop(mine[0][0]);
    if (this.worlds.size > this.max) this.drop(this.worlds.keys().next().value);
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

  async end(token) { this.drop(token); }

  /** Starts a step in every world without waiting, so one slow route cannot freeze the others. */
  async tick() {
    for (const [token, world] of this.worlds) {
      if (Date.now() - world.usedAt > this.idleMs) this.drop(token);
      else world.step().catch((error) => console.warn('Demo step:', error.message));
    }
  }
}
