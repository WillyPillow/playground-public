// Coat palettes. Pure data, shared by the simulation (which cat is which) and the view (how to paint it).
// See CoatDef in ../types.js for what each field means.

/** @type {Record<string, import('../types.js').CoatDef>} */
export const COATS = Object.freeze({
  gingerTabby: { pattern: 'tabby', base: '#e8944a', secondary: '#c2662a', tertiary: '#fff3e2', eye: '#7fae5c', nose: '#e58b8b', pads: '#f0a3a3' },
  tuxedo: { pattern: 'tuxedo', base: '#2c2a31', secondary: '#2c2a31', tertiary: '#faf6ef', eye: '#e3b341', nose: '#e59aa3', pads: '#e59aa3' },
  calico: { pattern: 'calico', base: '#fbf5ec', secondary: '#e08a3c', tertiary: '#3b3138', eye: '#8db86b', nose: '#efa0a0', pads: '#f0a8a8' },
  silverTabby: { pattern: 'tabby', base: '#a3a5ae', secondary: '#5d5f6a', tertiary: '#f3f1ee', eye: '#9bc76a', nose: '#c47d7d', pads: '#8d6e75' },
  colorpoint: { pattern: 'point', base: '#f2e6d3', secondary: '#5b4438', tertiary: '#f7efe2', eye: '#5aa9e6', nose: '#5b4438', pads: '#6b5246' },
  black: { pattern: 'solid', base: '#27242b', secondary: '#27242b', tertiary: '#27242b', eye: '#f0c24b', nose: '#2c2329', pads: '#463640' },
  white: { pattern: 'solid', base: '#faf7f2', secondary: '#faf7f2', tertiary: '#faf7f2', eye: '#6fb7e8', nose: '#f2a3ac', pads: '#f4b0b8' },
  tortie: { pattern: 'tortie', base: '#3a2d2b', secondary: '#c9772e', tertiary: '#e6b77e', eye: '#d9a441', nose: '#5c403b', pads: '#5c403b' },
  blueGrey: { pattern: 'solid', base: '#7d8797', secondary: '#7d8797', tertiary: '#7d8797', eye: '#86c27f', nose: '#646c7a', pads: '#646c7a' },
  creamBicolor: { pattern: 'bicolor', base: '#efcfa2', secondary: '#efcfa2', tertiary: '#fffaf2', eye: '#c98f3d', nose: '#eea0a0', pads: '#f0a8a8' },
  spotted: { pattern: 'spotted', base: '#dba767', secondary: '#6b4423', tertiary: '#f6e3c5', eye: '#b5c86a', nose: '#b5645a', pads: '#4a3028' },
});

export const COAT_NAMES = Object.freeze(Object.keys(COATS));

/**
 * Fills in a complete genome from partial fields.
 * @param {Partial<import('../types.js').CatGenome> & { coat?: string | import('../types.js').CoatDef }} [partial]
 * @returns {import('../types.js').CatGenome}
 */
export function makeGenome(partial = {}) {
  const coat = typeof partial.coat === 'string' ? COATS[partial.coat] : partial.coat;
  return {
    id: 'cat',
    name: 'Cat',
    seed: 1,
    size: 1,
    chonk: 0.4,
    fluff: 0.3,
    earSize: 1,
    tailLength: 1,
    legLength: 1,
    voice: { pitch: 1, rasp: 0.2 },
    ...partial,
    coat: coat ?? COATS.gingerTabby,
  };
}
