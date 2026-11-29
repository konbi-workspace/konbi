"""What the server keeps readable (bulwark-vault SPEC 7): looks in a copy of Vaultwarden's
database for the invented values tests/e2e_vault_two.py wrote, and lists the clear columns
of an item. Run inside vault-service's container's Python or any other:
  python3 -I tests/check_vault_database.py <copy of the database directory> <markers.txt>"""
import glob, os, sqlite3, sys

where, markers = sys.argv[1], [m for m in open(sys.argv[2]).read().split("\n") if m]
files = glob.glob(os.path.join(where, "db.sqlite3*"))
blob = b"".join(open(f, "rb").read() for f in files)
found = [i for i, m in enumerate(markers) if m.encode() in blob or m.encode("utf-16-le") in blob]
db = sqlite3.connect(os.path.join(where, "db.sqlite3"))
rows = db.execute("select * from ciphers").fetchall()
columns = [c[1] for c in db.execute("pragma table_info(ciphers)")]
print("items in the database:", len(rows))
print("columns of an item:", ", ".join(columns))
clear = set()
for row in rows:
    for column, value in zip(columns, row):
        if value in (None, "", "[]") or column.endswith("uuid") or column.endswith("_at"): continue
        if not (isinstance(value, str) and ('2.' in value[:12] or value[:2] in ('[{', '{"'))): clear.add(column)
print("columns with readable values:", ", ".join(sorted(clear)) or "none")
ok = len(files) > 0 and len(rows) >= 2 and not found
print("no invented value readable:", not found, f"({len(markers)} looked for)")
print("vault database check ok:", ok)
sys.exit(0 if ok else 1)
