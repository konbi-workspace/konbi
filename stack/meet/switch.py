"""Starts and stops Jitsi's two heavy parts (README, "TALK", wiki decision 291).

The only service of the stack with Docker's socket, so it has no network at all and takes no
input but the time of /wake/want, written by meet-waker. It acts on two containers only: those
of its own compose project whose service is meet-jicofo or meet-jvb, and only starts or stops
them. Wanted (noted less than IDLE seconds ago) and stopped: start. Running, not wanted, and
started more than IDLE seconds ago (so a deploy that started them also counts): stop.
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
WANT = "/wake/want"
SERVICES = ("meet-jicofo", "meet-jvb")
IDLE = int(os.environ.get("MEET_IDLE_SECONDS", "900"))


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
        sys.exit(f"meet-switch: cannot read its own container ({status})")
    return me["Config"]["Labels"]["com.docker.compose.project"]


def parts(name):
    labels = ["com.docker.compose.project=" + name, "com.docker.compose.service"]
    query = urllib.parse.urlencode({"all": "1", "filters": json.dumps({"label": labels})})
    status, found = docker("GET", "/containers/json?" + query)
    if status != 200:
        return []
    return [c for c in found if c.get("Labels", {}).get("com.docker.compose.service") in SERVICES]


def started(container_id):
    status, info = docker("GET", f"/containers/{container_id}/json")
    if status != 200:
        return time.time()
    stamp = info["State"]["StartedAt"][:19]
    return datetime.strptime(stamp, "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc).timestamp()


def wanted_at():
    try:
        return os.stat(WANT).st_mtime
    except OSError:
        return 0.0


def main():
    name = project()
    print(f"meet-switch: watching {', '.join(SERVICES)} of {name}, idle after {IDLE} s", flush=True)
    while True:
        try:
            wanted = time.time() - wanted_at() < IDLE
            for c in parts(name):
                service = c["Labels"]["com.docker.compose.service"]
                running = c.get("State") == "running"
                if wanted and not running:
                    status, _ = docker("POST", f"/containers/{c['Id']}/start")
                    print(f"meet-switch: start {service}: {status}", flush=True)
                elif running and not wanted and time.time() - started(c["Id"]) > IDLE:
                    status, _ = docker("POST", f"/containers/{c['Id']}/stop?t=10")
                    print(f"meet-switch: stop {service}: {status}", flush=True)
        except Exception as e:  # Docker restarting, a part being recreated: try again
            print(f"meet-switch: {e}", flush=True)
        time.sleep(3)


if __name__ == "__main__":
    main()
