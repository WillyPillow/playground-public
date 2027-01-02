// Persistence that never throws: storage can be missing, full, or blocked (private windows, sandboxed frames).

const KEY = 'cat-loft:save';
export const SAVE_VERSION = 1;

function storage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** @returns {object|null} the saved state, or null when there is none or it cannot be read */
export function loadSave() {
  try {
    const raw = storage()?.getItem(KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || data.version !== SAVE_VERSION) return null;
    return data;
  } catch {
    return null;
  }
}

/** @returns {boolean} whether the write succeeded */
export function writeSave(data) {
  try {
    const s = storage();
    if (!s) return false;
    s.setItem(KEY, JSON.stringify({ ...data, version: SAVE_VERSION }));
    return true;
  } catch {
    return false;
  }
}

export function clearSave() {
  try {
    storage()?.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}
