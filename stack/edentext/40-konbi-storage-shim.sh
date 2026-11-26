#!/bin/sh
# konbi: load konbi-storage-shim.js before anything else in EdenText's index.html
# (see that file). Runs from nginx's /docker-entrypoint.d on every start; idempotent.
set -e
f=/usr/share/nginx/html/index.html
grep -q konbi-storage-shim "$f" || sed -i 's#<head>#<head><script src="./konbi-storage-shim.js"></script>#' "$f"
