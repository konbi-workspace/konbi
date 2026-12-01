#!/bin/sh
# Make the icons from the two drawings of konbi.cc's logo: icons/konbi.svg (as it is, for home
# screens) and icons/favicon.svg (a thicker line, for browser tabs). Run after changing one, and
# commit the result.
set -eu
cd "$(dirname "$0")/../icons"
docker run --rm -i -u 0 -v "$PWD:/icons" alpine:3.22 sh -c '
  apk add -q rsvg-convert python3 && cd /icons && python3 -I - && chown "$(stat -c %u:%g konbi.svg)" *.png *.ico' <<'PY'
import re, struct, subprocess

logo = open("konbi.svg").read()
path = re.search(r"<path [^>]*/>", logo).group(0)

def render(svg, size):
    return subprocess.run(["rsvg-convert", "-w", str(size), "-h", str(size)], input=svg.encode(),
                          capture_output=True, check=True).stdout

def on_ground(ground, ink, scale):
    """The logo centred on a plain square, for the places that cut or blacken an icon's edges."""
    mark = path.replace("#185aea", ink)
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">'
            f'<rect width="48" height="48" fill="{ground}"/>'
            f'<g transform="translate(24 24) scale({scale}) translate(-24 -26.75)">{mark}</g></svg>')

for size in (192, 512):
    open(f"icon-{size}.png", "wb").write(render(logo, size))
    for name, ground, ink in (("light", "#ffffff", "#185aea"), ("dark", "#0f172a", "#4f83ee")):
        open(f"maskable-{name}-{size}.png", "wb").write(render(on_ground(ground, ink, 0.75), size))
open("icon-180.png", "wb").write(render(on_ground("#ffffff", "#185aea", 0.82), 180))

# Browser tabs: the thicker drawing.
tab = open("favicon.svg").read()
open("favicon.png", "wb").write(render(tab, 192))
# favicon.ico: one PNG per size
images = [(s, render(tab, s)) for s in (16, 32, 48)]
head, offset = struct.pack("<HHH", 0, 1, len(images)), 6 + 16 * len(images)
for s, png in images:
    head += struct.pack("<BBBBHHII", s, s, 0, 0, 1, 32, len(png), offset)
    offset += len(png)
open("favicon.ico", "wb").write(head + b"".join(png for _, png in images))
PY
ls
