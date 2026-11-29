"""Draws the example project's pictures and documents (story.py) into a folder, with the
browser of the Playwright image. They are illustrations made here, not photographs.
Usage: python3 assets.py <folder>"""
import csv, math, pathlib, random, sys
from playwright.sync_api import sync_playwright
import story

OUT = pathlib.Path(sys.argv[1]); W, H = 1600, 1200

def svg(body, bg="#fff"):
    return (f"<svg xmlns='http://www.w3.org/2000/svg' width='{W}' height='{H}' viewBox='0 0 {W} {H}' "
            f"font-family='Helvetica,Arial,sans-serif'><rect width='{W}' height='{H}' fill='{bg}'/>{body}</svg>")
def box(x, y, w, h, fill="none", stroke="none", sw=0, extra=""):
    return f"<rect x='{x}' y='{y}' width='{w}' height='{h}' fill='{fill}' stroke='{stroke}' stroke-width='{sw}' {extra}/>"
def line(x1, y1, x2, y2, stroke="#222", sw=3, extra=""):
    return f"<line x1='{x1}' y1='{y1}' x2='{x2}' y2='{y2}' stroke='{stroke}' stroke-width='{sw}' {extra}/>"
def poly(points, fill, stroke="none", sw=0):
    return f"<polygon points='{' '.join(f'{x},{y}' for x, y in points)}' fill='{fill}' stroke='{stroke}' stroke-width='{sw}'/>"
def text(x, y, s, size=30, fill="#222", anchor="middle", weight=400):
    return f"<text x='{x}' y='{y}' font-size='{size}' fill='{fill}' text-anchor='{anchor}' font-weight='{weight}'>{s}</text>"
def title(s, sub, fill="#222"):
    return text(60, 80, s, 44, fill, "start", 700) + text(60, 122, f"{story.NAME} · {story.REF} · {sub}", 24, fill, "start")

def plan(proposed):
    walls = box(160, 200, 1280, 860, stroke="#222", sw=18)
    inner = [line(640, 200, 640, 640), line(640, 640, 160, 640), line(1020, 640, 1440, 640), line(1020, 640, 1020, 1060)]
    if proposed: inner = [line(640, 200, 640, 300, sw=14), line(640, 560, 640, 640, sw=14), line(640, 640, 160, 640, sw=14),
                          line(1020, 640, 1440, 640, sw=14), line(1020, 640, 1020, 1060, sw=14),
                          line(640, 300, 640, 560, "#c0392b", 6, "stroke-dasharray='18 12'"), text(668, 440, "new beam, 3.20 m", 24, "#c0392b", "start")]
    else: inner = [i.replace("stroke-width='3'", "stroke-width='14'") for i in inner]
    rooms = [(400, 420, "Kitchen" if not proposed else "Kitchen, open", "14.2 m²" if not proposed else "19.6 m²"),
             (1040, 420, "Living / dining", "31.5 m²"), (590, 860, "Study", "16.8 m²"), (1230, 860, "Hall and stair", "9.4 m²")]
    labels = "".join(text(x, y, n, 34, weight=700) + text(x, y + 40, a, 26, "#555") for x, y, n, a in rooms)
    windows = "".join(box(x, y, w, h, "#8ec5e8") for x, y, w, h in
                      [(260, 191, 240 if not proposed else 340, 18), (860, 191, 260, 18), (1431, 340, 18, 180), (300, 1051, 200, 18)])
    if proposed: windows += box(260, 191, 940, 18, "#8ec5e8") + text(730, 175, "glazed opening to the garden", 24, "#2471a3")
    extra = (box(250, 280, 220, 90, "#2e5e4e") + text(360, 335, "island", 24, "#fff") + box(180, 480, 90, 140, "#c9a36b") + text(300, 560, "larder", 22, "#555", "start")) if proposed else box(180, 220, 420, 80, "#ddd")
    scale = line(160, 1130, 460, 1130, sw=6) + text(310, 1165, "2 m", 24)
    return svg(title("Ground floor, " + ("proposed" if proposed else "existing"), "scale as drawn") + walls + "".join(inner) + windows + extra + labels + scale, "#fbfaf6")

def house(front):
    """The street front, the garden front as it is, or as proposed."""
    sky = box(0, 0, W, 900, "#cfe3f1") + box(0, 900, W, 300, "#8aa66a")
    walls = box(320, 470, 960, 430, "#e8ddc7", "#6b5b43", 4)
    roof = poly([(260, 480), (800, 190), (1340, 480)], "#9c4f3a", "#5d2d20", 5) + "".join(line(300 + i * 40, 470 - i * 4, 1300 - i * 40, 470 - i * 4, "#8a4332", 2) for i in range(0, 12))
    chimney = box(1060, 230, 80, 160, "#a8685a", "#5d2d20", 4)
    def window(x, y, w=150, h=130): return box(x, y, w, h, "#51708a", "#fff", 10) + line(x + w / 2, y, x + w / 2, y + h, "#fff", 6)
    if front == "street": openings = window(420, 540) + window(1030, 540) + window(420, 720) + window(1030, 720) + box(730, 680, 140, 220, "#34556b", "#fff", 8) + window(730, 540, 140, 100)
    elif front == "before": openings = window(430, 540) + window(1020, 540) + window(430, 730, 190, 120) + box(900, 700, 120, 200, "#7a5b3a") + window(1080, 730, 130, 110)
    else: openings = window(430, 530) + window(1020, 530) + box(420, 690, 760, 210, "#4d6d86", "#2c2c2c", 10) + "".join(line(420 + i * 190, 690, 420 + i * 190, 900, "#2c2c2c", 8) for i in range(1, 4)) + box(330, 900, 940, 60, "#b9a78a")
    trees = "".join(f"<circle cx='{x}' cy='{y}' r='{r}' fill='#5d8a4a'/>" + box(x - 12, y + r - 20, 24, 900 - y - r + 40, "#6b4a2d") for x, y, r in [(140, 700, 100), (1460, 660, 130)])
    names = {"street": "Street front, existing", "before": "Garden front, existing", "after": "Rear elevation, proposed"}
    return svg(sky + trees + chimney + walls + roof + openings + title(names[front], "garden side" if front != "street" else "Rue des Tilleuls"))

def room(kind):
    """A one-point view into a room."""
    colours = {"kitchen-before": ("#d9d2c3", "#c9c1b0", "#8d6f4f"), "kitchen": ("#f1ece2", "#e4dccd", "#b98f5c"), "attic": ("#d8c7a8", "#c4ae88", "#7d5f3d")}[kind]
    wall, side, floor = colours
    base = (poly([(0, 0), (400, 250), (400, 850), (0, 1200)], side) + poly([(1600, 0), (1200, 250), (1200, 850), (1600, 1200)], side) +
            poly([(0, 0), (1600, 0), (1200, 250), (400, 250)], "#efeae0" if kind != "attic" else "#a98c62") + box(400, 250, 800, 600, wall) +
            poly([(400, 850), (1200, 850), (1600, 1200), (0, 1200)], floor) + "".join(line(800 + (i - 6) * 66, 850, 800 + (i - 6) * 150, 1200, "#00000022", 3) for i in range(13)))
    if kind == "kitchen-before": more = box(430, 620, 740, 230, "#a67c52", "#5c4028", 4) + "".join(box(460 + i * 140, 660, 110, 150, "none", "#5c4028", 4) for i in range(5)) + box(480, 330, 260, 180, "#7b9bb0", "#fff", 10) + box(840, 320, 300, 150, "#a67c52", "#5c4028", 4)
    elif kind == "kitchen": more = box(430, 330, 560, 520, "#c9a36b", "#8a6a3f", 4) + "".join(line(430 + i * 112, 330, 430 + i * 112, 850, "#8a6a3f", 4) for i in range(1, 5)) + box(1010, 300, 170, 550, "#bf9660", "#8a6a3f", 4) + box(540, 790, 520, 260, "#2e5e4e") + box(515, 765, 570, 40, "#e9e6df") + "".join(line(620 + i * 180, 100, 620 + i * 180, 420, "#333", 4) + f"<circle cx='{620 + i * 180}' cy='450' r='48' fill='#caa14a'/>" for i in range(3))
    else: more = "".join(line(0, i * 190, 400, 250 + i * 100, "#6b4a2d", 26) + line(1600, i * 190, 1200, 250 + i * 100, "#6b4a2d", 26) for i in range(1, 5)) + box(700, 400, 200, 200, "#bcd7ea", "#5c4028", 14) + box(470, 700, 180, 150, "#8b6b45", "#4e3a22", 4) + box(960, 760, 150, 90, "#777")
    names = {"kitchen-before": "Kitchen, existing", "kitchen": "Kitchen concept: oak and dark green", "attic": "Attic, existing"}
    return svg(base + more + title(names[kind], "interior"))

def surface(kind):
    """Close views from the site: the damp wall, the roof valley, the opened floor."""
    r = random.Random(kind); parts = []
    if kind == "cellar":
        for row in range(14):
            for col in range(-1, 10):
                shade = 150 + r.randint(-18, 18)
                parts.append(box(col * 180 + (row % 2) * 90, row * 86, 172, 78, f"rgb({shade + 25},{shade},{shade - 20})"))
        edge = [(x, 640 + int(70 * math.sin(x / 170)) + r.randint(-30, 30)) for x in range(0, 1601, 80)]
        parts.append(poly(edge + [(1600, 1200), (0, 1200)], "#1d2a2299"))
        parts += [f"<ellipse cx='{r.randint(0, 1600)}' cy='{r.randint(760, 1180)}' rx='{r.randint(10, 60)}' ry='{r.randint(6, 25)}' fill='#e9f0e655'/>" for _ in range(70)]
        parts.append(line(1380, 640, 1380, 1190, "#ffd400", 8) + text(1360, 930, "60 cm", 40, "#ffd400", "end", 700)); name = "Cellar, north wall"
    elif kind == "roof":
        for row in range(18):
            for col in range(-1, 20):
                shade = r.randint(-15, 15)
                parts.append(f"<path d='M{col * 90 + (row % 2) * 45} {row * 70} h86 v60 q-43 30 -86 0 z' fill='rgb({150 + shade},{78 + shade},{58 + shade})'/>")
        parts.append(poly([(740, 0), (860, 0), (1010, 1200), (890, 1200)], "#7d8890"))
        parts.append("<path d='M600 500 l70 60 -20 45 60 70 M1030 760 l60 30 10 70' stroke='#111' stroke-width='9' fill='none'/>")
        parts.append("<circle cx='660' cy='590' r='140' stroke='#ffd400' stroke-width='9' fill='none'/>"); name = "Roof valley, cracked tiles"
    else:
        parts.append(box(0, 0, W, H, "#2a2119"))
        parts += [box(90 + i * 260, 0, 90, H, "#9b7447", "#5c4028", 5) for i in range(6)]
        parts.append(box(0, 520, W, 150, "#8d3b2b", "#4a1d14", 6) + box(0, 575, W, 40, "#a14a37"))
        parts.append(text(800, 760, "existing joists, 40 cm centres", 40, "#fff")); name = "Floor opened above the kitchen"
    return svg("".join(parts) + box(0, 0, W, 150, "#000000aa") + title(name, "site visit", "#fff"))

def samples():
    cards = [("Oak veneer", "#c9a36b"), ("Dark green lacquer", "#2e5e4e"), ("Pale limestone", "#d8d2c4"), ("Brushed brass", "#b9964c"), ("Warm white", "#f1ece2"), ("Terracotta tile", "#b4654a")]
    body = "".join(box(100 + (i % 3) * 490, 200 + (i // 3) * 480, 420, 360, c, "#00000033", 3, "rx='14'") + text(310 + (i % 3) * 490, 610 + (i // 3) * 480, n, 34) for i, (n, c) in enumerate(cards))
    return svg(title("Material samples", "kitchen") + body, "#faf8f3")

PICTURES = {
    "Existing ground floor.jpg": plan(False), "Proposed ground floor.jpg": plan(True),
    "Rear elevation.jpg": house("after"), "Garden front before.jpg": house("before"), "Street front.jpg": house("street"),
    "Kitchen before.jpg": room("kitchen-before"), "Kitchen concept.jpg": room("kitchen"), "Attic before.jpg": room("attic"),
    "Cellar north wall.jpg": surface("cellar"), "Roof valley.jpg": surface("roof"), "Floor opened.jpg": surface("floor"),
    "Material samples.jpg": samples(),
}

def doc(heading, who, parts):
    body = "".join(f"<h2>{h}</h2>" + (p if p.startswith("<") else f"<p>{p}</p>") for h, p in parts)
    return (f"<meta charset='utf-8'><style>body{{font:12pt Helvetica,Arial,sans-serif;color:#222;margin:0}}h1{{font-size:20pt;margin:0 0 4pt}}"
            f"h2{{font-size:13pt;margin:18pt 0 4pt}}.sub{{color:#666;border-bottom:2px solid #222;padding-bottom:10pt}}"
            f"table{{border-collapse:collapse;width:100%}}td,th{{border:1px solid #bbb;padding:5pt;text-align:left}}.note{{margin-top:36pt;color:#888;font-size:9pt}}</style>"
            f"<h1>{heading}</h1><div class='sub'>{story.NAME} · {story.REF} · {who}</div>{body}<p class='note'>Example document of the konbi dev server. Invented people, figures and places.</p>")
def table(rows):
    return "<table>" + "".join("<tr>" + "".join(f"<{'th' if i == 0 else 'td'}>{c}</{'th' if i == 0 else 'td'}>" for c in r) + "</tr>" for i, r in enumerate(rows)) + "</table>"

BUDGET = [["Lot", "Estimate (EUR excl. VAT)", "Quoted", "Company"], ["Demolition and structure", 32000, "", ""], ["Damp treatment", 9000, "", ""],
          ["Roofing", 11000, "", ""], ["Glazing", 26000, "", ""], ["Joinery", 36000, 38400, "Rossi Joinery"], ["Plumbing and heating", 28000, "", ""],
          ["Electrics", 16000, "", ""], ["Finishes", 14000, "", ""]]

DOCUMENTS = {
    "Client brief.pdf": doc("Client brief", "Claire Lambert", [("Wishes", "<ul><li>Open the kitchen onto the garden</li><li>Redo both bathrooms</li><li>A bedroom in the attic</li></ul>"), ("Budget", "About 180,000 euros, joinery included."), ("Timing", "Back in the house before the summer.")]),
    "Structural survey.pdf": doc("Structural survey", "Marc Petit, structural engineer", [("Kitchen wall", "Load-bearing. Opening of 3.20 m possible with a steel beam, HEA 180 to be confirmed after opening the floor above."), ("Cellar", "Rising damp on the north wall. Treat before finishes."), ("Roof", "Timber sound where seen. The valley was not accessible.")]),
    "Beam calculation.pdf": doc("Beam over the kitchen opening", "Marc Petit, structural engineer", [("Data", table([["Item", "Value"], ["Clear span", "3.20 m"], ["Bearing each side", "0.25 m"], ["Profile", "HEA 180, S235"]])), ("Conclusion", "The profile is confirmed. Approval needed before ordering.")]),
    "Joinery quote.pdf": doc("Quote", "Rossi Joinery", [("Items", table([["Item", "EUR excl. VAT"], ["Kitchen, oak fronts", "21,600"], ["Island, dark green lacquer", "7,900"], ["Larder cupboard", "3,100"], ["Attic wardrobes", "5,800"], ["Total", "38,400"]])), ("Terms", "Lead time ten weeks from order.")]),
    "Permit application receipt.pdf": doc("Receipt of application", "Town planning office", [("Application", "Change to the garden front: one wide glazed opening."), ("Period", "The office may request further documents during the first weeks.")]),
    "Minutes - kick-off.pdf": doc("Minutes: kick-off meeting", "Written by Alice", [("Present", "Claire Lambert, Alice, lip"), ("Decisions", "<ul><li>Measured survey first</li><li>Structural engineer for the kitchen wall</li><li>Sketches within three weeks</li></ul>"), ("Budget", "180,000 euros including joinery; keep 10% aside.")]),
}

OUT.mkdir(parents=True, exist_ok=True)
with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": W, "height": H})
    for name, drawing in PICTURES.items():
        page.set_content(f"<body style='margin:0'>{drawing}</body>"); page.screenshot(path=str(OUT / name), type="jpeg", quality=88)
    for name, html in DOCUMENTS.items():
        page.set_content(html); page.pdf(path=str(OUT / name), format="A4", margin={s: "22mm" for s in ("top", "bottom", "left", "right")})
    browser.close()
with open(OUT / "Budget.csv", "w", newline="") as f: csv.writer(f).writerows(BUDGET)
print(f"{len(PICTURES)} pictures, {len(DOCUMENTS) + 1} documents in {OUT}")
wanted = set(story.FILES.values()) | {a for a, _ in story.PHOTOS} | {f for m in story.EMAILS for f in m.get("files", [])} | {f for c in story.CHAT for f in c[3]}
missing = wanted - {f.name for f in OUT.iterdir()}
if missing: sys.exit(f"missing: {sorted(missing)}")
