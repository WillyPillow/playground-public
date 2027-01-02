#!/usr/bin/env python3
"""Generate the PQ test patches embedded in index.html.

The page needs pixels brighter than SDR white. One of the two routes it uses is
a still image encoded in PQ (SMPTE ST 2084), where the signal carries absolute
luminance in cd/m2 instead of a fraction of whatever the display can do. This
script builds those images as AV1 stills and, with --inject, writes them back
into the page as data URIs.

Two strips are produced:

  ramp.avif   29 steps, 203 cd/m2 x 1.0 .. x 8.0, driven by the hero slider
  wedge.avif   9 steps at fixed targets, the step wedge further down the page

Both are tagged BT.2020 primaries / ST 2084 transfer / full range, so a browser
that honours the CICP values hands them to the compositor as HDR.

Requires numpy and ffmpeg built with libaom-av1. Output is around 500 bytes per
strip, which is why inlining them costs the page nothing.

    python3 make-patches.py --out . --inject ../index.html
"""

import argparse
import base64
import pathlib
import re
import subprocess
import sys

import numpy as np

# ITU-R BT.2408 diffuse white for HDR production.
REF_NITS = 203.0

# Hero ramp: 29 steps from reference white to eight times it.
RAMP_STEPS = 29
RAMP_MAX = 8.0

# Step wedge: absolute targets, chosen to bracket the peak of most panels.
WEDGE_NITS = [203, 300, 400, 600, 800, 1200, 1600, 2400, 4000]

# SMPTE ST 2084 constants.
M1 = 2610 / 16384
M2 = 2523 / 4096 * 128
C1 = 3424 / 4096
C2 = 2413 / 4096 * 32
C3 = 2392 / 4096 * 32


def pq_encode(nits):
    """Absolute luminance in cd/m2 -> PQ signal in 0..1."""
    y = np.clip(np.asarray(nits, dtype=np.float64) / 10000.0, 0.0, 1.0)
    return ((C1 + C2 * y**M1) / (1.0 + C3 * y**M1)) ** M2


def pq_decode(signal):
    """PQ signal in 0..1 -> absolute luminance in cd/m2."""
    v = np.asarray(signal, dtype=np.float64) ** (1 / M2)
    return 10000.0 * (np.maximum(v - C1, 0.0) / (C2 - C3 * v)) ** (1 / M1)


def build_strip(path, nits_list, patch_w=100, height=200):
    """Encode one horizontal strip of solid patches as a PQ AV1 still."""
    width = patch_w * len(nits_list)
    frame = np.zeros((height, width, 3), dtype="<u2")
    for i, nits in enumerate(nits_list):
        code = int(round(float(pq_encode(nits)) * 65535))
        frame[:, i * patch_w : (i + 1) * patch_w, :] = code

    subprocess.run(
        [
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
            "-f", "rawvideo", "-pix_fmt", "rgb48le", "-s", f"{width}x{height}",
            "-i", "pipe:0",
            "-vf", "scale=in_range=full:out_range=full,format=yuv444p12le",
            "-c:v", "libaom-av1", "-still-picture", "1", "-crf", "6",
            "-cpu-used", "6",
            "-color_primaries", "bt2020",
            "-color_trc", "smpte2084",
            "-colorspace", "bt2020nc",
            "-color_range", "pc",
            "-frames:v", "1", "-f", "avif", str(path),
        ],
        input=frame.tobytes(),
        check=True,
    )
    return path.read_bytes()


def verify(path, nits_list, patch_w=100, height=200):
    """Decode the strip again and report the worst luminance error."""
    width = patch_w * len(nits_list)
    out = subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-i", str(path),
         "-pix_fmt", "rgb48le", "-f", "rawvideo", "pipe:1"],
        check=True, stdout=subprocess.PIPE,
    ).stdout
    decoded = np.frombuffer(out, dtype="<u2").reshape(height, width, 3)
    worst = 0.0
    for i, target in enumerate(nits_list):
        got = float(pq_decode(decoded[height // 2, i * patch_w + patch_w // 2, 0] / 65535))
        worst = max(worst, abs(got - target) / target)
    return worst


def inject(html_path, name, b64):
    """Replace the --ramp / --wedge data URI in the page's :root block."""
    text = html_path.read_text()
    pattern = re.compile(r'(--%s:url\("data:image/avif;base64,)[A-Za-z0-9+/=]*(")' % name)
    if not pattern.search(text):
        sys.exit(f"could not find the --{name} custom property in {html_path}")
    html_path.write_text(pattern.sub(lambda m: m.group(1) + b64 + m.group(2), text))


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default=".", help="where to write the .avif files")
    ap.add_argument("--inject", metavar="HTML",
                    help="also rewrite the data URIs in this page")
    args = ap.parse_args()

    out = pathlib.Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    ramp_nits = [REF_NITS * (1 + (RAMP_MAX - 1) * i / (RAMP_STEPS - 1))
                 for i in range(RAMP_STEPS)]

    strips = {
        "ramp": (out / "ramp.avif", ramp_nits, 40),
        "wedge": (out / "wedge.avif", WEDGE_NITS, 100),
    }

    encoded = {}
    for name, (path, nits_list, patch_w) in strips.items():
        raw = build_strip(path, nits_list, patch_w=patch_w)
        error = verify(path, nits_list, patch_w=patch_w)
        encoded[name] = base64.b64encode(raw).decode()
        print(f"{path}: {len(raw)} bytes, {len(nits_list)} steps, "
              f"worst luminance error {error * 100:.2f}%")

    if args.inject:
        html_path = pathlib.Path(args.inject)
        for name, b64 in encoded.items():
            inject(html_path, name, b64)
        print(f"{html_path}: data URIs updated")


if __name__ == "__main__":
    main()
