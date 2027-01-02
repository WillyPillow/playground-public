// Shared vocabulary of the game: the data shapes that cross module boundaries.
// This file is the contract between the simulation (src/sim), the view (src/view), audio, particles and HUD.
// It contains only constants and JSDoc typedefs - no behaviour.
//
// CONVENTIONS
//   Units are metres, seconds, radians. +Y is up. The floor is y = 0.
//   A cat's "root" is the point on the ground (or on the surface it stands on) under the middle of its body.
//   A cat faces its local +Z. Its heading is `yaw`: forward = (sin yaw, 0, cos yaw), i.e. object.rotation.y = yaw.
//   Local +X is therefore the cat's LEFT side and local -X its right side.
//   The simulation never touches three.js scene objects; the view never changes simulation state.

// --------------------------------------------------------------------------------------------- postures

/**
 * How the cat is holding its body. The body blends between postures by itself (about 0.5 s; up to 0.9 s
 * for curl / side / belly), the simulation only names the target.
 *
 *  stand   on four legs. Also the posture while walking and running.
 *  sit     haunches on the ground, front legs straight, tail usually wrapped round the feet.
 *  loaf    paws tucked under the chest, compact bread-loaf shape.
 *  sphinx  lying upright, front legs stretched forward, head up.
 *  side    lying flat on one side, legs relaxed and extended.
 *  curl    curled into a ball with the tail around it, head down (sleeping).
 *  crouch  low stalking crouch, weight back, head level - the pose before a pounce.
 *  belly   rolled onto the back, belly up, paws in the air.
 *  rear    up on the hind legs, front paws free (reaching for a dangling toy, scratching a post).
 * @typedef {'stand'|'sit'|'loaf'|'sphinx'|'side'|'curl'|'crouch'|'belly'|'rear'} Posture
 */
export const POSTURES = Object.freeze(['stand', 'sit', 'loaf', 'sphinx', 'side', 'curl', 'crouch', 'belly', 'rear']);

// --------------------------------------------------------------------------------------------- actions

/**
 * Overlay actions. The simulation owns their timing: it sets pose.action = { name, t, ... } with t running
 * 0 -> 1 over `dur` seconds for one-shots, and for loops t is seconds since the action started.
 * The body only draws whatever the current { name, t } says, layered on top of the posture.
 *
 *  loop: true   keeps going until the simulation clears it (t = elapsed seconds).
 *  dur          default length in seconds of a one-shot.
 *  postures     postures the action is normally played in (the body should look right in each).
 */
export const ACTIONS = Object.freeze({
  groom: { loop: true, postures: ['sit', 'sphinx', 'side'] }, // lick a front paw, wipe it over the face
  eat: { loop: true, postures: ['stand', 'crouch'] }, // head down at a bowl or treat, small chewing bobs
  drink: { loop: true, postures: ['stand', 'crouch'] }, // head down, quick lapping
  sniff: { loop: true, postures: ['stand', 'sit', 'crouch'] }, // head stretched toward the target, nose working
  knead: { loop: true, postures: ['stand', 'sit', 'sphinx'] }, // front paws press alternately ("making biscuits")
  scratch: { loop: true, postures: ['rear', 'stand'] }, // front paws rake alternately down a post
  chatter: { loop: true, postures: ['sit', 'stand', 'crouch'] }, // jaw quivers at prey it cannot reach
  kick: { loop: true, postures: ['side', 'belly'] }, // hind legs bunny-kick a toy held by the front paws
  bat: { loop: false, dur: 0.34, postures: ['stand', 'sit', 'crouch', 'belly', 'rear', 'sphinx', 'side'] }, // fast paw swipe; uses action.side and action.target
  tap: { loop: false, dur: 0.7, postures: ['stand', 'sit'] }, // slow deliberate paw push (nudging things off tables)
  headbutt: { loop: false, dur: 1.1, postures: ['stand', 'sit'] }, // pushes forehead and cheek into the target
  stretch: { loop: false, dur: 2.6, postures: ['stand'] }, // front-down bow, then a long rear stretch
  yawn: { loop: false, dur: 1.7, postures: ['stand', 'sit', 'loaf', 'sphinx', 'side', 'curl'] },
  meow: { loop: false, dur: 0.75, postures: ['stand', 'sit', 'loaf', 'sphinx', 'side', 'rear'] }, // mouth opens with a small head lift
  shake: { loop: false, dur: 0.7, postures: ['stand', 'sit'] }, // quick head and shoulder shake
  startle: { loop: false, dur: 0.55, postures: ['stand'] }, // jolt: back arches, fur and tail puff
  hiss: { loop: false, dur: 0.9, postures: ['stand', 'sit', 'crouch'] }, // ears flat, mouth open, leaning away
  lickLips: { loop: false, dur: 0.6, postures: ['stand', 'sit', 'sphinx'] },
  slowBlink: { loop: false, dur: 1.5, postures: ['stand', 'sit', 'loaf', 'sphinx', 'side'] }, // the deliberate "cat kiss"
});

/**
 * @typedef {keyof typeof ACTIONS} ActionName
 *
 * @typedef {Object} ActionPose
 * @property {ActionName} name
 * @property {number} t          one-shot: progress 0..1.  loop: seconds since it started.
 * @property {'L'|'R'} [side]    which front paw / which side, where it matters (bat, tap, groom)
 * @property {Vec3} [target]     world-space point the action is aimed at (bat, tap, sniff, headbutt, eat)
 * @property {number} [intensity] 0..1, default 1
 */

// --------------------------------------------------------------------------------------------- pose

/**
 * Tail carriage.
 *  neutral   relaxed, gently curved, slow sway.
 *  up        straight up, tip slightly hooked (friendly greeting).
 *  question  up with the top third curled over (curious, playful).
 *  low       held below the back line (uncertain, stalking).
 *  tucked    wrapped tight against the body or under it (afraid, cold) - also the sit / loaf wrap.
 *  puffed    bottle-brush, arched (startled, zoomies).
 *  swish     slow wide side-to-side sweeps (focused, about to pounce, mildly annoyed).
 *  lash      fast hard whips (overstimulated, angry).
 *  twitch    only the tip flicks (interested, watching a bird, dreaming).
 * @typedef {'neutral'|'up'|'question'|'low'|'tucked'|'puffed'|'swish'|'lash'|'twitch'} TailMood
 */
export const TAIL_MOODS = Object.freeze(['neutral', 'up', 'question', 'low', 'tucked', 'puffed', 'swish', 'lash', 'twitch']);

/**
 * Ear set.
 *  neutral  relaxed, facing forward and slightly out.
 *  forward  pricked and rotated toward the point of interest (alert, hunting).
 *  side     "airplane ears", rotated out sideways (uneasy, irritated).
 *  back     rotated backwards (annoyed, overstimulated).
 *  flat     pinned flat against the skull (frightened, hissing).
 * @typedef {'neutral'|'forward'|'side'|'back'|'flat'} EarMood
 */
export const EAR_MOODS = Object.freeze(['neutral', 'forward', 'side', 'back', 'flat']);

/**
 * @typedef {Object} JumpPose   present while the cat is jumping
 * @property {'prep'|'air'|'land'} phase   prep = crouch and coil before take-off, land = absorbing the landing
 * @property {number} t          progress 0..1 within the current phase
 * @property {number} vy         vertical speed in m/s (positive = rising); 0 during prep and land
 * @property {number} pitch      body pitch in radians suggested by the trajectory (positive = nose up)
 * @property {'hop'|'leap'|'pounce'|'drop'} style
 */

/**
 * @typedef {Object} PetPose    present while the player's hand is stroking the cat
 * @property {'head'|'chin'|'cheek'|'back'|'rump'|'belly'|'tail'|'paw'} zone
 * @property {Vec3} point        world-space point of contact
 * @property {number} pressure   0..1
 * @property {number} liking     -1 (hates it) .. 1 (loves it): lean in, or shrink away
 */

/**
 * Everything the body needs to draw one cat for one frame. The simulation writes it, the view reads it.
 * The body adds life on top by itself: breathing, blinking, ear flicks, weight shifts, tail physics.
 *
 * @typedef {Object} CatPose
 * @property {Posture} posture
 * @property {number} speed        forward ground speed in m/s. Gait follows speed: walk < 0.9, trot < 2.0, gallop above.
 * @property {number} turnRate     d(yaw)/dt in rad/s; the spine and head should bend into the turn.
 * @property {number} stalk        0..1 how much the cat is creeping: lowers the body and slows the steps while moving.
 * @property {JumpPose|null} jump
 * @property {ActionPose|null} action
 * @property {Vec3|null} lookAt    world-space point of interest for the head and eyes, or null to look ahead / idle around
 * @property {TailMood} tail
 * @property {EarMood} ears
 * @property {number} eyeOpen      0 shut .. 1 wide open (blinking is added by the body; 0.25 reads as drowsy, 0.6 as content)
 * @property {number} pupil        0 thin slit .. 1 huge and round (hunting, playing, low light)
 * @property {number} mouthOpen    0..1
 * @property {number} purr         0..1 strength of the purr (a fine body tremor and deeper breathing)
 * @property {number} arousal      0 drowsy .. 1 wired; scales the tempo and amplitude of idle motion
 * @property {number} wiggle       0..1 butt wiggle before a pounce
 * @property {number} lean         -1..1 sideways lean of the body (rubbing against something); + is toward local +X
 * @property {PetPose|null} petted
 * @property {boolean} carrying    holding a toy in the mouth (keep the mouth slightly open, head level)
 * @property {boolean} asleep      eyes shut, slow breathing, occasional dream twitch
 */

/** @returns {CatPose} a neutral standing pose; copy it and change what you need */
export function defaultPose() {
  return {
    posture: 'stand',
    speed: 0,
    turnRate: 0,
    stalk: 0,
    jump: null,
    action: null,
    lookAt: null,
    tail: 'neutral',
    ears: 'neutral',
    eyeOpen: 1,
    pupil: 0.45,
    mouthOpen: 0,
    purr: 0,
    arousal: 0.4,
    wiggle: 0,
    lean: 0,
    petted: null,
    carrying: false,
    asleep: false,
  };
}

// --------------------------------------------------------------------------------------------- genome

/**
 * @typedef {'solid'|'tabby'|'tuxedo'|'bicolor'|'calico'|'tortie'|'point'|'spotted'} CoatPattern
 *
 * @typedef {Object} CoatDef
 * @property {CoatPattern} pattern
 * @property {string} base        main fur colour (hex)
 * @property {string} secondary   stripes / patches / mask / points
 * @property {string} tertiary    third colour (calico, tortie) or the white of chest, muzzle and paws
 * @property {string} eye         iris colour
 * @property {string} nose        nose leather
 * @property {string} pads        paw pads and inner ear
 *
 * @typedef {Object} CatGenome    what makes one cat look and sound like itself
 * @property {string} id          stable identifier, e.g. 'mochi'
 * @property {string} name        display name
 * @property {number} seed        seeds the coat pattern and the idle animation offsets
 * @property {number} size        overall scale: 0.8 (small) .. 1.15 (large). 1 = toy proportions, about 1.3x a real cat:
 *                                0.60 m nose to rump, 0.31 m at the shoulder, head about 0.19 m across (a third of the
 *                                body length), top of the head about 0.44 m when standing.
 * @property {number} chonk       0 lean .. 1 very round
 * @property {number} fluff       0 short-haired .. 1 long-haired (fuller silhouette, bushy tail, cheek ruff)
 * @property {number} earSize     0.85 .. 1.2
 * @property {number} tailLength  0.45 (bobtail) .. 1.15
 * @property {number} legLength   0.75 (short legs) .. 1.1
 * @property {CoatDef} coat
 * @property {{ pitch: number, rasp: number }} voice   pitch 0.75 (deep) .. 1.35 (squeaky); rasp 0 clear .. 1 croaky
 */

// --------------------------------------------------------------------------------------------- body (view)

/**
 * The drawable cat. Implemented by src/view/cat/body.js as createCatBody(genome) -> CatBody.
 *
 * @typedef {Object} CatBody
 * @property {import('three').Object3D} root
 *   Add this to the scene. The owner sets root.position (the cat's ground point), root.rotation.y (yaw)
 *   before every update; the body must never move, rotate or scale `root` itself. Size differences from
 *   genome.size are applied inside the body, below `root`.
 * @property {(dt: number, pose: CatPose, env: BodyEnv) => void} update
 *   Advances the animation by dt seconds toward the given pose. Must be deterministic: no Math.random(),
 *   no Date.now() / performance.now(); use env.time and a generator seeded from genome.seed.
 * @property {(name: AnchorName, out: import('three').Vector3) => import('three').Vector3} getAnchor
 *   World-space position of a named point on the body as of the last update (for particles, emotes, carried toys).
 * @property {(raycaster: import('three').Raycaster) => ({ zone: PetPose['zone'], point: import('three').Vector3, distance: number } | null)} pick
 *   Nearest hit of the ray on the cat's visible surface, with the body zone that was hit.
 * @property {() => void} dispose   frees geometries, materials and textures
 *
 * @typedef {'head'|'mouth'|'nose'|'crown'|'back'|'rump'|'tailTip'|'pawFL'|'pawFR'|'chest'} AnchorName
 *   crown = top of the head between the ears (where emote bubbles and hearts appear).
 *
 * @typedef {Object} BodyEnv
 * @property {number} time                  simulation time in seconds
 * @property {number} [groundY]             height of the surface under the cat (defaults to root.position.y)
 * @property {'full'|'reduced'} [motion]    'reduced' = keep idle fidgets and secondary motion subtle
 */

// --------------------------------------------------------------------------------------------- misc

/**
 * @typedef {{ x: number, y: number, z: number }} Vec3   a plain object or a THREE.Vector3
 */

// --------------------------------------------------------------------------------------------- personality

/**
 * Stable character traits, each 0..1. They bias what a cat chooses to do, never forbid anything.
 * @typedef {Object} Personality
 * @property {number} playful    eagerness to chase, pounce and keep playing
 * @property {number} energy     stamina and recovery (low = lazy, naps a lot)
 * @property {number} bold       approaches new things and the hand readily (low = shy, startles easily)
 * @property {number} cuddly     seeks petting and tolerates it for longer
 * @property {number} mischief   knocks things over, steals toys, ambushes other cats
 * @property {number} foodie     food motivation
 * @property {number} chatty     how often it vocalises
 * @property {number} social     seeks the company of other cats
 */

// --------------------------------------------------------------------------------------------- world layout

/**
 * The room as data. The simulation derives navigation, collisions and perches from it; the view draws it.
 * Everything is axis-aligned. The room is centred on the origin: x in [-width/2, width/2], z in [-depth/2, depth/2].
 * The back wall is at z = -depth/2 and the left wall at x = -width/2; the default camera looks in from the
 * front-right corner (+x, +z), so furniture goes against the back and left walls and the middle stays open.
 *
 * @typedef {Object} Layout
 * @property {{ width: number, depth: number, height: number }} room
 * @property {Furniture[]} furniture
 * @property {Solid[]} solids        every collision box in the room (derived from furniture)
 * @property {Surface[]} surfaces    every top a cat can stand or lie on (derived from furniture)
 * @property {Record<string, Spot>} spots   named places behaviours go to (see SPOT_NAMES)
 * @property {PropDef[]} props       small loose objects resting on surfaces that cats can knock off
 * @property {{ x: number, z: number, width: number, height: number, sill: number, wall: 'back'|'left' }} window
 *
 * @typedef {Object} Furniture
 * @property {string} id       unique, e.g. 'sofa'
 * @property {string} type     what to draw, e.g. 'sofa' | 'catTree' | 'coffeeTable' | 'bookshelf' | 'windowSeat' |
 *                             'box' | 'catBed' | 'scratchPost' | 'bowl' | 'rug' | 'lamp' | 'plant' | 'wallShelf' | 'toyBasket'
 * @property {number} x        centre of the footprint
 * @property {number} z
 * @property {number} y        height of its underside above the floor (0 for things standing on the floor)
 * @property {number} w        size along x
 * @property {number} h        total height
 * @property {number} d        size along z
 * @property {0|1|2|3} facing  which way its front faces: 0 = +z, 1 = +x, 2 = -z, 3 = -x
 * @property {Object} [params] type-specific dimensions shared by the collision shapes and the meshes
 *
 * @typedef {Object} Solid     an axis-aligned box things collide with
 * @property {string} id
 * @property {string} furniture  id of the furniture it belongs to
 * @property {number} minX
 * @property {number} maxX
 * @property {number} minY
 * @property {number} maxY
 * @property {number} minZ
 * @property {number} maxZ
 * @property {boolean} blocksFloor   true when a cat walking on the floor has to go round it
 * @property {boolean} [soft]        upholstered: toys land on it with a thud instead of a clack and barely bounce
 *
 * @typedef {Object} Surface   a flat top a cat can be on
 * @property {string} id
 * @property {string} furniture
 * @property {number} y        height of the surface
 * @property {number} minX
 * @property {number} maxX
 * @property {number} minZ
 * @property {number} maxZ
 * @property {'seat'|'top'|'platform'|'sill'|'bed'|'boxFloor'|'shelf'} kind
 * @property {number} comfort  0 hard .. 1 irresistibly soft (napping appeal)
 * @property {boolean} [enclosed] sides rise around it (the box, a cubby): cats feel hidden here
 *
 * @typedef {Object} Spot      a named place and the direction to face when there
 * @property {number} x
 * @property {number} z
 * @property {number} y        height of the ground at the spot
 * @property {number} yaw      heading to face once arrived
 * @property {string} [surface] id of the surface the spot is on, when it is not on the floor
 *
 * @typedef {Object} PropDef   a small loose object (mug, pencil cup, little plant pot ...)
 * @property {string} id
 * @property {'mug'|'cup'|'pot'|'pen'|'book'|'ball'|'remote'|'vase'} kind
 * @property {string} surface  id of the surface it starts on
 * @property {number} x
 * @property {number} z
 * @property {number} radius   collision radius
 * @property {number} height
 * @property {string} color
 */

/** Spots every layout must provide. */
export const SPOT_NAMES = Object.freeze(['food', 'water', 'scratch', 'windowWatch', 'bed', 'box', 'toyBasket']);

// --------------------------------------------------------------------------------------------- toys

/**
 * @typedef {'ball'|'yarn'|'mouse'} ThrowableKind
 *   ball   a light plastic ball with a bell inside: bouncy, rolls far, jingles.
 *   yarn   a soft ball of wool: barely bounces, rolls a little, can be carried.
 *   mouse  a fabric toy mouse: tumbles and slides, squeaks when bitten, the favourite thing to carry.
 *
 * @typedef {'hand'|'laser'|'wand'|'throw'|'treat'|'catnip'} ToolName
 */
export const TOOLS = Object.freeze(['hand', 'laser', 'wand', 'throw', 'treat', 'catnip']);
export const THROWABLES = Object.freeze(['ball', 'yarn', 'mouse']);

// --------------------------------------------------------------------------------------------- events

/**
 * Everything that happens is announced on the shared bus (src/core/events.js). Audio, particles, the HUD and
 * the Moments journal are driven by these and nothing else, so emit them faithfully and exactly once.
 *
 * In payloads: `cat` is the simulation's cat object (it has at least id, name, genome, pos, yaw),
 * `pos` is a plain { x, y, z } world position of where it happened, `toy` / `prop` are simulation objects
 * with at least { id, kind, pos }.
 *
 * Game
 *   'game:start'      {}                               the player pressed Play (sound may begin)
 *   'game:pause'      {}        'game:resume'  {}
 *   'env:mode'        { mode: 'day'|'evening' }
 *   'toast'           { text, kind?: 'info'|'tip'|'moment'|'refuse' }   ask the HUD to show a short message ('refuse': the answer
 *                     to an action that was not possible; shown ahead of anything waiting)
 *   'moment'          { id, title, text, cat? }        a Moment was unlocked for the first time
 *
 * Player and tools
 *   'tool:change'     { tool, prev }
 *   'laser:on'        { pos }                          'laser:off'  {}
 *   'wand:on'         {}                               'wand:off'   {}
 *   'wand:swish'      { pos, speed }                   the feather was whipped fast (speed in m/s)
 *   'toy:throw'       { toy, pos, speed }
 *   'toy:bounce'      { toy, pos, speed, on: 'floor'|'wall'|'furniture'|'soft'|'toy', cat? }   speed = impact speed in m/s;
 *                     'toy': another toy; 'soft' with cat: off that cat's body
 *   'toy:jingle'      { toy, pos, intensity }          the bell in the ball rang (0..1)
 *   'toy:squeak'      { toy, pos }                     the mouse was bitten
 *   'treat:drop'      { pos }                          a treat landed
 *   'catnip:drop'     { pos }
 *   'call'            { pos }                          the player called the cats
 *   'prop:nudge'      { prop, cat, pos }               a cat pushed a prop a little
 *   'prop:fall'       { prop, cat, pos }               a prop went over the edge
 *   'prop:land'       { prop, pos, speed }             it hit the floor
 *   'bird:arrive'     { pos }       'bird:leave' {}     'bird:chirp' { pos }
 *
 * Cats
 *   'cat:behaviour'   { cat, name, prev }              its current activity changed (see BEHAVIOUR_LABELS in the sim)
 *   'cat:vocal'       { cat, kind, intensity, pos }    kind: VocalKind below; intensity 0..1
 *   'cat:emote'       { cat, emote, pos }              emote: EmoteKind below
 *   'cat:jump'        { cat, pos, style }              take-off        'cat:land'  { cat, pos, impact }  impact 0..1
 *   'cat:pounce'      { cat, target, pos }             launched a pounce at a toy (target may be null)
 *   'cat:catch'       { cat, toy, pos }                caught what it was hunting
 *   'cat:miss'        { cat, toy, pos }                pounced and missed
 *   'cat:bat'         { cat, toy, pos, power }         swiped something with a paw; power 0..1
 *   'cat:bite'        { cat, what: 'treat'|'kibble', pos }   one crunch while eating
 *   'cat:lap'         { cat, pos }                     one lap while drinking
 *   'cat:scratch'     { cat, pos }                     one rake down the scratching post
 *   'cat:pet'         { cat, zone, liking, pos }       sent about four times a second while being stroked
 *   'cat:swat'        { cat, pos }                     had enough and swatted the hand (never harmful, just a no)
 *   'cat:sleep'       { cat }          'cat:wake'  { cat }
 *   'cat:zoomies'     { cat }                          the mad dash has begun
 *   'cat:box'         { cat }                          settled into the cardboard box
 *   'cat:greet'       { cat }                          came over to say hello
 *   'cat:gift'        { cat, toy }                     put a carried toy down within 0.6 m of the player's hand (never without one)
 *   'cat:friendship'  { cat, level, prevLevel }        its friendship level changed
 *   'cat:refuse'      { cat, token, why }              declined something, visibly. token: 'earFlick'|'oneEye'|'tailThump'|'lookAway'|'bury'
 *                                                      why: 'call'|'toy'|'blink'|'pet'|'full'
 *   'cat:slowblink'   { cat, returned }                answered the player's slow blink (returned is always true today)
 *   'cat:protest'     { cat }                          sat down and complained about a laser dot that can never be caught
 *   'cat:win'         { cat, what: 'feather', pos }    the player let it win: the catch was held on a slack string
 *   'cat:favourite'   { cat, toy, name }               its hidden favourite toy has shown itself; toy: lure kind, name: display name
 *   'cat:melt'        { cat, zone }                    the top of the petting bliss ladder (at most once a minute per cat)
 *   'cat:bellytrap'   { cat, pos }                     the belly was a trap: grabbed the hand and bunny-kicked (never harmful)
 *   'cat:catnip'      { cat, type, pos }               reached the roll on a catnip pile; type: 'mellow'|'hyper'|'possessive'|'immune'
 *   'cat:inspect'     { cat, toy }                     finished poking and sniffing a new, motionless thing
 *   'wand:tug'        { cat, pos }                     tug of war on the wand string (the cat has the feather in its mouth)
 *   Payload notes: 'cat:catch' carries clean: true (and the real toy or treat) when a laser hunt ended on something
 *   real; a pounce at the bare dot always ends in 'cat:miss' with toy: null. Listeners must ignore events and
 *   payload fields they do not know: the audio and the effects subscribe by name.
 *
 * @typedef {'meow'|'mew'|'trill'|'chirp'|'chatter'|'purr'|'hiss'|'growl'|'yowl'|'mrrp'|'yawn'} VocalKind
 *   meow    the standard call (wants something)        mew     small, high, short (kittenish, polite)
 *   trill   rising rolled greeting ("brrrp")           chirp   short excited upward squeak at prey
 *   chatter rapid stuttering "ek-ek-ek" at a bird      purr    one-off purr burst (the continuous purr comes from pose.purr)
 *   hiss    breathy warning                            growl   low displeasure
 *   yowl    long dramatic complaint                    mrrp    questioning grunt on being disturbed
 *   yawn    the little squeak at the end of a yawn
 *
 * @typedef {'heart'|'alert'|'question'|'sleep'|'music'|'anger'|'sparkle'|'hungry'|'dizzy'} EmoteKind
 */
export const VOCAL_KINDS = Object.freeze(['meow', 'mew', 'trill', 'chirp', 'chatter', 'purr', 'hiss', 'growl', 'yowl', 'mrrp', 'yawn']);
export const EMOTE_KINDS = Object.freeze(['heart', 'alert', 'question', 'sleep', 'music', 'anger', 'sparkle', 'hungry', 'dizzy']);

// --------------------------------------------------------------------------------------------- HUD state

/**
 * What the HUD shows. The game builds one of these every frame from the simulation and hands it to the HUD,
 * which must only re-render the parts that changed.
 *
 * @typedef {Object} HudState
 * @property {boolean} started          false while the title screen is up
 * @property {ToolName} tool            the selected tool
 * @property {ThrowableKind} throwable  which toy the Throw tool throws
 * @property {Record<ToolName, { enabled: boolean, cooldown: number, count?: number }>} tools
 *                                      cooldown: 0 ready .. 1 just used; count: remaining uses when limited
 * @property {HudCat[]} cats
 * @property {{ unlocked: number, total: number, list: HudMoment[] }} moments
 * @property {'day'|'evening'} mode
 * @property {boolean} muted
 * @property {number} volume            0..1
 * @property {string|null} hint         a one-line contextual tip, or null
 * @property {string|null} focusCatId   the cat the camera follows, or null
 *
 * @typedef {Object} HudCat
 * @property {string} id
 * @property {string} name
 * @property {import('./types.js').CoatDef} coat
 * @property {string} activity          short present-tense phrase, e.g. "napping in the sun", "stalking the red dot"
 * @property {'happy'|'playful'|'sleepy'|'hungry'|'grumpy'|'curious'|'scared'|'content'} mood
 * @property {number} friendship        level 0..5
 * @property {number} friendshipProgress 0..1 toward the next level
 * @property {{ energy: number, food: number, fun: number, affection: number }} needs   each 0 (empty) .. 1 (full)
 *
 * @typedef {Object} HudMoment
 * @property {string} id
 * @property {string} title
 * @property {string} text              what happened (shown once unlocked)
 * @property {string} hint              a nudge shown while still locked
 * @property {boolean} unlocked
 * @property {string|null} catName      who did it first
 */
