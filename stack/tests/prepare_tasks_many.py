"""Runs in sftpgo-hooks: alice gets a project with 55 tasks (more than one page of
Vikunja's list). Prints the project's id."""
import sys, time; sys.path.insert(0, "/app"); import vikunja_connect as vc
st = vc.load(); a = vc.login("alice", st["alice"])
s, p = vc.vk("PUT", "/projects", {"title": f"E2E many tasks {int(time.time())}"}, token=a)
for i in range(1, 56): vc.vk("PUT", f"/projects/{p['id']}/tasks", {"title": f"Item {i:02}"}, token=a)
print(p["id"])
