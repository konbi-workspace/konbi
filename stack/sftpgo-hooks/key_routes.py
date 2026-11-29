"""What each plugin's key may do on port 8004 (caldav_tokens.py).

provision.py gives every plugin its own key, named for its purpose; the key opens the
routes that plugin calls and nothing else. A route a plugin starts to call is added here
(tests/test_key_routes.py), or it answers 403. Slugs and ids are one path segment.
"""
import re

ONE = r"[^/]+"
ROUTES = {
    # Tasks, bulwark-vikunja ("tasks/caldav"): phone passwords, Tasks emails, and for a task
    # made from an email, the person's projects and the AI draft.
    "tasks": [("GET POST", "/caldav/tokens"), ("DELETE", r"/caldav/tokens/\d+"), ("GET PUT", "/mail-prefs"),
              ("GET", "/projects"), ("POST", "/ai/task-draft")],
    # AI, bulwark-ai ("ai/service"): the mail sorting switch, an event drafted from an email.
    "ai": [("GET PUT", "/sort-prefs"), ("POST", "/ai/event-draft")],
    # Drive, bulwark-sftpgo ("drive/projects"): project folders, and where shared folders are.
    "drive-projects": [("GET", "/project-folder"), ("GET", "/project-folders"), ("GET", "/drive/shared"), ("POST", "/drive/move")],
    # Projects, bulwark-projects ("projects/service").
    "projects": [("GET POST", "/projects"), ("GET", "/projects/folders"), ("POST", "/projects/adopt"),
                 ("GET", f"/projects/{ONE}"), ("GET", f"/projects/{ONE}/(cover|photos|chat)"), ("GET", f"/projects/{ONE}/photos/{ONE}"),
                 ("GET POST", f"/projects/{ONE}/summary"), ("PUT", f"/projects/{ONE}/(members|contacts|settings|status)"),
                 ("GET POST", "/project-folder"), ("GET", "/project-folders"), ("GET", "/project-covers"),
                 ("GET", "/people"), ("GET PUT", "/linking")],
}

def allowed(purpose, method, path):
    """May a key made for `purpose` call `method` `path` (without its query)?"""
    return any(method in methods.split() and re.fullmatch(pattern, path) for methods, pattern in ROUTES.get(purpose, ()))
