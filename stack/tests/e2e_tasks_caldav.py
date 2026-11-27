"""Tasks M3: phone sync. alice opens Phone & apps, creates a phone password, and a CalDAV
client (like a phone) signs in at the public address with it and sees her projects;
after Revoke, the same password is refused.
Usage: python e2e_tasks_caldav.py"""
import base64, re, ssl, sys, urllib.request
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D, USER
from e2e_page import page_frame

ok = {}
DAV = f"https://tasks.{D}/dav/"

def propfind(path, password):
    auth = base64.b64encode(f"{USER}:{password}".encode()).decode()
    req = urllib.request.Request(DAV + path, method="PROPFIND", headers={"Authorization": "Basic " + auth, "Depth": "1"},
        data=b'<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:displayname/></d:prop></d:propfind>')
    ctx = ssl.create_default_context(); ctx.check_hostname = False; ctx.verify_mode = ssl.CERT_NONE
    try:
        with urllib.request.urlopen(req, context=ctx, timeout=30) as r: return r.status, r.read().decode()
    except urllib.error.HTTPError as e: return e.code, ""

def until(fn, page, t=20):
    for _ in range(t * 4):
        try:
            if fn(): return True
        except Exception: pass
        page.wait_for_timeout(250)
    return False

def main():
    ok["no access without password"] = propfind(f"projects/", "wrong")[0] == 401
    with sync_playwright() as p:
        page = p.chromium.launch().new_context(viewport={"width": 1400, "height": 900}).new_page()
        sign_in(page); page.wait_for_timeout(1500)
        page.goto(f"https://mail.{D}/en/apps/tasks/tasks/apps", wait_until="load")
        f = page_frame(page, "Phone & apps", 40)
        ok["page"] = bool(f) and until(lambda: f.locator("[data-testid=dav-url]").count() == 1, page)
        ok["server shown"] = f.locator("[data-testid=dav-url]").inner_text() == DAV
        ok["user shown"] = f.locator("[data-testid=dav-user]").inner_text() == USER
        before = f.locator("[data-testid=app-password]").count()
        f.get_by_role("button", name="Create a phone password").click()
        ok["password shown once"] = until(lambda: f.locator("[data-testid=fresh-token]").count() == 1, page)
        token = f.locator("[data-testid=fresh-token]").inner_text().strip()
        ok["listed"] = until(lambda: f.locator("[data-testid=app-password]").count() == before + 1, page)
        page.screenshot(path="/out/tasks-caldav.png")
        status, body = propfind("projects/", token)
        ok["phone signs in"] = status == 207
        ok["sees projects"] = "Inbox" in body
        # Revoke the newest password (the last row).
        f.locator("[data-testid=app-password]").last.get_by_role("button", name="Revoke").click()
        f.get_by_role("button", name="Revoke").last.click()
        ok["revoked in list"] = until(lambda: f.locator("[data-testid=app-password]").count() == before, page)
        ok["phone refused after revoke"] = propfind("projects/", token)[0] == 401
        print(ok); print("caldav ok:", all(ok.values()))
        return all(ok.values())

if __name__ == "__main__":
    sys.exit(0 if main() else 1)
