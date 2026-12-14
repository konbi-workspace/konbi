"""Starts and stops the parts of the stack that run only when used (README, "On demand";
wiki decisions 291 and 298): Jitsi's two heavy parts, and Zerobyte.

The only service of the stack with Docker's socket, so it has no network at all and takes no
input but the times of a few files: each group of services has one, which whoever needs them
touches (meet-waker for meetings, backup-service for Zerobyte). It acts only on the services
SWITCH names, of its own compose project, and only starts or stops them. Wanted (noted less
than IDLE seconds ago) and stopped: start. Running, not wanted, and started more than IDLE
seconds ago (so a deploy that started them also counts): stop.

SWITCH: groups separated by ";", each "<file>=<service>,<service>@<idle seconds>".
"""
import json
import os
import socket
import sys
import time
import urllib.parse
from datetime import datetime, timezone
from http.client import HTTPConnection

SOCKET = "/var/run/docker.sock"
DEFAULT = "/meet/want=meet-jicofo,meet-jvb@900;/backup/want=zerobyte@600"


def groups(text):
    """[(file, services, idle seconds)] from SWITCH."""
    out = []
    for part in filter(None, (p.strip() for p in text.split(";"))):
        want, _, rest = part.partition("=")
        names, _, idle = rest.partition("@")
        services = tuple(filter(None, (n.strip() for n in names.split(","))))
        if not (want.startswith("/") and services):
            sys.exit(f"switch: SWITCH not understood: {part}")
        out.append((want, services, int(idle or "900")))
    return out


class DockerConnection(HTTPConnection):
    def __init__(self):
        super().__init__("docker", timeout=60)

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(60)
        self.sock.connect(SOCKET)


def docker(method, path):
    conn = DockerConnection()
    try:
        conn.request(method, path)
        r = conn.getresponse()
        body = r.read()
        return r.status, (json.loads(body) if body.strip().startswith((b"{", b"[")) else body)
    finally:
        conn.close()


def project():
    """This container's compose project: the parts are looked for in it only."""
    status, me = docker("GET", "/containers/" + socket.gethostname() + "/json")
    if status != 200:
        sys.exit(f"switch: cannot read its own container ({status})")
    return me["Config"]["Labels"]["com.docker.compose.project"]


def parts(name, services):
    labels = ["com.docker.compose.project=" + name, "com.docker.compose.service"]
    query = urllib.parse.urlencode({"all": "1", "filters": json.dumps({"label": labels})})
    status, found = docker("GET", "/containers/json?" + query)
    if status != 200:
        return []
    return [c for c in found if c.get("Labels", {}).get("com.docker.compose.service") in services]


def started(container_id):
    status, info = docker("GET", f"/containers/{container_id}/json")
    if status != 200:
        return time.time()
    stamp = info["State"]["StartedAt"][:19]
    return datetime.strptime(stamp, "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc).timestamp()


def wanted_at(want):
    try:
        return os.stat(want).st_mtime
    except OSError:
        return 0.0


def main():
    watched = groups(os.environ.get("SWITCH", DEFAULT))
    name = project()
    for want, services, idle in watched:
        print(f"switch: {', '.join(services)} of {name} when {want} is touched, stopped after {idle} s", flush=True)
    while True:
        for want, services, idle in watched:
            try:
                wanted = time.time() - wanted_at(want) < idle
                for c in parts(name, services):
                    service = c["Labels"]["com.docker.compose.service"]
                    running = c.get("State") == "running"
                    if wanted and not running:
                        status, _ = docker("POST", f"/containers/{c['Id']}/start")
                        print(f"switch: start {service}: {status}", flush=True)
                    elif running and not wanted and time.time() - started(c["Id"]) > idle:
                        status, _ = docker("POST", f"/containers/{c['Id']}/stop?t=30")
                        print(f"switch: stop {service}: {status}", flush=True)
            except Exception as e:  # Docker restarting, a part being recreated: try again
                print(f"switch: {e}", flush=True)
        time.sleep(2)


if __name__ == "__main__":
    main()
