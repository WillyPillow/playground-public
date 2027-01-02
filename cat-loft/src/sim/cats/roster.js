// The first-run cast. Pure data: who the cats are, what they look like and how they tend to behave.
// Trait numbers are the archetypes of docs/design/cat-behaviour.md appendix B, mapped onto Personality
// (energetic -> energy, vocal -> chatty; `patient` is carried as an extra field; `social` is derived from the
// affinities in the same appendix).

import { makeGenome } from './coats.js';

/**
 * @typedef {Object} RosterEntry
 * @property {import('../types.js').CatGenome} genome
 * @property {import('../types.js').Personality & { patient: number }} personality
 * @property {'cuddlebug'|'gremlin'|'wallflower'|'hunter'|'loaf'|'diva'} archetype
 * @property {'mellow'|'hyper'|'possessive'|'immune'} catnip   how catnip takes it
 * @property {{ x: number, z: number, yaw: number, surface?: string, posture?: string }} start   where it is when the game begins
 */

/** @type {ReadonlyArray<RosterEntry>} */
export const DEFAULT_ROSTER = Object.freeze([
  {
    genome: makeGenome({ id: 'apricot', name: 'Apricot', seed: 101, coat: 'gingerTabby', size: 1.06, chonk: 0.75, fluff: 0.35, tailLength: 1, voice: { pitch: 0.9, rasp: 0.25 } }),
    personality: { playful: 0.5, energy: 0.45, bold: 0.85, cuddly: 0.95, mischief: 0.25, foodie: 0.9, chatty: 0.6, social: 0.8, patient: 0.85 },
    archetype: 'cuddlebug',
    catnip: 'mellow',
    start: { x: 0.15, z: 0.45, yaw: 0.75, posture: 'sit' },
  },
  {
    genome: makeGenome({ id: 'inkwell', name: 'Inkwell', seed: 202, coat: 'tuxedo', size: 1.0, chonk: 0.3, fluff: 0.2, tailLength: 1.08, legLength: 1.05, voice: { pitch: 1.05, rasp: 0.4 } }),
    personality: { playful: 0.85, energy: 0.8, bold: 0.9, cuddly: 0.45, mischief: 0.95, foodie: 0.7, chatty: 0.55, social: 0.6, patient: 0.35 },
    archetype: 'gremlin',
    catnip: 'possessive',
    start: { x: -1.0, z: -0.5, yaw: 1.2, posture: 'stand' },
  },
  {
    genome: makeGenome({ id: 'nimbus', name: 'Nimbus', seed: 303, coat: 'blueGrey', size: 0.84, chonk: 0.4, fluff: 0.9, earSize: 1.1, tailLength: 1.05, voice: { pitch: 1.3, rasp: 0.05 } }),
    personality: { playful: 0.6, energy: 0.55, bold: 0.1, cuddly: 0.7, mischief: 0.15, foodie: 0.45, chatty: 0.15, social: 0.3, patient: 0.55 },
    archetype: 'wallflower',
    catnip: 'hyper',
    start: { x: 1.0, z: 1.35, yaw: 0.7, surface: 'box.floor', posture: 'loaf' },
  },
]);
