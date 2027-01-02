// Body language: the mood -> pose table of docs/design/cat-behaviour.md appendix A, in the vocabulary of CatPose
// (tail and ear moods, lids, pupils, arousal). Play and petting wear these rows instead of raising emote bubbles.

/** @type {Record<string, { tail: string, ears: string, eyeOpen: number, pupil: number, arousal: number }>} */
export const MOODS = Object.freeze({
  content: { tail: 'neutral', ears: 'neutral', eyeOpen: 0.75, pupil: 0.35, arousal: 0.35 },
  greeting: { tail: 'question', ears: 'forward', eyeOpen: 0.8, pupil: 0.4, arousal: 0.55 },
  curious: { tail: 'question', ears: 'forward', eyeOpen: 0.95, pupil: 0.55, arousal: 0.55 },
  noticing: { tail: 'neutral', ears: 'forward', eyeOpen: 1, pupil: 0.7, arousal: 0.6 },
  hunting: { tail: 'twitch', ears: 'forward', eyeOpen: 1, pupil: 0.9, arousal: 0.75 }, // fixate: frozen, only the tail tip moves
  stalking: { tail: 'low', ears: 'forward', eyeOpen: 1, pupil: 0.9, arousal: 0.8 },
  chasing: { tail: 'neutral', ears: 'forward', eyeOpen: 1, pupil: 1, arousal: 1 },
  wiggle: { tail: 'low', ears: 'forward', eyeOpen: 1, pupil: 1, arousal: 0.9 },
  launch: { tail: 'lash', ears: 'forward', eyeOpen: 1, pupil: 1, arousal: 1 },
  frustrated: { tail: 'lash', ears: 'forward', eyeOpen: 1, pupil: 0.9, arousal: 0.85 },
  reset: { tail: 'neutral', ears: 'neutral', eyeOpen: 0.95, pupil: 0.6, arousal: 0.6 },
  proud: { tail: 'up', ears: 'forward', eyeOpen: 0.9, pupil: 0.6, arousal: 0.6 }, // carrying a catch
  lazy: { tail: 'twitch', ears: 'neutral', eyeOpen: 0.7, pupil: 0.7, arousal: 0.35 }, // flop play
  asking: { tail: 'up', ears: 'forward', eyeOpen: 0.9, pupil: 0.5, arousal: 0.5 },
  leaning: { tail: 'up', ears: 'neutral', eyeOpen: 0.6, pupil: 0.35, arousal: 0.3 },
  melting: { tail: 'up', ears: 'neutral', eyeOpen: 0.4, pupil: 0.3, arousal: 0.2 },
  twitchy1: { tail: 'twitch', ears: 'neutral', eyeOpen: 0.7, pupil: 0.4, arousal: 0.45 },
  twitchy2: { tail: 'swish', ears: 'side', eyeOpen: 0.8, pupil: 0.6, arousal: 0.6 },
  twitchy3: { tail: 'lash', ears: 'back', eyeOpen: 1, pupil: 0.85, arousal: 0.8 },
  enduring: { tail: 'swish', ears: 'side', eyeOpen: 0.85, pupil: 0.55, arousal: 0.5 }, // touched where it does not like it
  sulking: { tail: 'tucked', ears: 'side', eyeOpen: 0.6, pupil: 0.4, arousal: 0.35 },
  smug: { tail: 'swish', ears: 'neutral', eyeOpen: 0.6, pupil: 0.4, arousal: 0.4 },
  trusting: { tail: 'neutral', ears: 'neutral', eyeOpen: 0.3, pupil: 0.35, arousal: 0.15 },
  blissed: { tail: 'neutral', ears: 'side', eyeOpen: 0.5, pupil: 0.9, arousal: 0.5 }, // catnip
  wired: { tail: 'puffed', ears: 'side', eyeOpen: 1, pupil: 1, arousal: 1 }, // catnip zoomies
  wary: { tail: 'low', ears: 'side', eyeOpen: 1, pupil: 0.75, arousal: 0.7 },
});

/** Puts a row of the table on the cat. `over` overrides single fields. */
export function wear(cat, mood, over) {
  const row = MOODS[mood];
  if (!row) return;
  cat.express(row);
  if (over) cat.express(over);
}
