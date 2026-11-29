"""Delete one person's vault, with everything in it, for good: for a forgotten master
password. They then create a new, empty one.
  docker compose exec -T vault-service python3 - <address> < scripts/delete-vault.py
The only owner of a shared vault can't be deleted: someone else is made an owner in the app
first. If nobody can (the password is forgotten), the shared vault is lost with it:
  docker compose exec -T vault-service python3 - <address> --with-shared < scripts/delete-vault.py"""
import os, sys
sys.path.insert(0, "/app")
import service as vs

args = [a for a in sys.argv[1:] if a != "--with-shared"]
if len(args) != 1 or "@" not in args[0]: raise SystemExit(__doc__)
vw = vs.Vaultwarden("http://vaultwarden:80", os.environ["VAULT_ADMIN_TOKEN"])
account = vw.by_mail(args[0].lower())
if not account: raise SystemExit("no vault under that address")
owned = [o for o in vw.by_id(account["id"]).get("organizations") or [] if o.get("type") == 0]
while True:
    try:
        vw.delete(account["id"]); break
    except RuntimeError as e:
        if not owned: raise
        if "--with-shared" not in sys.argv:
            raise SystemExit(f"not deleted ({e}). They own: {', '.join(o['name'] for o in owned)}.\n"
                             "If they are its only owner, see --with-shared (python3 - --help).") from e
        gone = owned.pop(0)
        vw.admin("POST", f"/organizations/{gone['id']}/delete", {})
        print("shared vault deleted:", gone["name"])
print("vault deleted")
