# Mount Fuji in ink wash under eight skies, painted with claude-drawing-skill's inkpaint.
# (github.com/cloveric/claude-drawing-skill, MIT). To paint again, with that repository at /skill
# and the pictures' folder at /out: PYTHONDONTWRITEBYTECODE=1 python art/fuji_ink.py
import sys
sys.path.insert(0, "/skill/lib")
import numpy as np
from inkpaint import Painting, curve, blur, fbm1d

W, H = 1280, 600
CX, TOP, BASE, CRATER = 640, 158, 545, 62

def fuji_ridge(p):
    d = np.clip(np.abs(p.xs - CX) - CRATER, 0, None)
    reach = np.where(p.xs < CX, 300.0, 340.0)
    y = TOP + (BASE + 40 - TOP) * (1 - np.exp(-d / reach)) / (1 - np.exp(-560 / reach))
    lip = np.clip(1 - np.abs(p.xs - CX) / CRATER, 0, 1)
    y += lip ** 0.3 * 0 + np.where(np.abs(p.xs - CX) < CRATER, 7 * fbm1d(W, 26, 3, 5) + 4, 0)
    return y + 5 * fbm1d(W, 90, 4, 11)

def sky(p, top, low, seed):
    t = np.clip(p.YY / (H * 0.8), 0, 1)
    p.over(p.D, (top + (low - top) * t) * (0.7 + 0.6 * p.noise2d(330, 4, seed)))

def lift(p, mask, amount=0.95):
    np.multiply(p.D, 1 - amount * np.clip(mask, 0, 1), out=p.D)

def cloud(p, x, y, s, shade=0.16, seed=0):
    """A wet-in-wet cloud: ragged and soft; pale ones are left in reserve, heavy ones are ink."""
    wob = p.noise2d(90, 4, seed + 3) - 0.5
    fine = p.noise2d(26, 3, seed + 4) - 0.5
    m = np.zeros((H, W), np.float32)
    for dx, dy, rx, ry in [(0, 6, 150, 26), (-70, -2, 72, 28), (20, -14, 84, 36), (92, 6, 74, 22), (-130, 14, 60, 14)]:
        q = np.sqrt(((p.XX - x - dx * s) / (rx * s)) ** 2 + ((p.YY - y - dy * s + 26 * wob) / (ry * s)) ** 2)
        m = np.maximum(m, np.clip((1.25 - q + 1.1 * wob + 0.6 * fine) * 1.3, 0, 1))
    m = blur(m, 6.0)
    belly = np.clip((p.YY - y + 14 * s) / (46 * s), 0, 1)
    if shade < 0.4:
        lift(p, m * (1 - 0.6 * belly), 0.8)
        p.over(p.D, m * belly * shade)
    else:
        lift(p, m * (1 - belly), 0.35)
        p.over(p.D, m * (0.2 + 0.8 * belly) * shade * (0.7 + 0.8 * p.noise2d(60, 4, seed + 5)))
        lift(p, np.clip(blur(m, 3) - np.roll(blur(m, 3), 14, axis=0), 0, 1), 0.6)     # light along the top

def mountain(p, dens, snow=0.97):
    ridge = fuji_ridge(p)
    p.wash(ridge, dens=dens, decay=300, tex=120, edge=0.55, mist_y=548, mist_h=70, seed=21)
    p.cun(ridge, CX - 330, CX + 330, n=190, shadow_x=CX + 40, spread=80, max_y=500, ink=0.3 * dens / 0.8)
    tongue = np.abs(np.sin((p.XX - CX) / 27.0 + np.pi / 2)) ** 3           # snow running down the gullies
    line = TOP + 66 + 54 * tongue + 40 * (p.noise2d(38, 3, 31) - 0.5) - np.abs(p.XX - CX) * 0.08
    cap = np.clip((line - p.YY) / 3, 0, 1) * np.clip((p.YY - ridge[None, :] - 1) / 3, 0, 1)
    lift(p, cap, snow)
    for k in range(-3, 4):                                  # gullies in the snow
        x = CX + k * 24
        p.stroke(curve((x * 0.3 + CX * 0.7, TOP + 14), (x, TOP + 66 + 18 * (k % 2)), 4 * k, 12), 1.8, 0.22, dry=0.75)
    p.ridge_line(ridge, CX - 420, CX + 420, width=2.4, ink=0.34)
    return ridge

def ground(p, dens=0.55, seed=41):
    near = p.ridge(548, peaks=[(130, 58, 190), (1110, 74, 210)], rough=16, seed=seed)
    p.wash(near, dens=dens, decay=90, tex=44, edge=0.5, seed=seed)
    p.moss(near, 20, 420, n=60); p.moss(near, 860, 1260, n=70)
    rng = np.random.default_rng(seed)
    for x0, n in ((60, 11), (1050, 14)):                     # pines on the two shoulders
        for i in range(n):
            x = x0 + i * 15 + rng.normal(0, 5); y = near[int(np.clip(x, 0, W - 1))] + 8; h = rng.uniform(22, 50)
            p.stroke([(x, y), (x, y - h)], 2.2, 0.7, dry=0.2)
            for k in range(4):
                yy = y - h + 6 + k * h / 5
                p.stroke(curve((x - 4 - k * 2.4, yy + 5), (x + 4 + k * 2.4, yy + 5), -5, 8), 2.6, 0.62, dry=0.35)

BOLD = False

def rain(p, n, length, ink, seed):
    width = 1.0
    if BOLD:
        n, length, width, ink = max(30, n // 5), length * 1.7, 4.2, min(1.0, ink * 1.5)
    rng = np.random.default_rng(seed)
    for _ in range(n):
        x, y = rng.uniform(0, W + 60), rng.uniform(40, H - 40)
        p.stroke([(x, y), (x - length * 0.32, y + length)], width * rng.uniform(1.0, 2.0), ink * rng.uniform(0.6, 1), dry=0.45)

def flakes(p, n, seed):
    grow = 2.6 if BOLD else 1.0
    n = n // 4 if BOLD else n
    rng = np.random.default_rng(seed)
    for _ in range(n):
        x, y, r = rng.uniform(0, W), rng.uniform(0, H), grow * rng.uniform(1.6, 4.6)
        x0, x1, y0, y1 = max(0, int(x) - 24), min(W, int(x) + 24), max(0, int(y) - 24), min(H, int(y) + 24)
        d2 = (p.XX[y0:y1, x0:x1] - x) ** 2 + (p.YY[y0:y1, x0:x1] - y) ** 2
        ring = 0.13 * np.exp(-(np.sqrt(d2) - r - 1) ** 2 / 9)
        p.D[y0:y1, x0:x1] = 1 - (1 - p.D[y0:y1, x0:x1]) * (1 - ring)
        p.D[y0:y1, x0:x1] *= 1 - np.clip((r + 0.8 - np.sqrt(d2)) / 2.4, 0, 1)

def paint(word):
    p = Painting(W, H, seed=8)
    p.paper(fibers=1100)
    if word == "clear":
        sky(p, 0.17, 0.05, 1); p.sun(1030, 128, 58); mountain(p, 0.82); ground(p)
        p.birds([(300, 150, 1.3), (356, 178, 0.9), (262, 196, 0.7)])
    elif word == "cloudy":
        sky(p, 0.30, 0.10, 2); p.sun(1000, 120, 46); mountain(p, 0.74)
        cloud(p, 1050, 140, 1.15, seed=3); cloud(p, 250, 120, 1.0, seed=9); cloud(p, 430, 330, 0.8, seed=14); ground(p)
    elif word == "fog":
        sky(p, 0.20, 0.14, 4); mountain(p, 0.55, 0.9); ground(p, 0.4)
        for y, h, s in ((300, 34, 0.75), (410, 56, 0.92), (520, 40, 0.8)):
            p.mist(y, h, s, seed=int(y))
    elif word == "drizzle":
        sky(p, 0.32, 0.14, 5); mountain(p, 0.68); cloud(p, 330, 110, 1.3, 0.3, 17); cloud(p, 900, 90, 1.1, 0.3, 19); ground(p)
        p.mist(470, 50, 0.55, seed=6); rain(p, 190, 30, 0.34, 7)
    elif word == "rain":
        sky(p, 0.58, 0.26, 8); mountain(p, 0.86); cloud(p, 270, 100, 1.55, 0.5, 23); cloud(p, 700, 66, 1.35, 0.5, 27); cloud(p, 1060, 118, 1.6, 0.55, 29); ground(p, 0.66)
        p.mist(480, 46, 0.6, seed=9); rain(p, 430, 62, 0.55, 10)
    elif word == "snow":
        sky(p, 0.46, 0.26, 11); mountain(p, 0.66, 0.99); cloud(p, 300, 108, 1.2, 0.14, 31); cloud(p, 1010, 96, 1.05, 0.14, 33); ground(p, 0.3)
        lift(p, np.clip((p.YY - (556 + 20 * (p.noise2d(160, 3, 12) - 0.5))) / 6, 0, 1), 0.85); flakes(p, 300, 13)
    elif word == "storm":
        sky(p, 0.82, 0.42, 14); mountain(p, 0.92, 0.9); cloud(p, 300, 96, 1.7, 0.7, 37); cloud(p, 930, 80, 1.9, 0.75, 39); ground(p, 0.8)
        rain(p, 300, 70, 0.6, 15)
        bolt = [(985, 110), (940, 208), (978, 204), (928, 330)]
        glow = np.exp(-(((p.XX - 955) / 80) ** 2 + ((p.YY - 215) / 130) ** 2)); lift(p, glow, 0.55)
        for a, b, wd in zip(bolt, bolt[1:], (13, 9, 7)):
            p.stroke(curve(a, b, 3, 14), wd, 1.0, dry=0.08, taper=(0.05, 0.25), red=True)
    else:                                                    # night
        sky(p, 0.90, 0.55, 16); mountain(p, 0.95, 0.72); ground(p, 0.85)
        d = np.hypot(p.XX - 1030, p.YY - 122)
        moon = np.clip((48 - d) / 2, 0, 1) * np.clip((np.hypot(p.XX - 1054, p.YY - 108) - 44) / 2, 0, 1)
        lift(p, np.exp(-((d / 110) ** 2)), 0.3); lift(p, moon, 0.98)
        rng = np.random.default_rng(3)
        for _ in range(46):
            x, y = rng.uniform(20, W - 20), rng.uniform(16, 240)
            if abs(x - CX) < 200 and y > TOP - 20: continue
            lift(p, np.exp(-((p.XX - x) ** 2 + (p.YY - y) ** 2) / rng.uniform(3, 9)), 0.95)
    return p

from PIL import Image

# hero: the large scene; small: the week's tiles. Written where the plugin takes them from.
for word in ["clear", "cloudy", "fog", "drizzle", "rain", "snow", "storm", "night"]:
    BOLD = False
    paint(word).composite().resize((960, 450), Image.LANCZOS).save(f"/out/{word}.jpg", quality=74, optimize=True)
    BOLD = True
    paint(word).composite().resize((320, 150), Image.LANCZOS).save(f"/out/{word}-small.jpg", quality=80, optimize=True)
    print(word, flush=True)
