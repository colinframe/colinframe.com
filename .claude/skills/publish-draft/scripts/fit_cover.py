#!/usr/bin/env python3
"""Fit a micropub cover upload to the shape the theme's crops want.

Covers are rendered with `background-size: cover` into boxes whose aspect
ratio runs from about 1.03:1 (the post hero on a 360px phone) to 2.28:1
(the featured card at the top of the home page on desktop). A centred
cover crop always keeps the middle, so what matters is whether the part
of the picture that carries the meaning survives the widest and the
narrowest box.

Give --subject the box around that part and this prints the arithmetic,
says whether it fits, and with --center trims dead frame off whichever
edge is longer so the subject sits in the middle. That turns the crop
into something it spends evenly on both edges instead of eating the
subject on one.

Usage:
  fit_cover.py SRC OUT [--width 2000] [--quality 84]
               [--subject x0,y0,x1,y1] [--frame x0,y0,x1,y1]
               [--center] [--dry-run]

--subject is the part that must NOT be clipped - the lettering on a
sign, the title type on a film still, the spine of a book jacket. Keep
it tight. Passing the generous outline instead is the easy mistake, and
it makes this tool tell you a fix is impossible when it is not: a cover
crop is *supposed* to trim a sign's paper border, and judging that as
failure hides the real question of whether the words survived.

--frame is the optional generous outline. It is reported but never
counts as a failure, which is exactly what makes the two useful
together: it tells you whether a reported trim is eating meaning or
just border.

Both are in SOURCE pixels, left,top,right,bottom. measure_subject.py
prints both a subject box and an ink box - the ink box is usually what
belongs in --subject.
"""
import argparse
import os
import sys

try:
    from PIL import Image
except ImportError:
    sys.exit("Pillow is needed: pip install pillow")

# Measured off the built site at viewports 360-2560. Re-measure with
# check_crops.js if the card or hero CSS ever changes.
WIDEST_BOX = 2.28   # featured home card, desktop
NARROWEST_BOX = 1.03  # post hero, 360px phone


def describe(label, subject, W, H, kind="subject", advise=True):
    """Report whether `subject` survives the extreme crops of a W x H cover."""
    sx0, sy0, sx1, sy1 = subject
    sw, sh = sx1 - sx0, sy1 - sy0
    tag = "" if advise else "frame, "
    lines = [f"{label}: {W}x{H}, {tag}{kind} {sw}x{sh} at ({sx0},{sy0})"]

    # A box wider than the image crops top and bottom. The visible height
    # is W/ratio whatever the image height is, so this is the binding case.
    keep_h = W / WIDEST_BOX
    top, bot = (H - keep_h) / 2, (H + keep_h) / 2
    slack_t, slack_b = sy0 - top, bot - sy1
    ok_wide = slack_t >= 0 and slack_b >= 0
    lines.append(
        f"  widest crop ({WIDEST_BOX}:1) keeps y {top:.0f}-{bot:.0f}: "
        + (f"fits, {min(slack_t, slack_b):.0f}px to spare"
           if ok_wide else
           f"CLIPS by {-min(slack_t, slack_b):.0f}px "
           f"(top slack {slack_t:+.0f}, bottom slack {slack_b:+.0f})"))

    # A box narrower than the image crops the sides instead.
    keep_w = H * NARROWEST_BOX
    left, right = (W - keep_w) / 2, (W + keep_w) / 2
    slack_l, slack_r = sx0 - left, right - sx1
    ok_narrow = slack_l >= 0 and slack_r >= 0
    lines.append(
        f"  narrowest crop ({NARROWEST_BOX}:1) keeps x {left:.0f}-{right:.0f}: "
        + (f"fits, {min(slack_l, slack_r):.0f}px to spare"
           if ok_narrow else
           f"CLIPS by {-min(slack_l, slack_r):.0f}px"))

    if advise and not ok_wide:
        if slack_t + slack_b >= 0:
            lines.append("  -> off centre, not too big: --center fixes this")
        else:
            lines.append(
                "  -> taller than any centred crop can hold, so recentring "
                "cannot fix it. Either accept the trim (fine if this is the "
                "generous outline rather than the part that carries the "
                "meaning - check you passed the right box) or compose onto "
                "a wider canvas; see SKILL.md.")
    return ok_wide and ok_narrow, "\n".join(lines)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src")
    ap.add_argument("out", nargs="?")
    ap.add_argument("--width", type=int, default=2000)
    ap.add_argument("--quality", type=int, default=84)
    ap.add_argument("--subject",
                    help="x0,y0,x1,y1 in SOURCE pixels: the part that must "
                         "NOT be clipped")
    ap.add_argument("--frame",
                    help="x0,y0,x1,y1: the generous outline, reported but "
                         "never treated as a failure")
    ap.add_argument("--center", action="store_true",
                    help="trim dead frame so the subject sits centred; "
                         "does nothing if the subject already fits")
    ap.add_argument("--force-center", action="store_true",
                    help="centre even when nothing needs fixing")
    ap.add_argument("--dry-run", action="store_true",
                    help="report the arithmetic, write nothing")
    a = ap.parse_args()

    src = Image.open(a.src).convert("RGB")
    W0, H0 = src.size
    print(f"source: {W0}x{H0}  {os.path.getsize(a.src):,} B  "
          f"ratio {W0 / H0:.3f}")

    def parse(flag, raw):
        vals = tuple(int(v) for v in raw.split(","))
        if len(vals) != 4:
            sys.exit(f"{flag} needs four numbers: x0,y0,x1,y1")
        return vals

    box = (0, 0, W0, H0)
    subject = parse("--subject", a.subject) if a.subject else None
    frame = parse("--frame", a.frame) if a.frame else None

    if a.frame and not a.subject:
        sys.exit("--frame only makes sense alongside --subject")

    if subject:
        # Report at the output scale, which is what actually gets cropped.
        scale = a.width / W0
        out_h = round(H0 * scale)
        already_fits, text = describe(
            "as-is", tuple(round(v * scale) for v in subject),
            a.width, out_h)
        print(text)
        if frame:
            _, ftext = describe(
                "as-is", tuple(round(v * scale) for v in frame),
                a.width, out_h, kind="outline", advise=False)
            print(ftext.replace("CLIPS", "trimmed"))

        # Centring is a remedy for an off-centre subject, not something to
        # apply by reflex. On a cover that already survives both extremes it
        # equalises margins the crop was never going to reach, shrinking the
        # canvas and sometimes breaking the other constraint in the process.
        # So it declines unless there is a defect to fix.
        if a.center and already_fits and not a.force_center:
            print("\ncentring: skipped - the subject already survives both "
                  "extremes, so there is nothing to fix and trimming would "
                  "only shrink the frame. Pass --force-center to override.")
        elif a.center:
            # Trim the longer margin so the subject's centre lands on the
            # frame's centre. Only ever removes frame, never invents pixels.
            top_margin, bottom_margin = subject[1], H0 - subject[3]
            if top_margin > bottom_margin:
                cut = top_margin - bottom_margin
                box = (0, cut, W0, H0)
                shift = -cut
                print(f"\ncentring: trimming {cut}px off the TOP")
            elif bottom_margin > top_margin:
                cut = bottom_margin - top_margin
                box = (0, 0, W0, H0 - cut)
                shift = 0
                print(f"\ncentring: trimming {cut}px off the BOTTOM")
            else:
                shift = 0
                print("\ncentring: already centred, nothing to trim")
            subject = (subject[0], subject[1] + shift,
                       subject[2], subject[3] + shift)
            if frame:
                frame = (frame[0], frame[1] + shift,
                         frame[2], frame[3] + shift)

    cropped = src.crop(box)
    out_w = a.width
    out_h = round(cropped.height * out_w / cropped.width)

    if subject and a.center:
        scale = out_w / cropped.width
        _, text = describe("after", tuple(round(v * scale) for v in subject),
                           out_w, out_h)
        print(text)
        if frame:
            _, ftext = describe(
                "after", tuple(round(v * scale) for v in frame),
                out_w, out_h, kind="outline", advise=False)
            print(ftext.replace("CLIPS", "trimmed"))

    print(f"\noutput: {out_w}x{out_h}")
    if a.dry_run or not a.out:
        print("(dry run, nothing written)")
        return

    img = cropped.resize((out_w, out_h), Image.LANCZOS)
    ext = os.path.splitext(a.out)[1].lower()
    if ext == ".webp":
        img.save(a.out, "WEBP", quality=a.quality, method=6)
    elif ext in (".jpg", ".jpeg"):
        img.save(a.out, "JPEG", quality=a.quality, optimize=True,
                 progressive=True)
    else:
        img.save(a.out)
    print(f"wrote {a.out}  {os.path.getsize(a.out):,} B  "
          f"({os.path.getsize(a.out) / os.path.getsize(a.src):.1%} of source)")


if __name__ == "__main__":
    main()
