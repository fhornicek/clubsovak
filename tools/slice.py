from pathlib import Path
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets/owl"
H = 256
SCALE = {"down": 0.9}

def trim(im):
    return im.crop(im.getchannel("A").point(lambda v: 255 if v > 20 else 0).getbbox())

def save(im, name):
    im = trim(im)
    h = round(H * SCALE.get(name, 1))
    im.resize((round(im.width * h / im.height), h), Image.LANCZOS).save(OUT / f"{name}.png")

OUT.mkdir(parents=True, exist_ok=True)
sheet = Image.open(ROOT / "strany.png").convert("RGBA")
w, h = sheet.width // 2, sheet.height // 2
for i, name in enumerate(["down_right", "up_left", "left", "down_left"]):
    x, y = i % 2 * w, i // 2 * h
    save(sheet.crop((x, y, x + w, y + h)), name)
save(ImageOps.mirror(sheet.crop((0, h, w, 2 * h))), "right")
save(ImageOps.mirror(sheet.crop((w, 0, 2 * w, h))), "up_right")
save(Image.open(ROOT / "dolu.png").convert("RGBA"), "down")
print("hotovo:", sorted(p.name for p in OUT.iterdir()))
