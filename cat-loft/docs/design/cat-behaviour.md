# Cat behaviour and charm

> Design reference produced by a specialist review before implementation. The reviewer sanity-checked the
> numbers in small throwaway simulations; treat them as strong defaults, not law.

## Verdict

The draft lists the right toys and behaviours, but it describes cats that react; people melt for cats that notice, consider, choose and sometimes decline. Build three things before anything else: an attention stack where ears answer within 150 ms even when the cat refuses, the full hunt sequence earned by prey-like motion, and petting as a consent conversation with visible warnings. A 40-line room director then keeps one cat awake and one gag per ~80 s; the need rates, utility scores and hunt timings below were checked in a headless simulation.

## Recommendations

### 1. Ears first: a layered attention stack that always acknowledges the player, even when the cat declines

*Priority: must · Effort: M · Area: cat brain + body: perception*

Put a stimulus bus between tools and cats. Everything interesting emits {kind: sight, sound or smell, pos, vel, salience 0-1, range}; values are in appendix I (treat-bag rustle 1.0 room-wide, crash 0.9, bird 0.7, bell 0.6, finger tap 0.5, laser dot or feather 0.3 + 0.6·preyScore, hand cursor 0.15). Each cat keeps one focus = argmax(salience × interest ÷ (1 + d/3)) with 1.3× hysteresis and answers in a fixed order with fixed latencies: ears 80-150 ms (the nearer ear turns to the source, and sleeping cats do this too), eyes and pupils 120-200 ms, head 250-350 ms (critically damped, about 14 rad/s, yaw ±80°, pitch ±45°), body turn 0.5-1.2 s and only if interest > 0.4, then a consideration pause of U(0.5, 1.5)·(1 + lazy) s before any locomotion. Ear latency is the one value personality never touches: it is the input-received signal. Whenever a cat decides not to act on a call or toy it must emit one refusal token within 300 ms: ear flick (both ears back 15° for 120 ms), one eye opening for 1 s, a single tail thump, or a slow look-away. A cat that says no is charming; a cat that does nothing looks like a bug. Define a presence point = the hand cursor if it moved in the last 4 s, otherwise the camera position, so touch players (no hover) are still looked at and cats can look at 'you' for comic beats. Deliver shared stimuli (bird lands, object crashes, laser switches on) to all cats with 80-250 ms per-cat jitter so heads turn as a wave, not in one frame.

### 2. Build the hunt as a seven-state sequence earned by prey-like motion, not triggered by proximity

*Priority: must · Effort: L · Area: cat brain + toys*

States and timings: NOTICE 0.1-0.3 s → FIXATE 0.5-1.5 s (+0.8·(1 − energetic)): freeze, head drops 15%, pupils to 0.9, whiskers forward, tail-tip twitch ±10° at 2-3 Hz → STALK 1.5-4 s: body at 0.6 height, creeps 0.15-0.45 m/s in 0.4-0.8 s bursts, freezes whenever the target has been still for 0.3 s, head held gimbal-still on the target while the shoulders roll; or CHASE when the target flees faster than 1.2 m/s or is more than 2 m off: 2.5-4.5 m/s with a 0.3-0.6 m overshoot skid on turns sharper than 90° on bare floor → WIGGLE 0.5-1.3 s (+0.5·(1 − energetic)) once within 0.5-1.6 m of a target slower than 0.6 m/s: rump ±3 cm at 5 rising to 7 Hz, hind paws treading, head and eyes locked, no sound; if the target moves more than 0.35 m, re-aim and resume with 60% of the time left → POUNCE: ballistic, flight time T = clamp(0.22 + 0.11·dist, 0.26, 0.48) s, aimed at target + velocity·T·skill with error σ = 0.04 + 0.12·arousal m, forepaws land first with a 100 ms squash → RESULT: caught if within 0.14 m (×1.6 after three misses in a row) → RESET 0.6-1.4 s of looking around, then FIXATE again. Entry is earned: interest += (preyScore·novelty·drive·(0.3 + 0.9·playful)·smoothstep(energy, 0.08, 0.3) − 0.13)·1.2·dt; commit when interest ≥ 0.2 + 0.55·(1 − playful); drive = 0.45 + 0.55·playNeed, so need motivates but never gates. preyScore (code in appendix E) peaks at 0.4-1.6 m/s, favours motion across or away from the cat, adds 40% after a 0.3-1.2 s pause (stop-and-go) and 50% for 3 s after the target slips behind furniture (the cat goes to the edge and waits in ambush for up to 5 s); it falls to 0.3 for motion straight at the face within 1 m (the cat hops back or bats) and to zero above 5 m/s (head-only tracking, like watching tennis). That gives the player a real skill: move like a mouse. Per-archetype values are in appendix E. Simulated with these numbers: first pounce about 5 s after the dot appears, and a lone cat pounces every 5.5 s.

### 3. Petting is a conversation: zones, stroke quality, a body that leans in, and a readable overstimulation ladder

*Priority: must · Effort: L · Area: hand tool + cat body*

Hit-test nine zones (cheek and chin, forehead and ear base, neck, back, tail base, flank, tail, paws, belly) with the like values and stimulation rates in appendix F. Per second of contact: bliss += 0.12·like·q and stim += rate·(1.3 − patient)·(1.8 if the hand is faster than 1.2 m/s)·(1.5 after 6 s on one zone)·(2 if like < 0), where stroke quality q = 1 at 0.08-0.5 m/s with the fur (head to tail), 0.5 against the fur, 0.8 for a still fingertip scratch on head zones. Untouched: bliss −0.05/s (so the purr lingers 3-8 s), stim −0.12/s, or −0.25/s if you pause at least 1 s with the hand still offered. Bliss ladder: 0.2 leans in, eyes narrow; 0.4 purr starts; 0.6 kneading, or paddling the air if lying down; 0.8 flops on its side, chin up; 1.0 melts: slow blink at the camera, heart burst, +3 XP (once a minute). That takes about 9 s on the cheeks and 21 s on the back. Stimulation ladder, stages at least 0.8 s apart: 0.45 tail-tip flick; 0.65 tail thump, ears 45° out, purr stutters; 0.85 skin ripples down the back, head whips round to the hand, purr stops; 1.0 a soft bap with sheathed claws (150 ms), then the cat hops 0.8-1.2 m away, sits with its back to you and grooms the spot for 3-5 s. Example timings on the back: Diva flicks at 6 s and baps at 12 s, Gremlin 7 and 14 s, Cuddlebug 13 and 27 s; cheeks last 19-59 s before the first flick, so some cats can only be melted by the chin, and finding that out is the puzzle. The body's answer is what sells it: the head pushes 2.5 cm into the hand and rolls up to 25° to offer the cheek; the chin lifts up to 35° for a hand under the jaw; a 2 cm bump travels along the spine under the stroke; at the tail base the rump lifts 4 cm and the tail goes to 80° for cats that like it; when the hand leaves, the cat leans after it up to 6 cm for 0.4 s. If you stop while bliss > 0.5 the cat head-bunts the hand within 5 s, and resuming then pays +3 XP. This rewards the real-world rule: three seconds of petting, then let the cat choose. The belly bypasses the ladder (see the belly-trap item).

### 4. Stage the first 60 seconds so every expectation lands without a tutorial

*Priority: must · Effort: M · Area: onboarding + director*

A newcomer expects, in this order: the cats notice me (1 s), one comes to me (15 s), touching works and it purrs (20 s), a toy produces the wiggle and pounce (30 s), the cats are different from each other (45 s), and something funny happens that I did not order (60 s). First run uses a fixed cast and placement (archetypes in appendix B): Apricot the Cuddlebug sitting mid-rug facing the camera with his tail wrapped; Inkwell the Gremlin at the rug edge batting a pen she has already knocked off the table; Nimbus the Wallflower in the box with only ears and eyes above the rim. Script, each beat yielding if the player does something else: all three heads track the presence point from the first frame; the first gesture (which also unlocks audio) makes Apricot trill, stand, raise his tail with a hooked tip, trot to the hand within 3 s and bunt it; his bliss starts at 0.35 this session so the first stroke purrs within 1 s; at about 12 s a hint chip points at the Laser; when the dot appears all heads snap round in a wave and Inkwell's commit threshold is halved for 20 s, so she wiggles 0.6 s and pounces within 4-6 s ('First pounce'); if the dot passes within 0.6 m of the box a grey paw shoots out and bats it without Nimbus leaving, which plants the shy-cat arc; at about 45 s Apricot flops belly-up beside the hand, and touching the belly springs the trap ('Belly trap'). Target by 60 s: one purr, one pounce, two Moments, three visibly different cats. Keep one rule from this for the whole game, the designated responder: if a tool is being used in a prey-like way and no cat has engaged within 4 s, halve the commit threshold of the best-suited awake cat until one does.

### 5. Energy changes the verb set, it never switches a cat off; run needs on the hunt, eat, groom, sleep cycle

*Priority: must · Effort: M · Area: cat brain: needs*

Rates, as seconds for a need to travel 0→1: energy drain 300 ÷ (activity × (1.6 − 1.2·energetic)); nap restore 140 × (0.7 + 0.6·lazy), waking at a random 0.78-0.95; hunger 540 (half speed asleep); play need 210 ÷ (0.25 + playful); groom 260, plus 0.3 after a meal and 0.1 after play; thirst 700. Activity multipliers are in appendix G (loaf 0.4, walk 1.0, solo play 2.2, toy chase 2.5, zoomies 4.0, plus 0.008 per pounce). Solo play cannot push play need below 0.30, a cat-cat chase 0.20, zoomies 0.15: only hunting with the player takes it to zero, so the player always matters. Energy selects the verb set instead of gating the cat: above 0.5 full hunt; 0.25-0.5 shorter stalks and no leaps above 0.6 m; 0.10-0.25 flop play (lies on its side, single-paw bats and traps, bliss gain ×1.5, overstimulation ×0.7, will sleep against the hand); below 0.10 sleep, as a 45-60 s power nap if the player caused it. After a satisfying hunt chain eat 15-22 s → lip lick → face wash 8-20 s → knead → circle → curl, so play is followed by a cozy valley in which petting pays best. Simulated idle room (default trio, 40 min × 8 seeds): the cats sleep 32, 19 and 29% of the time, naps average 70-84 s, awake bouts 180-280 s, about 3 behaviour changes per cat per minute. Under continuous toy play the two low-stamina cats flop at about 2.6 min and the Gremlin at about 4.3 min, just as the first napper wakes. On load guarantee at least two cats with energy ≥ 0.7 and play need 0.5-0.8, and never accumulate needs across absence.

### 6. Add a 40-line room director: awake floor, loud budget, lull breaker, pounce token

*Priority: must · Effort: S · Area: cat brain: director*

Four rules. (1) Awake floor: multiply a cat's sleep score by 0.8 when all but one of the others are asleep and by 0.25 when all the others are (unless its energy is below 0.08); if everyone is asleep anyway, wake the best-rested sleeper (energy ≥ 0.45) through the normal yawn-and-stretch chain. (2) Loud budget: mischief, zoomies, cat-cat chase and ambush share one slot plus a 12 s cooldown, and while the player has moved a prey tool in the last 3 s their scores are ×0.2. (3) Lull breaker: if no non-quiet behaviour has started anywhere for 25 s, cut one loafing or watching cat's timer to 1.5 s and re-pick with loaf ×0.3, watch ×0.5, sleep ×0.6. (4) Pounce token: one cat at a time may be in WIGGLE or POUNCE, with a 1.8 s room-wide gap after each landing and a 2.5 s personal lockout; the others keep stalking, flank, or watch. If the player gives no input for 90 s, lift rule 1 and let every cat settle: a room full of sleeping cats is a good screensaver, and the first input wakes one within 1.5 s. Simulated result with all rules (default trio): some new non-quiet behaviour starts every 8 s (median; 95th percentile 26 s, worst 35 s), a loud gag every 77-83 s and never closer than 19 s, zoomies about every 6-7 min; three cats on one dot make 16 pounces in the first minute, 3.6 s apart. Ablation: without rule 1 the whole room is asleep 1.8% of the time in stretches up to 58 s (7% and 75 s for a lazy trio); without rule 3 the longest lull is 88 s; without rule 2 loud events start within 1 s of each other.

### 7. Make tail, ears and spine the interface; cut emote bubbles to four uses

*Priority: must · Effort: M · Area: cat body + fx*

Drive tail (base elevation, tip hook, swish amplitude and frequency, puff), ears (yaw 0-150°, each independent), eyelids, pupils, crouch height and spine arch from the single mood-to-pose table in appendix A, blending over 0.25-0.4 s (80 ms for startles). Design for the silhouette first: on a 400 px screen a face is about 20 px, so make ears, tail thickness and eyes 20-30% larger than life, draw blissful closed eyes as two upturned arcs, and let a yawn or meow show as a pink mouth flash. Acceptance test: every row of the table is distinguishable at 60 px cat height with the sound off. Emote bubbles only for: '!' the first time a cat ever notices a given tool, a bowl icon while asking for food, a heart on a friendship gain of 2 XP or more, and zzz. No bubble for irritation: the warning ladder must be read from tail and ears, backed by the purr stuttering. Two aids for small screens: while petting for more than 1 s ease the camera 12-18% toward the cat and back on release (skip it if the player moved the camera in the last 2 s), and show an optional one-word mood chip on the cat being touched (twitchy, melting, plotting, sulking).

### 8. Friendship: earned by letting the cat choose, shown through behaviour, never lost

*Priority: must · Effort: M · Area: progression*

Levels at 15, 45, 100, 180 and 300 XP per cat. Sources, each capped so nothing can be ground: petting +0.5 per second while bliss ≥ 0.3 (max 12 a minute); cat asks for more and you resume +3; cat sniffs an offered hand +2 (once a minute); slow blink returned +4 (once per 45 s); treat eaten +2 for the first three in 2 min, then +0.5; pounce +0.5, catch +1.5, a hunt that ends in a real catch +4 (play max 15 a minute); came when called and was rewarded within 6 s +3; bowl refilled on request +5; you backed off when it retreated, or stopped at the first warning, +2; first time a Moment involves that cat +5. Anything the cat started counts double. A bap, belly trap or bolt changes XP by zero; it only dips a comfort value that recovers in under 30 s. Levels never drop and absence costs nothing. What each level looks like: 1 comes to sniff a hand held still for 4 s and takes treats near it; 2 approaches with tail up, purrs within 2 s, accepts back strokes; 3 bunts the hand unprompted, follows it for up to 12 s then sits 1 m off, comes when called about 6 times in 10, slow-blinks at you unprompted every 20-40 s; 4 kneads, flops belly-up beside you, sleeps against the hand, pushes in when you pet another cat, brings a toy; 5 greets you at session start and unlocks one payoff per archetype (Cuddlebug accepts belly rubs; Hunter fetches every throw; Loaf is asleep on your hand within 5 s; Wallflower is the first to greet you; Gremlin carries the knocked-off object to you; Diva comes when called). Pacing: focused on one cat about 18 XP a minute, so level 3 in 5-6 min and level 5 in about 17 min; spread over three cats about 8 XP a minute each, level 3 in about 12 min.

### 9. Give the shy cat a legible trust game: slow, still and patient wins

*Priority: must · Effort: M · Area: cat brain: fear and trust*

Model fear explicitly. Per second: fear += threat·(1 − bold)·(1 − 0.15·level), with threat = 0.5·min(closing speed, 3) ÷ (distance + 0.3) whenever the hand closes on her faster than 0.3 m/s, +0.6 if the hand is within 0.5 m and outside ±100° of where her head points, plus impulses of 0.5 for a crash and 0.3 for a toy landing within 1 m. Fear decays with time constant 5 + 10·(1 − bold) s, twice as fast in cover or with a friend (affinity ≥ 0.55) within 1.5 m. At 0.35 she freezes with one forepaw raised, ears half out, weight back; at 0.6 she retreats 2.5 m or to cover; at 0.85 she bolts at 4.5-5 m/s with her tail low. Green-light rule: she moves toward the hand only after it has been slower than 0.15 m/s for 1.5 s, and freezes mid-step if it exceeds 0.5 m/s within 2 m of her. She re-emerges after 8-20 s (ears, then eyes, then one step), in half that time if you moved the hand at least 1 m away within 2 s of her flinch (that also pays +2 XP, once per 30 s). She plays from cover: anything prey-like within 0.6 m of the box opening or the sofa edge gets a paw swipe every 0.8-1.5 s, and it counts as play. She eats a treat only if the hand is at least 1.8 − 0.35·level m from it. Catnip gives her +0.4 boldness for 60 s. After two bolts within a minute show one hint: 'Let her come to you.' Expected arc for a player who works at it: first hand sniff after about 2 min, first touch at level 2 (about 5 min), unprompted head-bunt at level 3 (about 10 min), all reachable without touching her, through blinks, distance treats and wand play at range.

### 10. The laser has no body: add frustration, a protest, and a real payoff

*Priority: should · Effort: S · Area: toys: laser*

Each pounce that lands on the bare dot adds 0.14 frustration; it decays 0.006 per second. From 0.6: chattering at the dot, tail lashing, wilder pounces (aim error +0.05 m). At 1.0, at most once per 3 min per cat: she sits down, thumps her tail, stares at the camera, gives one long complaint meow and ignores the dot for 12 s; the first time, show 'Red dots can't be caught. End the hunt on something real.' Payoff: if a pounce lands with a treat or toy within 0.15 m of the dot, the cat gets that instead: frustration to 0, play need −0.20, +4 XP, Moment 'Clean kill'. Dropping a treat within 5 s of the last pounce also counts (−0.6). Simulated: a lone cat reaches the protest after 50-58 s of unpaid laser, three cats sharing one dot after about 2 min. Laser-only gags, all cheap: dot switched off within 0.6 s of a landing → lifts the paw, looks under it, looks at you; dot held still for 2 s → two tentative pats, then a paw placed on it, the dot draws on top of the paw and the cat stares at its own foot; dot on a wall up to 0.9 m → stands with both paws on the wall, higher → leaps, reach 0.7 + 0.8·energetic·(0.5 + 0.5·energy) m; dot on another cat → pounces on that cat; dot on its own tail → 2-4 s tail chase; dot orbiting the cat faster than 3 rad/s within 0.5 m → spins up to two turns, then sits swaying for 1 s.

### 11. Slow blink as a player verb

*Priority: should · Effort: S · Area: hand tool*

With the Hand tool, hover on a cat's head without moving for 0.7 s (desktop), or press on it for 0.5 s without moving 8 px (touch; once the finger has moved the press is petting, including when it later rests). The player's own blink plays as top and bottom lids closing to 70% and reopening over 1.1 s. If the cat is awake with arousal and fear both below 0.5, it first turns to the camera, then answers after 0.6-1.8 s with probability clamp(0.35 + 0.1·level + 0.3·cuddly − 0.3·arousal, 0.15, 0.95): lids to 85% over 0.5 s, held 0.4 s, opened over 0.6 s, then a soft look away. Effects: fear −0.3, +4 XP (once per 45 s per cat), affection need −0.15, and a chance of 0.3 + 0.1·level that the cat walks over. A hunting or frightened cat answers with an ear flick only. From level 3 cats blink first when relaxed and looking your way; answering within 2.5 s pays +2 XP. It is the only affection verb that works at a distance, so it is the shy cat's main channel, and returning a slow blink is a documented real behaviour that cat owners recognise at once.

### 12. Belly trap, bap and sleepy refusal are announced jokes, and each is collectible

*Priority: should · Effort: S · Area: hand tool + cat reactions*

Belly: when a cat at level 2 or more flops belly-up, a 0.4 s hand dwell on the belly zone triggers GrabKick: all four paws clamp the hand for 1.0-1.5 s, hind legs bunny-kick at 8 Hz five to seven times, one play nibble, release, innocent stare, a lick of the paw. XP change zero; first time unlocks 'Belly trap'. The Cuddlebug at level 5 accepts belly rubs instead (stimulation rate 0.05). Bap: only after all three ladder warnings have played in that bout; then an 8 s window in which the cat leans away from the hand, and it returns with a bunt after 15-30 s if level ≥ 2. Sleepy refusal: calling a drowsy cat gets an ear flick, one eye opening for 1 s and a slow re-close; a laser dot within 0.3 m of a paw gets one bat without the head lifting; a gentle poke gets a 'mrrp?' and a paw laid over the eyes. Rules that keep this from frustrating: at least two warnings spanning 1.5 s before anything negative; the cost is seconds, never progress; the cat always forgives within 30 s; the first occurrence of each is a Moment whose one-liner teaches the rule; no hiss, ever.

### 13. The wand must be catchable, tuggable and winnable

*Priority: should · Effort: M · Area: toys: wand*

The feather reads as three kinds of prey by height and motion: dragged on the floor (below 0.1 m) it is a mouse → stalk and pounce, and cats also attack the trailing string halfway along; hovering or jittering at 0.2-0.6 m it is a bug → the cat sits up on its haunches and claps both paws; swung in arcs above 0.6 m it is a bird → vertical leap with a mid-air twist, both forepaws reaching. On a catch the feather is pinned under the paws for 0.3 s, then taken in the mouth: HoldPrey for 1.2-3 s with the rope's end node pinned to the mouth. If the string is stretched past 1.05× rest length for 0.4 s it becomes a tug: the cat leans back, shakes its head ±20° at 5 Hz and gives a low play-growl; past 1.25× for 0.6 s the feather slips free and the cat lunges again. If you give slack for 1.5 s while it holds, the cat wins: falls on its side, bunny-kicks 4-6 times, drops the feather, looks at you. Reward: play need −0.20, frustration to 0, +4 XP, that toy's novelty +0.1. Tune catch radius and feather drag so about one pounce in three catches. Dangled on a sleeping cat's nose: nose twitch, one bat with eyes still shut, then by personality a grumpy one-eyed look or an instant pounce. The wand is the shy cat's best toy because the string keeps the hand 1.5 m away: let her drag a caught feather 1 m toward her cover before she drops it.

### 14. Treats: the bag is a dinner bell; calling is conditioned, not guaranteed

*Priority: should · Effort: M · Area: toys: treats + hand call*

Selecting the Treat tool plays a bag rustle (8 s cooldown): every awake cat's ears snap round; cats with foodie ≥ 0.7 start trotting to the hand before anything is dropped; a sleeping foodie goes from asleep to wide-eyed in 0.4 s. Holding a treat over a cat for 1.2 s without dropping it makes it beg: sits up on its haunches and paws at the hand (the Cuddlebug stands full height; the Diva just stares and meows once). Eating: sniff 0.4 s, crunch 1.2-1.8 s, lip lick, then an expectant upward stare for 2-3 s. Each treat lowers hunger by 0.08; below 0.12 (0.03 for foodie ≥ 0.85) the cat sniffs it, looks at you, scrapes the floor around it three times as if burying it, and leaves, so no treat economy is needed. A cat with bold ≥ 0.8 and foodie ≥ 0.7 steals any treat within 2 m; the counter is to throw a decoy far away first. A rolling treat counts as prey. Calling is a tap on empty floor (finger tap plus a 'pspsps'): all ears swivel, always; P(come) = clamp(0.15 + 0.12·level + 0.2·bold + 0.25·hunger + 0.15·affection − 0.4 if asleep − 0.3 if busy, 0.02, 0.95) × callTrust, where callTrust loses 0.15 for each call that leads to nothing, gains 0.1 for each arrival rewarded within 6 s, and drifts back to 1 at 0.01 per second. On arrival the cat sits 0.3-0.5 m away and looks up for 3-5 s; if nothing happens it gives a short meow and wanders off. Spam the call and you get ear flicks: cats learn whether you mean it.

### 15. Mischief is boredom plus comic timing, with three ways to answer it

*Priority: should · Effort: M · Area: cat brain + world props*

Score: 1.5·smoothstep(playNeed, 0.4, 0.75)·(0.05 + 1.2·mischief)·(0.3 + energy)·itch(80 s), doubled when the player has petted another cat for 8 s or the cat's hunger is above 0.6. In the simulation that gives the Gremlin a knock-off about every 5 min and almost none for the others. Beats, about 5-6 s in total: jump onto the table; sniff the object 0.8 s; look at the camera 0.7-1.2 s (Gremlin always, others 30%); first tap slides it 3 cm; 0.5 s pause with another look at you; second tap, 5 cm; push; lean over the edge and watch it land for 1.2 s; slow satisfied tail swish. The 3-4 s before the push is the player's window: hold the hand under the edge to catch it, wave a toy in her view (she abandons with probability preyScore), or enjoy the crash. Put the object back while she is still on the table and she does it again within 3-6 s with shorter beats, up to three times. Five knockables with different physics: pen (rolls, and becomes a solo-play toy for 60 s), mug (thud, rolls in an arc), small plant pot, coaster stack (scatters), water glass (puddle decal; the cat shakes a wet paw three times and another cat drinks from the puddle). Limits: one knock-off per cat per 45 s; untouched objects tidy themselves back after 60 s. A loud landing makes every cat freeze for 0.3 s; the shy one bolts, the bold one comes to sniff, the culprit looks away.

### 16. Micro-chains that make a body read as a cat

*Priority: should · Effort: M · Area: cat body: animation*

Build chains, not single clips. Wake: eyes open 30% → ear flick → yawn 1.2 s (mouth wide, tongue curls, eyes shut, ears back) → front stretch 1.4 s (chest down, rump up, toes spread) → two steps each dragging one hind leg straight back for 0.5 s → 60% of the time a 3-5 s scratch at the post. Settle: sniff the spot → knead 3-8 s if it is soft (alternating forepaws at 1.2 Hz) → circle 1-2 turns → rear down, then front → loaf → after 10-20 s curl up, or lie on the side if the spot is warm. After eating: two lip licks, sit, face wash 5-8 s (lick the paw, 5-7 wipes over ear and eye, switch paws). After any embarrassment (missed jump, slid off a platform, lost the toy, bapped by a friend): freeze 0.3 s, glance around, groom chest or shoulder for 2-4 s as if nothing happened. Let 2-4% of jumps fail while arousal is above 0.6, never when calm: scrabble at the edge, hang, drop. Asleep: visible breathing at 0.3 Hz (0.45 Hz awake at rest, 1.5 Hz for 10 s after a hard chase), one ear turns to loud sounds, and 20-40 s in, 1-2 s of paw paddling at 4 Hz with whisker twitches and a muffled 'mrp'. Interrupted mid-groom by a hand within 0.5 m: freezes with a hind leg straight up and stares; 6% of grooms end with the tongue tip left out for 5-15 s. On bare floor a run starts with 150-250 ms of spinning paws. After a drop of more than 0.8 m, a quick front-paw shake. At a finger tap within 1.5 m, a 15-20° head tilt held for 1 s.

### 17. Per-toy habituation and a favourite toy make rotating tools natural

*Priority: should · Effort: S · Area: toys*

Each cat keeps novelty[toy] in the range 0.35-1.15: it loses 0.004 per second while the cat is engaged with that toy (1 → 0.35 in about 160 s) and regains 0.003 per second otherwise; when the player switches tools the new toy gets +0.15. That bump mirrors a real finding: a cat that has stopped playing starts again when the toy changes. Exit when bored: appeal below 0.13 for 6 s → the cat sits, grooms a shoulder and wanders off, which reads as a decision rather than a timeout. Each cat also has one hidden favourite toy (interest ×1.5, play XP ×1.5); the first time it shows, toast 'Inkwell loves the feather wand' and fill her profile card. Simulated: one toy holds a lone cat for 1.8-3.1 min; in a trio the low-stamina cats play one toy for about 2.6 min and the Gremlin for 3.8 min; switching at 150 s re-engages every cat that still has energy, so novelty and energy are the two limiters and play need is only the motivator.

### 18. Each throwable gets its own cat logic; anything new and still gets the tentative poke

*Priority: should · Effort: M · Area: toys: throwables*

Bell ball: the bell is a sound stimulus with 6 m range, so cats that cannot see it still orient; chase → bat → it rolls → chase again, self-sustaining for 10-25 s; if it stops under the sofa the cat lies flat and fishes with one foreleg for 2-5 s, then looks at you, and the hand can drag it out. Toy mouse: pounce → grab → CarryToy with head high, tail up and a muffled 'mrrow' through a full mouth; then by level and archetype it is dropped at the hand (level 3 and up, Hunter always: that is fetch), stashed in the bed or box, or flicked into the air with a paw and re-caught. Yarn: if budget is tight ship it as a soft slow ball with a 1 m trailing thread; the behaviour is grab plus side-lying bunny kicks. A toy dragged by the hand is prey like any other. Any new, motionless object (a thrown toy at rest, a fallen mug, a catnip pile, a stopped feather) gets the approach every cat owner knows: neck stretched, weight on the hind legs, one forepaw taps it two or three times and snatches back, then a sniff. Guarantee that at least one cat inspects every new object within 10 s; a room where things appear and nobody investigates does not contain cats.

### 19. Cat-to-cat life from an affinity matrix

*Priority: should · Effort: M · Area: cat brain: social*

Seed an affinity value per pair (first-run trio: Cuddlebug-Gremlin 0.75, Cuddlebug-Wallflower 0.60, Gremlin-Wallflower 0.35); it drifts 0.01 per shared nap or play, clamped to ±0.15 from its base. Nose-touch greeting when paths cross within 0.6 m (affinity ≥ 0.4, once per 90 s): both tails up, 1.2 s. Allogroom (affinity ≥ 0.6, both relaxed, within 0.4 m): 4-10 s of licking head and neck; 40% end with a bap → 2-4 s wrestle → both groom themselves for 3 s. Play chase: the initiator does a sideways arched hop for 0.6 s, the other flees for 3-6 s, roles swap once (probability 0.6), and it ends with both sitting 1 m apart looking away; always silent. Ambush: the Gremlin waits in the box; a cat passing within 0.8 m gets a 0.5 s wiggle and a pounce at the rump, and answers with a 0.4 m straight-up hop on all four feet. Co-nap: +0.3 to a sleep spot beside a sleeping friend (centres within 0.3 m); pairs with affinity below 0.4 keep at least 1 m apart. Perch dispute: a 1.5 s stare, then the less bold cat leaves with a tail flick. Jealousy from level 2: pet cat A for 6 s and cat B (cuddly ≥ 0.6, within 3 m) pushes its head under your hand. Zoomies spread to at most one other cat with probability 0.5·playful·affinity. A relaxed friend within 1.5 m adds 0.15 to the shy cat's boldness, so befriending the bold cat helps with the shy one.

### 20. Hunger is a request: follow me to the bowl

*Priority: should · Effort: S · Area: cat brain + world*

The bowl holds 6 meals (in the simulation each cat eats about 1.6 times per 10 min, so three cats empty it in about 12 min) and starts at 2 so the first request arrives in the first five minutes. Tap the bowl with the Hand to refill; the kibble pour is a 0.9 sound stimulus and everyone looks. When hunger is above 0.6 and the bowl is empty: the cat comes to within 0.5 m of the hand, gives a request meow and looks up; walks 1-1.5 m toward the bowl, stops and looks back over its shoulder; continues if the hand follows within 1.5 m, otherwise returns and repeats (three tries); at the bowl it sits and looks at the bowl, then the camera, and meows. Answering pays +5 XP. Insistence ladder: at 0.75 it paws at the hand and meows every 3-5 s; at 0.9 each archetype escalates in character (Gremlin knocks something over, Diva yowls, Cuddlebug sits with one paw in the bowl). Hunger never harms and is re-rolled to 0.2-0.5 on load, so nobody is punished for being away. The Diva starts the routine while the bowl is still 40% full, which is its own Moment. A cat that is purring and hungry gets a 350-450 Hz whine layered into the purr, as real cats do when soliciting food.

### 21. Catnip: four response types, a refractory period, and one cat who is immune

*Priority: should · Effort: M · Area: toys: catnip*

Sequence for responders, 35-60 s in total: approach and sniff 2 s → lick and chew 2-3 s → chin and cheek rub on the spot 3-5 s → flop and roll side to side 5-10 s → a type-specific phase → 60 s afterglow (stimulation ×0.7, bliss ×1.3) → 180 s refractory in which a new pile gets one sniff and nothing else. Types: mellow (Cuddlebug, Loaf) sprawls belly-up with a loud purr and a glazed stare for 15-25 s; hyper (Hunter, Wallflower) gets wild pupils, bunny-kicks the nearest toy for 3 s, runs zoomies for 8-12 s and stops in a sudden sit; possessive (Gremlin) sits on the pile and soft-baps any cat that comes within 0.6 m; immune (Diva, like roughly one real cat in three) sniffs for 1.5 s, looks at the camera, and walks away. For the Wallflower catnip also adds +0.4 boldness for 60 s, a legitimate shortcut into her trust arc. Catnip sprinkled on an object (toy, scratching post, bed, box) doubles its attraction and resets its novelty for 60 s, which is how a player moves scratching from the sofa to the post. At most two piles; each fades in 90 s.

### 22. Let a cat fall asleep on your hand

*Priority: should · Effort: S · Area: hand tool*

If the hand has drifted less than 3 cm for 5 s on floor, rug, sofa or bed, and a cat within 2 m is at level 3 or more (level 2 for Cuddlebug and Loaf) with energy below 0.5, it walks over, sniffs, circles once, lies down with its chin or a paw on the hand, purrs, and is asleep within 6-10 s. The hand is now parked: a ghost hand stays under the cat and the pointer is free for camera moves only. Any click in the world or change of tool withdraws it: head up, 'mrrp?', a 1.5 s look, then the cat either follows you or settles again. While parked: +1 XP per 5 s (max 12), the Moment 'Can't move, cat asleep' at 20 s, and a pill reading 'Apricot is asleep on your hand. Tap to slip away.' It works on touch because nothing has to be held down (the hand rests where you last tapped), and it gives the player a real cat-owner dilemma: disturb the cat or sit still. It also means a player who simply stops and watches is rewarded, which is true to cats.

### 23. Give every cat a voice and every sound a meaning

*Priority: should · Effort: M · Area: audio*

Per-cat pitch and timbre so players learn who is calling off-screen: Cuddlebug 380 Hz and warm, Gremlin 520 Hz and raspy, Wallflower 680 Hz, thin, often a silent meow (mouth opens, breath noise only), Hunter 560 Hz and chirpy, Loaf 320 Hz with a snore, Diva 480 Hz, long and loud. Repertoire with fixed meanings: trill (greeting, follow me, woken gently) rising 350→650 Hz over 0.3 s with a 25-30 Hz flutter; request meow 0.6 s rise-fall with a vowel sweep; demand meow 0.9-1.2 s falling, repeated every 3-5 s; question 'mrrp?' with a rising end; chatter at 8-12 clicks per second with a visible jaw quiver; play-growl at 90-120 Hz during a tug; purr as pulses near 25 Hz inside a 2.2 s breath cycle, louder on the inhale, gain following bliss. No hiss at the player anywhere. Limits: at least 6 s between meows per cat (Diva 3 s), at most one voiced call per 1.5 s in the room, purr ducked 6 dB under a meow, pitch jitter ±6% per call. Every vocal has a visual twin (mouth flash or jaw motion) so the game reads with sound off. Optional and cheap: pulse navigator.vibrate while a cat purrs under the finger where the host allows it.

### 24. Moments should teach and attach: failures count, the cat is credited, chance has a pity rule

*Priority: should · Effort: M · Area: journal*

Use the 30 in appendix C in four tiers: 8 firsts that a new player meets in the first five minutes, 8 play, 8 home life, 6 trust. Rules: every Moment is something a cat did, never a count of player actions; three are failures (Belly trap, Fair warning, Not impressed) so the gentle consequences pay out instead of costing; each fires once but records which cat did it and when, and the journal shows per-cat pips for the eight firsts so the shy cat's first purr is its own small event; a locked entry shows a one-line hint, not a blank; chance-based ones (Blep, Meant to do that, They see something) get a pity rule: after their precondition has occurred 5 times without the roll succeeding, force it. On fire: a 2.5 s toast with the one-liner, +5 XP for that cat, no pause. If budget allows, capture a 160×120 thumbnail at the instant of the trigger (render the scene to a small target from an auto-framed camera 1.2 m from the cat's head, keep it as a JPEG data URL, in memory when storage throws): the journal becomes an album of the player's own cats, which matters because downloads are unavailable in the host. The one-liners carry a true cat fact where one fits; keep that habit for any Moments added later.

### 25. A discoverable profile per cat, plus renaming

*Priority: could · Effort: M · Area: HUD + progression*

Hidden per cat: favourite petting zone (+0.3 like), disliked zone (−0.5), favourite toy (×1.5 interest), favourite nap spot (+0.4 spot score), and one dislike from {approached from behind, loud landings, the bell, wet paws}. The card shows '???' until the behaviour has been seen twice (for example bliss ≥ 0.6 reached on that zone, or three naps in that spot), then reveals with a toast in the journal's voice ('Nimbus: chin, yes. Tail, never.'). This ties friendship to knowing the cat rather than to repetition, and gives the mood chip something to build toward. Let the player rename each cat in an inline text field on the card (no prompt dialog; 12 characters), and let a double-tap on the portrait call that cat by name with a two-note motif unique to it. Real cats tell their own name from other words and often choose not to come: the Diva should answer with a meow and stay where she is.

## Risks

- **Layered latencies, consideration pauses and refusals are read as input lag or broken tools.** — Ear response within 150 ms is fixed and independent of personality; cap the consideration pause at 3 s; every refusal emits a visible token within 300 ms; the designated-responder rule guarantees that some cat engages within 4 s; halve commit thresholds for the first 20 s of each tool's first use.
- **Overstimulation bap, belly trap and bolting feel like punishment or bugs instead of charm.** — At least two warnings over 1.5 s (ladder stages 0.8 s apart), zero XP loss, forgiveness within 30 s, first occurrence is a Moment with a teaching one-liner, optional mood chip, purr stutter as an audio duplicate of the visual warning. On touch require a 0.4 s dwell for the belly and widen head zones ×1.3 because the finger hides the cat.
- **The shy cat is experienced as locked content: she runs and the player gives up.** — She plays from cover in the first minute (paw from the box); three progress sources need no contact (slow blink, distance treats, wand at range); she re-emerges within 20 s; one hint after two bolts; catnip gives 60 s of courage; first touch is reachable in about 5 focused minutes.
- **Everyone is tired at once: the player wants to play at minute 3-5 and the cats want to nap.** — Energy bands keep tired cats interactive (flop play, best petting state); stamina differs by cat so they tire in sequence (2.6 min vs 4.3 min in the simulation) and the first napper wakes as the last one flops; power naps of 45-60 s; the treat bag wakes foodies; on load at least two cats have energy ≥ 0.7. Re-run the simulation after any rate change.
- **Three cats on one toy become a pile-up, and overlapping gags turn the room into noise.** — Pounce token with a 1.8 s room gap (16 pounces a minute, 3.6 s apart in the simulation); one shared loud slot with a 12 s cooldown (never closer than 19 s in the simulation); loud autonomy ×0.2 while the player is using a prey tool; zoomies spread to at most one other cat.
- **Utility scores tuned by feel collapse into sameness. In my first passes every archetype slept 28-34% of the time and loud behaviours almost never won (0 to 0.4 a minute), because solo play drained the play need before mischief, chase or zoomies could score.** — Keep the solo-play floor of 0.30, wide trait multipliers (0.05-1.2 rather than 0.5-1.3), itch terms, and stamina scaling on both drain and nap length. Port the headless simulation into the repo as a test that asserts: all-asleep 0%, longest lull under 40 s, loud events 0.4-1.0 a minute, sleep share ordered Hunter < Gremlin < Cuddlebug < Loaf.
- **The behaviour list (about 45 behaviours across 6 archetypes) explodes and nothing gets polished.** — Follow the build order in appendix K: 16 core behaviours and the three first-run archetypes first. Later behaviours are short chains that reuse one pose set (sit, crouch, side-lie, rear-up, paw reach). Archetypes are parameter sets plus exactly one quirk each; no per-archetype code paths beyond that.
- **Mood cannot be read at diorama zoom on a phone, so the warning ladder and trust signals are invisible.** — Silhouette-first table, 20-30% exaggeration of ears, tail and eyes, squint test at 60 px, automatic 12-18% camera ease-in while petting, optional mood chip, and audio duplicates (purr stutter, chatter) for the two signals that matter most.
- **Synthesized cat voices land in the uncanny or annoying zone, especially demand meows on a loop.** — Make the purr the hero sound (low, warm, breath-modulated); cap meows per cat and per room; jitter pitch ±6%; give each cat a distinct register; provide a separate cat-voice volume control; make sure every vocal signal has a visual twin so muting loses nothing.
- **Mischief repeatedly undoes what the player set up and reads as harassment rather than character.** — One knock-off per cat per 45 s, three repeats at most per episode, auto-tidy after 60 s, suppression while a prey tool is in use, and three explicit player answers (catch it, redirect with a toy, enjoy it). Only the Gremlin does it often (about every 5 min in the simulation).
- **Chance-based Moments and quirks (blep, missed jump, joint stare) never happen for some players, and the journal feels unfair.** — Pity rule after 5 qualifying occasions, hint lines on locked entries, and an ambient deck that schedules each rare gag at least once per 10 minutes of presence.

## Cut or defer

- Emote bubbles as the main feedback channel: cut to four uses (first-notice '!', food-request icon, heart on a gain of 2 XP or more, zzz). Constant icons make cats read as game tokens and remove the fun of reading tail and ears.
- Visible need meters for energy, hunger, play and affection: do not show them. Needs should surface as requests and posture; four bars per cat turn the room into a spreadsheet. Keep one mood word.
- Any cost for neglect or absence (friendship decay, sad hungry cats, streaks, needs accumulating while away): cut entirely and re-roll needs on load. Guilt is the opposite of cozy.
- Guaranteed recall on 'call them': cut. A cat that always comes is a dog. Use a probability plus a guaranteed acknowledgement, with the call losing power if it is never rewarded.
- Uniform catnip reaction ('cats roll and zoom'): replace with four typed responses and a refractory period. A button that always plays the same animation is dead after two presses.
- Random 'chase each other' and any hissing or real fights, between cats or at the player: cut. Keep conflict to ears out, a soft bap, a puffed sideways hop, and a silent play chase with an invitation, one role swap and a calm ending.
- Fully unravelling yarn-ball physics: defer. Rope physics is already spent on the wand; ship yarn as a soft slow ball with a 1 m trailing thread and add unravelling later.
- Realistic sleep share: resist it. Real cats sleep 12-16 hours a day; compress to 15-40% by archetype with naps of 70-100 s, and never an unwakeable deep sleep.
- Bookshelf climbing, plant chewing and floor-lamp interactions as full behaviours: defer. Keep them as scenery with at most one sniff gag; vertical life is already covered by the cat tree, sofa, table and window sill.
- Hand 'pick up and drag': keep it to toys and table objects and do not extend it to lifting cats in the first version. A lift needs a whole extra rig state (the dangling long cat) and its own consent rules.
- Unlimited cursor-following and rubbing by friendly cats: cap following at 12 s, then the cat sits 1 m away. Constant following reads as a leash.
- Hearts on every petting tick and sparkles on cats: cut. One heart per meaningful gain, sparkles only on a Moment toast; the purr and the lean are the reward.
- Moments that count repetitions ('pet 100 times', 'play for 10 minutes'): do not add them. Every Moment should be a thing a cat did.
- A separate 'laser makes cats chase forever' loop: cut the endless version. Without frustration, habituation and a payoff, the laser becomes the only tool anyone uses and the cats become a cursor trail.

## Appendix

# Cat Loft: cat behaviour reference

**Conventions.** Traits and needs run 0..1. `S` = 1 − energy, `H` hunger, `P` play need, `G` groom need, `T` thirst, `C` cat-social need, `A` affection need toward the player, `L` friendship level 0-5. `sm(x,a,b)` = smoothstep. `itch(id,t)` = min(1, seconds since this cat last did `id` ÷ t). lazy = 1 − energetic; shy = 1 − bold; curious = (bold + playful) ÷ 2. Presence point = hand cursor if it moved < 4 s ago, else the camera position.

**(sim)** = checked in a headless simulation (idle room: 8 seeds × 40-120 simulated minutes; toy sessions: 12 seeds). The scripts are throwaway and live in `/tmp/claude-0/-home-user-playground/e517b6ae-5cf2-50b6-9576-d88c61ffbde2/scratchpad/review-cats/` (`sim.mjs`, `summarize.mjs`, `laser.mjs`, `petting.mjs`). Everything needed from them is repeated here. Values without the mark are design proposals.

## A. Body language: mood → pose targets

Tail = base angle above horizontal. Ears = yaw: 0° forward, 90° sideways ("airplane"), 150° flat back. Eyes = lid opening 0-1 / pupil 0.15 (slit) to 1.0 (round); add 0.3 to the pupil in dim light, cap it at 0.3 inside the sunbeam unless aroused. Blend rows over 0.25-0.4 s; "spooked" snaps in 80 ms. The first column doubles as the HUD mood word.

| Mood | Tail | Ears | Eyes: lids / pupil | Posture | Voice |
|---|---|---|---|---|---|
| content | 10-20°, loose, swish ±8° @ 0.3 Hz; wraps the paws when sitting | 0-15°; idle radar flick every 3-6 s | 0.75 / 0.35; blink every 4-8 s | weight even, spine neutral | none, or a short "mrp" |
| greeting | 85-90°, tip hooked forward 30° (question mark); base quivers 12 Hz for 0.5 s at L≥4 | 0° | 0.8 / 0.4 | trot, head high; cheek rub then flank rub, figure-8 round the hand | trill, short meow |
| melting (petted) | rises to 60-80° under back strokes, tip curls over the hand | 10-30°, soft | 0.4 → 0.2 as bliss rises; closed upturned arcs at 1.0 | leans into the hand, head rolled to offer the cheek, forepaws knead; flops at bliss 0.8 | purr |
| curious | 30-45°, still; tip twitch ±5° @ 1 Hz | 0°, erect, both on target | 0.95 / 0.55 | neck stretched, weight forward, a forepaw may hover; head tilt 15-20° | "mrrp?" |
| hunting | −10 to 0°, straight out and low; tip twitch ±10° @ 2-3 Hz | 0°, locked | 1.0 / 0.9; no blinks | body ×0.6 height, head low and gimbal-still, elbows out, whiskers forward | silent |
| wiggle | flat, stops dead, one lash ±25° at launch | 0° | 1.0 / 1.0 | rump ±3 cm @ 5→7 Hz, hind paws tread, head frozen | silent (Hunter: one chirp) |
| zooming | 60-90° or an inverted U, puff ×1.4-1.5 | 60-90° sideways ("crazy ears") | 1.0 / 1.0 | arched sideways hops, 4-5.5 m/s, skids | optional "mrrrOW" at the start |
| asking (food, attention) | 80°, tip waves ±20° @ 1.5 Hz | 0° | 0.9 / 0.5; stares at you, then at the bowl | sits square to you; paws at the hand; walks ahead and looks back | request meow, then demand meow |
| sleepy | wrapped round the body | 20-40°, drooping | 0.3 → 0.1, long blinks | loaf; head sinks, jerks up, sinks | sigh |
| asleep | wrapped or limp; tip twitches in dreams | 30°; one ear turns to loud sounds | closed; lid flutter in dreams | curl, side-lie in sun, belly-up when very safe; breathing 0.3 Hz | snore (Loaf); muffled "mrp" |
| twitchy 1 / 2 / 3 (overstimulated) | tip flick ±15° @ 2 Hz / thump ±30° @ 1.5 Hz / lash ±45° @ 3 Hz | 20° / 45° / 80° | 0.7 / 0.4, then 0.8 / 0.6, then 1.0 / 0.85 | still / skin ripple, shoulders tense / head whips to the hand and freezes | purr steady / stutters / stops |
| wary | −20°, low and close to the body | 45-60°, each ear swivelling separately | 1.0 / 0.75 | weight back, body ×0.8, one forepaw raised mid-step, neck pulled in | silent meow |
| spooked | puff ×1.8; arched, then tucked to −40° when running | 120-150°, flat | 1.0 / 1.0 | arched sideways stance with body puff ×1.06, or a low fast bolt | short "pff"; never a hiss |
| frustrated | lash ±35° @ 2.5 Hz | 0° but twitching | 1.0 / 0.9 | sits or crouches, jaw quivers | chatter "ek-ek-ek", complaint meow |
| blissed-out (catnip) | loose, flops about | 30° | 0.5 / 0.9, glazed, does not track | chin rub, rolls side to side, paws in the air | loud purr, odd chirps |
| sulking | wrapped tight, single thumps | 60°, turned back toward you | 0.6; looks away, glances back every 3-4 s | sits back-to-you 0.8-1.2 m off; grooms a shoulder | none |
| smug | 45°, slow swish ±15° @ 0.5 Hz | 0° | 0.6 / 0.4, looking at the camera | sits upright at the scene, or peers over the edge | none; maybe a slow blink |
| trusting (belly up) | limp on the floor | 20° | 0.3 / 0.35 | on its back, forepaws folded, hind legs splayed | purr |

Rig needs implied by this table: 2 ears with independent yaw and a flatten value; tail of at least 6 segments with base angle, tip curl and radius scale; upper and lower lids; pupil x-scale; head yaw ±80°, pitch ±45°, roll ±25°; jaw open; whisker angle; spine arch; crouch height; rump lift; per-paw IK for bat, knead and reach; body puff scale; a small tongue quad.

## B. Archetypes, first-run cast, names

| Archetype | playful | energetic | bold | cuddly | mischief | vocal | foodie | patient | catnip | Coat, build | Signature quirk |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Cuddlebug | .50 | .45 | .85 | .95 | .25 | .60 | .90 | .85 | mellow | orange tabby, chunky | Kneads anything soft, then claims your hand; pushes in when you pet someone else |
| Hunter | .95 | .95 | .70 | .40 | .50 | .45 | .50 | .40 | hyper | brown tabby, lanky | Chirps before every pounce; carries the toy mouse back to you |
| Loaf | .35 | .15 | .60 | .65 | .10 | .20 | .75 | .95 | mellow | cream, round | Plays lying down: traps the dot under one paw and rests his chin on it; scoots to stay in the sunbeam; snores |
| Wallflower | .60 | .55 | .10 | .70 | .15 | .15 | .45 | .55 | hyper + brave | grey, small, big eyes | Plays with one paw from inside the box; silent meow; advances only while your hand is still |
| Gremlin | .85 | .80 | .90 | .45 | .95 | .55 | .70 | .35 | possessive | tuxedo | Looks you in the eye before pushing things off; steals catches and treats; ambushes from the box |
| Diva | .45 | .50 | .65 | .35 | .40 | .90 | .60 | .15 | immune | calico, plumed tail | Answers when called but does not come; one exact pounce, then walks off; owns the top perch; the bowl is "empty" at half full |

Add seeded jitter of ±0.08 to every trait per cat. Coats follow common folk stereotypes so players guess right before they know.

**First-run cast:** Apricot (Cuddlebug), Inkwell (Gremlin), Nimbus (Wallflower): one instant friend, one show-off for the toys, one long-term goal. Affinity: Apricot-Inkwell 0.75, Apricot-Nimbus 0.60, Inkwell-Nimbus 0.35.

**Names (12):** Apricot, Inkwell, Nimbus, Crumpet, Sesame, Dumpling, Thimble, Junebug, Toffee, Fig, Bobbin, Pretzel. Screened against the fictional and celebrity cats I know of; no list is exhaustive, so re-check before shipping. Tempting names that are taken and must stay out: Mittens, Luna, Salem, Oliver, Milo, Mochi, Smudge, Marmalade, Waffles, Bagel, Truffles, Sprinkles, Ginger, Willow, Poppy, Nacho, Felix, Tom, Figaro, Snowball, Goose, Binx, Church.

## C. Moments (30)

Rules: each fires once per save and records the cat and time; +5 XP to that cat; 2.5 s toast, no pause. "On screen" = the cat's head is inside the camera frustum. Behaviour names match section D.

| # | Title | One-liner | Exact trigger |
|---|---|---|---|
| | **Firsts** | | |
| 1 | Hello, you | A cat sniffed your fingers: the feline handshake. | `SniffHand` completes: hand slower than 0.15 m/s within 0.35 m of the cat's nose for 1.0 s; cat awake, fear < 0.35. |
| 2 | Motor running | First purr: about 25 pulses a second, all for you. | A purr caused by petting stays on for 3 s without a break (bliss ≥ 0.4). |
| 3 | First pounce | Wiggle, launch, glory. | Any cat leaves the ground in `Pounce` at a player-controlled target (laser dot, feather, dragged or thrown toy). |
| 4 | Slow blink | You said "I trust you" in cat. They said it back. | `SlowBlinkReturn` finishes within 3 s of a player blink gesture. |
| 5 | If I fits, I sits | The box was the best purchase all along. | A cat stays in `SitInBox` for 5 s while the box is on screen. |
| 6 | Gravity check | It was on the table. Now it is not. | A table object ends more than 0.3 m below the table top within 1.5 s of a cat's `PawPush` contact. |
| 7 | Belly trap | The belly is a display of trust, not an invitation. | Hand dwells 0.4 s on the belly zone of a cat without belly privileges and `GrabKick` starts. |
| 8 | Ek-ek-ek | Chattering at a bird that will never be caught. | A cat is in `Chatter` for 2 s while the bird is on the sill. |
| | **Play** | | |
| 9 | Got it! | You let them win. Good human. | Feather is in `HoldPrey` and the string stays slack (≤ 1.0× rest length) for 1.5 s, so `VictoryKick` starts. |
| 10 | Clean kill | Every hunt needs an ending: the dot led to something real. | A pounce at the laser dot lands with a treat or toy ≤ 0.15 m from the dot and the cat eats or grabs it within 2 s. |
| 11 | Where did it go? | It was right under this paw. Checked twice. | Laser switched off ≤ 0.6 s after a pounce landing whose forepaws were ≤ 0.25 m from the dot; `CheckUnderPaw` plays. |
| 12 | Air cat | Briefly, gloriously, a bird. | In `WandLeap`, a forepaw touches the feather at ≥ 1.0 m above the floor. |
| 13 | Special delivery | Announced with a muffled mrrow, dropped at your fingers. | A cat in `CarryToy` releases the toy ≤ 0.6 m from the hand cursor (`GiftToy`). |
| 14 | Friendly fire | The dot was on his tail. She had no choice. | A cat takes off in `Pounce` while the laser dot is inside another cat's body capsule, and lands on that cat. |
| 15 | Paw from the void | She is not coming out. She is absolutely playing. | A cat that is ≥ 80% hidden (in the box or under the sofa) bats a player-controlled target 3 times within 10 s. |
| 16 | Nip trip | Sniff, chew, rub, roll: a ten-minute holiday in forty seconds. | A cat completes ≥ 5 s of the roll phase of `CatnipSeq` on a pile the player sprinkled. |
| | **Home life** | | |
| 17 | Making biscuits | Kneading: a kitten habit kept for the truly comfortable. | `Knead` runs 4 s on a soft surface with the cat on screen. |
| 18 | Zoomies! | Officially a "frenetic random activity period". | A `Zoomies` not caused by catnip lasts 6 s. |
| 19 | Meant to do that | Nothing happened. You saw nothing. | `JumpFail` is followed within 1 s by `DisplacementGroom`, cat on screen. |
| 20 | Cuddle puddle | Warmth shared is warmth doubled. | Two cats are asleep with centres ≤ 0.3 m apart for 10 s. |
| 21 | Blep | Tongue out. Nobody tell them. | `tongueOut` is true for 3 s while that cat's head is on screen and the camera is within 3.5 m. |
| 22 | They see something | There is nothing there. Probably. | Two cats are in `StareAtNothing` at targets ≤ 0.3 m apart for 3 s. |
| 23 | Starving (allegedly) | The bowl is half full. This is an emergency. | A cat gives the `SolicitFood` meow at the bowl while the bowl is ≥ 40% full. |
| 24 | Treat thief | That one was not for you. | A treat dropped ≤ 0.5 m from cat A, who was approaching it, is eaten by cat B (`StealTreat`). |
| | **Trust** | | |
| 25 | Fair warning | Tail flick, ears out, skin ripple. They did tell you. | `Bap` fires after all three overstimulation warnings showed in the same petting bout. |
| 26 | Asked nicely | You stopped. They asked for more. | Petting stops within 2 s of the first warning (stim 0.45-0.65) and the same cat `Bunt`s the hand within 5 s. |
| 27 | Not impressed | One cat in three is immune to catnip. Meet yours. | A catnip-immune cat finishes sniffing a pile (1.5 s), looks at the camera and walks away. |
| 28 | Can't move, cat asleep | The most binding contract known to science. | `SleepOnHand` with the cat asleep on the parked hand for 20 s. |
| 29 | Out of the box | She came to you, on her terms, in her time. | A cat with bold ≤ 0.2 completes `Bunt` or `RubHand` on the hand for the first time. |
| 30 | Welcome home | Tails up, straight to you. They remembered. | At session start, or when the tab becomes visible after ≥ 5 min hidden, at least one cat with L ≥ 3 completes `GreetAtStart`. |

Pity rule for 19, 21 and 22: after the precondition has happened 5 times without the roll succeeding, force it. Locked entries show a hint line (29: "Someone small is watching from the box.").

## D. Utility AI sketch

**D1. Selection and interruption**

```
on behaviour end, and every 0.5 s (staggered per cat) for interrupt checks:
  score[b] = formula(b) * cooldownOK(b) * directorMods(b)
  if b == previousBehaviour: score *= 0.35          // no immediate repeats (except Sleep)
  if score > 0: score += U(0, 0.12)                 // noise
  choose by softmax(temperature 0.07) over the top 3
interrupts: same class: challenger needs +0.25 and the current behaviour must have run 4 s
            higher class: after the cat's consideration pause;  reflex: at once
classes:    R reflex > P1 player prey > P2 player social > N needs > I idle
```

**D2. Autonomy** (all formulas and durations sim)

| Behaviour | Score | Duration | Notes |
|---|---|---|---|
| Sleep | 1.5·sm(S,.5,.85)·(.6 + .8·lazy); director ×.8 if all but one other cat is asleep, ×.25 if all others are (unless energy < .08) | until energy ≥ U(.78,.95): 70-100 s | spot bonus: sunbeam +.3, beside a sleeping friend +.3, bed +.2, top perch +.15, box +.1; Settle chain before, Wake chain after |
| Loaf | .12 + .65·sm(S,.3,.7) + .15·lazy | 18-40 s | quiet |
| Watch | .24; +.7·(.4 + playful) while the bird or fly is present | 9-22 s | quiet; goes to the sill or a perch with line of sight; `Chatter` bursts of 2-4 s |
| Groom | .10 + G^1.5 | 8-20 s | also the displacement behaviour |
| Eat | 1.6·sm(H,.45,.8), bowl not empty | 15-22 s | then lip lick and face wash |
| Drink | 1.2·sm(T,.5,.85) | 6-10 s | laps at 3.5-4 Hz |
| Wander | .34·(.4 + energy)·(.6 + .6·curious) | 5-12 s | |
| Explore | .36·(.4 + energy)·(.4 + .9·curious)·itch(60) | 6-12 s, cooldown 20 s | sniff an object, the shelf, the box; new objects first |
| Perch | .40·(.5 + .5·energy)·(.5 + .5·bold)·itch(90) | 14-35 s, cooldown 30 s | suggested and not simulated: use max(bold, shy) so shy cats seek height too |
| Scratch | .12 + .8 for 12 s after waking, otherwise + .25·itch(150) | 4-7 s, cooldown 60 s | post; sofa arm when mischief ≥ .6 |
| SoloPlay | 1.1·sm(P,.35,.7)·(.4 + energy)·(.15 + 1.1·playful)·(.5 + .5·itch(40)) | 10-24 s | bat a found object, toss the toy mouse, chase own tail |
| Mischief | 1.5·sm(P,.4,.75)·(.05 + 1.2·mischief)·(.3 + energy)·itch(80) | 6-10 s, cooldown 45 s | loud; knock-off choreography with `PawPush` |
| Zoomies | 1.7·(.4 + .6·sm(P,.3,.7))·sm(energy,.5,.85)·(.1 + 1.1·playful)·min(1, seconds since any zoomies ÷ 360)³ | 8-15 s, cooldown 120 s | loud; the room-wide timer makes it a set piece |
| Social | .75·sm(C,.3,.8)·(.3 + .7·bold), needs an awake partner; × affinity (not simulated) | 6-14 s, cooldown 25 s | nose touch, sit together, allogroom |
| Chase | 3.0·sm(P,.4,.75)·sm(energy,.35,.75)·(.1 + playful)·(.4 + .6·bold)·itch(90), needs a partner | 6-12 s, cooldown 60 s | loud; invitation hop, one role swap, calm ending |

Director (sim): one loud slot plus 12 s cooldown; lull breaker after 25 s without a non-quiet start (cut a quiet cat's timer to 1.5 s; loaf ×.3, watch ×.5, sleep ×.6); relief wake of the best-rested sleeper (energy ≥ .45) if all are asleep; all of it suspended after 90 s without player input.

**D3. Player-facing behaviours** (design)

| Behaviour | Class | Trigger or score | Duration |
|---|---|---|---|
| WatchHand | overlay | awake and interest in the presence point > .15 | continuous; head, eyes, ears only |
| Hunt: Notice, Fixate, Stalk or Chase, Wiggle, Pounce, Result, Reset | P1 | interest ≥ commit (section E); pounce token for Wiggle and Pounce | cycle 5-8 s; one toy holds a cat 2-3 min (sim) |
| AmbushWait | P1 | target went out of sight < 3 s ago | up to 5 s at the occluder edge |
| LazyBat | P1 | energy .10-.25 and target within .5 m | one bat every 3-5 s, lying down |
| HoldPrey, Tug, VictoryKick | P1 | wand or toy caught | 1.2-3 s; up to 6 s; 1.5 s |
| CarryToy, then GiftToy, Stash or TossSelf | P1 | toy mouse grabbed; gift if L ≥ 3 or Hunter | carry 3-8 s |
| FishUnder | P1 | toy at rest under the sofa | 2-5 s, then looks at you |
| TentativePoke | P1 | new motionless object within 4 m | 2-3 s |
| ApproachTreat, Beg, EatTreat, SnubTreat, StealTreat | P1 | bag rustle or smell; hunger and trust gates | approach ≤ 4 s; eat 1.6-2.2 s; beg ≤ 4 s |
| CatnipSeq | P1 | pile within 2.5 m, not refractory | 35-60 s, then 60 s afterglow, 180 s refractory |
| Protest | P1 | laser frustration ≥ 1, once per 3 min | 12 s |
| ApproachHand | P2 | hand slower than .15 m/s for 4 s; score A·(.4 + cuddly) + .3·curious; L ≥ 1 | up to 5 s |
| SniffHand | P2 | hand still within .35 m of the nose for 1 s | 1-1.5 s |
| Bunt, RubHand | P2 | L ≥ 2 after petting, L ≥ 3 unprompted; A > .4 | 1-3 s |
| FollowHand | P2 | L ≥ 3 and A > .5 | up to 12 s, then sits 1 m off |
| BePetted, with Knead and FlopRoll | P2 | hand contact and fear < .6 | while touched; ladders in section F |
| SlowBlinkReturn | P2 | player blink; probability clamp(.35 + .1·L + .3·cuddly − .3·arousal, .15, .95) | 1.5 s |
| ComeWhenCalled | P2 | clamp(.15 + .12·L + .2·bold + .25·H + .15·A − .4·asleep − .3·busy, .02, .95) × callTrust | travel up to 6 s, waits 3-5 s |
| SolicitFood | P2 | H > .6 and bowl empty (Diva: bowl under half) | up to 3 loops of about 8 s |
| SolicitPlay | P2 | P > .75, L ≥ 2, no input for 10 s: drops a toy at the hand | 6-10 s |
| SolicitAffection, JealousPushIn | P2 | A > .7 and L ≥ 2; or another cat petted for 6 s | 6-10 s; 2-4 s |
| SleepOnHand | P2 | hand still 5 s, L ≥ 3 (Cuddlebug, Loaf: 2), energy < .5, within 2 m | until the hand is withdrawn |
| GreetAtStart | P2 | session start, L ≥ 3 | 3-5 s |

**D4. Reflexes and automatic chains** (design)

| Behaviour | Trigger | Duration |
|---|---|---|
| Startle | fear impulse ≥ .5 within 3 m; straight-up hop if it came from behind | .4-1.2 s, then DisplacementGroom or Retreat |
| Freeze, Retreat, Bolt, Hide, Peek | fear ≥ .35, .6, .85 | freeze .5-1.2 s; hide 8-20 s; peek before stepping out |
| Bap, then Sulk | stim ≥ 1.0 after all three warnings | .15 s, hop away, 3-5 s grooming, 8 s leaning away |
| GrabKick | hand on belly for .4 s, no belly privilege | 1.0-1.5 s |
| DisplacementGroom | after JumpFail, bap, startle, lost toy, wrestle | 2-4 s |
| JumpFail | 2-4% of jumps while arousal > .6 | 1-2 s scrabble |
| Wake chain | end of Sleep | eyes 30%, ear flick, yawn 1.2 s, front stretch 1.4 s, two hind-leg drags; 60% Scratch |
| Settle chain | start of Sleep | sniff, knead 3-8 s on soft things, circle 1-2 turns, loaf 10-20 s, curl or side-lie |
| SitInBox | idle: .3·itch(120); +.4 when fear > .3 | 10-40 s |
| StareAtNothing | ambient deck | 6-10 s; 35% a second cat joins |
| CheckUnderPaw, WandLeap, Chatter, PawPush | sub-moves of Hunt, Watch and Mischief that the Moments name | .5-2 s |

## E. Hunt sequence: parameters and preyScore

```
preyScore(cat, tgt):
  d = dist(cat.eye, tgt.pos);  v = |tgt.vel|
  speed  = v < .05 ? .15 : v < .4 ? lerp(.4, 1, v/.4) : v <= 1.6 ? 1 : v < 5 ? lerp(1, .15, (v-1.6)/3.4) : 0
  away   = dot(norm(tgt.vel), norm(tgt.pos - cat.pos))        // +1 fleeing, -1 charging the cat
  dir    = (away < -.6 && d < 1) ? .3 : .85 + .25 * max(away, 0)
  stopGo = tgt paused .3-1.2 s within the last 2 s ? 1.4 : 1
  peek   = tgt lost from sight < 3 s ago ? 1.5 : 1
  range  = d < .25 ? .6 : d < 3 ? 1 : d < 7 ? lerp(1, .2, (d-3)/4) : 0
  return clamp01(speed * dir * stopGo * peek * range)

appeal   = preyScore * novelty[toy] * (.45 + .55*P) * (.3 + .9*playful) * sm(energy, .08, .3)
interest = clamp(interest + (appeal - .13) * 1.2 * dt, -.5, 1)      // commit at .2 + .55*(1 - playful)
bored    : appeal < .13 for 6 s -> leave, groom a shoulder
novelty  : -.004/s while engaged (floor .35); +.003/s otherwise; +.15 when the player switches to that toy
pounce   : T = clamp(.22 + .11*dist, .26, .48);  aim = tgt.pos + tgt.vel*T*skill + N(0, .04 + .12*arousal)
           vy0 = dy/T + 4.9*T;  caught if within .14 m (x1.6 after 3 misses in a row)
token    : one cat in Wiggle or Pounce; 1.8 s room gap after a landing; 2.5 s personal lockout
laser    : frustration +.14 per bare-dot landing, -.006/s; chatter from .6; protest at 1.0 (once per 3 min)
```

Phase timings: Notice .1-.3 s; Fixate .5-1.5 s + .8·(1 − energetic); Stalk 1.5-4 s or Chase 1-3 s; Wiggle U(.5, 1.3) + .5·(1 − energetic) s; flight .26-.48 s; Reset .6-1.4 s.

| Archetype | commit | wiggle (s) | max reach (m) | lead skill | Style |
|---|---|---|---|---|---|
| Cuddlebug | .48 | .8-1.6 | 1.05 | .5 | big wind-up, overshoots, flops onto the catch |
| Hunter | .23 | .5-1.3 | 1.45 | .9 | long stalks, long leaps, twists in the air, chirps |
| Loaf | .56 | .9-1.7 | .80 | .4 | from lying down; traps under one paw, chin on paw |
| Wallflower | .42, and fear < .35 | .7-1.5 | 1.15 | .7 | darts out and back; paw from cover |
| Gremlin | .28 | .6-1.4 | 1.35 | .8 | ambushes from cover; may steal the token when her interest leads by .3 |
| Diva | .50 | .8-1.5 | 1.10 | 1.0 | watches with a twitching tail tip, one exact pounce, then 20 s off |

Max reach = .7 + .8·energetic·(.5 + .5·energy). Energy bands: above .5 full hunt; .25-.5 shorter stalks, leaps ≤ .6 m; .10-.25 flop play (LazyBat); below .10 sleep.

Results (sim): room first pounce at 5 s; a lone cat pounces every 5.5 s (9.5 a minute); a trio makes 16 pounces in the first minute, 3.6 s apart; first protest at 50-58 s for a lone cat and about 2 min in a trio; one toy holds a lone cat 1.8-3.1 min.

## F. Petting: zones and ladders

| Zone | like | stim per s | Body answer |
|---|---|---|---|
| Cheek, chin | +.9 | .015 | head rolls up to 25° to offer the cheek; chin lifts up to 35° |
| Forehead, ear base | +.8 | .02 | ears fold out under the hand and spring back |
| Neck, shoulders | +.6 | .035 | pushes up into the hand |
| Back | +.4 | .06 | a 2 cm bump follows the hand; against the fur q ×.5 and a skin ripple |
| Tail base | +.1 (lover +.8, hater −.4) | .10 (lover .03) | rump up 4 cm, tail to 80°; some lick the air |
| Flank | 0 | .10 | none |
| Tail | −.5 | .25, doubled | tail whips away, look back |
| Paws | −.6 | .25, doubled | paw pulled back and tucked |
| Belly | −.8 (privileged +.5) | trap (privileged .05) | `GrabKick` after .4 s |

Per cat, hidden: favourite zone +.3 like, disliked zone −.5.

```
bliss += .12 * like * q * dt   (like > 0)        untouched: -.05/s
stim  += rate * (1.3 - patient) * (hand > 1.2 m/s ? 1.8 : 1) * (same zone > 6 s ? 1.5 : 1) * (like < 0 ? 2 : 1) * dt
         untouched: -.12/s;   paused >= 1 s with the hand still offered: -.25/s
q = 1 at .08-.5 m/s with the fur;  .5 against it;  .8 for a still scratch on head zones;  .3 above 1.2 m/s
tired cat (energy < .25): bliss x1.5, stim x.7        catnip afterglow: bliss x1.3, stim x.7
```

Bliss ladder: .2 leans in, .4 purr, .6 kneads, .8 flops, 1.0 melts. Seconds to melt: cheek 9, forehead 10, neck 14, back 21.
Stim ladder (at least .8 s between stages): .45 tail-tip flick; .65 thump, ears 45°, purr stutters; .85 skin ripple, head whips round, purr stops; 1.0 bap.

Seconds of continuous stroking to flick / thump / ripple / bap (computed from the formulas):

| | Cheek | Neck | Back | Tail base |
|---|---|---|---|---|
| Loaf | 59 / 85 / 110 / 129 | 26 / 37 / 48 / 56 | 16 / 23 / 29 / 34 | 11 / 14 / 18 / 21 |
| Cuddlebug | 46 / 66 / 86 / 101 | 21 / 30 / 38 / 44 | 13 / 18 / 23 / 27 | 8.7 / 12 / 15 / 17 |
| Wallflower | 29 / 41 / 52 / 61 | 13 / 19 / 24 / 27 | 8.7 / 12 / 15 / 17 | 6.0 / 7.8 / 9.6 / 11 |
| Hunter | 24 / 34 / 44 / 51 | 12 / 16 / 20 / 23 | 7.6 / 10 / 12 / 14 | 5.0 / 6.8 / 8.3 / 9.4 |
| Gremlin | 23 / 32 / 42 / 49 | 11 / 15 / 19 / 22 | 7.3 / 9.6 / 12 / 14 | 4.7 / 6.6 / 8.0 / 9.0 |
| Diva | 19 / 27 / 35 / 41 | 9.5 / 13 / 16 / 19 | 6.3 / 8.3 / 10 / 12 | 3.9 / 5.7 / 6.9 / 7.8 |

Reading: Diva, Gremlin and Hunter bap on the back (12-14 s) before a back stroke can melt them (21 s). They are chin-only cats, and the player has to find that out.

## G. Needs, rates, and what the simulation showed

| Need | Seconds for 0→1 | Modifiers | Reduced by |
|---|---|---|---|
| energy (drains) | 300 ÷ activity ÷ (1.6 − 1.2·energetic) | none | Sleep restores 1 per 140·(.7 + .6·lazy) s; wake at U(.78,.95) |
| hunger | 540 ÷ (.8 + .4·foodie) | ×.5 asleep | meal −.75 over 18 s; treat −.08 |
| play | 210 ÷ (.25 + playful) | ×.3 asleep; frozen while playing | SoloPlay −1 per 45 s (floor .30); Mischief −1 per 30 s (floor .30); Chase −1 per 22 s (floor .20); Zoomies −1 per 18 s (floor .15); toy pounce −.03, a catch −.05 more, a kill −.20 (floor 0) |
| groom | 260 | ×.3 asleep; +.3 after a meal, +.1 after play | Groom −1 per 14 s |
| thirst | 700 | none | Drink −1 per 7 s |
| cat-social | 300 | ×.3 asleep | ×.4 after any Social or Chase |
| affection (not simulated) | 300 ÷ (.4 + cuddly) | none | petting at bliss ≥ .4: −.03/s; slow blink −.15; sleeping on the hand |

Activity multipliers for energy: Sleep 0; Loaf .4; Watch, Groom, Perch .6; Eat, Drink .7; Wander, Explore 1.0; Social 1.2; Scratch 1.4; Mischief 1.5; SoloPlay 2.2; cat-cat Chase 3.5; Zoomies 4.0. With a toy: Fixate .5, Stalk and Wiggle .8, Reset .7, flop play .5, Chase 2.5, plus .008·(1.6 − 1.2·energetic) per pounce.

Idle room, first-run trio, 40 min × 8 seeds (share of time, %):

| | Cuddlebug | Gremlin | Wallflower |
|---|---|---|---|
| asleep | 32 | 19 | 29 |
| loaf | 23 | 23 | 22 |
| groom | 8.5 | 9.7 | 9.4 |
| watch | 5.9 | 9.3 | 10.2 |
| eat + drink | 6.6 | 6.5 | 6.3 |
| wander, explore, perch, scratch | 9.6 | 11.8 | 6.6 |
| solo play | 5.1 | 8.3 | 8.8 |
| mischief | 0 | 2.5 | 0 |
| cat-cat (social + chase) | 6.4 | 7.3 | 5.3 |
| zoomies | 0.6 | 1.2 | 1.2 |
| average nap / awake bout | 84 s / 181 s | 70 s / 277 s | 80 s / 190 s |

Other archetypes in a Hunter, Loaf, Diva trio: asleep 15 / 41 / 29%; solo play 15 / 2 / 4.5%.

Room (sim): cats asleep at once 0 / 1 / 2 / 3 = 33 / 54 / 13 / 0% of the time. A non-quiet behaviour starts 6.4 times a minute (gap median 8 s, 95th percentile 26 s, max 35 s). Loud events 0.7 a minute (median gap 77-83 s, minimum 19 s). Zoomies about every 6.7 min. Meals about 1.6 per cat per 10 min. Each cat changes behaviour about 3 times a minute.

Ablation (120 min × 8 seeds): no awake floor → all asleep 1.8% of the time, longest 58 s (lazy trio: 7%, 75 s). No lull breaker → longest lull 88 s. No loud budget → loud events start within 1 s of each other.

Toy session with a toy switch every 150 s (sim): flop play begins at 2.3 min (Loaf), 2.6 min (Cuddlebug, Wallflower), 2.7 min (Diva), 4.3 min (Gremlin), 5.0 min (Hunter).

Lesson from tuning: with narrow trait multipliers and no solo-play floor, every archetype slept 28-34% and loud behaviours almost never won. The floor, the itch terms and stamina scaling on both drain and nap length are what separate the personalities.

## H. Friendship

Thresholds: 15 / 45 / 100 / 180 / 300 XP for levels 1-5. Never decreases.

| Source | XP | Cap |
|---|---|---|
| Petting while bliss ≥ .3 | +.5 per s | 12 per min |
| Cat asks for more (bunt after you pause) and you resume | +3 | 3 per min |
| Offered hand sniffed | +2 | 1 per min |
| Slow blink returned / you answer theirs | +4 / +2 | 1 per 45 s |
| Treat eaten | +2, then +.5 | first 3 per 2 min at full value |
| Pounce / catch / real catch at the end of a hunt | +.5 / +1.5 / +4 | 15 per min |
| Came when called and rewarded within 6 s | +3 | 1 per min |
| Bowl refilled on request | +5 | per request |
| Backed off after a flinch, or stopped at the first warning | +2 | 1 per 30 s |
| Cat asleep on the parked hand | +1 per 5 s | 12 per nap |
| First time a Moment involves this cat | +5 | once each |
| Cat-initiated versions of any of the above | ×2 | same caps |
| Bap, belly trap, bolt | 0 | comfort dip only, gone in 30 s |

| Level | What the cat now does |
|---|---|
| 0 Stranger | watches; flees fast approaches; treats only at a distance (shy) or anywhere (bold) |
| 1 Curious | comes to sniff a hand held still 4 s; takes treats near it; allows a 3 s head scratch |
| 2 Familiar | tail-up approach; purr within 2 s; accepts back strokes; plays within 1 m of the hand |
| 3 Friend | bunts unprompted; follows up to 12 s; comes when called about 6 times in 10; blinks at you first; gifts a toy |
| 4 Close | kneads; flops belly-up beside you; sleeps against the hand; pushes in when you pet another cat |
| 5 Bonded | greets you at session start; archetype payoff: Cuddlebug belly rubs, Hunter fetch, Loaf asleep on the hand in 5 s, Wallflower greets first, Gremlin brings you the knocked object, Diva comes when called |

Pacing (computed): focused on one cat about 18 XP a minute → levels at 0.8 / 2.5 / 5.6 / 10 / 17 min. Split over three cats about 8 a minute each → 1.9 / 5.6 / 12.5 / 22.5 / 37.5 min. Shy cat through no-contact sources about 10 a minute → 1.5 / 4.5 / 10 / 18 / 30 min.

## I. Stimuli: what each tool emits and how a cat first answers

| Source | Kind | Salience | Range | First response |
|---|---|---|---|---|
| Treat-bag rustle (tool selected) | sound | 1.0 | room | ears snap; foodies trot over; sleeping foodies wake |
| Kibble pour (bowl refilled) | sound | .9 | room | all look; hungry cats go to the bowl |
| Crash (knocked object) | sound | .9 | room | all freeze .3 s; fear impulse by boldness |
| Bird on the sill | sight + sound | .7 | 6 m | heads turn in a wave; Watch and Chatter |
| Bell ball | sound + sight | .6 | 6 m | orient even when it is out of sight |
| Laser dot, feather, dragged or rolling toy | sight | .3 + .6·preyScore | 8 m, line of sight | Notice, then the Hunt sequence |
| Finger tap and "pspsps" (tap on empty floor) | sound | .5 | 8 m | ear swivel always; come by probability |
| Hand cursor | sight | .15, +.3 if moved < 1 s ago | 4 m | eyes follow; feeds the fear model of shy cats |
| Treat on the floor | smell | .5 | 1.5 m | sniff, eat or snub |
| Catnip pile | smell | .6 | 2.5 m | approach, CatnipSeq |
| New motionless object | sight | .4 for 10 s | 4 m | TentativePoke by the most curious cat |
| Another cat's invitation hop or zoomies | sight | .5 | 5 m | join or avoid by affinity |

Perception: hearing 360°; vision cone 200°, one ray per cat at 5 Hz against furniture boxes for line of sight; latencies ears 80-150 ms, eyes 120-200 ms, head 250-350 ms, body .5-1.2 s.

## J. Ambient deck and session rhythm

| Beat | Interval | Length | Notes |
|---|---|---|---|
| Bird on the sill | 70-130 s; postponed while a prey tool is active | 12-20 s | heads turn as a wave; playful cats run to the sill and chatter; all track it flying off, then stare 3 s |
| Zoomies set piece | about every 6-7 min (sim) | 8-15 s | 2-3 s tell: pupils blow, ears sideways, tail lash; route includes one furniture bounce; ends in a sudden sit and a paw lick |
| Knock-off | Gremlin about every 5 min (sim) | 5-6 s | eye contact, two taps, push, peer over the edge |
| Nose touch, allogroom, play chase | each about 2 per cat per 10 min (sim) | 6-14 s | chosen by affinity |
| Stare at nothing | 4-8 min | 6-10 s | zero assets; a second cat may join |
| Fly (optional) | 4-6 min | 20 s | dark speck with a buzz; synchronised head tracking, one wall leap |
| Sunbeam drift (optional) | crosses the floor in 10 min | continuous | a sleeper scoots .3 m to stay in it; a vacated warm spot scores +.3 for 20 s |
| Box entry, perch swap, scratch, stretch | from the utility scores | 4-40 s | fill the gaps; the lull breaker guarantees one within 35 s |

Target rhythm of a 10-minute visit: 0:00-1:00 staged first minute (purr, pounce, paw from the box, belly trap). 1:00-3:30 toys: all three hunt; protest and payoff lesson near 2:00; first flop near 2:30. 3:30-5:00 cozy valley: treats, petting, slow blinks, first naps of 70-90 s while the Gremlin still wants the wand. About 5:00 the first nappers wake (yawn, stretch, scratch) and someone leads you to the empty bowl. 6:00-8:00 second play wave with a different toy; first zoomies. 8:00-10:00 a cat falls asleep on your hand; level 3 with the first cat.

## K. Build order from this lens

1. **Core (the game is charming with only this).** Attention overlay with the presence point; mood-to-pose table for tail, ears, lids, crouch; poses sit, loaf, curl, side-lie, crouch, rear-up; Hunt sequence for the laser with token, frustration and payoff; petting zones with bliss and stim ladders and the purr; autonomy: Sleep with Wake chain, Loaf, Groom, Eat, Wander, Watch with Chatter, Perch, SitInBox, SoloPlay, Mischief knock-off, Zoomies; the four director rules; fear and trust for the Wallflower with paw-from-cover; treats (rustle, eat, snub); first-minute staging; XP with levels 1-3; Moments 1-8, 10, 11, 18, 25.
2. **Second pass.** Wand modes with catch, tug and win; bell ball and toy mouse (carry, gift); catnip types; nose touch, play chase, co-nap, jealousy; slow blink; sleeping on the hand; follow-me-to-the-bowl; call conditioning; per-cat voices; remaining Moments; levels 4-5 with archetype payoffs.
3. **Polish.** Allogroom into bap, ambush, perch disputes; stare at nothing, fly, sunbeam drift; profile cards and renaming; Moment thumbnails; purr haptics; yarn unravelling; the other three archetypes in a cast picker.
