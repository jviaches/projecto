"""Builds the animated GIFs for the website from the frames recorded by `npm run demo`.

Usage: python scripts/make-gifs.py [width]      (default width 1100)
Reads demo-output/<scene>/NNN-<hold ms>.png and writes site/media/<scene>.gif plus a still poster .png
"""
import glob
import os
import re
import sys

from PIL import Image

WIDTH = int(sys.argv[1]) if len(sys.argv) > 1 else 1100
SRC = 'demo-output'
DST = os.path.join('site', 'media')
os.makedirs(DST, exist_ok=True)

for scene in sorted(d for d in os.listdir(SRC) if os.path.isdir(os.path.join(SRC, d)) and d != 'src'):
    files = sorted(glob.glob(os.path.join(SRC, scene, '*.png')))
    if not files:
        continue
    frames, holds = [], []
    for f in files:
        im = Image.open(f).convert('RGB')
        h = round(im.height * WIDTH / im.width)
        frames.append(im.resize((WIDTH, h), Image.LANCZOS))
        holds.append(int(re.search(r'-(\d+)\.png$', f).group(1)))
    # one shared palette for the whole scene keeps colours steady between frames and the file small
    sheet = Image.new('RGB', (WIDTH, frames[0].height * min(len(frames), 4)))
    for i, fr in enumerate(frames[:4]):
        sheet.paste(fr, (0, i * fr.height))
    pal = sheet.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    q = [fr.quantize(palette=pal, dither=Image.Dither.NONE) for fr in frames]
    out = os.path.join(DST, f'{scene}.gif')
    q[0].save(out, save_all=True, append_images=q[1:], duration=holds, loop=0, optimize=True, disposal=1)
    frames[-1].save(os.path.join(DST, f'{scene}.png'), optimize=True)
    print(f'{scene}: {len(frames)} frames, {sum(holds) / 1000:.1f}s, {os.path.getsize(out) / 1024:.0f} KB')
