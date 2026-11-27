"""Projects screens (bulwark-projects SPEC P2, P3): alice's linking switch; a project from an
existing shared folder; an email from bob quoting its reference arrives in it by itself,
marked "added automatically"; bob is suggested as a contact and added; the phone layout and
the French and German texts. Needs LLDAP_PROJECTS_PASSWORD (to make the shared folder's
group); deletes that group at the end.
Usage: python e2e_projects_screens.py"""
import json, os, re, smtplib, ssl, sys, time, urllib.request
from email.message import EmailMessage
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
import e2e_plugin
from e2e_plugin import sign_in, D
from e2e_page import page_frame

ok = {}
STAMP = int(time.time()); FOLDER = f"E2E folder {STAMP}"; REF = f"SCR-{STAMP}"

def lldap(query, variables, token=None):
    def post(path, body, headers={}):
        r = urllib.request.Request("http://lldap:17170" + path, data=json.dumps(body).encode(), headers={"Content-Type": "application/json", **headers})
        return json.load(urllib.request.urlopen(r, timeout=20))
    token = post("/auth/simple/login", {"username": "konbi-projects", "password": os.environ["LLDAP_PROJECTS_PASSWORD"]})["token"]
    out = post("/api/graphql", {"query": query, "variables": variables}, {"Authorization": "Bearer " + token})
    if out.get("errors"): raise RuntimeError(out["errors"])
    return out["data"]

def send_from_bob(subject):
    m = EmailMessage(); m["From"] = "bob@konbi.test"; m["To"] = "alice@konbi.test"; m["Subject"] = subject; m.set_content("Here is the quote.")
    ctx = ssl.create_default_context(); ctx.check_hostname = False; ctx.verify_mode = ssl.CERT_NONE
    with smtplib.SMTP_SSL("stalwart", 465, context=ctx, timeout=30) as s:
        s.login("bob", e2e_plugin.PW); s.send_message(m)

def until(fn, t=30, page=None):
    for _ in range(t * 4):
        try:
            if fn(): return True
        except Exception: pass
        page.wait_for_timeout(250)
    return False

gid = lldap("mutation($n: String!) { createGroup(name: $n) { id } }", {"n": FOLDER})["createGroup"]["id"]
try:
    lldap("mutation($u: String!, $g: Int!) { addUserToGroup(userId: $u, groupId: $g) { ok } }", {"u": "alice", "g": gid})
    with sync_playwright() as p:
        b = p.chromium.launch()
        e2e_plugin.USER = "alice"
        context = b.new_context(viewport={"width": 1400, "height": 900})
        page = context.new_page(); sign_in(page); page.wait_for_timeout(1500)
        def projects(needle="My projects", lang="en", path=""):
            page.goto(f"https://mail.{D}/{lang}/apps/projects/projects{path}", wait_until="load")
            return page_frame(page, needle, 40)
        # the switch is remembered by the server
        f = projects()
        switch = f.locator("[data-testid=linking]")
        ok["switch shown on"] = until(lambda: switch.get_attribute("data-on") == "1", 20, page)
        switch.get_by_role("switch").click(); page.wait_for_timeout(2000)
        f = projects(); switch = f.locator("[data-testid=linking]")
        ok["off kept"] = until(lambda: switch.get_attribute("data-on") == "0", 20, page)
        switch.get_by_role("switch").click()
        ok["on again"] = until(lambda: switch.get_attribute("data-on") == "1", 20, page)
        page.wait_for_timeout(1500)
        # a project from the shared folder
        f = projects(path="/new")
        f.get_by_role("radio", name="An existing folder").click()
        f.locator("select").select_option(FOLDER); f.locator("[data-testid=new-ref]").fill(REF)
        page.screenshot(path="/out/screens-adopt.png")
        f.get_by_role("button", name="Create the project").click()
        ok["adopted"] = until(lambda: f.locator("[data-testid=project-name]").inner_text() == FOLDER, 40, page)
        slug = page.url.rstrip("/").split("/")[-1]
        # bob's email quotes the reference: the server adds it
        send_from_bob(f"Quote {REF}")
        def arrived():
            g = projects(FOLDER, path=f"/p/{slug}/emails")
            row = g.locator("[data-testid=project-mail]", has_text=REF)
            return until(lambda: row.count() == 1, 8, page) and "added automatically" in row.inner_text()
        ok["added automatically"] = any(arrived() for _ in range(12))
        page.screenshot(path="/out/screens-auto.png")
        f = projects(FOLDER, path=f"/p/{slug}/people")
        chip = f.locator("[data-testid=suggested]").get_by_role("button", name=re.compile("Bob|bob@"))
        ok["bob suggested"] = until(lambda: chip.count() == 1, 30, page)
        page.screenshot(path="/out/screens-suggested.png")
        chip.click()
        ok["suggestion added"] = until(lambda: f.locator("[data-testid=contact]", has_text="bob@konbi.test").count() == 1, 20, page)
        # a phone: the menu is behind a button
        page.set_viewport_size({"width": 390, "height": 844}); page.wait_for_timeout(1000)
        f = projects(FOLDER, path=f"/p/{slug}")
        nav = f.locator("[data-testid=projects-nav]")
        ok["phone: menu hidden"] = until(lambda: nav.count() == 0, 15, page)
        page.screenshot(path="/out/screens-phone.png")
        f.get_by_role("button", name="Menu", exact=True).click()
        ok["phone: menu opens"] = until(lambda: nav.count() == 1, 10, page)
        page.screenshot(path="/out/screens-phone-menu.png")
        f.locator("[data-testid=nav-all]").click()
        f = page_frame(page, "All projects", 20)
        ok["phone: menu closes"] = until(lambda: f.locator("[data-testid=projects-nav]").count() == 0, 10, page)
        page.set_viewport_size({"width": 1400, "height": 900})
        for lang, needle in (("fr", "Tous les projets"), ("de", "Alle Projekte")):
            g = projects(needle, lang=lang, path=f"/p/{slug}/people")
            ok[f"{lang} texts"] = bool(g)
            page.wait_for_timeout(2000); page.screenshot(path=f"/out/screens-{lang}.png")
        g = projects(FOLDER, path=f"/p/{slug}")
        g.locator("[data-testid=archive]").click(); page.wait_for_timeout(2000)
finally:
    lldap("mutation($g: Int!) { deleteGroup(groupId: $g) { ok } }", {"g": gid})
print(ok); print("projects screens ok:", len(ok) == 12 and all(ok.values()))
sys.exit(0 if len(ok) == 12 and all(ok.values()) else 1)
