// Anything involving the player's toys or hand.
import { chase } from './chase.js';
import { petted } from './petted.js';
import { treat } from './treat.js';
import { come } from './come.js';
import { protest } from './protest.js';
import { poke } from './poke.js';
import { catnip } from './catnip.js';

/** @type {import('../../brain.js').Behaviour[]} */
export const PLAY = [petted, protest, chase, treat, come, catnip, poke];
