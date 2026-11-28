"""The summary at the top of a project's page (bulwark-projects 0.8.0, wiki decisions 65 and
66): deadlines and documents listed by the page, a sentence per email by the local model,
above the sections, kept when the page is opened again and rewritten on demand. The icons
after a sentence open the apps' own dialogs; the event added from one appears in the project
(and is deleted at the end). In French the reader is addressed directly.
Needs the project "Dupont villa" with a dated open task and two emails of the user's, one of
them proposing a visit on a day to come, and the AI running.
Usage: E2E_USER=alice python e2e_project_summary.py"""
import base64, json, sys, time, urllib.request
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D
from e2e_page import page_frame
import e2e_plugin

def jmap(calls):
    """The user's calendar over JMAP (e2e_projects.py runs on import, so not from there)."""
    auth = {"Authorization": "Basic " + base64.b64encode(f"{e2e_plugin.USER}:{e2e_plugin.PW}".encode()).decode(), "Content-Type": "application/json"}
    def send(url, body=None):
        return json.load(urllib.request.urlopen(urllib.request.Request(url, data=body and json.dumps(body).encode(), headers=auth), timeout=30))
    account = send(f"https://stalwart.{D}/jmap/session")["primaryAccounts"]["urn:ietf:params:jmap:calendars"]
    body = {"using": ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:calendars"],
            "methodCalls": [[name, {"accountId": account, **args}, str(n)] for n, (name, args) in enumerate(calls)]}
    return [r[1] for r in send(f"https://stalwart.{D}/jmap/", body)["methodResponses"]]

ok = {}
with sync_playwright() as p:
    page = p.chromium.launch().new_context(viewport={"width": 1400, "height": 950}).new_page()
    errors = []; page.on("pageerror", lambda e: errors.append(str(e)[:300]))
    sign_in(page); page.wait_for_timeout(1500)
    def open_project():
        page.goto(f"https://mail.{D}/en/apps/projects/p/dupont-villa", wait_until="load")
        return page_frame(page, "Dupont villa", 40)
    def state(f):
        card = f.locator("[data-testid=section-summary]")
        return card.get_attribute("data-state") if card.count() else None
    def wait_ready(f, seconds=300):
        for _ in range(seconds):
            if state(f) in ("ready", "failed"): break
            page.wait_for_timeout(1000)
        return state(f) == "ready"
    f = open_project(); start = time.time()
    ok["written"] = wait_ready(f)
    print(f"written after {time.time() - start:.0f}s")
    if ok["written"]:
        text = f.locator("[data-testid=summary-text]").inner_text()
        print("SUMMARY:", text)
        ok["has text"] = len(text) > 20
        facts = f.locator("[data-testid=summary-deadline], [data-testid=summary-overdue]")
        ok["deadlines from the tasks"] = facts.count() >= 1
        print("FACTS:", " / ".join(facts.all_inner_texts()))
        ok["above the sections"] = f.locator("[data-testid=section-summary]").bounding_box()["y"] < f.locator("[data-testid=section-files]").bounding_box()["y"]
        page.screenshot(path="/out/summary.png")
        f = open_project(); start = time.time()
        ok["kept"] = wait_ready(f, 20) and f.locator("[data-testid=summary-text]").inner_text() == text
        print(f"second visit {time.time() - start:.0f}s")
        f.get_by_role("button", name="Write again").click()
        for _ in range(40):
            if state(f) == "writing": break
            page.wait_for_timeout(250)
        ok["rewrites on demand"] = state(f) == "writing"
        page.screenshot(path="/out/summary-writing.png")
        ok["written again"] = wait_ready(f)
        events = lambda: set(jmap([("CalendarEvent/query", {})])[0]["ids"])
        before = events()
        try:
            card = f.locator("[data-testid=section-summary]")
            ok["icons in the text"] = f.locator("[data-testid=summary-item] [data-testid=summary-action-mail]").count() >= 2
            card.locator("[data-testid=summary-action-task]").first.click()
            ok["task dialog"] = page_frame(page, "Create the task", 30) is not None
            page.screenshot(path="/out/summary-task.png")
            f = open_project(); wait_ready(f, 60)
            f.locator("[data-testid=summary-action-event]").first.click()
            d = page_frame(page, "Add the event", 30)
            date = d.locator("[data-testid=event-date]")
            for _ in range(240):
                if date.input_value() and d.locator("[data-testid=ai-status]").get_attribute("data-state") != "thinking": break
                page.wait_for_timeout(500)
            print("DRAFT:", d.locator("[data-testid=event-title]").input_value(), date.input_value(), d.locator("[data-testid=event-time]").input_value())
            ok["event drafted"] = bool(date.input_value())
            page.screenshot(path="/out/summary-event.png")
            d.get_by_role("button", name="Add the event").click()
            for _ in range(120):
                if f.locator("[data-testid=summary-action-calendar]").count() and f.locator("[data-testid=summary-event]").count(): break
                page.wait_for_timeout(500)
            ok["event in the project"] = f.locator("[data-testid=summary-event]").count() == 1
            ok["icon says it is there"] = f.locator("[data-testid=summary-action-calendar]").count() >= 1
            page.screenshot(path="/out/summary-added.png")
        finally:
            made = list(events() - before)
            if made: jmap([("CalendarEvent/set", {"destroy": made})]); print("removed", len(made), "event")
        page.goto(f"https://mail.{D}/fr/apps/projects/p/dupont-villa", wait_until="load")
        f = page_frame(page, "Dupont villa", 40)
        ok["french"] = wait_ready(f)
        print("FRENCH:", f.locator("[data-testid=summary-text]").inner_text())
        page.screenshot(path="/out/summary-fr.png")
    ok["no page errors"] = not errors; print(errors[:3]) if errors else None
    page.screenshot(path="/out/summary-end.png")
print(ok); print("project summary ok:", all(ok.values()))
sys.exit(0 if all(ok.values()) else 1)
