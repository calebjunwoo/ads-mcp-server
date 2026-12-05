"""Renders docs/demo/transcript.json (real output captured by session.mjs) into docs/demo.gif.
Usage: python3 docs/demo/render.py docs/demo/transcript.json docs/demo.gif
"""
import json, sys
from PIL import Image, ImageDraw, ImageFont

src, dst = sys.argv[1], sys.argv[2]
lines = json.load(open(src))
FONT = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", 15)
W, LH, PAD = 900, 24, 22
H = PAD * 2 + LH * (len(lines) + 1)
COLORS = {"cmd": (126, 231, 135), "call": (121, 192, 255), "out": (230, 237, 243), "err": (255, 123, 114), "note": (139, 148, 158)}
BG = (13, 17, 23)

def frame(done, partial=None):
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    y = PAD
    for ln in done:
        d.text((PAD, y), ln["text"], font=FONT, fill=COLORS[ln["kind"]])
        y += LH
    if partial is not None:
        d.text((PAD, y), partial[1], font=FONT, fill=COLORS[partial[0]])
    return img

frames, durations = [], []
shown = []
for ln in lines:
    if ln["kind"] in ("cmd", "call"):
        step = 4
        for i in range(step, len(ln["text"]), step):
            frames.append(frame(shown, (ln["kind"], ln["text"][:i] + "▌")))
            durations.append(40)
        shown.append(ln)
        frames.append(frame(shown)); durations.append(450)
    else:
        shown.append(ln)
        frames.append(frame(shown)); durations.append(120 if ln["kind"] != "note" else 60)
durations[-1] = 4000
pal = [f.convert("P", palette=Image.ADAPTIVE, colors=32) for f in frames]
pal[0].save(dst, save_all=True, append_images=pal[1:], duration=durations, loop=0, optimize=True, disposal=1)
print(f"{len(frames)} frames -> {dst}")
