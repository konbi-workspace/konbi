"""Delete one person's vault, with everything in it, for good: for a forgotten master
password. They then create a new, empty one.
  docker compose exec -T vault-service python3 - <address> < scripts/delete-vault.py"""
import os, sys
sys.path.insert(0, "/app")
import service as vs

if len(sys.argv) != 2 or "@" not in sys.argv[1]: raise SystemExit(__doc__)
vw = vs.Vaultwarden("http://vaultwarden:80", os.environ["VAULT_ADMIN_TOKEN"])
account = vw.by_mail(sys.argv[1].lower())
if not account: raise SystemExit("no vault under that address")
vw.delete(account["id"])
print("vault deleted")
