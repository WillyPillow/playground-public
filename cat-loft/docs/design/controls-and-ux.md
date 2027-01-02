# Controls, game feel and UX

> Design reference produced by a specialist review before implementation. The reviewer sanity-checked the
> numbers in small throwaway simulations; treat them as strong defaults, not law.

## Verdict

As drafted the game will not feel good: at a whole-room view of the 7 x 6 m loft a cat is 17-21 px long on a 400 px phone (head about 5 px) and about 40 px at 1280 px, so petting, blinks and ear motion are unhittable or invisible, while six tools and an orbit/zoom/pan camera all compete for one finger. Fix scale and framing first (5.2 x 4.4 m room, chunkier cats, three zoom stops with a pet-assist glide), route every pointer through one gesture arbiter (two fingers are always the camera; a cancelled gesture never throws), and gate entry on a single tap, because on touch only a finger lift unlocks audio and haptics (measured, also inside a sandboxed iframe). Everything after that is tuning: the numbers, a tested arbiter, a measured HUD mock and a simulated friendship curve are below.

## Recommendations

### 1. Fix the scale problem: smaller room, chunkier cats, three zoom stops

*Priority: must · Effort: M · Area: Camera framing and world scale*

Projection maths for the draft (whole-room fit, pitch 35 deg): a realistic 0.46 m cat is 17-21 px long on a 400x700 phone (head 4-5 px) and 38-46 px at 1280x800 (head 10-12 px). The rig's blinks, ears and purr vibration would be invisible and a 50 px fingertip covers the whole animal. Do three things. (a) Room about 5.2 x 4.4 m, walls 2.6 m. (b) Toy-proportioned cats: body 0.60 m, head 0.19 m (about 1.3x real size, head a third of the body). (c) Replace 'see the whole room' as the default with a zoom parameter z in [0,1] and three stops recomputed at init and on every resize: ROOM (z=0, everything fits the HUD-safe rect, pitch 44 deg), PLAY (default; the rug box 2.8 x 2.0 x 1.0 m fits, pitch 34 deg), CLOSE (z=1; one cat spans 38% of the short viewport side, minimum 130 px, pitch 22 deg; about 2.95 m away at every viewport). Resulting cat body length in px: phone 400x700 ROOM 29 / PLAY 61 / CLOSE 152; desktop 1280x800 ROOM 54 / PLAY 141 / CLOSE 304. Vertical FOV 30 deg in landscape; in portrait fovY = clamp(2*atan(tan(16deg)/aspect), 30, 50) so the horizontal FOV never falls below about 30 deg. The narrow FOV also keeps a back-row cat at 83% of a front-row cat's size (69% at FOV 60), so tap targets stay consistent across the room. Formulas and the per-viewport table are in appendix 5.

### 2. Put one gesture arbiter in front of every tool and the camera

*Priority: must · Effort: M · Area: Input layer (mouse, touch, pen)*

All pointer input goes through one state machine (idle, pending, tool, cam1, cam2, dead) with seven rules. R1: two fingers are always the camera, in every tool; a second finger cancels the tool gesture. R2: after a two-finger gesture the remaining finger is dead until all fingers lift. R3: one finger or the left button belongs to the tool only if the tool claims what was pressed: 'immediate' (laser, wand: owned from pointerdown, no slop wait), 'press' (hand on cat or toy, throw, catnip: tap, drag and long-press separated by slop and time), 'taps' (treats: tap and hold go to the tool, a drag orbits), 'none' (hand on floor: drag orbits, tap calls the cats). R4: right and middle mouse buttons are always the camera. R5: leaving slop re-anchors at the current point so nothing jumps by the slop distance. R6: pointercancel, blur, visibilitychange and a mouse move with buttons==0 end the gesture as CANCEL, never as a release, so nothing is thrown by accident. R7: two-finger maths runs once per animation frame, not per event. Thresholds: slop 4 px mouse / 6 pen / 10 touch; long-press 450 ms (progress ring from 150 ms); double-tap 300 ms and 30 px, additive so it never delays the first tap; pinch dead zone 4%; two-finger orbit dead zone 8 px. Measured in Chromium: without touch-action:none the browser sends pointercancel after 2 moves; a mouse drag that leaves a sandboxed iframe without setPointerCapture gets no more moves and never gets pointerup (with capture it gets both); each finger fires its own pointermove (2 per frame), and evaluating pinch per event turns a parallel two-finger drag into alternating fake zoom ratios of 1.087 and 0.920; a wheel event that is not preventDefault-ed in a non-passive listener scrolls the host page 300 px. A 144-line reference implementation with 46 passing tests, also driven by real Chromium multi-touch, is in the scratch directory (appendix 7).

### 3. Gate entry on one tap and unlock audio on pointerup

*Priority: must · Effort: S · Area: Audio unlock, first interaction*

Measured: on touch, pointerdown and every pointermove of a held rub leave navigator.userActivation false, the AudioContext suspended and navigator.vibrate() returning false; only pointerup grants all three. Mouse pointerdown and keydown grant it; mouse hover never does, so a laser that follows the cursor cannot start sound. The same holds inside iframe sandbox='allow-scripts'. Consequences: (1) the first thing a touch player does must be a tap, not a rub, or the first purr is silent: the title state shows one pill, 'Tap to come in' ('Click to come in' when the primary pointer is fine), and any pointerup, click or keydown enters. (2) Unlock code: listen on window in the capture phase for pointerup, pointerdown, touchend, click and keydown; on each, if ctx.state is not 'running' call ctx.resume(). A resume() issued before activation leaves the context suspended, so keep the listeners and retry on every gesture. On the first 'running' ramp master gain 0 to 1 over 150 ms and play the greeter's meow within 100 ms as proof that sound works. Keep the listeners for the whole session (iOS re-suspends after interruptions) and suspend the context yourself on visibilitychange hidden. (3) If the context is still not running a second after a gesture, do not nag: the game must be fully playable silent (see accessibility).

### 4. Petting: assist zoom, latch, a speed band in cat-lengths, stroke cadence, bliss and overstimulation

*Priority: must · Effort: M · Area: Hand tool, petting feel*

Pick in screen space against three fattened proxies per cat (head, back, rump; belly when the cat lies on its side or back): hit if the pointer is within max(1.25 x projected radius, 24 px touch / 12 px mouse). A pressed cat stops walking within 200 ms and looks at the pointer; a cat whose head is occluded can be tapped to follow but not petted. Pet-assist: on tap or rub start, if the cat's projected body length L is under 110 px, glide to CLOSE on that cat in 450 ms ease-out while keeping the cat under the pointer, then follow it; desktop PLAY (141 px) needs no move, phone PLAY (61 px) always does. Latch: stay in the pet while the pointer is within 0.75 L + 24 px of the cat, drop after 400 ms outside. Quality: u = smoothed pointer speed (tau 150 ms) divided by max(L, 0.2 S), in cat-lengths per second (S = short viewport side); q = 0 below 0.15, linear to 1 at 0.5, 1 up to 4, falling to 0.3 at 8. Natural rubs (60-100 px strokes at 1.5-3 Hz, 180-600 px/s) all land on q = 1 at CLOSE. Meter gains dt*q/T with T = 3.5 s on the cat's favourite zone, 5 s on liked zones, 8 s neutral, never on tail or paws. Stroke event every 0.9 cat-lengths of path, clamped to one per 0.3-0.9 s: one heart spawned 48 px above the pointer, a soft pat tick, vibrate(8). Timeline: 0 ms ears and head turn; 150 ms lean in plus 4% local squash; 250 ms purr fades in over 300 ms; 50% eyes half-close; 100% bliss: eyes shut, chin up, 8 hearts and 12 sparkles, trill, vibrate([12,40,18]), a heart flies to that cat's chip in 500 ms, 2% zoom punch, meter resets after 600 ms. Overstimulation: third bliss inside 60 s, or continuous petting past 45 / 25 / 12 s (cuddly / normal / shy): the purr cuts dead (the strongest cue), tail lashes at 2 Hz, ears go sideways, the meter shows '!' for 2.5 s; if the player carries on the cat swats, walks 2 m off and ignores pets for 25 s. No friendship is lost. Use only four coarse zones: at CLOSE on a phone the head is 48 px, the size of the fingertip, so chin-versus-ear precision does not exist there.

### 5. Camera: yaw plus a zoom arc, zoom toward what you point at, and five ways to never lose a cat

*Priority: must · Effort: M · Area: Camera rig*

Cut pan and free pitch. State is {yaw, z, pitchOffset, focus, followId}. dist = exp(lerp(ln dRoom, ln dClose, z)); pitch runs 44 deg at ROOM, 34 at PLAY, 22 at CLOSE, plus a pitchOffset clamped to +-10 deg; target = lerp(roomCentre, focus, smoothstep(0, zPlay, z)), so zooming out always re-centres the whole room. Zoom keeps the pointed spot under the pointer: take the floor point under the cursor (or pinch centroid) before and after changing z and add the difference to focus, then clamp focus to the floor with a 0.5 m margin. Wheel: z -= deltaY * 0.0012 (lines mode x16, clamp |deltaY| to 100 per event, trackpad ctrl-wheel x8), about 8 notches end to end. Pinch: z += ln(ratio) / ln(dRoom/dClose). Orbit: 0.28 deg/px touch, 0.22 deg/px mouse, pitch 0.12 deg/px. Yaw is limited to what the cut-away allows (+-100 deg if walls fade by facing angle, +-50 deg if two walls are simply absent) with a 12 deg rubber band that springs back in 300 ms; z has a 0.08 rubber band. Critically damped smoothing: half-life 60 ms while a finger or button is down, 220 ms for glides; release inertia with half-life 120 ms, at most 40 deg. Shift the projection centre by (topInset - bottomInset)/2 px (14 px up on phones) so centred means centred in the free band. Never lost: (1) ROOM and the home button always show everything; (2) 36 px edge chips with the cat's face and an arrow for off-screen cats, tap to glide; (3) name pips over cats hidden behind furniture for more than 0.5 s; (4) follow mode by tapping a cat or its chip; (5) holding the treat bag calls every cat to the pointer. One-finger alternatives: rotate-left, home and rotate-right buttons (30 deg per tap, 350 ms ease), double-tap empty floor = home. Idle sway after 12 s without input: yaw +-6 deg over a 24 s sine, stopped by any input, off in reduced motion. Selecting a room-scale tool while closer than PLAY eases back to PLAY in 700 ms.

### 6. The toolbar is the tutorial: one new verb at a time, all six within about three minutes

*Priority: must · Effort: M · Area: Onboarding*

Start with Hand active and five dimmed silhouette slots (no layout shift, a visible promise of more). Unlock on first success with a time fallback counted in active play seconds: Laser after the first bliss or 25 s; Throw after the first pounce or 30 s later; Wand after the first toy chase or 35 s later; Treats when any cat reaches level 2 or 40 s later; Catnip at 5 total hearts or 60 s later. Worst case everything is open at 3 min 10 s; tapping a locked slot twice opens the next one at once. Each unlock: the slot pops 0 -> 1.2 -> 1 in 320 ms with 6 sparkles and a pop a fifth higher each time, the nearest cat turns its head to the toolbar, caption 'New toy!' for 2 s. Teaching is a ghost hand animated at the projected target plus a caption of at most three words ('Rub to pet', 'Touch and drag', 'Flick to throw'). Hints never block input, disappear in the frame the action is detected, come back after 6 s of inaction and are retired once done. Lessons are independent cards with completion predicates, not a locked sequence: a player who orbits first has the camera lesson marked done. The camera is not taught in the first 40 s; if there has been no camera input by then show 'Two fingers: turn and zoom' or 'Right-drag: turn. Wheel: zoom' once for 6 s. A save with onboarded=true shows all tools immediately, and Settings has 'Unlock all toys'. The simulation never pauses for a hint. Second-by-second script in appendix 3.

### 7. Acknowledge every input within 150 ms and make 'not interested' readable

*Priority: must · Effort: M · Area: Cat reactions, perceived responsiveness*

Split reactions into two layers. Fast layer, outside the utility-AI tick: on any stimulus (laser appears or moves more than 0.3 m, wand twitch, toy released, treat lands, call, pointer pressed on a cat) every awake cat within 5 m with line of sight flicks its ears toward it after 80-150 ms, snaps eyes and head look-at (weight to 1 over 150 ms) and dilates its pupils; loud events add a '!' pop on the nearest cat. Slow layer: the brain commits to moving after a personality delay (bold 150-300 ms, normal 300-600, lazy 500-1200, shy watches 1-2 s first); brain tick no slower than 200 ms. Toy-side feedback never waits for a cat: the dot sparkles, the ball jingles and bounces, the treat ticks on the floor, all in the same frame as the input. When a cat declines (play need under 0.25, asleep, sulking) it must say so within 1 s of the third ignored stimulus: a yawn, a look away, a 'zzz' or 'meh' icon. Otherwise a tired cat reads as a broken game. During the first two minutes guarantee that at least one cat engages with a newly used toy within 1.2 s.

### 8. Throwing: tap to lob, drag to carry, flick to throw, and a release estimator that survives sloppy fingers

*Priority: must · Effort: M · Area: Throw toy, Hand carry*

Tap without drag = lob from the hand origin (room edge nearest the camera, 1.1 m high) to the tapped floor point; flight time T = clamp(0.45 + 0.12 D, 0.5, 0.95) s, v0 = (P - H - 0.5 g T^2)/T, landing ring at P for the duration of the flight. One tap is one accurate throw, which is the accessible baseline. Press = toy in hand (Throw tool) or picked up (Hand tool, pick radius 28 px touch / 14 px mouse); it hovers 0.45 m above the floor point under the pointer (drawn from a point 48 px above the finger on touch), spring half-life 40 ms, blob shadow and floor ring beneath for depth. Release velocity: direction from a least-squares line over the last 100 ms of samples; magnitude = peak 3-sample speed in the last 120 ms, capped at 1.5x the fitted speed; zero if the newest sample is older than 40 ms (parked) or the last 34 ms slowed below 20% of the fit and under 150 px/s (braked to rest). On 4000 synthetic flicks with a lift hook this gives 1.0 deg median / 2.9 deg p90 direction error, 4% median speed error and no throws when parked; 'last two samples' gives 12.4 / 26 deg at 120 Hz and throws 24% of parked releases. Flick if |v| >= max(300 px/s, 0.5 S per second), otherwise drop. With s = |v|/S: speed = min(7.5, 1.6 + 1.5 s) m/s, elevation = 28 deg + 10 deg * clamp((s-1)/3, 0, 1), direction = the screen direction mapped onto the floor at the release point. That lands 1.3 m away at s=1, 2.5 m at s=2, 4.1 m at s=3 and reaches a wall from s=4. Cancel (second finger, pointercancel, blur) drops a picked-up toy where it is and despawns a new toy that was never released. Cut-away walls still reflect toys (restitution 0.5) and show a 0.25 s ripple at the hit so it does not look like a bug; ceiling plane at 2.6 m; a toy no cat can reach for 20 s is fished out by a cat or pops back onto the rug.

### 9. Design around the finger: lifted control points, a beam, and a hidden cursor

*Priority: must · Effort: S · Area: Tool feel on touch and mouse*

A fingertip hides about 45-55 CSS px. On touch, raycast the laser dot and the wand control point from (x, y - 56 px) and draw a carried toy from (x, y - 48 px). Render the laser as a faint additive beam from below the bottom-centre of the view to the dot on both platforms: it explains the offset and sells the fiction. Hearts, the pet meter, emotes and the long-press ring appear above the cat's head or 48 px above the pointer, never under it. Every floor-targeted action shows a 0.25 m floor ring at the exact point, dashed when the point was clamped to the room. On desktop set cursor:none while Laser or Wand is active so the rendered dot or feather is the cursor; that hides the 1-3 frame gap between the OS cursor and WebGL. Hand uses the built-in grab cursor over cats and toys, grabbing while pressed, default elsewhere (built-in cursors only, no data-URL images). Skip a rendered 3D hand. Pointer-following objects read the newest pointer position in the frame they are rendered: zero smoothing on the dot, 30 ms half-life on the wand tip, 40 ms on a carried toy.

### 10. HUD layout for 400 px portrait and desktop, built as a mock and measured

*Priority: must · Effort: M · Area: HUD*

DOM overlay over a full-bleed canvas: container pointer-events:none, controls pointer-events:auto, real button elements, inline SVG icons drawn from code (no emoji glyphs, they differ per platform). Phone: cat chips top-left (48 px), system cluster top-right (Journal, Sound, Menu, 44 px each), toast lane under the top bar, toolbar bottom-centre (6 tools of 52 px via clamp(44px, (100vw - 48px)/6, 52px), tray 346 x 66), context strip bottom-left and camera cluster bottom-right directly above the toolbar (44 px high). Desktop: cat cards with names top-left, system cluster top-right, toolbar bottom-centre with key badges 1-6 (56 px tools, tray 398 x 78), key-hint pill bottom-left, camera cluster bottom-right. A mock of this was rendered at 400x700, 360x640, 400x560, 700x360, 1024x700 and 1280x800: no element overlaps or leaves the viewport, the smallest touch control is 44 px, and the free play band is 518, 458, 378, 228, 482 and 582 px high. For max-height 480 px at aspect 3:2 or wider the context strip and camera cluster drop onto the toolbar row. Every element with position and size is in appendix 2.

### 11. Accessibility baseline that doubles as sandbox hardening

*Priority: must · Effort: M · Area: Accessibility, settings, pause*

Reduced motion: initialise the toggle from matchMedia('(prefers-reduced-motion: reduce)'); when on there is no shake, zoom punch, idle sway or glide (pet-assist becomes a 120 ms fade-cut), particle counts halve and UI transitions are opacity-only up to 100 ms; cat animation stays because it is the content. Playable muted: every sound has a visual twin (purr = body vibration plus three wavy lines; meow = open mouth plus a note glyph; treat bag = shake lines; call = ripple ring on the floor). Colour-independent: cats are told apart by coat pattern and name pip, friendship by heart count and a numeral, wants by icon shape, liked versus disliked by motion and sound (lean in versus ears back and a head shake), the active tool by a filled circle plus a dot under it; the laser dot is a white core with a dark ring and rotating sparkle and its colour is selectable (red, green, white). Targets: every touch control at least 44 px with 4-6 px gaps; cats and toys have screen-space pick radius floors. Pause: button, P and Esc; auto-pause plus AudioContext.suspend() on visibilitychange hidden and on blur; dt clamped on resume. Mute button on screen from the first frame, before any sound can play; M key; state persisted. Dialogs: in the sandbox confirm() returns false and alert() shows nothing (measured), so 'Reset progress' is an inline two-step button that reverts after 4 s and renaming uses an in-DOM input. Semantics: aria-label on every control, aria-pressed on tools, visible focus rings, an aria-live polite region announcing level-ups and Moments. Motor: nothing essential needs two fingers (camera buttons), a long hold or a fast flick (tap-lob); a 'Hold to pet' option counts a stationary press on a cat as q = 0.7.

### 12. Friendship that rewards reading the cat and never punishes absence

*Priority: should · Effort: M · Area: Progression*

Reward = base x want x personality, where want = 0.10 + 0.90 x the matching need (affection for pets, play for toys, hunger for treats). No decay, no negative points, no streaks, no caps; needs reset to rested values on load. Level thresholds 15 / 60 / 150 / 280 / 500 friendship points. The first big event with each cat adds 10, and from the second calendar day the first interaction with each cat adds 15. Simulated with an attentive player sharing attention between three cats: level 1 inside the first minute, level 2 at about 3 min, level 3 at 15-19 min, level 4 at about 42 min, level 5 at about 85 min of one sitting (the shy cat lags by design); ten-minute visits on separate days reach level 5 with all three in 4-5 visits, because rested cats earn about twice as fast, which is the reason to come back. Spamming pets on one cat earns no faster per cat than varied play (6.2 versus 5.9 points per minute) and leaves the others at zero; treat spam earns 0.7 per minute. Levels unlock behaviours (comes when called, greets you, fetches, slow-blink, safe belly rubs, a signature move), not stat bumps. Full tables in appendix 4.

### 13. Specify the screen before the first interaction

*Priority: should · Effort: S · Area: Title and attract state*

(1) An inline CSS splash (paper background, wordmark, thin progress bar driven by init steps) is in the HTML so it paints before any script runs; build textures and geometry, call renderer.compile, render two hidden frames, then cross-fade to the canvas over 400 ms. (2) Attract state: the live room at the ROOM stop with idle sway; the boldest cat sits front-centre facing the camera, slow-blinks every 4 s or so and meows silently with a note glyph (which tells the player there is sound to turn on); a second cat sleeps in the sunbeam; the shy cat is two ears and two eyes in the box. (3) The HUD shows only the wordmark at top-centre, one pulsing pill 18% up from the bottom, and the sound toggle at top-right so the game can be muted before entering. No toolbar, chips or menu yet. (4) After 20 s without input the greeter walks up and paws the glass twice. (5) On enter: meow, wordmark fades in 300 ms, the camera glides from ROOM to CLOSE on the greeter in 1.1 s (the first frame of play is a cat's face a third of the screen wide, which is where the procedural rig earns its keep), toolbar slides up in 250 ms. (6) Returning player: the pill reads 'Tap to come back', cats at level 2 or higher run to the front, and a three-line 'While you were away' card dismisses itself after 5 s.

### 14. Laser: zero smoothing, alive when still, and catchable

*Priority: should · Effort: S · Area: Laser pointer*

Raycast the dot every frame against static geometry only (floor, walls, furniture proxies, not cats) and draw it as an unlit additive sprite with depth test off plus a 60 ms six-sample trail. When it has moved less than 0.1 m/s for 300 ms it starts a 2 cm, 7 Hz Lissajous jitter: cats get a target to lock on and the player is rewarded for pausing. After 8-12 s of chase, the next pounce that lands within 0.15 m while the dot moves slower than 0.5 m/s is a catch: the dot pops (12 sparks, a 'pip'), the cat holds a 1 s victory pose and earns the catch reward, and the dot respawns 0.4 s later. When the laser turns off, chasing cats do a 1.5 s head sweep with a '?' pop. Touch: on while a finger is down, at the 56 px lift, off on lift. Mouse: on whenever the pointer is over the canvas with Laser selected, no button needed; the left button does not orbit in this tool. Cats ignore a dot younger than 120 ms, which hides the flash when a second finger turns a touch into a camera gesture.

### 15. Feather wand: floor-anchored control point, pointer speed maps to height

*Priority: should · Effort: M · Area: Feather wand*

Keep the same depth convention as every other tool: the control point C is the floor point under the (lifted) pointer. The stick tip floats above C at h = lerp(0.55, 1.35, smoothstep(0.25, 1.4, s)) metres, where s is pointer speed in short-sides per second, with an 80 ms attack and a 350 ms release. The string is 0.60 m of 6 verlet points; the feather end has 0.3x gravity and extra drag. Slow drags leave the feather trailing on the floor (stalk and pounce bait); fast sweeps and circles fly it at 0.4-0.75 m (bat and jump bait). One input, the same on both platforms, no modifier, and the height is a deterministic function of speed rather than an accident of rope tuning. A mouse click adds a twitch: +0.4 m on the tip decaying over 250 ms. A feather held within 0.4 m of a cat for 0.5 s gets batted or grabbed; a grab makes the tip lag (half-life 120 ms for 0.6 s) so the pull is felt, then the cat lets go. On lift (touch) the wand withdraws after 0.4 s so a quick re-touch continues the same play.

### 16. Treats and catnip: limited supply, and hold-to-call

*Priority: should · Effort: S · Area: Treats, catnip*

Treats: tap drops one from 0.5 m at the tapped floor point (one 20% bounce, a 'tk'); the pouch holds 5 and regains 1 per 20 s, shown as pips in the context strip; a one-finger drag still orbits. Hold 450 ms shakes the bag: rattle loop plus shake lines, and every awake cat at level 1 or higher trots over and sits within 1 m of the pointer. This is the universal 'where are my cats' verb. A cat with hunger under 0.15 sniffs and walks away, no reward. Hold on a cat at level 2 or higher hand-feeds it (7 base points instead of 4). Catnip: dragging sprinkles a trail (20 flecks per second, a green patch that grows to 0.4 m), the jar empties after 2 s of sprinkling and refills over 45 s; a tap is one 0.3 s pinch. Each cat responds at most once per 3 minutes: roll 4 s, zoomies 6 s, flop 8 s. The supply limits turn both into events rather than spam buttons and need no explanation beyond the pips.

### 17. Replace need meters with wants bubbles and a cat card

*Priority: should · Effort: M · Area: HUD, cat state readout*

Show no need bars. A cat whose need passes 0.7 shows a thought bubble with one icon (yarn = play, fish = treat, heart = pets, zzz = leave me be) for 4 s, repeating every 20-40 s and mirrored as a badge on its chip. Supplying the wanted thing within 30 s multiplies that reward by 1.5 and plays a short sparkle; ignoring it costs nothing. At most one bubble per cat and two on screen; icons only, no text. Tapping a chip follows that cat and opens a 220 x 150 px card: name with a rename pencil, hearts and progress ring, 'Wants: play', discovered likes ('Loves chin rubs' appears once found), and a one-line teaser of the next level's behaviour. That card is the only place stats live.

### 18. Juice pass with numbers

*Priority: should · Effort: M · Area: FX, animation accents, camera nudges*

Volume-preserving squash on the cat root (sy = k, sx = sz = 1/sqrt(k)): crouch k 0.82 over 120 ms, take-off 1.15 for 90 ms, landing 0.80 for 70 ms then a 10 Hz spring (damping 0.45) with one overshoot to 1.06. Ball impact k = 1 - min(0.35, v/14) for 50 ms. Hearts scale 0 -> 1.25 -> 1 in 180 ms, rise 0.5 m in 0.9 s, fade over the last 30%. Dust puff on landings and skids: 6 quads, 0.35 s. '!' pop 0.25 s, '?' 0.6 s, zzz one per 1.4 s. Camera: pounce landing 2 cm dip on an 8 Hz spring; an object knocked off the table gives a 4 px shake over 180 ms, then every cat's ears flick and the culprit stares into the camera for 600 ms; bliss 2% zoom punch (120 ms in, 300 ms out); level-up 4% push over 600 ms with a 15% warm vignette. UI: press scale 0.92 in 60 ms, release 1.06 -> 1 in 160 ms. A mid-air catch of a thrown toy plays 80 ms at half speed. Every friendship gain above 3 points sends a heart flying from the cat to its chip, which teaches where friendship lives without a word. All camera effects and the slow-motion beat are off in reduced motion.

### 19. Sound and haptic timing rules

*Priority: should · Effort: S · Area: Audio mix, haptics*

Create the context with latencyHint 'interactive'; start feedback sounds at ctx.currentTime in the same frame as the visual and never schedule more than 20 ms ahead. Limits: 6 voices; one meow per cat per 2.5 s and one per 0.8 s overall; stroke ticks at least 0.3 s apart. Randomise pitch +-2 semitones and gain +-2 dB on every repeatable sound. Purr gain follows the pet meter (0.5 at start, 1.0 at bliss), 25 Hz amplitude modulation with a 1.2 s breath cycle; ambience ducks 4 dB under the purr and the purr 6 dB under meows. Haptics through navigator.vibrate, feature-detected, in try/catch, false ignored, at most one call per 60 ms: stroke 8 ms; bliss [12,40,18]; pounce landing 12; throw release 10; first bounce 6; treat drop 5; swat 30; unlock [8,30,8]; optional purr buzz at bliss only, [18,22] repeated for 600 ms. Show the haptics toggle only when vibrate exists (it does not on iOS Safari). Measured: vibrate works inside a sandboxed iframe in Chromium once a finger has lifted.

### 20. Shell robustness the player feels

*Priority: should · Effort: S · Area: App shell, lifecycle, persistence*

Clamp dt to 50 ms and step rope and throw physics at a fixed 1/120 s, or the wand explodes after a tab switch. ResizeObserver on the canvas parent recomputes the three camera stops, FOV and HUD insets. Cap devicePixelRatio at 2 and lower the render scale in 0.1 steps (floor 0.6) when the 30-frame average exceeds 20 ms; steady pacing matters more to feel than resolution. After 60 s without input render at 30 fps; any input restores 60. On webglcontextlost call preventDefault and show an in-DOM 'The room needs a refresh' card with a reload button. Wrap every localStorage call in try/catch (it throws SecurityError in an opaque-origin sandbox: measured), fall back to memory and say 'Progress is not saved in this viewer' in Settings instead of failing silently. Save 2 s after any change and on visibilitychange hidden and pagehide. Canvas has tabindex 0 and is focused on the first pointerdown; key listeners live on window; preventDefault on Space and arrows only while the canvas has focus; contextmenu is suppressed on the canvas. Show a fullscreen button only when document.fullscreenEnabled is true (false in the sandbox: measured) and never request pointer lock.

### 21. Moments journal: toast discipline and reachable firsts

*Priority: should · Effort: S · Area: Moments journal*

One toast at a time in the lane under the top bar: 2.6 s on screen, 1.2 s gap, tap opens the journal at that tile; more than three queued collapse into '+3 moments'. The journal button badge counts unseen entries. Tiles in a grid (5 columns on desktop, 3 on phones, scrolling inside the panel): found = title, cat and date; not found = a silhouette icon and a one-line hint ('Something about boxes'). Make 8-10 of the 25 reachable in the first five minutes (first purr, first pounce, caught the dot, first fetch, first treat, belly trap, gravity check, zoomies, if I fits I sits, where did it go) and reserve about 5 for level 3+ behaviours so the journal still has blanks after a week. Panels are bottom sheets on phones (up to 70% of the height) and 420 px side sheets on desktop; Esc, the close button or a tap on the scrim closes them; the world keeps living behind them but receives no input.

### 22. A room that tidies itself

*Priority: could · Effort: S · Area: Toys and props lifecycle*

Props knocked off the table respawn on it with a pop 30 s after they stop moving, so cats can knock them off again and nobody has to clean up. Toys that sit idle for 90 s roll back to a toy basket; at most 3 of each toy type exist and the oldest leaves with a puff. With the Hand, any toy or prop can be carried and flicked with the same release estimator, and a tap on a resting toy nudges it 0.5 m away from the camera so cats notice it. Throw tool: tapping the active tool button again cycles ball -> toy mouse (yarn later) and the button icon always shows what will be thrown next; no flyout menu.

### 23. Pick up and carry a cat

*Priority: could · Effort: L · Area: Hand tool*

Long-press 450 ms inside slop on a cat, with a progress ring around the pointer from 150 ms. Level 0-1: the cat squirms free after 0.8 s with a head shake and no penalty. Level 2-3: it can be carried for 6 s. Level 4+: indefinitely, purring. Carried pose is a hanging noodle on a spring, 0.5 m above the floor point; releasing over a sofa seat, cat-tree platform, box or bed snaps it to that perch. Release velocity is ignored: cats are never thrown, they drop 0.3 m and land on their feet. If 'Hold to pet' is on, pick-up moves to a button on the cat card. Needs a carried pose, perch snapping and nav re-entry, so defer until the six core tools feel right; every player will try to drag a cat, and until this exists that drag simply pets.

### 24. Keyboard map, later a virtual pointer

*Priority: could · Effort: M · Area: Desktop input, accessibility*

1-6 select tools; Left/Right or A/D orbit at 70 deg/s with a 150 ms ramp; Up/Down or W/S zoom at 0.6 z per second; R or Home resets the view; F cycles follow through the cats; Space calls at the pointer; T or the tool's own number again cycles the toy; M mute; P or Esc pause; J journal; H or ? shows the controls card. Leave Tab alone so the HUD stays keyboard-navigable. A later step: I/J/K/L move a virtual floor pointer at 1.5 m/s and Enter acts as press, which makes Laser, Treats and Catnip playable without a pointing device.

### 25. Come-back hooks that are gifts, not chores

*Priority: could · Effort: L · Area: Long-term progression*

(1) At 6 total hearts, about the end of a first ten-minute visit, a stray appears outside the window; tapping the window lets it in and the player names it: a fourth cat. (2) The 'While you were away' card is generated from elapsed real time, clamped to 48 h, and is pure flavour ('Miso slept in the box for 3 hours'). (3) A date-seeded vibe of the day reweights behaviours: rain on the window and long naps, an evening of zoomies, a busy bird day. (4) Cats at level 4 or higher sometimes leave a toy mouse at the front edge as a gift when the game loads. Nothing expires, stacks up or punishes a missed day.

## Risks

- **The pet-assist glide and follow mode make the camera feel like it has a mind of its own, or cause motion discomfort on phones (the move from PLAY to CLOSE is a 2.5x zoom).** — Only ever trigger it from a user tap or rub, anchor it so the cat stays under the finger, keep it to 450 ms ease-out, let any camera gesture cancel it, skip it when the cat is already 110 px or longer, and replace it with a 120 ms fade-cut in reduced motion. Add a Settings toggle 'Zoom in when petting' (default on).
- **Tool gating hides content from a visitor who plays for 60 seconds, or reads as a paywall-style lock.** — Time fallbacks open everything by 3 min 10 s whatever the player does; dim slots show there is more; tapping a locked slot twice opens the next tool; 'Unlock all toys' in Settings; saves with onboarded=true skip gating entirely.
- **The smaller room and larger cats conflict with furniture, nav and animation plans from the other lenses.** — Decide the scale constants before any modelling starts. All three camera stops are computed from the room and rug bounds at runtime, so nothing in the camera is hard-coded to 5.2 x 4.4 m; if the room stays large, the PLAY and CLOSE stops and the pet-assist still rescue the feel, only the ROOM overview suffers.
- **At CLOSE the camera is inside the room: walls and furniture clip the near plane or sit between camera and cat.** — Fade any furniture whose bounding sphere crosses the camera-to-focus segment to 25% opacity over 150 ms, fade walls by facing angle, near plane 0.1 m, and raise pitch by up to 12 deg when the segment is blocked.
- **Flick strength feels weak or wild on devices that were not tested; all measurements here are headless Chromium with emulated touch.** — Throw speed is normalised by the short viewport side and clamped to 7.5 m/s; tap-lob is always available; the three mapping constants and all gesture thresholds live in one constants file with a debug overlay showing s, speed and elevation. Test on one real Android phone and one iPhone before shipping.
- **iOS Safari differences: activation rules, the hardware silent switch muting Web Audio, no navigator.vibrate, callout and double-tap zoom behaviours.** — Belt-and-braces unlock listeners (pointerup, touchend, click, keydown), visual twins for every sound, vibrate feature-detected with its toggle hidden when absent, -webkit-touch-callout:none and touch-action:none on the canvas, touch-action:manipulation on buttons.
- **The always-camera rule for two fingers cancels a throw or pet when a second finger or palm brushes the screen.** — Cancel is harmless by design (toy drops in place, no reward lost, cat keeps purring for 1 s). HUD buttons are outside the canvas, so a second finger on a camera button while one finger plays does not trigger the rule.
- **Overstimulation swats and the belly trap read as punishment, especially to children.** — 2.5 s telegraph with three redundant cues, no friendship loss, a visible 25 s sulk (back turned, icon on the chip), and the first occurrence of each awards a Moment so it reads as a discovery.
- **Touch has no hover, so 'cats greet and rub against the cursor' silently does not exist on phones.** — On touch, friendly cats approach the camera edge and look at the player; the last touch point acts as the hand position for 4 s. Keep the cursor rub for mouse only.
- **A DOM HUD over WebGL costs frames on low-end phones when world-anchored labels and toasts animate.** — Animate transform and opacity only, position world labels with translate3d, cap them at 8 nodes, update them at 30 Hz, and never animate layout properties.
- **Friendship pacing is simulated, not playtested; the simulation omits the x1.5 want bonus, catnip, call and slow-blink rewards, so real play will run 10-20% faster.** — Keep every number in one table, show points per minute per cat in a debug overlay, and tune only the five thresholds after watching two or three real sessions.
- **Screen-space proxy picking lets players poke cats through furniture and can pick the wrong cat in a pile.** — Nearest projected proxy wins, ties go to the cat closer to the camera, tapping an occluded cat only starts follow mode, and at CLOSE the followed cat gets pick priority.

## Cut or defer

- Camera pan: cut. It is the gesture that loses cats, and it competes with two-finger orbit on touch. Zooming toward the pointed spot plus follow mode covers every use.
- Free pitch control: cut down to a +-10 deg offset. Couple pitch to zoom (44 deg wide, 22 deg close) so there is no way to end up looking at the tops of cats' heads or into the back of a sofa.
- Two-finger twist to rotate: cut. It is noise during a pinch, and orbit already has a drag, a two-finger drag and buttons.
- Pointer lock: cut entirely; a cursor-driven diorama never needs it. Fullscreen: reduce to an optional button shown only when document.fullscreenEnabled is true.
- A rendered 3D hand avatar for the cursor: cut. It needs its own rig, adds visible latency under the OS cursor and does not exist on touch. Use built-in CSS cursors plus a floor ring.
- Visible need meters (energy, hunger, play, affection): cut. They turn a toy into a management sim. Use wants bubbles and one badge per chip.
- Any friendship loss, neglect decay, consequences for hunger while away, streaks or daily caps: cut. These are the chores the brief wants to avoid.
- Whole-room view of a 7 x 6 m loft as the default framing: cut. Cats are 17-21 px on a phone. Default to the PLAY stop; keep ROOM as the zoom-out limit.
- Fine petting zones (chin versus cheek versus behind the ear): cut to four coarse zones. On a phone at the closest zoom the head is the size of the fingertip.
- Toy-type flyout or sub-menu on the toolbar, and the yarn ball at launch: defer. Tap-again cycles between ball and toy mouse; yarn needs its own unravel physics.
- Text inside emote bubbles: cut. Icons only; text is unreadable at 400 px and multiplies layout work.
- Automatic camera follow during zoomies and cat chases: cut. It takes control away and is uncomfortable; edge chips show where the action is.
- Photo or snapshot export: cut. Downloads do nothing in the host.
- alert, confirm and prompt anywhere in the code: cut. In the sandbox they return undefined, false and null with no UI.
- Cursor-rubbing greeting on touch: cut for touch (no hover exists); replace with approaching the camera.
- Defer until the six tools feel right: carrying cats, the keyboard virtual pointer, the fourth cat, vibe of the day.

## Appendix

# Cat Loft: controls, HUD, onboarding and friendship reference

Conventions. S = min(viewport width, height) in CSS px. L = on-screen body length of a cat in px. z = camera zoom, 0 = ROOM, 1 = CLOSE. FP = friendship points. Times in the onboarding script are active-play seconds.

## 0. Measured facts (headless Chromium, emulated touch; scripts listed in section 7)

| Situation | Result | Consequence |
|---|---|---|
| Touch pointerdown, and every pointermove of a held rub | userActivation false, AudioContext stays suspended, vibrate() returns false | First rub on a phone is silent unless a tap came first |
| Touch pointerup | activation true, audio running, vibrate() true | Unlock on pointerup / touchend / click |
| Mouse pointerdown; keydown | activation granted | |
| Mouse hover only | never activates | Laser-on-hover cannot start sound |
| All of the above inside iframe sandbox=allow-scripts | identical; audio and vibrate work after the first lift | Haptics are viable in the host |
| localStorage in that sandbox | throws SecurityError | try/catch, memory fallback, honest note in Settings |
| alert / confirm / prompt in that sandbox | undefined / false / null, no UI | In-DOM dialogs only |
| document.fullscreenEnabled in that sandbox | false | Hide the button |
| Mouse drag leaves the iframe, no pointer capture | no further moves, pointerup never arrives; next move back inside reports buttons=0 | setPointerCapture on pointerdown, plus buttons==0 recovery |
| Same with setPointerCapture | moves continue outside, pointerup arrives | |
| Touch drag on an element without touch-action:none | pointercancel after 2 moves | touch-action:none on the canvas |
| Wheel over the iframe, not preventDefault-ed | host page scrolls 300 px | Non-passive wheel listener + preventDefault |
| Two fingers dragging in parallel | 2 pointermove events per frame, one per finger; per-event pinch maths emits ratios 1.087, 0.920, 1.087 ... | Evaluate two-finger gestures once per frame |
| Whole-room fit of the draft 7 x 6 m room, 0.46 m cat | 17-21 px on a 400 px phone, 38-46 px at 1280x800 | Recommendation 1 |

## 1. Controls

### 1a. Global thresholds

| Constant | Mouse | Touch | Notes |
|---|---|---|---|
| Slop before a press becomes a drag | 4 px | 10 px (pen 6) | re-anchor at the point where slop is left |
| Tap | release inside slop before long-press fires | same | no separate tap timeout |
| Long-press | 450 ms inside slop | 450 ms | progress ring from 150 ms |
| Double-tap | 300 ms, 30 px | 300 ms, 30 px | additive: both taps fire normally |
| Flick sampling | 100 ms line fit, 120 ms peak window, 34 ms tail | same | zero if newest sample is older than 40 ms |
| Flick threshold | max(300 px/s, 0.5 S per s) | same | below it the toy is dropped |
| Pinch dead zone | n/a | 4% distance change | then re-anchor |
| Two-finger orbit dead zone | n/a | 8 px centroid travel | then re-anchor |
| Pointer lift (finger occlusion) | 0 | 56 px laser and wand; 48 px carried toy and particles | |
| Pick radius floor | cat 12 px, toy 14 px | cat 24 px, toy 28 px | around the projected proxy |
| Orbit sensitivity | 0.22 deg/px yaw, 0.12 pitch | 0.28 deg/px yaw, 0.12 pitch | pitch offset clamped +-10 deg |

### 1b. Ownership rules (how camera and tool gestures are told apart)

- R1 Two fingers are always the camera, in every tool. A second finger cancels the tool gesture.
- R2 After a two-finger gesture the remaining finger is dead until every finger has lifted.
- R3 One finger or the left button belongs to the tool only if the tool claims the thing pressed: immediate (owned from pointerdown, no slop wait), press (tap / drag / long-press by slop and time), taps (tap and hold only; a drag orbits), none (drag orbits, tap = call).
- R4 Right and middle mouse buttons are always the camera. Wheel is always zoom.
- R5 Leaving slop re-anchors the gesture, so nothing jumps by 4 or 10 px.
- R6 pointercancel, blur, visibilitychange, and a mouse move with buttons==0 end a gesture as CANCEL. Cancel never throws: a carried toy drops in place, a new toy despawns, the laser goes off, a pet pauses.
- R7 Two-finger distance and centroid are evaluated once per animation frame from the newest position of both fingers.

### 1c. Per-tool controls

| Tool (key) and claim | Mouse + keyboard | Touch |
|---|---|---|
| Hand (1). Cat, toy, prop: press. Floor: none | Hover a cat: grab cursor, the cat looks at the pointer; level 2+ cats walk over and rub the floor ring. Click cat: boop (chirp, blink), pet-assist if L is under 110 px. Press and move on a cat: pet. Press and move on a toy or prop: carry at 0.45 m; release above the flick threshold: throw; below: drop. Click toy: nudge 0.5 m. Click floor: call (ripple ring, pspsps, friendliest level 1+ cat comes, 3 s cooldown; Space does the same at the pointer). Drag floor: orbit. Double-click cat: follow. Double-click floor: home view. Hold still 450 ms on a cat: pick up (optional feature). | Tap cat: boop and pet-assist glide. Drag on a cat (past 10 px): pet; hearts appear 48 px above the finger. Drag a toy: carry, drawn 48 px above the finger; flick or drop on lift. Tap toy: nudge. Tap floor: call. One-finger drag on floor: orbit. Double-tap cat: follow. Double-tap floor: home view. Hold 450 ms on a cat: pick up (optional). |
| Laser (2). Immediate | Dot sits under the cursor whenever the pointer is over the canvas; OS cursor hidden; no button. Dot still for 300 ms: it jitters. Left button: nothing (does not orbit). | Finger down: dot on at (x, y - 56 px), follows with zero smoothing. Lift: off, cats search for it. No tap or hold action. |
| Feather wand (3). Immediate | Control point follows the cursor on the floor; pointer speed raises the tip from 0.55 to 1.35 m. Click: twitch (+0.4 m for 250 ms). | Finger down: wand appears with its control point at (x, y - 56 px); waving faster lifts the feather. Lift: wand withdraws after 0.4 s. |
| Throw toy (4). Press | Click floor: lob there. Press: toy in hand; move: carry; fast release: flick-throw; slow release or parked 40 ms: drop. Press and hold near a cat: dangle (the cat bats or steals it after 0.5 s). Press 4 again or T: next toy. | Tap: lob. Press, drag, flick: throw. Slow lift: drop. Tap the tool button again: next toy. |
| Treats (5). Taps | Click floor: drop one (pouch of 5, +1 per 20 s). Hold 450 ms: shake the bag, cats come. Hold on a level 2+ cat: hand-feed. Drag: orbit. | Tap: drop. Hold: shake. Hold on a cat: hand-feed. One-finger drag: orbit. |
| Catnip (6). Press | Press and move: sprinkle a trail (jar holds 2 s of sprinkling, refills in 45 s). Click: one pinch. | Drag: sprinkle. Tap: pinch. |
| Camera, always available | Right-drag or middle-drag anywhere: orbit. Wheel: zoom, keeping the pointed spot under the cursor. Left/Right or A/D: orbit. Up/Down or W/S: zoom. R or Home: home view. F: follow next cat. On-screen rotate-left, home, rotate-right. | Two fingers anywhere, in any tool: drag = orbit, pinch = zoom about the centroid, both at once. On-screen rotate-left, home, rotate-right. Double-tap floor: home view. |
| System | M mute. P or Esc pause. J journal. H or ? controls card. | Sound, Journal and Menu buttons, top-right. |

### 1d. Wiring recipe

```js
// CSS: html,body{height:100%;margin:0;overflow:hidden;overscroll-behavior:none}
//      canvas{touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;
//             -webkit-tap-highlight-color:transparent;outline:none}
//      #hud{position:fixed;inset:0;pointer-events:none}  #hud > *{pointer-events:auto}  #hud button{touch-action:manipulation}
const n = e => ({ id: e.pointerId, x: e.clientX - rect.left, y: e.clientY - rect.top,   // rect cached, refreshed by ResizeObserver
                  type: e.pointerType, button: e.button, buttons: e.buttons, t: e.timeStamp });
canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); canvas.focus({ preventScroll: true }); arb.down(n(e)); });
canvas.addEventListener('pointermove', e => arb.move(n(e)));
canvas.addEventListener('pointerup', e => arb.up(n(e)));
canvas.addEventListener('pointercancel', e => arb.cancel(n(e)));
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('wheel', e => { e.preventDefault(); camera.wheel(e); }, { passive: false });
addEventListener('blur', () => arb.cancel());
document.addEventListener('visibilitychange', () => { if (document.hidden) { arb.cancel(); pause(); } });
// frame order: arb.frame() -> tools (read newest pointer) -> camera -> cats -> physics (fixed 1/120 s) -> fx -> render

// audio + haptics unlock: keep these listeners for the whole session
const unlock = () => { if (ctx.state !== 'running') ctx.resume().catch(() => {}); };
for (const t of ['pointerup', 'pointerdown', 'touchend', 'click', 'keydown'])
  addEventListener(t, unlock, { capture: true, passive: true });
ctx.addEventListener('statechange', () => {
  if (ctx.state === 'running') master.gain.linearRampToValueAtTime(volume, ctx.currentTime + 0.15);
});
const buzz = p => { try { if (settings.haptics && navigator.vibrate) navigator.vibrate(p); } catch (_) {} };
```

## 2. HUD layout

### 2a. Phone, 400 px portrait (measured on the mock at 400x700; also holds at 360x640 and 400x560)

| Element | Where | Size | Content and behaviour |
|---|---|---|---|
| Cat chips | top-left, 8 px from the edges (plus safe-area inset) | 48 x 48 each, 4 px gap (3 cats = 152 px wide, 4 = 204) | 36 px coat-pattern avatar; ring around it = progress to next level; numeral badge bottom-right = level; small badge top-left = current want icon. Tap: follow that cat and open its card |
| System cluster | top-right, 8 px from the edges | 3 x 44 x 44, 4 px gap = 140 px | Journal (badge = unseen Moments), Sound (on and off differ in shape, not only colour), Menu / Pause |
| Toast lane | centred, top 64 px | 44 high, max width 340 | one toast at a time, 2.6 s, tap opens the journal |
| Edge chips | on the screen edge at the bearing of an off-screen cat, clamped to the play band | 36 x 36 | cat face + arrow; tap glides to the cat |
| World labels | above cats | name pip 20 high; want bubble 32 x 32; heart meter 28 x 28 sitting 28 px above the head | max 8 nodes, positioned with translate3d, 30 Hz |
| Hint caption | centred, 14 px above the context strip (bottom 140 px) | 36 high | at most three words; the ghost hand is drawn at the projected target |
| Context strip | bottom-left, 6 px above the toolbar (bottom 82 px) | 44 high, up to 180 wide | tool name + supply pips (treats) or jar bar (catnip) or next-toy icon (throw); hidden for Hand |
| Camera cluster | bottom-right, same row as the context strip | 3 x 44 x 44 | rotate left, home, rotate right |
| Toolbar | bottom-centre, 10 px above the bottom edge (plus safe-area inset) | tools 52 x 52 = clamp(44px, (100vw - 48px)/6, 52px), 4 px gaps, 6 px padding: tray 346 x 66 | active tool = filled accent circle + dot beneath; locked = 38% opacity silhouette |
| Free play band | y 56 to 574 | 518 px (378 px at 400x560) | shift the projection centre 14 px up |

Landscape phone (max-height 480 px, aspect 3:2 or wider): context strip and camera cluster drop onto the toolbar row (left and right of the tray); play band 228 px at 700x360.

### 2b. Desktop, 1024 px and wider (measured at 1024x700 and 1280x800)

| Element | Where | Size | Content and behaviour |
|---|---|---|---|
| Cat cards | top-left, 16 px from the edges, in a row | 56 high pills, about 140 wide, 8 px gap | 44 px avatar with progress ring, name (14 px bold), five heart pips, want badge. Click: follow + card |
| System cluster | top-right, 16 px | 40 x 40 each, 8 px gap | Journal (count on hover), Sound, Fullscreen (only if available), Menu / Pause |
| Toast lane | centred, top 84 px | 44 high | |
| Toolbar | bottom-centre, 16 px above the edge | 6 x 56, 8 px gaps, 10 px padding: tray 398 x 78 | key badge 1-6 on each tool; tooltip after 400 ms hover: name + one line of how |
| Context strip | centred, 10 px above the toolbar | 44 high | as on phone |
| Hint caption | centred, 14 px above the context strip | 36 high | |
| Key hints | bottom-left, 16 px | pill, 12 px text | Right-drag rotate, Wheel zoom, Space call; each part disappears once used, the pill after all three or 90 s; H brings it back |
| Camera cluster | bottom-right, 16 px | 3 x 36 x 36 | rotate left, home, rotate right |
| Free play band | y 72 to 654 at 1280x800 | 582 px | |

### 2c. Common rules

- Title state shows only: wordmark (top-centre), the enter pill (centred, 18% up from the bottom, 17 px bold) and the Sound button. Everything else appears on enter.
- Layers, back to front: canvas, world labels, HUD, toasts, sheets (journal, settings, cat card), pause scrim.
- Style: paper pills rgba(255,248,236,0.94) with a 1 px ink line and a soft shadow; ink #3a2a1e (about 11:1 on paper); one accent. Base text 14 px, captions 15 px bold, toast 14 / 11 px, key hints 12 px.
- A gesture that starts on the canvas keeps the canvas (pointer capture) even when it passes over HUD elements; a gesture that starts on a HUD control never reaches the canvas.
- Panels are bottom sheets on phones (max 70% height) and 420 px side sheets on desktop.

## 3. Onboarding script, first 60 seconds

| t (s) | On screen | Player does | Game responds | If nothing happens |
|---|---|---|---|---|
| before | Attract state (rec 13) | | | 20 s: greeter paws the glass |
| 0.0 | Pill 'Tap to come in' | tap, click or key | audio unlock; meow at +0.1; wordmark fades 0.3 s; toolbar (Hand + 5 dim slots) slides up 0.25 s; camera ROOM to CLOSE on the greeter in 1.1 s while it trots forward and sits | |
| 1.2 | Greeter fills about 38% of the short side and looks at the player. Ghost hand rubs along its back (two passes of 1.2 s). Caption 'Rub to pet' | presses on the cat and rubs | +0.15 lean in; +0.25 purr fades in; a heart per stroke; heart meter above the head starts to fill | 6 s: ghost repeats. 14 s: caption becomes 'Press and wiggle' (mouse) or 'Rub with a finger' (touch) |
| 1.5 to 7 | Meter fills (the first fill is forced to 4 s of rubbing whatever the zone) | keeps rubbing | 50%: eyes half-close. Ghost and caption vanish at the first stroke | |
| about 7 | Bliss: 8 hearts, trill; one heart flies to the greeter's chip, which appears now showing 1 | | level 1 (the first-meeting bonus guarantees it); toast 'Miso likes you' 2.2 s; Moment 'First purr' logged, journal badge shows 1 | 25 s after entering without a bliss: Laser unlocks anyway |
| 8.5 | Laser slot pops; the greeter turns its head toward it; caption 'New toy!' | taps Laser or presses 2 | camera eases CLOSE to PLAY in 0.7 s. Mouse: dot at the cursor, cursor hidden. Touch: ghost finger traces a figure 8 on the rug, caption 'Touch and drag' | 8 s: the slot pulses again |
| 10 to 14 | Dot on the rug | moves the dot | +0.1 pupils dilate, ears lock on; +0.4 crouch; 0.8 s butt wiggle; pounce. The sleeping cat lifts its head | dot left still: it jitters and the greeter stalks it anyway |
| about 14 | First pounce lands: dust puff, thump | keeps playing | toast 'First pounce!' and the journal button pulses once (this introduces the journal); the playful cat runs in and joins | |
| 14 to 30 | Laser play with two cats | | after 8-12 s of chase one catch is allowed: dot pops, victory pose; the second cat reaches level 1 around 25-35 s | |
| 30 | (first catch, or 30 s after Laser) Throw slot pops, 'New toy!' | taps Throw or presses 4 | ghost hand performs one flick; caption 'Flick to throw' (touch) or 'Drag and let go' (mouse) | 10 s: caption 'Or tap the floor' |
| 32 to 45 | Ball in hand with a shadow beneath | flicks or taps | arc, bell jingle on each bounce, cats chase and bat; first bat or carry is a Moment | |
| 45 | Only if the camera has not been touched | | 'Two fingers: turn and zoom' or 'Right-drag: turn. Wheel: zoom', 6 s, once | |
| 50 | Shy cat's ears and eyes rise out of the box with a '...?' bubble; edge chip if it is off-screen | | sets up Treats; journal hint 'Someone is shy. Food helps.' | |
| 60 | (first toy chase, or 35 s after Throw) Wand slot pops | | no ghost; first selection shows 'Sweep fast to fly' for 3 s | |
| later | Treats at the first level 2 or 40 s after Wand (about 2:30). Catnip at 5 total hearts or 60 s after Treats (3:10 at the latest) | | | |

Rules: hints never block input or pause the room; each lesson has a completion predicate and is skipped if the player already did the thing; returning players see none of this.

## 4. Friendship numbers

Reward for one event = base x want x personality (x 1.5 if it answers a wants bubble within 30 s).

- want = 0.10 + 0.90 x need, using the need that matches the event (affection for pets, play for toys, hunger for treats).
- personality: cuddly pets x1.25; playful toys x1.25; shy everything x0.8 (food x1.2) until level 2, then x1.3 on everything.
- No event ever subtracts points. Nothing decays while the game is closed.

| Event | Base FP | Limit |
|---|---|---|
| Pet stroke | 0.25 (favourite zone 0.5) | one per 0.3-0.9 s |
| Bliss (meter full) | 8 (favourite zone 12) | third inside 60 s triggers overstimulation |
| Laser chase tick | 1 per 2 s of chase | 6 per bout |
| Pounce | 3 | |
| Laser catch | 5 | allowed after 8-12 s of chase |
| Wand bat | 1.5 | one per second |
| Wand jump-catch | 5 | |
| Thrown toy: chase / reach or bat / carry / fetch-return | 2 / 3 / 2 / 8 | fetch from level 2 |
| Treat from the floor / hand-fed | 4 / 7 | hand-fed from level 2; refused when hunger is under 0.15 |
| Catnip roll | 5 | once per cat per 3 min |
| Answered a call | 1 | once per 30 s |
| Slow-blink exchange | 6 | level 3+, once per 2 min |
| First big event (base 3 or more) with this cat | +10 | once ever |
| First interaction with this cat on a calendar day | +15 | from the second day |

| Need | Rested value on load | Recovery per minute | Drain |
|---|---|---|---|
| Affection | 0.8 | +0.10 (cuddly x1.4, shy x0.8) | 0.30 per bliss, 0.01 per stroke |
| Play | 0.8 | +0.12 (playful x1.5, shy x0.9) | 0.10 per pounce, catch or jump; 0.03 per chase tick or bat |
| Hunger | 0.6 | +0.035 | 0.22 per treat |

| Level | Name | FP | Reached (attentive play, three cats) | What changes |
|---|---|---|---|---|
| 0 | Stranger | 0 | | Watches from a distance, plays with toys at range; bold and cuddly cats accept pets, the shy cat hides and only takes treats or laser |
| 1 | Acquaintance | 15 | first bliss or catch, under 1 min | Comes when called; stops retreating from the pointer; chip appears with its name; wants bubbles begin |
| 2 | Friend | 60 | about 3 min (shy cat about 10) | Greets you at the front on load; head-bumps the pointer (mouse) or walks to the camera (touch); hand-feeding; fetch (returns the toy 40% of the time); favourite zone revealed by a sparkle; shy multiplier flips to x1.3 |
| 3 | Good friend | 150 | 15-19 min | Hangs around the front and follows the pointer; slow-blink exchange (hold still over its face 1.5 s); naps on the camera side; rename and collar colour in the cat card |
| 4 | Best friend | 280 | about 42 min | Belly rubs are safe; brings a gift toy when you return; stands up for a held treat |
| 5 | Soulmate | 500 | about 85 min in one sitting, or 4-5 ten-minute visits | A signature move per personality (lazy flops on sight; playful drops the ball at the front; shy sleeps belly-up in the open; mischievous knocks things off while holding eye contact); gold name pip; one unique Moment each |

Simulation results (script in section 7): steady earning is about 6 FP per cat per minute; the first five minutes earn about 2.7x that because needs start rested. Ten-minute visits on separate days: hearts total 6 / 9 / 12 / 15 after visits 1-4 for an attentive player, 5 / 9 / 12 / 13 / 15 for a casual one; five-minute visits reach 15 hearts on visit 8. Pet-spamming one cat: 6.2 FP/min for that cat, nothing for the others. Treat spam: 0.7 FP/min. The simulation omits the x1.5 want bonus, catnip, call and slow-blink, so expect real pacing 10-20% faster.

Total-hearts track (optional): 5 opens Catnip if the timer has not; 6 brings the fourth cat to the window.

## 5. Camera constants (room 5.2 x 4.4 m, rug box 2.8 x 2.0 x 1.0 m, cat body 0.60 m, head 0.19 m, yaw 25 deg)

| | Phone 400x700 | Phone 400x560 | Desktop 1280x800 | Desktop 1920x1080 |
|---|---|---|---|---|
| fovY (deg) | 50 | 43.7 | 30 | 30 |
| ROOM: distance / cat px | 14.9 m / 29 | 14.0 m / 29 | 16.1 m / 54 | 15.0 m / 78 |
| PLAY: distance / cat px / head px | 7.3 m / 61 / 19 | 6.8 m / 60 / 19 | 6.2 m / 141 / 44 | 5.9 m / 200 / 63 |
| CLOSE: distance / cat px / head px | 2.96 m / 152 / 48 | 2.75 m / 152 / 48 | 2.95 m / 304 / 96 | 2.95 m / 410 / 130 |
| zPlay | 0.44 | 0.44 | 0.56 | 0.57 |

```
aspect = w/h;  S = min(w, h)
fovY   = aspect >= 1 ? 30 : clamp(2*atan(tan(16deg)/aspect), 30, 50)                  // degrees
safe   = { top: topBar.bottom + 8, bottom: h - contextStrip.top + 8, left: 8, right: 8 }   // read from the live HUD rects
dRoom  = fitDistance(floor corners + back-wall tops + a 1.9 m prop box, pitch 44, safe)    // bisection on distance
dPlay  = fitDistance(rug box, pitch 34, safe)
dClose = (h/2) / (tan(fovY/2) * max(130, 0.38*S) / 0.60)
zPlay  = ln(dRoom/dPlay) / ln(dRoom/dClose)
dist   = exp(lerp(ln dRoom, ln dClose, z))
pitch  = (z < zPlay ? lerp(44, 34, z/zPlay) : lerp(34, 22, (z - zPlay)/(1 - zPlay))) + pitchOffset
target = lerp(roomCentre (y 0.6), focus (y 0.25), smoothstep(0, zPlay, z))
zoomAt(pointerPx, dz):
  P0 = floorPoint(pointerPx);  z = clamp(z + dz, -0.08, 1.08);  applyCamera();  P1 = floorPoint(pointerPx)
  focus += P0 - P1;  focus = clampToFloor(focus, margin 0.5 m)          // the pointed spot stays under the pointer
petAssist(cat, pointerPx): animate z to 1 over 450 ms, applying the same correction each frame with P = cat position
wheel:  dz = -deltaY * 0.0012   (deltaMode 1: x16; clamp |deltaY| to 100; ctrlKey: x8)
pinch:  dz = ln(ratio) / ln(dRoom/dClose)
```

Other limits: yaw +-100 deg from home (or what the cut-away allows) with a 12 deg rubber band, 300 ms spring-back; smoothing half-life 60 ms under the finger, 220 ms for glides; inertia half-life 120 ms, max 40 deg; camera buttons 30 deg per tap over 350 ms; home view = PLAY, yaw 0, pitch offset 0, follow off, 600 ms; idle sway +-6 deg over 24 s after 12 s idle.

## 6. Feel formulas

Throw (px in, metres out):

```
v = releaseVelocity(samples, tUp)                 // px/s, see gesture-arbiter.mjs
if (|v| < max(300, 0.5*S)) drop()
s     = |v| / S                                    // screens per second
speed = min(7.5, 1.6 + 1.5*s)                      // m/s
elev  = 28deg + 10deg * clamp((s - 1)/3, 0, 1)
dir   = normalize(floorPoint(p + 40*v/|v|) - floorPoint(p))
vel   = dir*speed*cos(elev) + up*speed*sin(elev);  spin = cross(up, dir) * speed / radius
lob(P):  T = clamp(0.45 + 0.12*D, 0.5, 0.95);  v0 = (P - H - 0.5*g*T*T) / T        // H = hand origin, y 1.1 m
```

| s | phone px/s | desktop px/s (S = 800) | speed m/s | elevation | air time | lands at |
|---|---|---|---|---|---|---|
| 0.75 | 300 | 600 | 2.7 | 28 | 0.46 s | 1.1 m |
| 1 | 400 | 800 | 3.1 | 28 | 0.49 s | 1.3 m |
| 2 | 800 | 1600 | 4.6 | 31 | 0.63 s | 2.5 m |
| 3 | 1200 | 2400 | 6.1 | 35 | 0.82 s | 4.1 m |
| 4 and up | 1600+ | 3200+ | 7.5 (cap) | 38 | about 1.0 s | wall bounce |

Petting (per frame while latched):

```
Leff = max(L, 0.2*S)
vs  += (pathPxThisFrame/dt - vs) * (1 - exp(-dt/0.15))        // use getCoalescedEvents() for the path when available
u    = vs / Leff                                               // cat-lengths per second
q    = u < 0.15 ? 0 : u < 0.5 ? (u - 0.15)/0.35 : u <= 4 ? 1 : u < 8 ? 1 - 0.7*(u - 4)/4 : 0.3
if (settings.holdToPet && u < 0.15) q = 0.7
T    = zone == cat.favourite ? 3.5 : liked(zone) ? 5 : neutral(zone) ? 8 : Infinity
meter += dt * q / T
path  += q > 0.3 ? pathPxThisFrame / Leff : 0
if ((path >= 0.9 && sinceStroke >= 0.3) || (q > 0.3 && sinceStroke >= 0.9)) stroke()    // heart, tick, buzz(8)
if (meter >= 1) bliss()                                                                  // reset after 600 ms
```

| Rub (stroke length at rate, CLOSE on a phone, L = 152) | px/s | u | q | heart every | fill fav / liked / neutral |
|---|---|---|---|---|---|
| 40 px at 1.2 Hz | 96 | 0.63 | 1.0 | 0.9 s | 3.5 / 5 / 8 s |
| 80 px at 2 Hz | 320 | 2.1 | 1.0 | 0.43 s | 3.5 / 5 / 8 s |
| 100 px at 3 Hz | 600 | 3.9 | 1.0 | 0.3 s | 3.5 / 5 / 8 s |
| 120 px at 4 Hz (scrubbing) | 960 | 6.3 | 0.59 | 0.3 s | 5.9 / 8.4 / 13.5 s |
| 140 px at 6 Hz (frantic) | 1680 | 11 | 0.3 | 0.3 s | 11.7 / 16.7 / 26.7 s, ears go back |
| holding still | 0 | 0 | 0 | none | never (0.7 with Hold to pet) |

Wand: control point C = floorPoint(pointer lifted 56 px on touch); s = pointer speed / S; tip height = lerp(0.55, 1.35, smoothstep(0.25, 1.4, s)) with 80 ms attack and 350 ms release; string 0.60 m, 6 verlet points; feather 0.3x gravity.

Laser: dot = raycast(pointer lifted 56 px on touch) against static geometry, no smoothing; jitter 2 cm at 7 Hz after 300 ms under 0.1 m/s; catch allowed after 8-12 s of chase within 0.15 m at under 0.5 m/s; cats ignore a dot younger than 120 ms.

## 7. Reference files (scratch, safe to copy from)

Directory: /tmp/claude-0/-home-user-playground/e517b6ae-5cf2-50b6-9576-d88c61ffbde2/scratchpad/review-ux

| File | What it is |
|---|---|
| /tmp/claude-0/-home-user-playground/e517b6ae-5cf2-50b6-9576-d88c61ffbde2/scratchpad/review-ux/gesture-arbiter.mjs | 144-line pure-logic arbiter implementing R1-R7 and releaseVelocity(); emits tool:down, tool:tap, tool:dragstart, tool:drag, tool:release (with vx, vy), tool:longpress, tool:cancel, tool:hover, world:tap, doubletap, cam:orbit, cam:zoom, cam:release |
| /tmp/claude-0/-home-user-playground/e517b6ae-5cf2-50b6-9576-d88c61ffbde2/scratchpad/review-ux/gesture-arbiter.test.mjs | 46 unit tests for it (run with node) |
| /tmp/claude-0/-home-user-playground/e517b6ae-5cf2-50b6-9576-d88c61ffbde2/scratchpad/review-ux/arbiter-browser.mjs | Drives the arbiter with real Chromium multi-touch pointer events; the embedded page is the wiring recipe |
| /tmp/claude-0/-home-user-playground/e517b6ae-5cf2-50b6-9576-d88c61ffbde2/scratchpad/review-ux/camfit.mjs | project(), fitDistance() by bisection, the three zoom stops and on-screen cat sizes per viewport |
| /tmp/claude-0/-home-user-playground/e517b6ae-5cf2-50b6-9576-d88c61ffbde2/scratchpad/review-ux/throwsim.mjs | Flick estimator comparison on synthetic flicks (clean, sloppy, parked, braked) |
| /tmp/claude-0/-home-user-playground/e517b6ae-5cf2-50b6-9576-d88c61ffbde2/scratchpad/review-ux/throwmap.mjs | Throw mapping, tap-lob ballistics and petting cadence tables |
| /tmp/claude-0/-home-user-playground/e517b6ae-5cf2-50b6-9576-d88c61ffbde2/scratchpad/review-ux/friendsim.mjs | Friendship pacing simulation (thresholds as first argument) |
| /tmp/claude-0/-home-user-playground/e517b6ae-5cf2-50b6-9576-d88c61ffbde2/scratchpad/review-ux/hud-mock.html | HUD mock with the CSS for phone, landscape-compact, desktop and the title state; hud-shot.mjs measures it and writes the PNGs beside it |
| /tmp/claude-0/-home-user-playground/e517b6ae-5cf2-50b6-9576-d88c61ffbde2/scratchpad/review-ux/activation2.mjs, facts.mjs, iframe-facts.mjs | The platform measurements in section 0 |

Nothing under /home/user/playground was touched.
