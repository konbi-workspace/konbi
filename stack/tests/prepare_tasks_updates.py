"""Runs in sftpgo-hooks: alice gives bob a task and comments on it. Prints the title."""
import sys, time; sys.path.insert(0, "/app"); import vikunja_connect as vc
st = vc.load(); a = vc.login("alice", st["alice"])
title = f"Updates check {int(time.time())}"
s, ps = vc.vk("GET", "/projects?per_page=200", token=a)
p = next((x for x in ps if x["title"] == "E2E updates"), None)
if not p:
    s, p = vc.vk("PUT", "/projects", {"title": "E2E updates"}, token=a)
    vc.vk("PUT", f"/projects/{p['id']}/users", {"username": "bob", "permission": 1}, token=a)
s, t = vc.vk("PUT", f"/projects/{p['id']}/tasks", {"title": title}, token=a)
s, bob = vc.vk("GET", "/users?s=bob", token=a)
vc.vk("PUT", f"/tasks/{t['id']}/assignees", {"user_id": bob[0]["id"]}, token=a)
vc.vk("PUT", f"/tasks/{t['id']}/comments", {"comment": "<p>Can you look at this?</p>"}, token=a)
print(title)
