#!/usr/bin/env python3
"""Measures a Tizen screen against its Android reference (phase E, doc 03 §3.3 D-08).

Each side is a 1920 x 1080 PNG and a JSON list of the texts on it with their boxes in px:
  Android: the semantics of FluxTV's own composables, rendered on the JVM (docs/parity/PHASE-E.md);
  Tizen:   dev/journeys.js run with PARITY_DUMP=1 (each text node's range box).
A text found on both sides is measured on its pixels, not on its box: the ink (pixels that differ
from the box's background) gives where the letters start (x), their top, their height (the font
size) and their width (the line's length, cut or not), and the ink's colour.

  python3 tools/parity-measure.py ANDROID.png TIZEN.png [--tol 4] [--json out.json]

The JSON files sit beside the PNGs, with the same names. Prints one line per text: Android's
x, top, height, width and colour, then Tizen's differences; "!" marks one past the tolerance.
"""
import argparse
import json
import os
import re
import sys

import numpy as np
from PIL import Image

INVISIBLE = re.compile('[⁦-⁩‎‏︎️­]')


def norm(text):
    return re.sub(r'\s+', ' ', INVISIBLE.sub('', text).replace(' ', ' ')).strip()


def load(png):
    with open(os.path.splitext(png)[0] + '.json', encoding='utf-8') as f:
        boxes = json.load(f)
    img = np.asarray(Image.open(png).convert('RGB')).astype(np.int16)
    for b in boxes:
        b['key'] = norm(b['text'])
        # A Tizen text cut by its element (an ellipsis, a slide): measured inside the element only.
        if 'el' in b:
            b['l'], b['r'] = max(b['l'], b['el'][0]), min(b['r'], b['el'][2])
    return img, [b for b in boxes if b['key']]


def ink(img, box, pad=3, side=1):
    """The ink box (l, t, r, b) and colour inside a text's box, or None."""
    h, w, _ = img.shape
    l, t = max(0, int(box['l']) - side), max(0, int(box['t']) - pad)
    r, b = min(w, int(round(box['r'])) + side), min(h, int(round(box['b'])) + pad)
    if r - l < 2 or b - t < 2:
        return None
    area = img[t:b, l:r]
    flat = area.reshape(-1, 3)
    # The background: the commonest colour, a little coarsened (gradients, antialiasing).
    q = (flat // 8).astype(np.int32)
    codes = q[:, 0] * 1024 + q[:, 1] * 32 + q[:, 2]
    bg_code = np.bincount(codes).argmax()
    bg = flat[codes == bg_code].mean(axis=0)
    diff = np.abs(area - bg).max(axis=2)
    mask = diff > 60
    if mask.sum() < 4:
        return None
    ys, xs = np.nonzero(mask)
    strong = diff >= max(61, diff.max() * 0.8)
    colour = area[strong].mean(axis=0)
    return (l + xs.min(), t + ys.min(), l + xs.max() + 1, t + ys.max() + 1,
            '#%02x%02x%02x' % tuple(int(round(c)) for c in colour), '#%02x%02x%02x' % tuple(int(round(c)) for c in bg))


def pair(android, tizen):
    """Each Android text with the nearest Tizen text of the same words."""
    used = set()
    out = []
    for a in android:
        same = [i for i, t in enumerate(tizen) if t['key'] == a['key'] and i not in used]
        if not same:
            out.append((a, None))
            continue
        ax, ay = (a['l'] + a['r']) / 2, (a['t'] + a['b']) / 2
        best = min(same, key=lambda i: abs((tizen[i]['l'] + tizen[i]['r']) / 2 - ax) + abs((tizen[i]['t'] + tizen[i]['b']) / 2 - ay))
        used.add(best)
        out.append((a, tizen[best]))
    return out, [t for i, t in enumerate(tizen) if i not in used]


def main():
    p = argparse.ArgumentParser()
    p.add_argument('android')
    p.add_argument('tizen')
    p.add_argument('--tol', type=int, default=4, help='px a position or size may differ by (default 4)')
    p.add_argument('--json', help='write the measurements here')
    args = p.parse_args()
    a_img, a_boxes = load(args.android)
    t_img, t_boxes = load(args.tizen)
    pairs, extra = pair(a_boxes, t_boxes)
    rows = []
    print('%-34s %5s %5s %4s %5s %-8s | %5s %5s %4s %5s %-8s' % ('text', 'x', 'top', 'h', 'w', 'colour', 'dx', 'dtop', 'dh', 'dw', 'colour'))
    for a, t in pairs:
        ai = ink(a_img, a)
        label = a['key'][:34]
        if t is None:
            print('%-34s %s' % (label, '  (not on the Tizen screen)'))
            rows.append({'text': a['key'], 'tizen': None})
            continue
        ti = ink(t_img, t)
        if ai is None or ti is None:
            print('%-34s %s' % (label, '  (no ink found: %s)' % ('Android' if ai is None else 'Tizen')))
            continue
        d = [ti[0] - ai[0], ti[1] - ai[1], (ti[3] - ti[1]) - (ai[3] - ai[1]), (ti[2] - ti[0]) - (ai[2] - ai[0])]
        marks = ['!' if abs(v) > args.tol else ' ' for v in d]
        print('%-34s %5d %5d %4d %5d %-8s | %4d%s %4d%s %3d%s %4d%s %-8s%s' % (
            label, ai[0], ai[1], ai[3] - ai[1], ai[2] - ai[0], ai[4],
            d[0], marks[0], d[1], marks[1], d[2], marks[2], d[3], marks[3], ti[4],
            '' if ti[4] == ai[4] else '  (bg %s / %s)' % (ai[5], ti[5])))
        rows.append({'text': a['key'], 'android': ai, 'tizen': ti, 'd': d})
    for t in extra:
        print('%-34s %s' % (t['key'][:34], '  (only on the Tizen screen)'))
    if args.json:
        with open(args.json, 'w', encoding='utf-8') as f:
            json.dump(rows, f, indent=1, default=str)


if __name__ == '__main__':
    sys.exit(main())
