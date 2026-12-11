# Cuts a wearable (cap, hat…) out of two AI-generated sheets and fits it onto our owl sprites.
#   python3 tools/wear.py <owls_wearing_it.jpeg> <item_alone_on_green.jpeg> <name>
# Both sheets: 7 owls in one row, in DIRS order, item at the same spot in both (see the Nano Banana prompts).
# Writes assets/owl/<dir>_<name>.png = sprite canvas grown by PAD on left/right/top, drawn at sprite pos - PAD.
# Needs Pillow + numpy.
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
DIRS = ['down', 'down_left', 'left', 'up_left', 'up_right', 'right', 'down_right']
PAD = 64  # must match WEAR_PAD in index.html
NUDGE = {'left': 12, 'right': 12}  # hand tweak: px to push the item down in some views (auto fit sits it too high)
# hand tweak: enlarge the item around its bottom centre so the cap covers the ear tufts (side views have none showing)
GROW = {d: 1.2 for d in DIRS if d not in ('left', 'right')}

owls_path, item_path, name = sys.argv[1:4]
owls = np.asarray(Image.open(owls_path).convert('RGB')).astype(int)
item = np.asarray(Image.open(item_path).convert('RGB')).astype(int)

# chroma key: alpha from how much green dominates, then despill the fringe
green = item[..., 1] - np.maximum(item[..., 0], item[..., 2])
alpha = np.clip((170 - green) / 120, 0, 1)
rgb = item.copy(); rgb[..., 1] = np.minimum(rgb[..., 1], np.maximum(rgb[..., 0], rgb[..., 2]))
item_rgba = np.dstack([rgb, alpha * 255]).astype(np.uint8)

# split the row into 7 windows around the item blobs
cols = np.flatnonzero((alpha > 0.5).any(0))
blobs = np.split(cols, np.flatnonzero(np.diff(cols) > 20) + 1)
assert len(blobs) == 7, f'expected 7 items on the sheet, found {len(blobs)}'
mids = [(b[0] + b[-1]) // 2 for b in blobs]
cuts = [0] + [(a + b) // 2 for a, b in zip(mids, mids[1:])] + [owls.shape[1]]

def fit(body, sprite):
    """Scale + offset that best lays the generated owl body over the sprite mask (IoU, brute force)."""
    ys, xs = np.nonzero(body)
    body = body[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    best = (-1,)
    for f in np.linspace(0.85, 1.15, 31) * sprite.shape[0] / body.shape[0]:
        b = np.asarray(Image.fromarray(body.astype(np.uint8) * 255).resize(
            (round(body.shape[1] * f), round(body.shape[0] * f)), Image.BILINEAR)) > 127
        H, W = sprite.shape[0] + 2 * PAD, sprite.shape[1] + 2 * PAD
        canvas = np.zeros((H, W), bool); canvas[PAD:PAD + sprite.shape[0], PAD:PAD + sprite.shape[1]] = sprite
        cy, cx = PAD + sprite.shape[0] - b.shape[0], PAD + (sprite.shape[1] - b.shape[1]) // 2  # bottom-centred start
        for dy in range(-24, 25, 2):
            for dx in range(-24, 25, 2):
                y, x = cy + dy, cx + dx
                if y < 0 or x < 0 or y + b.shape[0] > H or x + b.shape[1] > W: continue
                win = canvas[y:y + b.shape[0], x:x + b.shape[1]]
                iou = (win & b).sum() / ((win | b).sum() + (canvas.sum() - win.sum()))
                if iou > best[0]: best = (iou, f, x - PAD - xs.min() * f, y - PAD - ys.min() * f)
    return best  # iou, scale, sprite-space x/y of the window's (0,0)

for d, l, r in zip(DIRS, cuts, cuts[1:]):
    sprite = np.asarray(Image.open(ROOT / f'assets/owl/{d}.png'))[..., 3] > 20
    it = item_rgba[:, l:r]
    covered = np.asarray(Image.fromarray(it[..., 3]).filter(ImageFilter.MaxFilter(9))) > 0
    body = (owls[:, l:r].min(2) < 215) & ~covered  # the owl minus the item, which the sprite doesn't have
    iou, f, ox, oy = fit(body, sprite)
    ys, xs = np.nonzero(it[..., 3])
    it = it[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    ax, ay = ox + (xs.min() + xs.max() + 1) / 2 * f, oy + (ys.max() + 1) * f  # bottom centre, sprite space
    g = f * GROW.get(d, 1)
    scaled = Image.fromarray(it).resize((round(it.shape[1] * g), round(it.shape[0] * g)), Image.LANCZOS)
    out = Image.new('RGBA', (sprite.shape[1] + 2 * PAD, sprite.shape[0] + PAD))
    pos = (round(ax - scaled.width / 2) + PAD, round(ay - scaled.height) + PAD + NUDGE.get(d, 0))
    out.paste(scaled, pos)  # canvas is empty, plain paste keeps the alpha
    a = np.asarray(out)[..., 3]
    assert not (a[0].any() or a[:, 0].any() or a[:, -1].any()), f'{d}: item hits the PAD edge, raise PAD'
    out = out.crop((0, 0, out.width, np.flatnonzero(a.any(1)).max() + 1))
    out.save(ROOT / f'assets/owl/{d}_{name}.png')
    print(f'{d}: iou {iou:.2f}, scale {f:.3f}')
