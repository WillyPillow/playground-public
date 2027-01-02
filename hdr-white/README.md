# SDR white vs HDR white

A single self-contained page that puts standard-range white next to pixels
brighter than standard-range white, so the difference can be seen rather than
described. Open [`index.html`](index.html) in a browser on an HDR display.

## What it does

- **Split / flicker comparison.** `#ffffff` on the left, above-white pixels on
  the right. Flicker mode alternates both whites in the same place at 1.4 Hz,
  which removes positional bias: pulsing means a real luminance difference.
- **Switchable surround** — black, 18% gray, or white. On the white surround
  SDR white disappears into the background while HDR white keeps going, which
  is the simultaneous-contrast half of the point.
- **Live display readout** — the dynamic-range and gamut media queries,
  `screen.highDynamicRangeHeadroom` where the browser exposes it, and which
  paint path is active. It updates while the display brightness changes.
- **PQ step wedge**, 203 to 4000 cd/m², for finding where a panel stops
  separating steps.

## Two routes past white

Browsers disagree about how a page gets pixels above SDR white, so the page
implements both and lets you switch between them in the readout section.

**Extended-range canvas.** A WebGL2 drawing buffer in `RGBA16F`, where 1.0 is
SDR white and larger values keep climbing:

```js
const gl = canvas.getContext('webgl2');
gl.getExtension('EXT_color_buffer_half_float');
gl.drawingBufferStorage(gl.RGBA16F, 16, 16);
canvas.configureHighDynamicRange?.({ mode: 'extended' });
gl.clearColor(4, 4, 4, 1);
```

**PQ still image.** An AV1 still tagged BT.2020 / SMPTE ST 2084 / full range,
where the signal is absolute luminance in cd/m² rather than a fraction of the
display's maximum. This carries mobile Safari, where the canvas route often
does nothing. Both strips are inlined as data URIs and cost about 500 bytes
each; a single slider position or wedge step is selected with
`background-position` against a `background-size` of `N * 100%`.

CSS colors are deliberately not used for this. `color(display-p3 1 1 1)` is
still SDR white — the out-of-range values that CSS Color 4 permits get clamped
on the way to the compositor.

## Regenerating the test patches

[`tools/make-patches.py`](tools/make-patches.py) builds both strips and can
write them back into the page:

```sh
python3 tools/make-patches.py --out /tmp/patches --inject index.html
```

It needs numpy and ffmpeg with `libaom-av1`, and it decodes each strip again
afterwards to report the worst luminance error against the target — currently
0.34% on the ramp and 0.20% on the wedge. Re-encoding is not byte-identical
across ffmpeg builds, so the data URIs in the page will change even when the
targets do not.

## Caveats worth knowing before reading the result

- If both halves look identical, that is usually the correct answer rather
  than a bug. The page says so itself instead of pretending.
- Headroom is the ratio between SDR white and the panel's peak, and on Apple
  displays SDR white tracks the brightness slider while the peak does not.
  Turning brightness **down** gives more headroom, not less.
- A screenshot may or may not survive the trip with its HDR intact, depending
  on the capture path. Comparing in person beats comparing a screenshot.
