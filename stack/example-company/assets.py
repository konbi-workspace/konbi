"""Draws the studio's pictures, one PDF and the invented people's avatars (story.py) into a
folder, with the browser of the Playwright image. Illustrations made here, not photographs.
Usage: python3 assets.py <folder>"""
import pathlib, random, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, str(pathlib.Path(__file__).parent))
import story

OUT = pathlib.Path(sys.argv[1]); W, H = 1400, 1000
FONT = "Helvetica,Arial,sans-serif"

def svg(body, bg="#fff", w=W, h=H):
    return f"<svg xmlns='http://www.w3.org/2000/svg' width='{w}' height='{h}' viewBox='0 0 {w} {h}' font-family='{FONT}'><rect width='{w}' height='{h}' fill='{bg}'/>{body}</svg>"
def rect(x, y, w, h, fill="none", stroke="none", sw=0, rx=0, extra=""):
    return f"<rect x='{x}' y='{y}' width='{w}' height='{h}' rx='{rx}' fill='{fill}' stroke='{stroke}' stroke-width='{sw}' {extra}/>"
def line(x1, y1, x2, y2, stroke="#222", sw=3, extra=""):
    return f"<line x1='{x1}' y1='{y1}' x2='{x2}' y2='{y2}' stroke='{stroke}' stroke-width='{sw}' stroke-linecap='round' {extra}/>"
def poly(points, fill="none", stroke="none", sw=0, extra=""):
    return f"<polygon points='{' '.join(f'{x},{y}' for x, y in points)}' fill='{fill}' stroke='{stroke}' stroke-width='{sw}' {extra}/>"
def circle(x, y, r, fill, extra=""): return f"<circle cx='{x}' cy='{y}' r='{r}' fill='{fill}' {extra}/>"
def text(x, y, s, size=30, fill="#222", anchor="start", weight=400): return f"<text x='{x}' y='{y}' font-size='{size}' fill='{fill}' text-anchor='{anchor}' font-weight='{weight}'>{s}</text>"
def caption(s, sub, fill="#222"): return text(48, 66, s, 38, fill, weight=700) + text(48, 102, sub, 22, fill)

def interior(wall, floor, feature):
    """A one-point view into a room, with `feature` drawn on the back wall."""
    return (poly([(0, 0), (330, 200), (330, 740), (0, H)], "#ddd6ca") + poly([(W, 0), (1070, 200), (1070, 740), (W, H)], "#d3cbbd") +
            poly([(0, 0), (W, 0), (1070, 200), (330, 200)], "#efebe3") + rect(330, 200, 740, 540, wall) +
            poly([(330, 740), (1070, 740), (W, H), (0, H)], floor) + "".join(line(700 + (i - 6) * 62, 740, 700 + (i - 6) * 130, H, "#00000018", 3) for i in range(13)) + feature)
def desk(colour="#e9e4da"):
    return (rect(450, 640, 500, 40, colour, "#00000022", 2, 8) + rect(480, 680, 440, 120, "#c9a577", rx=6) + rect(640, 560, 120, 80, "#2c3034", rx=8) +
            line(700, 640, 700, 660, "#2c3034", 8) + circle(870, 590, 34, "#55803f") + rect(850, 610, 40, 32, "#a8624c", rx=4))
def lamps(): return "".join(line(x, 200, x, 330, "#333", 3) + poly([(x - 45, 372), (x + 45, 372), (x + 18, 328), (x - 18, 328)], "#2d2d2d") + circle(x, 382, 14, "#ffe9a8") for x in (520, 880))

def reception(kind):
    if kind == "a": wall = "".join(rect(345 + i * 37, 210, 20, 520, "#c39a68", "#9a7448", 2, 6) for i in range(20))
    else: wall = rect(330, 200, 740, 540, "#2b4a73") + "".join(circle(random.Random(i).randrange(340, 1060), random.Random(i * 7).randrange(210, 730), 30, "#ffffff", "opacity='0.035'") for i in range(90))
    return svg(interior("#e6dfd2", "#a88a66", wall + lamps() + desk()) + caption(f"Reception wall, option {kind.upper()}", "Martin office fit-out · " + ("oak slats" if kind == "a" else "deep blue lime plaster")))

def samples():
    r = random.Random("terrazzo")
    board = rect(70, 150, 1260, 780, "#f4f1ea", "#d8d2c5", 3, 18)
    terrazzo = rect(130, 220, 520, 400, "#e9dfd1", rx=10) + "".join(poly([(x, y), (x + r.randrange(8, 26), y + r.randrange(-8, 10)), (x + r.randrange(2, 18), y + r.randrange(10, 26))], r.choice(["#b5654a", "#6f7f6a", "#d9a441", "#4a4a4a", "#c9b49a"]))
        for x, y in ((r.randrange(140, 615), r.randrange(232, 585)) for _ in range(330)))
    oak = rect(700, 220, 270, 400, "#c69c6a", rx=10) + "".join(f"<path d='M{715 + i * 22} 225 C {690 + i * 24} 340, {750 + i * 20} 460, {712 + i * 22} 615' stroke='#9a7144' stroke-width='3' fill='none' opacity='0.7'/>" for i in range(12))
    green = rect(1010, 220, 260, 190, "#2f5a4b", rx=10); brass = rect(1010, 430, 260, 190, "#c9a355", rx=10) + rect(1030, 450, 70, 150, "#e3c784", rx=8, extra="opacity='0.6'")
    cloth = rect(130, 660, 330, 220, "#c8bba8", rx=10) + "".join(line(130 + i * 11, 660, 130 + i * 11, 880, "#a99b86", 2) for i in range(1, 30)) + "".join(line(130, 660 + i * 11, 460, 660 + i * 11, "#ded3c2", 2) for i in range(1, 20))
    limes = "".join(rect(510 + i * 195, 660, 170, 220, c, rx=10) for i, c in enumerate(["#e7d9c3", "#d9b8a0", "#b98873", "#7f8c78"]))
    names = [(130, 646, "Terrazzo"), (700, 646, "Oak"), (1010, 646, ""), (130, 912, "Linen"), (510, 912, "Lime washes")]
    return svg(board + terrazzo + oak + green + brass + cloth + limes + "".join(text(x, y, n, 22, "#555") for x, y, n in names) + caption("Material samples", "Dupont villa"), "#e8e2d6")

def plan():
    walls = rect(150, 170, 1100, 700, stroke="#222", sw=16)
    inner = "".join(line(*p, "#222", 12) for p in [(620, 170, 620, 330), (620, 520, 620, 870), (150, 560, 440, 560), (540, 560, 620, 560), (940, 560, 1250, 560), (940, 560, 940, 700), (940, 790, 940, 870)])
    door = line(780, 170, 1100, 170, "#2471a3", 20) + line(790, 196, 960, 196, "#2471a3", 6) + line(940, 212, 1110, 212, "#2471a3", 6) + text(940, 150, "sliding door 3.60 m", 22, "#2471a3", "middle")
    furniture = rect(720, 320, 330, 150, "none", "#555", 4, 16) + "".join(circle(750 + i * 90, y, 24, "none", "stroke='#555' stroke-width='4'") for i in range(4) for y in (290, 500)) + rect(200, 230, 90, 280, "none", "#555", 4) + rect(360, 300, 170, 110, "none", "#555", 4, 8) + rect(160, 580, 120, 180, "none", "#555", 4)
    swing = "<path d='M440 560 A 100 100 0 0 1 540 660' stroke='#222' stroke-width='3' fill='none' stroke-dasharray='8 8'/>" + line(440, 560, 440, 660, "#222", 5)
    revision = f"<path d='M720 120 q 220 -50 430 10 q 40 60 -20 130 q -200 40 -400 -10 q -60 -60 -10 -130' stroke='#c0392b' stroke-width='5' fill='none'/>" + text(1180, 122, "C", 40, "#c0392b", weight=700)
    labels = "".join(text(x, y, n, 30, anchor="middle", weight=700) + text(x, y + 34, a, 22, "#555", "middle") for x, y, n, a in [(385, 480, "Kitchen", "16.4 m²"), (940, 410, "Living / dining", "34.1 m²"), (385, 730, "Larder and WC", "8.7 m²"), (780, 730, "Hall", "11.2 m²"), (1095, 730, "Study", "12.0 m²")])
    scale = line(150, 930, 390, 930, "#222", 6) + text(270, 962, "2 m", 22, anchor="middle")
    return svg(walls + inner + door + swing + furniture + labels + revision + scale + caption("Dupont villa, ground floor", "revision C · scale as drawn"), "#fbfaf6")

def attic(two):
    shell = (poly([(120, 880), (700, 640), (1280, 880), (700, 990)], "#c8a77a", "#6f5230", 4) + poly([(120, 880), (120, 640), (700, 400), (700, 640)], "#e9e2d5", "#6f6455", 4) +
             poly([(700, 640), (700, 400), (1280, 640), (1280, 880)], "#ded5c6", "#6f6455", 4) + poly([(120, 640), (700, 170), (700, 400)], "#d0c5b2", "#6f6455", 4) + poly([(700, 170), (1280, 640), (700, 400)], "#c4b8a4", "#6f6455", 4))
    bed = poly([(560, 800), (780, 710), (950, 780), (730, 870)], "#f6f3ee", "#8a8275", 4) + poly([(560, 800), (730, 870), (730, 900), (560, 830)], "#c9a577") + poly([(730, 870), (950, 780), (950, 810), (730, 900)], "#b8915f") + poly([(720, 735), (790, 706), (850, 731), (780, 760)], "#7d9a8c")
    wardrobe = poly([(180, 860), (180, 700), (420, 600), (420, 760)], "#b98f5c", "#6f5230", 4) + "".join(line(180 + i * 60, 700 - i * 25, 180 + i * 60, 860 - i * 25, "#6f5230", 4) for i in range(1, 4))
    stair = "".join(poly([(1000 + i * 45, 870 - i * 4), (1085 + i * 45, 835 - i * 4), (1085 + i * 45, 850 - i * 4), (1000 + i * 45, 885 - i * 4)], "#8d6f4f", "#5c4630", 2) for i in range(5))
    more = (poly([(820, 350), (1000, 495), (990, 560), (810, 415)], "#bfe0f2", "#33506a", 6) + poly([(810, 415), (990, 560), (1080, 800), (860, 690)], "#fff3c4", extra="opacity='0.35'") + rect(300, 560, 10, 10) + poly([(230, 790), (390, 722), (390, 752), (230, 820)], "#fafafa", "#999", 4)) if two else ""
    return svg(shell + wardrobe + bed + stair + more + caption("Lambert attic, model" + (" V2" if two else ""), "radiator under the window, rooflight over the stair" if two else "first massing"), "#eef1f3")

def cellar():
    r = random.Random("cellar"); stones = ""
    for row in range(9):
        x = -r.randrange(0, 120)
        while x < W:
            w = r.randrange(130, 260); g = r.randrange(138, 178); stones += rect(x, 130 + row * 100, w - 10, 90, f"rgb({g},{g - 10},{g - 26})", rx=18); x += w
    damp = "<linearGradient id='d' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#2d3a2e' stop-opacity='0'/><stop offset='1' stop-color='#2d3a2e' stop-opacity='0.75'/></linearGradient>"
    tide = "<path d='M0 640 C 200 590, 330 690, 520 630 S 900 560, 1080 650 S 1300 640, 1400 600 L1400 1000 L0 1000 Z' fill='url(#d)'/>"
    ruler = rect(1180, 420, 46, 540, "#f2d13c") + "".join(line(1180, 950 - i * 50, 1202 + (14 if i % 5 == 0 else 0), 950 - i * 50, "#222", 3) for i in range(11)) + text(1240, 705, "60 cm", 30, "#fff", weight=700)
    return svg(f"<defs>{damp}</defs>" + stones + tide + ruler + rect(0, 0, W, 130, "#00000099") + caption("Cellar, north wall", "Lambert house", "#fff"), "#6d655a")

def valley():
    tiles = "".join(rect(x + (28 if row % 2 else 0), 120 + row * 62, 52, 78, ["#9c4f3a", "#8d4533", "#a85a42"][(row + x // 56) % 3], "#5d2d20", 2, 12) for row in range(15) for x in range(-56, W, 56))
    zinc = poly([(560, 130), (840, 130), (760, H), (640, H)], "#9aa3a8", "#555d62", 5) + line(700, 130, 700, H, "#c9d0d4", 6)
    rust = "".join(circle(x, y, s, "#7c5b3a", "opacity='0.75'") for x, y, s in [(668, 360, 24), (722, 430, 14), (690, 610, 34), (735, 760, 18), (672, 820, 12)])
    mark = "<ellipse cx='695' cy='610' rx='95' ry='80' fill='none' stroke='#ffd23f' stroke-width='9'/>" + text(830, 600, "split in the zinc", 34, "#ffd23f", weight=700)
    return svg(tiles + zinc + rust + mark + rect(0, 0, W, 130, "#000000aa") + caption("Roof valley, opened", "Lambert house · about 4 m to replace", "#fff"), "#7a3d2d")

def pencil(title_, sub, library=False):
    r = random.Random(title_); ink = "#4b3b2a" if not library else "#333"
    def stroke(x1, y1, x2, y2, sw=3): return "".join(line(x1 + r.uniform(-3, 3), y1 + r.uniform(-3, 3), x2 + r.uniform(-3, 3), y2 + r.uniform(-3, 3), ink, sw * 0.6, "opacity='0.75'") for _ in range(2))
    def box(x, y, w, h, sw=4): return stroke(x, y, x + w, y, sw) + stroke(x + w, y, x + w, y + h, sw) + stroke(x + w, y + h, x, y + h, sw) + stroke(x, y + h, x, y, sw)
    if library:
        body = "".join(box(260 + i * 105, 560 - i * 70, 105, 300 + i * 0, 3) + "".join(stroke(260 + i * 105, 620 - i * 70 + j * 70, 365 + i * 105, 620 - i * 70 + j * 70, 2) + "".join(box(270 + i * 105 + k * 15, 625 - i * 70 + j * 70 + r.randrange(0, 18), 11, 60 - r.randrange(0, 18), 1.5) for k in range(5)) for j in range(3)) for i in range(7))
        body += stroke(260, 420, 995, -70 + 420, 6) + text(1010, 640, "books = guardrail", 34, ink) + text(1010, 690, "h 1.05 m", 28, ink)
    else:
        body = box(230, 220, 900, 620, 7) + stroke(620, 220, 620, 560, 6) + stroke(230, 560, 900, 560, 6) + stroke(900, 560, 900, 840, 6)
        body += "".join(stroke(240 + i * 22, 840, 330 + i * 22, 750, 1.5) for i in range(14)) + "".join(stroke(1140, 240 + i * 24, 1190, 200 + i * 24, 1.5) for i in range(24))
        body += text(380, 400, "séjour", 44, ink) + text(720, 400, "cuisine", 44, ink) + text(460, 710, "atelier", 44, ink) + circle(1230, 880, 60, "none", f"stroke='{ink}' stroke-width='4'") + stroke(1230, 930, 1230, 820, 4) + text(1218, 800, "N", 34, ink)
    return svg(body + caption(title_, sub, ink), "#efe4cc" if not library else "#fdfcf8")

def limewash():
    grad = "<linearGradient id='a' x1='0' y1='0' x2='1' y2='0'><stop offset='0' stop-color='#c98f6b'/><stop offset='1' stop-color='#edc7a4'/></linearGradient><linearGradient id='b' x1='0' y1='0' x2='1' y2='0'><stop offset='0' stop-color='#fbe6cc'/><stop offset='1' stop-color='#d7a47f'/></linearGradient>"
    r = random.Random("lime")
    cloud = "".join(f"<ellipse cx='{r.randrange(0, W)}' cy='{r.randrange(0, 820)}' rx='{r.randrange(40, 150)}' ry='{r.randrange(20, 80)}' fill='{r.choice(['#fff', '#8a5a40'])}' opacity='0.05'/>" for _ in range(160))
    room_ = rect(0, 0, 760, 820, "url(#a)") + rect(760, 0, 640, 820, "url(#b)") + cloud + rect(0, 820, W, 180, "#8f7a66") + poly([(900, 120), (1180, 150), (1180, 560), (900, 600)], "#fff5dc", extra="opacity='0.7'")
    stool = rect(330, 690, 190, 28, "#6b4a2d", rx=8) + line(350, 718, 335, 860, "#6b4a2d", 16) + line(500, 718, 515, 860, "#6b4a2d", 16) + circle(425, 650, 44, "#e9e1d3") + line(425, 606, 470, 500, "#5d7a4a", 6) + circle(476, 495, 22, "#5d7a4a")
    return svg(f"<defs>{grad}</defs>" + room_ + stool + caption("Limewash study", "three coats, brushed", "#3b261a"))

def avatar(skin, hair, shirt, style):
    back = {"bob": rect(58, 66, 140, 120, hair, rx=56), "long": rect(54, 66, 148, 168, hair, rx=60), "bun": circle(128, 42, 30, hair)}.get(style, "")
    top = {"short": "<path d='M70 112 C 66 50, 190 44, 188 114 C 160 86, 108 82, 70 112 Z'", "crop": "<path d='M74 100 C 80 52, 178 52, 182 100 C 150 80, 106 80, 74 100 Z'",
           "bob": "<path d='M68 120 C 56 40, 200 38, 190 122 C 168 80, 120 106, 68 120 Z'", "long": "<path d='M70 124 C 56 42, 200 38, 188 118 C 150 100, 140 72, 70 124 Z'",
           "bun": "<path d='M70 114 C 68 50, 188 50, 186 114 C 164 78, 92 78, 70 114 Z'", "curly": "<path d='M70 108 C 70 60, 186 60, 186 108 Z'"}[style] + f" fill='{hair}'/>"
    curls = "".join(circle(x, y, 22, hair) for x, y in [(78, 96), (94, 70), (120, 58), (150, 62), (172, 80), (182, 104)]) if style == "curly" else ""
    face = circle(128, 124, 60, skin) + circle(107, 124, 6, "#2a201b") + circle(149, 124, 6, "#2a201b") + "<path d='M104 150 Q 128 170 152 150' stroke='#7a3f32' stroke-width='5' fill='none' stroke-linecap='round'/>" + circle(96, 142, 9, "#e07f6a", "opacity='0.35'") + circle(160, 142, 9, "#e07f6a", "opacity='0.35'")
    body = "<path d='M40 256 C 44 196, 82 178, 128 178 C 174 178, 212 196, 216 256 Z'" + f" fill='{shirt}'/>" + rect(112, 168, 32, 26, skin, rx=10)
    tint = f"<rect width='256' height='256' fill='{shirt}' opacity='0.22'/>"
    return svg(tint + back + body + face + top + curls, "#f3efe8", 256, 256)

PICTURES = {"Reception option A.jpg": reception("a"), "Reception option B.jpg": reception("b"), "Material samples.jpg": samples(), "Dupont ground floor C.jpg": plan(),
            "Attic model.jpg": attic(False), "Attic model V2.jpg": attic(True), "Cellar wall.jpg": cellar(), "Roof valley.jpg": valley(),
            "Old hand drawing.jpg": pencil("From the archive", "the studio's first plan"), "Library sketch.jpg": pencil("Sketch from the train", "a library that is also the guardrail", True), "Limewash study.jpg": limewash()}

QUOTE = """<meta charset='utf-8'><style>body{font:11.5pt Helvetica,Arial,sans-serif;color:#222}h1{margin:0;font-size:20pt}.s{color:#666;border-bottom:2px solid #222;padding-bottom:10pt}
table{border-collapse:collapse;width:100%;margin-top:18pt}td,th{border:1px solid #bbb;padding:6pt;text-align:left}td+td,th+th{text-align:right}.n{margin-top:40pt;color:#888;font-size:9pt}</style>
<h1>Quote</h1><div class='s'>Rossi Joinery · for Lambert house renovation</div><table><tr><th>Item</th><th>EUR excl. VAT</th></tr>
<tr><td>Kitchen, oak fronts</td><td>21,600</td></tr><tr><td>Island, dark green lacquer</td><td>7,900</td></tr><tr><td>Larder cupboard</td><td>3,100</td></tr><tr><td>Attic wardrobes</td><td>5,800</td></tr><tr><th>Total</th><th>38,400</th></tr></table>
<p>Lead time: 10 weeks from the signed order. Valid 30 days.</p><p class='n'>Example document of the konbi dev server. Invented people, figures and places.</p>"""

OUT.mkdir(parents=True, exist_ok=True)
with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": W, "height": H})
    for name, drawing in PICTURES.items():
        page.set_content(f"<body style='margin:0'>{drawing}</body>"); page.screenshot(path=str(OUT / name), type="jpeg", quality=88)
    page.set_content(QUOTE); page.pdf(path=str(OUT / "Joinery quote.pdf"), format="A4", margin={s: "22mm" for s in ("top", "bottom", "left", "right")})
    page.set_viewport_size({"width": 256, "height": 256})
    for key, (login, _, skin, hair, shirt, style) in story.PEOPLE.items():
        page.set_content(f"<body style='margin:0'>{avatar(skin, hair, shirt, style)}</body>"); page.screenshot(path=str(OUT / f"avatar-{key}.png"))
    browser.close()
wanted = {f for room in story.CHAT.values() for m in room for f in m.get("files", [])}
missing = wanted - {f.name for f in OUT.iterdir()}
if missing: sys.exit(f"missing: {sorted(missing)}")
print(f"{len(PICTURES)} pictures, 1 document, {len(story.PEOPLE)} avatars in {OUT}")
