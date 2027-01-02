// Every behaviour a cat can choose from. PLAY involves the player's toys or hand; LIFE is what a cat does on its own.
import { PLAY } from './play/index.js';
import { LIFE } from './life/index.js';

/** @type {import('../brain.js').Behaviour[]} */
export const BEHAVIOURS = [...PLAY, ...LIFE];
export { PLAY, LIFE };
