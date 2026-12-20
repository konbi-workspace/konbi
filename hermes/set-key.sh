#!/bin/sh
# Store the Anthropic API key and restart Hermes. The key is typed, never on a command line.
set -eu
cd "$(dirname "$0")"
printf 'Anthropic API key (hidden): '; stty -echo; read -r key; stty echo; echo
[ -n "$key" ] || { echo "nothing typed, nothing changed"; exit 1; }
[ -f data/.env ] || { echo "run setup.py first"; exit 1; }
printf '%s\n' "$key" | docker compose run --rm -T --no-deps --entrypoint sh hermes -c '
  read -r k; f=/opt/data/.env; t=$(grep -v "^ANTHROPIC_API_KEY=" $f); printf "%s\nANTHROPIC_API_KEY=%s\n" "$t" "$k" > $f'
docker compose up -d --force-recreate
echo "done"
