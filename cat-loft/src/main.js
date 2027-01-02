// Entry point. All DOM is created in JavaScript inside the mount.
import { createGame } from './game.js';

/**
 * @param {{ mount?: HTMLElement, restored?: object|null }} [opts]
 */
export function boot({ mount = document.getElementById('app'), restored = null } = {}) {
  return createGame({ mount, restored });
}
