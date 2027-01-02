// A tiny synchronous event emitter. The whole game talks through one shared instance (the "bus"),
// which is what lets the simulation, audio, particles and HUD stay ignorant of each other.
// The catalogue of event names and payloads lives in src/sim/types.js.

export class Emitter {
  constructor() {
    /** @type {Map<string, Set<Function>>} */
    this.listeners = new Map();
  }

  /**
   * Subscribes to an event. Use '*' to receive every event as (type, payload).
   * @returns {() => void} unsubscribe function
   */
  on(type, fn) {
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, (set = new Set()));
    set.add(fn);
    return () => set.delete(fn);
  }

  once(type, fn) {
    const off = this.on(type, (payload) => {
      off();
      fn(payload);
    });
    return off;
  }

  emit(type, payload) {
    const set = this.listeners.get(type);
    if (set) {
      for (const fn of [...set]) {
        try {
          fn(payload);
        } catch (err) {
          console.error(`[bus] listener for "${type}" threw`, err);
        }
      }
    }
    const any = this.listeners.get('*');
    if (any) {
      for (const fn of [...any]) {
        try {
          fn(type, payload);
        } catch (err) {
          console.error(`[bus] wildcard listener threw on "${type}"`, err);
        }
      }
    }
  }

  clear() {
    this.listeners.clear();
  }
}
