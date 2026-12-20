"""SFTPGo's defender never bans the stack's own network. Safe to re-run.
Run inside sftpgo-hooks (scripts/up.sh): python3 - < scripts/setup-defender.py"""
import sys
sys.path.insert(0, "/app")
import connect

NET = "172.16.0.0/12"                     # Docker's networks, as in SFTPGo's PROXY_ALLOWED
ENTRY = {"ipornet": NET, "type": 2, "mode": 1, "protocols": 0,   # defender list, allow, all protocols
         "description": "The stack's own network"}
status, _ = connect.sftpgo("GET", "/api/v2/iplists/2/172.16.0.0%2F12")
if status == 404:
    status, body = connect.sftpgo("POST", "/api/v2/iplists/2", ENTRY)
    if status != 201: sys.exit(f"defender safelist: {status} {body}")
    print(f"defender: {NET} is never banned")
elif status != 200:
    sys.exit(f"defender safelist: {status}")
