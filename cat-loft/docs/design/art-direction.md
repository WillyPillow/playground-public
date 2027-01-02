# Art direction

One world, built by several hands. Follow this before taste.

## The picture
A small sunlit loft seen as a toy diorama: late morning by day, lamp-lit and hushed in the evening.
Everything is chunky, soft-cornered and matte, like painted wooden toys and felt. The cats are the stars:
the room stays calmer, cooler and lower in contrast than they are.

## Shape language
- Chunky proportions, rounded corners everywhere (bevel or round every box edge that faces the camera; no razor edges).
- Few, large forms. No fiddly detail smaller than about 3 cm; it turns to noise at play distance (a cat is 60 - 300 px long).
- No outlines, no gloss. Materials are matte (roughness 0.8 - 0.95, metalness 0) with flat colour or a very soft canvas gradient.
- Soft contact: everything that rests on something gets a contact shadow (real or a blob).

## Colour (tokens live in src/view/palette.js and as CSS variables in src/ui/styles.css)
| Role | Day | Evening |
| --- | --- | --- |
| Wall | sage `#c9dccf` | dusk blue-green `#5d7481` |
| Wall trim / baseboard | cream `#fff6e6` | `#cdbfae` |
| Floor (oak) | `#d9ae74` / plank lines `#c2935a` | `#8f6b4c` |
| Rug | coral `#ef8a6b`, pattern cream `#fff1dc` | `#b5675a` |
| Sofa | deep teal `#2f6f73`, cushion mustard `#e9b44c` | `#24555d` |
| Wood furniture | birch `#e6c79a`, darker `#b98958` | `#a98564` |
| Cat tree carpet | oatmeal `#e8dcc6`, sisal `#c8a871` | `#b9ab94` |
| Cardboard | `#c99b63`, inside `#b38650` | `#9c7850` |
| Accent (toys, highlights) | laser red `#ff3b3b`, ball `#4fb3bf`, yarn `#e8617c`, mouse grey `#8b8d98`, feather `#f2c14e` + `#ef6f6c` | same |
| Sky outside | `#bfe3f2` to `#eaf6fb` | `#27324f` to `#e8a36b` at the horizon |
| Ink (text, darkest) | plum `#3b2a33` | cream `#fff3df` |
| HUD surface | cream `#fff6e6` | plum-navy `#2b2433` |
| HUD accent | mustard `#e9b44c` | mustard `#f0bf5a` |
| Positive / hearts | coral `#ef6f6c` | `#ff8c82` |

Rules: cats and toys own the saturated warm colours; the room's large surfaces stay cool or neutral so an
orange, black-and-white or calico cat always separates from what is behind it. Never use pure black or pure white.

## Light
- Day: warm sun through the window (key, soft shadows), cool sky fill, a visible sun patch on the floor.
- Evening: the sun is gone; one warm lamp pool by the sofa, a cool dim fill, a dusk gradient outside.
- Shadows are soft and never black: lift them with the fill.

## Cats
Toy proportions (see CatGenome in src/sim/types.js): head a third of the body length, big eyes set low and
wide apart on the face, small muzzle, short neck, thick legs, generous paws, expressive tail. The eyes are the
brightest, most saturated thing on the cat and always carry a highlight. Coat patterns are bold and simple:
a few wide stripes or large patches, not fine fur detail.

## HUD
A toy-box of stickers: cream chips with plum ink and a hard, short drop shadow (0 3px 0 at about 25% ink),
corner radius 14 - 18 px for chips and 999 px for round buttons, generous padding, no gradients, no glass blur.
The selected tool is mustard and sits 2 px higher. Icons are inline SVG with 2 px rounded strokes and flat
fills from the palette - never emoji. Type: "Fredoka" for names, titles and buttons; "Nunito" for running
text; both with the fallback stack `ui-rounded, "SF Pro Rounded", "Hiragino Maru Gothic ProN", "Arial Rounded MT Bold", system-ui, sans-serif`.
Motion is short and springy (120 - 220 ms), and absent under prefers-reduced-motion.
