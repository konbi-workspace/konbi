#!/bin/sh
# Make a server's icons in brand/icons from its own logo (brand/logo.svg or brand/logo.png),
# or, without one, from the first letter of BRAND_NAME. Run by up.sh when .env has
# ICONS_DIR=./brand/icons; does nothing while name, color and logo are as last time.
set -eu
cd "$(dirname "$0")/.."
. ./.env
NAME=${BRAND_NAME:-konbi}; COLOR=${BRAND_COLOR:-#0f172a}
mkdir -p brand/icons
logo=
for f in brand/logo.svg brand/logo.png; do [ ! -f "$f" ] || { logo=$f; break; }; done
stamp=$( { printf '%s\n%s\n%s\n' "$NAME" "$COLOR" "$logo"; [ -z "$logo" ] || cat "$logo"; cat scripts/brand-icons.sh; } | sha256sum)
if [ -f brand/icons/.stamp ] && [ "$(cat brand/icons/.stamp)" = "$stamp" ]; then exit 0; fi
# Files are written in place: the folder a running Caddy sees stays the same.
docker run --rm -i -e NAME="$NAME" -e COLOR="$COLOR" -e LOGO="$logo" -e OWNER="$(id -u):$(id -g)" \
  -v "$PWD/brand:/work/brand" -w /work alpine:3.22 sh -c '
  apk add -q rsvg-convert python3 font-dejavu && python3 -I - && chown -R "$OWNER" brand/icons' <<'PY'
import base64, html, os, struct, subprocess

name, color, logo = os.environ["NAME"], os.environ["COLOR"], os.environ["LOGO"]
SVG = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 48 48" width="48" height="48">'
if logo:
    kind, raw = "png", open(logo, "rb").read()
    if logo.endswith(".svg"):       # drawn large first: an SVG inside an image would be drawn at 48 pixels
        raw = subprocess.run(["rsvg-convert", "-w", "512", "-h", "512", "--keep-aspect-ratio", logo], capture_output=True, check=True).stdout
    data = base64.b64encode(raw).decode()
    def mark(size):
        return f'<image x="{24 - size / 2}" y="{24 - size / 2}" width="{size}" height="{size}" xlink:href="data:image/{kind};base64,{data}"/>'
    plain = SVG + mark(48) + "</svg>"
else:
    letter = html.escape(next((c for c in name if c.isalnum()), "?").upper())
    def mark(size):
        return (f'<text x="24" y="24" dy="0.36em" text-anchor="middle" font-family="DejaVu Sans" font-weight="bold" '
                f'font-size="{size * 0.75}" fill="#ffffff">{letter}</text>')
    plain = SVG + f'<rect width="48" height="48" rx="10" fill="{color}"/>' + mark(40) + "</svg>"

def on_ground(ground, size):
    """The mark centred on a plain square, for the places that cut or blacken an icon's edges."""
    return SVG + f'<rect width="48" height="48" fill="{ground}"/>' + mark(size) + "</svg>"

def render(svg, size):
    return subprocess.run(["rsvg-convert", "-w", str(size), "-h", str(size)], input=svg.encode(),
                          capture_output=True, check=True).stdout

def write(file, data):
    with open("brand/icons/" + file, "wb") as f: f.write(data)

light = "#ffffff" if logo else color     # the letter is white: it needs the brand's ground
for size in (192, 512):
    write(f"icon-{size}.png", render(plain, size))
    write(f"maskable-light-{size}.png", render(on_ground(light, 32), size))
    write(f"maskable-dark-{size}.png", render(on_ground(color, 32), size))
write("icon-180.png", render(on_ground(light, 36), 180))
write("favicon.svg", plain.encode())
write("favicon.png", render(plain, 192))
images = [(s, render(plain, s)) for s in (16, 32, 48)]
head, offset = struct.pack("<HHH", 0, 1, len(images)), 6 + 16 * len(images)
for s, png in images:
    head += struct.pack("<BBBBHHII", s, s, 0, 0, 1, 32, len(png), offset)
    offset += len(png)
write("favicon.ico", head + b"".join(png for _, png in images))
PY
printf '%s\n' "$stamp" > brand/icons/.stamp
echo "brand icons ok"
