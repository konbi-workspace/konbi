"""An email's icon on a project's pages says whether it is read (bulwark-projects 0.11.3),
and follows after the email is opened. Needs the example project (example-project/) with an
unread email as alice. Marks the email it opens unread again.
Usage: E2E_USER=alice python e2e_project_mail_state.py"""
import base64, json, sys, urllib.request
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
import e2e_plugin
from e2e_plugin import sign_in, D
from e2e_page import page_frame

NAME, SLUG = "Lambert house renovation", "lambert-house-renovation"
AUTH = {"Authorization": "Basic " + base64.b64encode(f"{e2e_plugin.USER}:{e2e_plugin.PW}".encode()).decode(), "Content-Type": "application/json"}

def jmap(calls):
    def send(url, body=None):
        return json.load(urllib.request.urlopen(urllib.request.Request(url, data=body and json.dumps(body).encode(), headers=AUTH), timeout=30))
    account = send(f"https://stalwart.{D}/jmap/session")["primaryAccounts"]["urn:ietf:params:jmap:mail"]
    body = {"using": ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail"],
            "methodCalls": [[name, {"accountId": account, **args}, str(n)] for n, (name, args) in enumerate(calls)]}
    return [r[1] for r in send(f"https://stalwart.{D}/jmap/", body)["methodResponses"]]

mine = jmap([("Email/query", {"filter": {"hasKeyword": f"$label:p-{SLUG}"}, "sort": [{"property": "receivedAt", "isAscending": False}], "limit": 50})])[0]["ids"]
emails = jmap([("Email/get", {"ids": mine, "properties": ["id", "subject", "keywords"]})])[0]["list"]
by_id = {e["id"]: e for e in emails}
ordered = [by_id[i] for i in mine]
unread = [e for e in ordered if "$seen" not in e["keywords"]]
changed = []
if not unread:                                    # make one, and put it back afterwards
    jmap([("Email/set", {"update": {ordered[0]["id"]: {"keywords/$seen": None}}})]); changed.append((ordered[0]["id"], True)); unread = [ordered[0]]
    ordered[0]["keywords"].pop("$seen", None)
target = unread[0]

ok = {}
try:
    with sync_playwright() as p:
        page = p.chromium.launch().new_context(viewport={"width": 1440, "height": 1000}).new_page()
        errors = []; page.on("pageerror", lambda e: errors.append(str(e)[:300]))
        sign_in(page); page.wait_for_timeout(1500)
        def states(f):
            rows = f.get_by_test_id("project-mail")
            return {rows.nth(i).inner_text().split("\n")[0]: rows.nth(i).get_by_test_id("mail-state").get_attribute("data-unread") for i in range(rows.count())}
        page.goto(f"https://mail.{D}/en/apps/projects/p/{SLUG}/emails", wait_until="load")
        f = page_frame(page, target["subject"], 40); page.wait_for_timeout(1500)
        expected = {e["subject"]: "0" if "$seen" in e["keywords"] else "1" for e in ordered}
        shown = states(f)
        ok["each icon matches the mailbox"] = bool(shown) and all(shown[s] == expected[s] for s in shown)
        ok["both kinds shown"] = set(shown.values()) == {"0", "1"}
        if not ok["each icon matches the mailbox"]: print({s: (shown[s], expected[s]) for s in shown if shown[s] != expected[s]})
        page.screenshot(path="/out/mail-state.png")
        # Open the unread one, read it, come back through the menu bar.
        f.get_by_test_id("project-mail").filter(has_text=target["subject"]).first.get_by_text(target["subject"]).click()
        page.wait_for_timeout(9000)
        ok["the email opens"] = "/mail/" in page.url
        read = "$seen" in jmap([("Email/get", {"ids": [target["id"]], "properties": ["keywords"]})])[0]["list"][0]["keywords"]
        ok["and is read"] = read
        if read and not changed: changed.append((target["id"], False))
        page.locator("[data-plugin-page-link='projects/projects']").first.click(); page.wait_for_timeout(2500)
        # Inside the webmail all the way (no page load): the project from Projects' menu, then its emails.
        f = page_frame(page, NAME, 30)
        f.get_by_test_id("nav-project").filter(has_text=NAME).click(); page.wait_for_timeout(1500)
        f = page_frame(page, NAME, 30)
        f.get_by_text("Emails", exact=True).first.click()
        f = page_frame(page, target["subject"], 30)
        page.wait_for_timeout(2500)
        ok["its icon says read afterwards"] = states(f).get(target["subject"]) == "0"
        page.goto(f"https://mail.{D}/en/apps/projects/p/{SLUG}", wait_until="load")
        f = page_frame(page, target["subject"], 40); page.wait_for_timeout(2000)
        ok["the overview has them too"] = f.get_by_test_id("mail-state").count() >= 1
        f.get_by_test_id("section-mail").scroll_into_view_if_needed(); page.screenshot(path="/out/mail-state-overview.png")
        ok["no page errors"] = not errors
        if errors: print(errors[:3])
finally:
    for mail_id, was_read in changed:             # as it was before the check
        jmap([("Email/set", {"update": {mail_id: {"keywords/$seen": True if was_read else None}}})])
for name, passed in ok.items(): print("PASS" if passed else "FAIL", name)
print("project mail state ok:", len(ok) == 7 and all(ok.values()))
sys.exit(0 if len(ok) == 7 and all(ok.values()) else 1)
