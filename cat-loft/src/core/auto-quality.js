// Automatic picture quality: step down a rung when frames run long, climb back when they run short.
// Pure logic (no DOM, no renderer) so it can be tested: the game supplies how to step and what rung it is on.
//
// A long frame does not always mean a slow GPU. Where the browser caps animation frames at 30 a second (phone
// low-power modes, throttled frames, battery savers) every frame is 33 ms whatever is drawn. So a step down is a
// trial: if two in a row did not shorten the frame time, quality is not what the time depends on, the steps are
// taken back and the ladder is left alone.

export const SLOW_MS = 21;
export const FAST_MS = 17.6;
/** seconds on the new rung before judging whether the step helped (the frame-time average needs to settle) */
export const JUDGE_AFTER = 2.5;
/** a step down "helped" when the frame time fell below this share of what it was */
export const HELPED = 0.9;

/**
 * @param {{ step: (dir: 1|-1) => boolean, level: () => number, restore: (level: number) => void }} host
 *   step(1) goes one rung down in quality (returns false when nothing changed), step(-1) one up
 */
export function createAutoQuality({ step, level, restore }) {
  let frameMs = 16.7;
  let slowFor = 0;
  let fastFor = 0;
  let fastNeeded = 6;
  let warmUp = 3;
  let sinceClimb = 100;
  let bestLevel = 0; // never climbs above this rung once it has proved too much
  let trial = null; // { from, beforeMs, t }: a step down waiting to be judged
  let futile = 0;
  let futileFrom = 0;
  let locked = false;

  return {
    get frameMs() {
      return frameMs;
    },
    /** true once stepping down has been shown not to matter: the ladder is left where it started */
    get locked() {
      return locked;
    },
    /** The quality setting changed: start judging afresh. */
    reset() {
      slowFor = fastFor = 0;
      bestLevel = 0;
      fastNeeded = 6;
      trial = null;
      futile = 0;
      locked = false;
    },
    /** Frames are not a fair sample for a while (shaders compiling, coming back from a hidden tab). */
    warm(seconds) {
      warmUp = seconds;
      trial = null;
    },
    /** One frame took `realDt` seconds. `auto` is whether the ladder may move. */
    sample(realDt, auto) {
      frameMs += (realDt * 1000 - frameMs) * 0.08;
      if (!auto) return;
      if (warmUp > 0) {
        warmUp -= realDt;
        return;
      }
      if (locked) return;
      sinceClimb += realDt;
      if (trial) {
        trial.t += realDt;
        if (trial.t < JUDGE_AFTER) return;
        const t = trial;
        trial = null;
        if (frameMs < t.beforeMs * HELPED) futile = 0;
        else {
          if (futile === 0) futileFrom = t.from;
          futile++;
          if (futile >= 2) {
            restore(futileFrom);
            locked = true;
            return;
          }
        }
      }
      if (frameMs > SLOW_MS) {
        slowFor += realDt;
        fastFor = 0;
        if (slowFor > 1.5) {
          slowFor = 0;
          const climbedJustNow = sinceClimb < 12;
          const from = level();
          const beforeMs = frameMs;
          if (step(1)) {
            fastNeeded = Math.min(60, fastNeeded * 2); // be slower to climb back after every fall
            if (climbedJustNow) bestLevel = level(); // the rung above does not hold: stop trying it
            trial = { from, beforeMs, t: 0 };
          }
        }
      } else if (frameMs < FAST_MS) {
        fastFor += realDt;
        slowFor = 0;
        if (fastFor > fastNeeded) {
          fastFor = 0;
          if (level() > bestLevel && step(-1)) sinceClimb = 0;
        }
      } else {
        slowFor = Math.max(0, slowFor - realDt);
        fastFor = 0;
      }
    },
  };
}
