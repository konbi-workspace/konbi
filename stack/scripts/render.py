"""Render a template with ${VAR} placeholders from .env (and the environment)."""
import os, re, sys
env = {}
for line in open(os.path.join(os.path.dirname(__file__), "..", ".env")):
    m = re.match(r"^([A-Z_][A-Z0-9_]*)=([^#\s]*)", line)
    if m: env[m.group(1)] = m.group(2)     # a name set twice takes the last value, as for Compose
env.update(os.environ)
text = open(sys.argv[1]).read()
missing = set()
def sub(m):
    if m.group(1) not in env: missing.add(m.group(1)); return m.group(0)
    return env[m.group(1)]
out = re.sub(r"\$\{([A-Z_][A-Z0-9_]*)\}", sub, text)
if missing: sys.exit(f"missing: {', '.join(sorted(missing))}")
sys.stdout.write(out)
