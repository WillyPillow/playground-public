# Gamut patch comparator

A single self-contained page that puts sRGB, Display P3 and BT.2020 side by
side, so the difference between them can be seen rather than described. Open
[`index.html`](index.html) in a browser, ideally on a wide-gamut display.

## What it does

- **Two comparison modes**, because they answer different questions. *Same
  coordinates* feeds the identical RGB triple to all three spaces, so the wider
  gamuts stretch further out — this is the "how much more saturated can P3 get"
  view. *Matched color* carries one color into all three: where it fits the
  fields match exactly, and where it doesn't you see the clipped result plus
  the ΔE₀₀ that clipping costs.
- **True butt joints.** The three fields meet with no gap and no border,
  because that is the only way to judge a small color difference. Clicking a
  patch fills the frame with it, so you can flick between them; a *Separated*
  toggle is there when you want the gap back.
- **Switchable surround** — black, reference gray, mid gray or white. Surround
  strongly affects color judgement, which is also why the entire interface is
  deliberately achromatic: any saturated chrome would bias the thing you are
  trying to look at.
- **CIE 1931 chromaticity diagram** with all three gamut triangles, the D65
  white point, wavelength ticks along the spectral locus, and a marker for
  each sample.
- **Readout** giving the CSS color, the xy chromaticity, the ΔE₀₀ against the
  reference field, and which channels went out of range.
- **Hue sweep** — the full hue circle in each space, stacked. The extra reach
  shows up hardest in green and cyan.

## Two rendering paths

The patches and the hue sweep are not rendered by this page at all. `cssOf()`
builds a string and hands it to the browser:

```js
function cssOf(sp, rgb) {
  return "color(" + SPACES[sp].css + " " + rgb.map(clamp01).map(v => v.toFixed(4)).join(" ") + ")";
}
```

The browser's color management then converts `color(display-p3 …)` to the
panel's native space through its ICC profile. That is what makes the result
honest — the page is not simulating wide gamut, it is asking for it, and when
the display cannot reach a color you are looking at the real limitation.

Values are clamped on the way into the string on purpose. Out-of-range
arguments to `color()` are handled inconsistently — some browsers clip, some
gamut-map — so clamping keeps rendering deterministic while the true
unclamped numbers survive for the readout.

The chromaticity diagram is the other path, and it *is* rendered by hand, one
pixel at a time, because there is no CSS for "the color at this chromaticity".
It asks for a wide-gamut canvas, checks whether it actually got one, and
encodes into whichever space it really has:

```js
ctx = cv.getContext("2d", { colorSpace: "display-p3" });
var at = ctx.getContextAttributes();
if (!at || at.colorSpace !== "display-p3") space = "srgb";
```

Each pixel goes position → (x, y) → XYZ at Y=1 → `fromXYZ` → divide by the max
component so chromaticity survives while brightness normalises → clamp
negatives → encode. That last clamp is why colors near the spectral edge are
approximations: those chromaticities are outside anything a display can
produce, so the diagram shows the nearest reachable hue.

A third path never reaches the screen: `toXYZ` → `xyzToLab` → ΔE₀₀ and the xy
readout. That separation is the point. On an sRGB panel all three patches
collapse visually, but the numbers keep reporting what the wider spaces
actually contain.

## Checking the color science

[`tools/check-color-math.js`](tools/check-color-math.js) pulls the matrices,
the transfer-function constants and the CIEDE2000 routine straight out of
`index.html` and checks them against published values. It has no dependencies:

```sh
node tools/check-color-math.js
```

It verifies that each pair of matrices inverts to identity, that every space
whitepoints at D65, that the primaries match IEC 61966-2-1 / SMPTE EG 432-1 /
ITU-R BT.2020-2, that the triangles the diagram draws agree with the matrices
the page converts with, that both transfer curves round-trip, and that ΔE₀₀
reproduces all sixteen Sharma et al. reference pairs. Currently 28 checks,
all passing.

A good manual sanity check is loading **18% gray** in matched mode: it stays
`0.4610` in Display P3 but becomes `0.4085` in BT.2020, because P3 shares the
sRGB transfer curve while BT.2020 has its own — and both still land exactly on
D65 with a ΔE₀₀ of zero.

## Caveats worth knowing before reading the result

- **What you see depends on your screen.** On an sRGB panel all three fields
  collapse to the same color, and that is the correct answer rather than a
  bug. The page detects and states your display's gamut up front instead of
  pretending.
- **Nothing covers BT.2020.** Its primaries sit on the spectral locus, so even
  on a good P3 monitor the BT.2020 patch is a clipped approximation. The
  chromaticity diagram and the ΔE₀₀ column are where the real difference
  lives.
- **ΔE₀₀ is computed between the ideal colors**, not the pixels on your
  screen. Below 1 is invisible to most people, 1–3 is a close match, above 5
  reads as a different color.
- The page loads Archivo and IBM Plex Mono from Google Fonts. Without network
  access it falls back to a system grotesque and a system monospace; nothing
  else changes.
