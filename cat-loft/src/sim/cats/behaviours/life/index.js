// What a cat does on its own.
import { idle } from './idle.js';
import { wander } from './wander.js';
import { sleep, wake, loaf } from './sleep.js';
import { groom, eat, drink, scratch } from './care.js';
import { perch, watch, box } from './places.js';
import { spook } from './shy.js';
import { visit, greet, askFood, gift, handNap } from './visit.js';
import { mischief, zoomies, social, soloPlay } from './antics.js';
import { opening } from './opening.js';

/** @type {import('../../brain.js').Behaviour[]} */
export const LIFE = [idle, wander, sleep, wake, loaf, groom, eat, drink, scratch, perch, watch, box, spook, visit, greet, askFood, gift, handNap, mischief, zoomies, social, soloPlay, opening];
