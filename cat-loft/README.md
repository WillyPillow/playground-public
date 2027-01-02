# Cat Loft

A small 3D loft, and the cats who run it. Play with three cats in the browser: wave a laser dot, dangle a
feather, throw a ball, hand out treats, sprinkle catnip, or just pet them until they purr.

Plain JavaScript modules and [three.js](https://threejs.org). No asset files: every model is built in code,
every texture is drawn at runtime, and every meow and purr is synthesized with Web Audio.

## Play

```bash
node tools/serve.mjs
```

Then open <http://127.0.0.1:5173/>. Nothing needs installing to play: three.js is vendored under `vendor/`.

To get one self-contained file you can open by double-clicking:

```bash
npm install
```

```bash
npm run build
```

That writes `dist/cat-loft.html` (three.js included), and `dist/hosted/` for pages served from a sandboxed frame.

## Controls

The pointer is your hand. Pick a tool from the dock (or keys `1` - `6`); new tools open up as you play.

| Tool | What it does |
| --- | --- |
| Hand | Press on a cat to pet it: hold still for a scratch, rub for a stroke. Rest the pointer over a cat's face (on touch: hold a finger still on it) for a slow blink. Press a toy to pick it up, drag to carry it, flick to throw it. Tap the floor to call, tap the food bowl to fill it. |
| Laser | The dot follows the pointer. Move it like prey: darting, pausing, slipping behind furniture. |
| Wand | Wave the feather; moving faster lifts it. |
| Throw | Tap to lob a toy there, or press, drag and flick. Tap the tool again to switch between ball, yarn and mouse. |
| Treat | Tap to drop one. Hold to call everyone over. Treats refill slowly. |
| Catnip | Tap to sprinkle a pinch. It needs a minute to refill. |

Camera: drag with the right mouse button or two fingers to turn the room, scroll or pinch to zoom, `H` to
come home. `M` mutes, `J` opens the journal of Moments you have collected, `Space` calls the cats.

Cats are not obliged to cooperate. A cat that ignores you will at least flick an ear to say it heard.

## How it is put together

```
src/sim/      the game itself, with no rendering: the room as data, navigation, toy physics, and the cats
              (needs, attention, behaviours). Seeded and deterministic, so it runs headless in tests.
src/view/     what you see: the cat body (procedural model and animation), the room, toys, particles, camera.
src/tools/    the six tools: pointer gestures in, simulation commands out.
src/input/    one gesture arbiter that decides whether a touch is a tool or the camera.
src/ui/       the HUD.
src/audio/    synthesized voices, toys, room tone and a quiet generative lullaby.
src/game.js   the loop that ties them together.
```

`src/sim/types.js` is the contract between those parts: postures, actions, the per-frame pose of a cat,
the event catalogue. `docs/design/` holds the reasoning behind the cats' behaviour, the controls and the look.

Bodies do not pass through each other. `src/sim/cats/shape.js` gives each cat a capsule per posture, measured
from the drawn body; `src/sim/cats/space.js` keeps cats apart and steers them off each other's destinations,
the motor keeps the whole body out of walls and furniture, and the toy box (`src/sim/toys/`) collides toys with
each other and with the cats' torsos.

## Working on it

```bash
npm test
```

```bash
npm run test:e2e
```

The unit tests cover the simulation, the gesture arbiter, the camera maths, the HUD logic and the audio engine.
The end-to-end tests drive the real game in headless Chromium (they need Playwright) and check every way it
is delivered: source modules, the single-file build, and the hosted build under a strict content security policy.

Useful instruments:

- `node tools/soak.mjs --minutes 30 --player mixed` runs the simulation for a simulated half hour with a
  robot player and reports what each cat spent its time doing, plus any broken invariant.
- `node tools/overlap.mjs --matrix` measures how often bodies end up inside bodies (cat in cat, toy in toy or
  cat, cat in furniture), how often a cat jitters, walks in place or jumps across a frame, for every robot
  player; `test/unit/overlap.test.js` holds it to its targets.
- `node tools/catlab-shots.mjs` renders the cat in every posture, gait, mood and coat to `shots/catlab/`.
- `node tools/roomlab-shots.mjs`, `tools/fxlab-shots.mjs`, `tools/hud-shots.mjs` do the same for the room,
  the toys and effects, and the HUD.
- `node tools/audio-check.mjs` renders every sound offline and checks it from its spectrogram.

three.js is MIT licensed (see `vendor/THREE-LICENSE`).
