"""An update uninstalls the plugins konbi no longer has, and only those (scripts/install-plugins.py,
run against a stand-in for Bulwark's admin API)."""
import io, json, os, runpy, shutil, sys, tempfile, unittest, urllib.request, zipfile
from contextlib import redirect_stdout
from unittest import mock

SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts", "install-plugins.py")

def run(installed):
    """Runs the script on a server holding `installed` (id -> enabled); returns its calls and output."""
    calls = []
    class Opener:
        def open(self, req):
            method, path = req.get_method(), req.full_url.split("example.org", 1)[1]
            calls.append((method, path, req.data))
            answer = {}
            if path == "/api/admin/policy": answer = {"features": {}}
            if path == "/api/admin/plugins" and method == "POST": answer = {"id": "drive", "version": "1"}
            if path == "/api/admin/plugins" and method == "GET":
                answer = {"plugins": [{"id": i, "enabled": on} for i, on in installed.items()]}
            return io.BytesIO(json.dumps(answer).encode())
    with tempfile.TemporaryDirectory() as tmp:
        os.mkdir(os.path.join(tmp, "scripts"))
        script = shutil.copy(SCRIPT, os.path.join(tmp, "scripts"))
        with open(os.path.join(tmp, ".env"), "w") as f:
            f.write("BASE_DOMAIN=example.org\nMAIL_DOMAIN=example.org\nBULWARK_ADMIN_PASSWORD=x\n")
        archive = os.path.join(tmp, "drive.zip")
        with zipfile.ZipFile(archive, "w") as z: z.writestr("manifest.json", json.dumps({"id": "drive"}))
        out = io.StringIO()
        with mock.patch.object(urllib.request, "build_opener", lambda *a: Opener()), \
             mock.patch.object(sys, "argv", [script, archive]), redirect_stdout(out):
            runpy.run_path(script)
    return calls, out.getvalue()

def deleted(calls):
    return [json.loads(data)["id"] for method, _, data in calls if method == "DELETE"]

class RemovedPlugins(unittest.TestCase):
    def test_events_is_uninstalled_enabled_or_not(self):
        for enabled in (True, False):
            calls, out = run({"drive": True, "events": enabled})
            self.assertEqual(deleted(calls), ["events"])
            self.assertIn("plugin events: uninstalled", out)

    def test_nothing_else_is_uninstalled(self):
        calls, _ = run({"drive": True, "lists": True, "manager": False, "somebody-elses": True})
        self.assertEqual(deleted(calls), [])

if __name__ == "__main__":
    unittest.main()
