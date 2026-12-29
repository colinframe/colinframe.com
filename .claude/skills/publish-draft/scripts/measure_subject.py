#!/usr/bin/env python3
"""Find a rough bounding box for the part of a cover that carries meaning.

fit_cover.py and check_crops.js both need a --subject box. Getting it by
eye is fine, but most covers that need one have an obvious high-contrast
subject against a plain surround - a pale sign, white title type, a book
jacket - and that is cheap to find.

This prints a box and an ASCII sketch so you can sanity-check it before
trusting it. It is a starting point, not an oracle: look at the sketch,
and if the box is wrong, pass different --mode or --threshold values, or
just measure by eye in an image editor.

Usage:
  measure_subject.py IMAGE [--mode light|dark|warm] [--coverage 0.10]
                     [--inset 0.04]

--coverage  how dense a row or column must be, as a fraction of the densest
            row or column, before it counts as part of the subject.
            Raising it ignores scattered highlights; lowering it reaches
            further into faint edges.
--inset     after finding the subject, look for ink inside it, ignoring
            this fraction at each edge (tape, borders, vignetting).
"""
import argparse
import sys

try:
    import numpy as np
    from PIL import Image
except ImportError:
    sys.exit("numpy and Pillow are needed: pip install numpy pillow")


def mask_for(a, mode, threshold):
    mx, mn = a.max(2), a.min(2)
    if mode == "light":
        return (mn > threshold) & ((mx - mn) < 60)
    if mode == "dark":
        return a.sum(2) < threshold * 3
    if mode == "warm":
        return (a.sum(2) > threshold * 3) & (a[:, :, 0] > a[:, :, 2] + 25)
    sys.exit(f"unknown mode {mode}")


def bounds(mask, coverage):
    """Bounding box of the rows and columns that are densely part of `mask`.

    The threshold is a fraction of the DENSEST row and column, not of the
    image's width and height. That matters: a solid pale card fills most of
    a row, but a line of thin white type fills only a few percent of one, so
    an absolute threshold finds the card and misses the type entirely. A
    relative one adapts to both while still rejecting scattered highlights.
    """
    col_hits, row_hits = mask.sum(0), mask.sum(1)
    if not col_hits.max() or not row_hits.max():
        return None
    cols = np.nonzero(col_hits > col_hits.max() * coverage)[0]
    rows = np.nonzero(row_hits > row_hits.max() * coverage)[0]
    if not len(cols) or not len(rows):
        return None
    return int(cols.min()), int(rows.min()), int(cols.max()), int(rows.max())


def sketch(mask, box, cols=64):
    H, W = mask.shape
    rows = max(1, round(cols * H / W / 2))
    out = []
    for r in range(rows):
        line = ""
        for c in range(cols):
            y0, y1 = r * H // rows, (r + 1) * H // rows
            x0, x1 = c * W // cols, (c + 1) * W // cols
            dense = mask[y0:y1, x0:x1].mean()
            inside = box and x0 >= box[0] and x1 <= box[2] \
                and y0 >= box[1] and y1 <= box[3]
            line += ("#" if dense > 0.5 else "+" if dense > 0.1
                     else ":" if inside else ".")
        out.append("  " + line)
    return "\n".join(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("image")
    ap.add_argument("--mode", default="light",
                    choices=["light", "dark", "warm"])
    ap.add_argument("--threshold", type=int, default=None)
    ap.add_argument("--coverage", type=float, default=0.10)
    ap.add_argument("--inset", type=float, default=0.04)
    a = ap.parse_args()

    im = Image.open(a.image).convert("RGB")
    arr = np.asarray(im).astype(int)
    thr = a.threshold if a.threshold is not None else \
        {"light": 190, "dark": 80, "warm": 110}[a.mode]

    mask = mask_for(arr, a.mode, thr)
    box = bounds(mask, a.coverage)
    if not box:
        sys.exit("nothing matched - try another --mode or a lower "
                 "--coverage/--threshold")

    print(f"image   {im.width}x{im.height}")
    print(f"subject {box[0]},{box[1]},{box[2]},{box[3]}   "
          f"({box[2] - box[0]}x{box[3] - box[1]})")
    print(f"        pass as --subject {box[0]},{box[1]},{box[2]},{box[3]}")

    # Ink inside the subject matters more than the subject's own edge: a
    # crop may trim a sign's paper border harmlessly while clipping the
    # lettering is a real defect. Report both so you can decide.
    bw, bh = box[2] - box[0], box[3] - box[1]
    ix0 = box[0] + int(bw * a.inset)
    ix1 = box[2] - int(bw * a.inset)
    iy0 = box[1] + int(bh * a.inset)
    iy1 = box[3] - int(bh * a.inset)
    inner = arr[iy0:iy1, ix0:ix1]
    if inner.size:
        ink = inner.sum(2) < 240 if a.mode == "warm" else \
            inner.sum(2) > 600 if a.mode == "dark" else inner.sum(2) < 240
        ib = bounds(ink, 0.01)
        if ib:
            print(f"ink     {ix0 + ib[0]},{iy0 + ib[1]},"
                  f"{ix0 + ib[2]},{iy0 + ib[3]}   (what must not be clipped)")

    print("\nsketch (# subject, + edge, : inside the box, . background):")
    print(sketch(mask, box))
    print("\nIf the box does not match what you see, measure by eye instead.")


if __name__ == "__main__":
    main()
